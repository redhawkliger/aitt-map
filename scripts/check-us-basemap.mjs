// Stage 1 checks on the built US pieces (data/us/, made by scripts/get-us-basemap.mjs). No browser needed.
//   npm run check:us [-- --samples=20000]
// 1. every file is 512 MB or less (we cut to 500 million bytes, under the limit however the MB is counted);
// 2. the total size is measured and printed;
// 3. no gaps and no doubles in the data: thousands of tiles, picked at random across the country and on both sides
//    of every piece edge, are read from the one-file US map and from the piece the router picks. They must be
//    byte-for-byte the same, and a tile the one-file map lacks must be lacking in the piece too.
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PMTiles } from 'pmtiles';
import { FileSource } from './check-basemap.mjs';
import { indexPieces, pieceFor, tileAt } from '../src/pieces.js';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const OUT = join(ROOT, 'data', 'us');
export const CACHE_LIMIT = 512 * 1000 * 1000; // the stricter reading of "512 MB"

/** A repeatable random number source, so a failing run can be run again and fail the same way. */
function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

function inside(ring, lon, lat) {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    if ((ring[i][1] > lat) !== (ring[j][1] > lat)
      && lon < ((ring[j][0] - ring[i][0]) * (lat - ring[i][1])) / (ring[j][1] - ring[i][1]) + ring[i][0]) hit = !hit;
  }
  return hit;
}

/** `dir` and `srcFile` point the same checks at another set of pieces (the terrain: --terrain). */
export async function checkUs({ samples = 20000, seed = 1, dir = OUT, srcFile } = {}) {
  const list = JSON.parse(readFileSync(join(dir, 'pieces.json'), 'utf8'));
  const index = indexPieces(list);
  const files = [list.overview, ...list.pieces];
  const problems = [];

  // 1 and 2: sizes, from the disk (not from what the list says).
  let total = 0;
  let largest = { bytes: 0 };
  for (const f of files) {
    const path = join(dir, f.file);
    if (!existsSync(path)) { problems.push(`${f.file} is missing`); continue; }
    const bytes = statSync(path).size;
    total += bytes;
    if (bytes > largest.bytes) largest = { file: f.file, bytes };
    if (bytes !== f.bytes) problems.push(`${f.file}: ${bytes} bytes on disk, the list says ${f.bytes}`);
    if (bytes > CACHE_LIMIT) problems.push(`${f.file}: ${bytes} bytes is over 512 MB`);
  }
  const sizeOk = problems.length === 0;

  // 3: the pieces against the one-file US map.
  const open = new Map();
  const archive = (path) => { if (!open.has(path)) open.set(path, new PMTiles(new FileSource(path))); return open.get(path); };
  const srcPath = join(dir, srcFile ?? `src/us-${list.build}.pmtiles`);
  const haveSrc = existsSync(srcPath);
  const counts = { compared: 0, same: 0, bothEmpty: 0, edge: 0 };
  if (haveSrc) {
    const src = archive(srcPath);
    const compare = async (z, x, y, where) => {
      const want = await src.getZxy(z, x, y);
      const file = pieceFor(index, z, x, y);
      if (z <= list.overview.maxzoom) return; // the zoomed-out file is the whole world, cut straight from the build
      const got = file ? await archive(join(dir, file)).getZxy(z, x, y) : undefined;
      counts.compared++;
      const a = want?.data ? Buffer.from(want.data) : null;
      const b = got?.data ? Buffer.from(got.data) : null;
      if (!a && !b) { counts.bothEmpty++; return; }
      if (a && b && a.equals(b)) { counts.same++; return; }
      if (problems.length < 20) problems.push(`tile ${z}/${x}/${y} (${where}): ${a ? 'in' : 'not in'} the US file, ${b ? 'different in' : 'missing from'} ${file ?? 'every piece'}`);
    };
    const rand = rng(seed);
    const region = JSON.parse(readFileSync(join(ROOT, 'scripts', 'us-outline.geojson'), 'utf8'));
    const boxes = region.coordinates.map((poly) => {
      const lons = poly[0].map((p) => p[0]); const lats = poly[0].map((p) => p[1]);
      return { ring: poly[0], w: Math.min(...lons), e: Math.max(...lons), s: Math.min(...lats), n: Math.max(...lats) };
    });
    const areas = boxes.map((b) => (b.e - b.w) * (b.n - b.s));
    const areaSum = areas.reduce((a, b) => a + b, 0);
    for (let i = 0; i < samples; i++) {
      let pick = rand() * areaSum; let b = boxes[0];
      for (let k = 0; k < boxes.length; k++) { if (pick < areas[k]) { b = boxes[k]; break; } pick -= areas[k]; }
      const lon = b.w + rand() * (b.e - b.w); const lat = b.s + rand() * (b.n - b.s);
      if (!inside(b.ring, lon, lat)) { i--; continue; }
      const z = list.overview.maxzoom + 1 + Math.floor(rand() * (list.maxzoom - list.overview.maxzoom));
      await compare(z, ...tileAt(lon, lat, z), 'random place');
    }
    // Both sides of every edge of every piece, at every zoom the pieces hold.
    for (const p of list.pieces) {
      for (let z = Math.max(p.z, list.overview.maxzoom + 1); z <= list.maxzoom; z++) {
        const n = 2 ** (z - p.z); const x0 = p.x * n; const y0 = p.y * n; const world = 2 ** z;
        for (let k = 0; k < 6; k++) {
          const t = Math.floor(rand() * n);
          for (const [x, y] of [[x0 + t, y0], [x0 + t, y0 - 1], [x0 + t, y0 + n - 1], [x0 + t, y0 + n],
            [x0, y0 + t], [x0 - 1, y0 + t], [x0 + n - 1, y0 + t], [x0 + n, y0 + t]]) {
            if (y < 0 || y >= world) continue;
            counts.edge++;
            await compare(z, ((x % world) + world) % world, y, `edge of piece ${p.z}/${p.x}/${p.y}`);
          }
        }
      }
    }
  }
  for (const a of open.values()) await a.source.close();

  return {
    build: list.build, files: files.length, totalBytes: total, totalGB: +(total / 1e9).toFixed(2),
    largest, limitBytes: CACHE_LIMIT, sizeOk,
    dataChecked: haveSrc, ...counts, problems, ok: problems.length === 0,
  };
}

