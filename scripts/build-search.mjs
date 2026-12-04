// Stage 2 of the US map: the backup search files, built from our own map tiles. A plain script: no AI, no upload.
//   npm run search:build            reads data/us/pieces.json, writes data/us/search/
//
// It reads every zoom-15 tile of the US pieces (about 11 million) on all processor cores and pulls out:
//   - places (cities, towns, villages, hamlets, neighbourhoods) and the bigger landmarks (parks, airports, ...);
//   - every named street, with a point on it;
//   - every place two differently named streets meet at ground level (intersections).
// Each street and intersection is filed under the nearest city, town or village. What it writes:
//   data/us/search/cities.json                 every city, town and village: [name, state, lon, lat, people, file]
//   data/us/search/places/<letter>.json        places and landmarks by first letter: [name, state, lon, lat, people, kind]
//   data/us/search/city/<ST>/<file>.json       one city's streets: [name, lon, lat]
//   data/us/search/city/<ST>/<file>.x.json     one city's intersections: [street number, street number, lon, lat]
import { Worker, isMainThread, workerData, parentPort } from 'node:worker_threads';
import { createReadStream, createWriteStream, existsSync, mkdirSync, openSync, readSync, closeSync, readFileSync,
  writeFileSync, rmSync, statSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { gunzipSync } from 'node:zlib';
import { availableParallelism } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PMTiles, tileIdToZxy } from 'pmtiles';
import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import { FileSource } from './check-basemap.mjs';
import { norm, slug, metres } from '../src/search/text.js';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const US = join(ROOT, 'data', 'us');
const OUT = join(US, 'search');
const TMP = join(OUT, 'tmp');
const Z = 15;
const Z_FIRST_ID = (4 ** Z - 1) / 3; // tile ids are counted zoom by zoom
const EXTENT = 4096;
const TOUCH = 3; // tile units (under a metre): two streets this close at a crossing point count as meeting
const STATES_URL = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_admin_1_states_provinces.geojson';

// ---------------------------------------------------------------------------------------------- one tile

/** Where two segments meet (within TOUCH), or null. */
export function meet(ax, ay, bx, by, cx, cy, dx, dy) {
  const rx = bx - ax; const ry = by - ay; const sx = dx - cx; const sy = dy - cy;
  const den = rx * sy - ry * sx;
  if (den === 0) return null;
  const t = ((cx - ax) * sy - (cy - ay) * sx) / den; const u = ((cx - ax) * ry - (cy - ay) * rx) / den;
  const et = TOUCH / Math.hypot(rx, ry); const eu = TOUCH / Math.hypot(sx, sy);
  return t >= -et && t <= 1 + et && u >= -eu && u <= 1 + eu ? [ax + t * rx, ay + t * ry] : null;
}

/**
 * Streets and intersections in one tile's roads. `roads` is [{name, grade, lines: [[x, y], ...][]}], tile units.
 * @returns {{streets: [string, number, number, number][], crossings: [string, string, number, number][]}}
 */
export function readRoads(roads) {
  const inside = (x, y) => x >= 0 && x < EXTENT && y >= 0 && y < EXTENT;
  const byName = new Map(); // name -> { len, best: [x, y], bestLen }
  const segs = [];
  const cells = new Map();
  for (const r of roads) {
    for (const line of r.lines) {
      let len = 0;
      for (let i = 1; i < line.length; i++) {
        const [ax, ay] = line[i - 1]; const [bx, by] = line[i];
        if (!inside(ax, ay) && !inside(bx, by)) continue;
        len += Math.hypot(bx - ax, by - ay);
        const id = segs.push([ax, ay, bx, by, r.name, r.grade]) - 1;
        const c0 = Math.max(0, Math.min(ax, bx) - TOUCH) >> 8; const c1 = Math.min(EXTENT - 1, Math.max(ax, bx) + TOUCH) >> 8;
        const d0 = Math.max(0, Math.min(ay, by) - TOUCH) >> 8; const d1 = Math.min(EXTENT - 1, Math.max(ay, by) + TOUCH) >> 8;
        for (let c = c0; c <= c1; c++) for (let d = d0; d <= d1; d++) {
          const k = c * 16 + d;
          if (!cells.has(k)) cells.set(k, []);
          cells.get(k).push(id);
        }
      }
      if (!len) continue;
      const at = line.filter(([x, y]) => inside(x, y));
      const s = byName.get(r.name) ?? { len: 0, bestLen: 0, best: null };
      s.len += len;
      if (at.length && len > s.bestLen) { s.bestLen = len; s.best = at[at.length >> 1]; }
      byName.set(r.name, s);
    }
  }
  const streets = [...byName].filter(([, s]) => s.best).map(([name, s]) => [name, s.best[0], s.best[1], Math.round(s.len)]);
  const found = new Map();
  const tried = new Set();
  for (const ids of cells.values()) {
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
      const a = segs[ids[i]]; const b = segs[ids[j]];
      if (a[4] === b[4] || a[5] || b[5]) continue; // same street, or one of them is a bridge or tunnel
      const pair = ids[i] * 100000 + ids[j];
      if (tried.has(pair)) continue;
      tried.add(pair);
      const p = meet(a[0], a[1], a[2], a[3], b[0], b[1], b[2], b[3]);
      if (!p || !inside(p[0], p[1])) continue;
      const [n1, n2] = a[4] < b[4] ? [a[4], b[4]] : [b[4], a[4]];
      const k = `${n1}\t${n2}\t${p[0] >> 7}\t${p[1] >> 7}`; // one per pair per ~35 m square
      if (!found.has(k)) found.set(k, [n1, n2, p[0], p[1]]);
    }
  }
  return { streets, crossings: [...found.values()] };
}

const DRIVABLE = new Set(['highway', 'major_road', 'minor_road']);
const PLACE_KINDS = new Set(['city', 'town', 'village', 'hamlet', 'suburb', 'neighbourhood', 'quarter', 'locality']);

async function scanPieces(files, out) {
  const w = createWriteStream(out);
  const clean = (s) => String(s).replace(/[\t\r\n]+/g, ' ').trim();
  let tiles = 0;
  for (const file of files) {
    const p = new PMTiles(new FileSource(file));
    const h = await p.getHeader();
    const fd = openSync(file, 'r');
    const seen = new Set();
    const walk = async (offset, length) => {
      for (const e of await p.cache.getDirectory(p.source, offset, length, h)) {
        if (e.runLength === 0) { await walk(h.leafDirectoryOffset + e.offset, e.length); continue; }
        if (e.tileId < Z_FIRST_ID || seen.has(e.offset)) continue;
        seen.add(e.offset);
        const [, x, y] = tileIdToZxy(e.tileId);
        const buf = Buffer.alloc(e.length);
        readSync(fd, buf, 0, e.length, h.tileDataOffset + e.offset);
        const vt = new VectorTile(new PbfReader(gunzipSync(buf)));
        tiles++;
        const n = 2 ** Z;
        const lon = (px) => (((x + px / EXTENT) / n) * 360 - 180).toFixed(5);
        const lat = (py) => ((Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + py / EXTENT)) / n))) * 180) / Math.PI).toFixed(5);
        let lines = '';
        for (const [layer, tag] of [['places', 'P'], ['pois', 'I']]) {
          const l = vt.layers[layer];
          for (let i = 0; i < (l?.length ?? 0); i++) {
            const f = l.feature(i); const a = f.properties;
            if (!a.name || f.type !== 1) continue;
            if (tag === 'P' ? !PLACE_KINDS.has(a.kind_detail) : !(a.min_zoom <= 11)) continue;
            const [pt] = f.loadGeometry()[0];
            if (pt.x < 0 || pt.x >= EXTENT || pt.y < 0 || pt.y >= EXTENT) continue;
            lines += `${tag}\t${clean(a['name:en'] ?? a.name)}\t${tag === 'P' ? a.kind_detail : a.kind}\t${a.population ?? 0}\t${lon(pt.x)}\t${lat(pt.y)}\n`;
          }
        }
        const l = vt.layers.roads;
        const roads = [];
        for (let i = 0; i < (l?.length ?? 0); i++) {
          const f = l.feature(i); const a = f.properties;
          if (!a.name || f.type !== 2 || !DRIVABLE.has(a.kind)) continue;
          roads.push({ name: clean(a.name), grade: a.is_bridge || a.is_tunnel ? 1 : 0,
            lines: f.loadGeometry().map((line) => line.map((q) => [q.x, q.y])) });
        }
        if (roads.length) {
          const r = readRoads(roads);
          for (const [name, px, py, len] of r.streets) lines += `S\t${name}\t${lon(px)}\t${lat(py)}\t${len}\n`;
          for (const [a, b, px, py] of r.crossings) lines += `X\t${a}\t${b}\t${lon(px)}\t${lat(py)}\n`;
        }
        if (lines && !w.write(lines)) await new Promise((res) => w.once('drain', res));
      }
    };
    await walk(h.rootDirectoryOffset, h.rootDirectoryLength);
    closeSync(fd);
    await p.source.close();
    parentPort?.postMessage({ file, tiles });
  }
  await new Promise((res) => w.end(res));
  return tiles;
}