if (process.argv[1]?.endsWith('check-us-basemap.mjs')) {
  const samples = Number(process.argv.find((a) => a.startsWith('--samples='))?.split('=')[1] ?? 20000);
  const terrain = process.argv.includes('--terrain');
  const dir = terrain ? join(OUT, 'terrain') : OUT;
  const r = await checkUs({ samples, dir, srcFile: terrain ? 'src/us-terrain-z12.pmtiles' : undefined });
  writeFileSync(join(dir, 'check.json'), JSON.stringify(r, null, 1) + '\n');
  console.log(`${terrain ? 'terrain' : 'build ' + r.build}: ${r.files} files, ${r.totalBytes.toLocaleString('en-US')} bytes (${r.totalGB} GB)`);
  console.log(`largest: ${r.largest.file} ${(r.largest.bytes / 1e6).toFixed(1)} MB (limit 512 MB) → ${r.sizeOk ? 'PASS' : 'FAIL'}`);
  if (r.dataChecked) {
    console.log(`tiles compared with the one-file US map: ${r.compared} (${r.edge} at piece edges); `
      + `${r.same} identical, ${r.bothEmpty} empty in both, ${r.compared - r.same - r.bothEmpty} wrong`);
  } else console.log('one-file US map not found: tiles were not compared');
  for (const p of r.problems) console.log('  PROBLEM: ' + p);
  console.log(r.ok ? 'PASS' : 'FAIL');
  process.exit(r.ok ? 0 : 1);
}