// ---------------------------------------------------------------------------------------------- putting it together

function inRing(ring, lon, lat) {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    if ((ring[i][1] > lat) !== (ring[j][1] > lat)
      && lon < ((ring[j][0] - ring[i][0]) * (lat - ring[i][1])) / (ring[j][1] - ring[i][1]) + ring[i][0]) hit = !hit;
  }
  return hit;
}

/** A function that names the state (two letters) at a point, or null outside the US. */
async function stateFinder() {
  const file = join(OUT, 'src', 'states.geojson');
  if (!existsSync(file)) {
    mkdirSync(dirname(file), { recursive: true });
    const all = await (await fetch(STATES_URL)).json();
    const us = all.features.filter((f) => f.properties.iso_a2 === 'US')
      .map((f) => ({ type: 'Feature', properties: { postal: f.properties.postal, name: f.properties.name }, geometry: f.geometry }));
    writeFileSync(file, JSON.stringify({ type: 'FeatureCollection', features: us }));
  }
  const shapes = [];
  for (const f of JSON.parse(readFileSync(file, 'utf8')).features) {
    for (const poly of f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates) {
      const lons = poly[0].map((q) => q[0]); const lats = poly[0].map((q) => q[1]);
      shapes.push({ st: f.properties.postal, ring: poly[0], w: Math.min(...lons), e: Math.max(...lons), s: Math.min(...lats), n: Math.max(...lats) });
    }
  }
  const at = (lon, lat) => shapes.find((s) => lon >= s.w && lon <= s.e && lat >= s.s && lat <= s.n && inRing(s.ring, lon, lat))?.st;
  return (lon, lat) => {
    if (lat < 18.7 && lon > -67.5 && lon < -65.2) return 'PR';
    if (lat < 18.7 && lon >= -65.2 && lon < -64.4) return 'VI';
    for (const d of [0, 0.03, 0.1, 0.3]) { // a point just off the coast still belongs to the state beside it
      for (const [dx, dy] of d ? [[d, 0], [-d, 0], [0, d], [0, -d], [d, d], [-d, d], [d, -d], [-d, -d]] : [[0, 0]]) {
        const st = at(lon + dx, lat + dy);
        if (st) return st;
      }
    }
    return null;
  };
}

async function eachLine(file, fn) {
  for await (const line of createInterface({ input: createReadStream(file), crlfDelay: Infinity })) fn(line.split('\t'));
}

async function combine(parts, build) {
  const stateAt = await stateFinder();
  // Places first: the cities are needed to file the streets.
  const places = new Map();
  for (const part of parts) {
    await eachLine(part, ([tag, name, kind, pop, lon, lat]) => {
      if (tag !== 'P' && tag !== 'I') return;
      const k = `${tag}${norm(name)}|${(+lon).toFixed(2)}|${(+lat).toFixed(2)}`;
      if (!places.has(k)) places.set(k, { tag, name, kind, pop: +pop, lon: +lon, lat: +lat });
    });
  }
  const all = [];
  for (const p of places.values()) { p.st = stateAt(p.lon, p.lat); if (p.st) all.push(p); }
  const cities = all.filter((p) => p.tag === 'P' && ['city', 'town', 'village'].includes(p.kind));
  // How far a city "reaches": a street between a big city and a small town goes to the big city unless it is close to the town.
  for (const c of cities) c.reach = Math.min(40, Math.max(c.kind === 'village' ? 2 : 3, Math.sqrt(c.pop) / 40));
  const taken = new Map();
  for (const c of cities.sort((a, b) => b.pop - a.pop)) {
    let f = slug(c.name);
    for (let i = 2; taken.has(`${c.st}/${f}`); i++) f = `${slug(c.name)}-${i}`;
    taken.set(`${c.st}/${f}`, c);
    c.file = f;
  }
  const grid = new Map();
  const cell = (lon, lat) => `${Math.floor(lon * 4)},${Math.floor(lat * 4)}`;
  cities.forEach((c, i) => { c.id = i; const k = cell(c.lon, c.lat); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(c); });
  const cityFor = (lon, lat) => {
    // Inside a city's reach (and a little past it) the city wins by size; out in the country the nearest one wins.
    let best = null; let bestScore = 1.5; let nearest = null; let nearestKm = Infinity;
    for (let ring = 1; ring <= 4 && (!nearest || ring <= 2); ring++) {
      for (let dx = -ring; dx <= ring; dx++) for (let dy = -ring; dy <= ring; dy++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring && ring > 1) continue;
        for (const c of grid.get(`${Math.floor(lon * 4) + dx},${Math.floor(lat * 4) + dy}`) ?? []) {
          const km = metres([lon, lat], [c.lon, c.lat]) / 1000;
          if (km / c.reach < bestScore) { bestScore = km / c.reach; best = c; }
          if (km < nearestKm) { nearestKm = km; nearest = c; }
        }
      }
    }
    return best ?? nearest;
  };

  // File every street and intersection under its city, one working file per state (so memory stays small).
  const perState = new Map();
  const stateFile = (st) => { if (!perState.has(st)) perState.set(st, createWriteStream(join(TMP, `state-${st}.tsv`))); return perState.get(st); };
  let streetsSeen = 0; let crossingsSeen = 0;
  for (const part of parts) {
    let chunk = new Map();
    await eachLine(part, (f) => {
      if (f[0] !== 'S' && f[0] !== 'X') return;
      const lon = +f.at(f[0] === 'S' ? 2 : 3); const lat = +f.at(f[0] === 'S' ? 3 : 4);
      const c = cityFor(lon, lat);
      if (!c) return;
      f[0] === 'S' ? streetsSeen++ : crossingsSeen++;
      chunk.set(c.st, (chunk.get(c.st) ?? '') + `${c.id}\t${f.join('\t')}\n`);
      if (chunk.get(c.st).length > 1 << 16) { stateFile(c.st).write(chunk.get(c.st)); chunk.delete(c.st); }
    });
    for (const [st, text] of chunk) stateFile(st).write(text);
    chunk = null;
    await Promise.all([...perState.values()].map((s) => new Promise((res) => (s.writableNeedDrain ? s.once('drain', res) : res()))));
  }
  await Promise.all([...perState.values()].map((s) => new Promise((res) => s.end(res))));

  let streetCount = 0; let crossingCount = 0; let bytes = 0;
  const put = (file, value) => { const text = JSON.stringify(value); mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, text); bytes += text.length; };
  for (const st of [...perState.keys()].sort()) {
    const byCity = new Map(); // id -> { streets: Map(name -> {w, x, y, pts}), xs: Map("a\tb" -> [[lon, lat, n]]) }
    await eachLine(join(TMP, `state-${st}.tsv`), (f) => {
      const id = +f[0];
      if (!byCity.has(id)) byCity.set(id, { streets: new Map(), xs: new Map() });
      const c = byCity.get(id);
      if (f[1] === 'S') {
        const [, , name, lon, lat, len] = f;
        const s = c.streets.get(name) ?? { w: 0, x: 0, y: 0, pts: [] };
        s.w += +len; s.x += +lon * +len; s.y += +lat * +len; s.pts.push([+lon, +lat]);
        c.streets.set(name, s);
      } else {
        const [, , a, b, lon, lat] = f;
        const k = `${a}\t${b}`;
        const list = c.xs.get(k) ?? [];
        // A divided road crosses in two or four spots a few metres apart: keep their middle as one intersection.
        const near = list.find((q) => Math.abs(q[0] / q[2] - lon) < 0.0012 && Math.abs(q[1] / q[2] - lat) < 0.0012);
        if (near) { near[0] += +lon; near[1] += +lat; near[2]++; } else list.push([+lon, +lat, 1]);
        c.xs.set(k, list);
      }
    });
    for (const [id, c] of byCity) {
      const city = cities[id];
      const names = [...c.streets.keys()].sort();
      const number = new Map(names.map((n, i) => [n, i]));
      const streets = names.map((n) => {
        const s = c.streets.get(n); const mid = [s.x / s.w, s.y / s.w];
        const p = s.pts.reduce((a, b) => (metres(b, mid) < metres(a, mid) ? b : a));
        return [n, p[0], p[1]];
      });
      const xs = [];
      for (const [k, list] of c.xs) {
        const [a, b] = k.split('\t');
        if (!number.has(a) || !number.has(b)) continue;
        for (const q of list) xs.push([number.get(a), number.get(b), +(q[0] / q[2]).toFixed(5), +(q[1] / q[2]).toFixed(5)]);
      }
      city.streets = streets.length;
      streetCount += streets.length; crossingCount += xs.length;
      put(join(OUT, 'city', st, `${city.file}.json`), { name: city.name, state: st, lon: city.lon, lat: city.lat, streets });
      put(join(OUT, 'city', st, `${city.file}.x.json`), { x: xs });
    }
  }
  put(join(OUT, 'cities.json'), cities.filter((c) => c.streets).map((c) => [c.name, c.st, c.lon, c.lat, c.pop, c.file]));
  const letters = new Map();
  for (const p of all.sort((a, b) => b.pop - a.pop)) {
    const first = norm(p.name)[0];
    const k = /[a-z]/.test(first ?? '') ? first : '_';
    if (!letters.has(k)) letters.set(k, []);
    letters.get(k).push([p.name, p.st, p.lon, p.lat, p.pop, p.kind]);
  }
  for (const [k, list] of letters) put(join(OUT, 'places', `${k}.json`), list);
  const summary = { build, created: new Date().toISOString().slice(0, 10), places: all.length, cities: cities.filter((c) => c.streets).length,
    streets: streetCount, intersections: crossingCount, streetPiecesRead: streetsSeen, crossingsRead: crossingsSeen, bytes };
  writeFileSync(join(OUT, 'index.json'), JSON.stringify(summary, null, 1) + '\n');
  return summary;
}

async function main() {
  const list = JSON.parse(readFileSync(join(US, 'pieces.json'), 'utf8'));
  mkdirSync(TMP, { recursive: true });
  const count = Math.max(1, Math.min(16, availableParallelism() - 2));
  const shares = Array.from({ length: count }, () => ({ files: [], bytes: 0 }));
  for (const p of [...list.pieces].sort((a, b) => b.bytes - a.bytes)) {
    const s = shares.reduce((a, b) => (b.bytes < a.bytes ? b : a));
    s.files.push(join(US, p.file)); s.bytes += p.bytes;
  }
  const parts = shares.map((_, i) => join(TMP, `part-${i}.tsv`));
  if (!process.argv.includes('--combine-only')) {
    const started = Date.now();
    let tiles = 0; let done = 0;
    await Promise.all(shares.map((s, i) => new Promise((res, rej) => {
      const w = new Worker(fileURLToPath(import.meta.url), { workerData: { files: s.files, out: parts[i] } });
      w.on('message', (m) => { if (m.file) { done++; if (done % 10 === 0) console.log(`  ${done}/${list.pieces.length} pieces read`); } else tiles += m.total; });
      w.on('error', rej);
      w.on('exit', (code) => (code ? rej(new Error(`worker ${i} stopped with code ${code}`)) : res()));
    })));
    console.log(`read ${tiles.toLocaleString('en-US')} zoom-${Z} tiles in ${((Date.now() - started) / 60000).toFixed(1)} minutes`);
  }
  for (const dir of ['city', 'places']) rmSync(join(OUT, dir), { recursive: true, force: true });
  const s = await combine(parts, list.build);
  console.log(`${s.places.toLocaleString('en-US')} places, ${s.cities.toLocaleString('en-US')} cities with streets, `
    + `${s.streets.toLocaleString('en-US')} streets, ${s.intersections.toLocaleString('en-US')} intersections, `
    + `${(s.bytes / 1e9).toFixed(2)} GB → ${OUT}`);
  if (!process.argv.includes('--keep-tmp')) rmSync(TMP, { recursive: true, force: true });
}

if (!isMainThread) {
  const total = await scanPieces(workerData.files, workerData.out);
  parentPort.postMessage({ total });
} else if (process.argv[1]?.endsWith('build-search.mjs')) {
  await main();
}
