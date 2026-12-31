// Work out traffic controls for the map from OpenStreetMap (the rules are in scripts/controls.mjs):
//   node --max-old-space-size=6144 scripts/build-controls.mjs [path/to/california-latest.osm.pbf]
// Writes data/controls/controls.geojson (what the map draws: one signal per intersection, stop and yield signs on the
// legs that have them, one crossbuck per rail crossing), report.json (counts) and unknown.csv (places where the data does not say which leg stops; not
// drawn). scripts/get-traffic.mjs runs this and then cuts the tiles. About two minutes for California.
import { mkdirSync, writeFileSync, statSync } from 'node:fs';
import { readOsm } from './osm-pbf.mjs';
import { controls, railCrossings } from './controls.mjs';

const osm = process.argv[2] ?? 'data/california-latest.osm.pbf';
const OUT = 'data/controls';
const ROADS = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street',
  'motorway_link', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link']);
const MINOR = new Set(['driveway', 'parking_aisle', 'alley', 'drive-through', 'emergency_access']);
const KINDS = new Set(['traffic_signals', 'stop', 'give_way']);
const t0 = Date.now();
const say = (text) => console.log(`${((Date.now() - t0) / 1000).toFixed(0).padStart(4)} s  ${text}`);

// 1. The sign and signal points, and every road with the ids of its points.
const points = []; const rail = []; // rail: [lon, lat] of every rail crossing point, on a road of any kind
let refs = new Float64Array(40e6); let n = 0;
const start = [0]; const oneway = []; const minor = []; const names = [];
readOsm(osm, {
  onNodes(ids, lats, lons, tagsOf) {
    for (let i = 0; i < ids.length; i++) {
      const tags = tagsOf(i);
      if (tags && KINDS.has(tags.highway)) points.push({ id: ids[i], kind: tags.highway, tags });
      if (tags?.railway === 'level_crossing') rail.push([lons[i], lats[i]]);
    }
  },
  onWay(id, r, tags) {
    if (!ROADS.has(tags.highway) || tags.area === 'yes' || r.length < 2) return;
    if (n + r.length > refs.length) { const more = new Float64Array(refs.length * 2); more.set(refs); refs = more; }
    for (let i = 0; i < r.length; i++) refs[n + i] = r[i];
    n += r.length; start.push(n);
    const ow = tags.oneway;
    oneway.push(ow === '-1' || ow === 'reverse' ? -1 : ow === 'yes' || ow === 'true' || ow === '1' ? 1
      : ow !== 'no' && (tags.junction === 'roundabout' || tags.junction === 'circular' || tags.highway === 'motorway') ? 1 : 0);
    minor.push(tags.highway === 'service' && MINOR.has(tags.service));
    names.push(tags.name ?? `(${tags.highway})`);
  },
});
say(`${points.length} signal, stop and yield points; ${oneway.length} roads with ${n} points`);

// 2. Which roads pass through each point: the road points sorted by id.
const keys = new BigUint64Array(n);
for (let i = 0; i < n; i++) keys[i] = (BigInt(refs[i]) << 28n) | BigInt(i);
if (n >= 2 ** 28) throw new Error('Too many road points for this sort');
keys.sort();
const sortedId = new Float64Array(n); const sortedAt = new Uint32Array(n);
for (let i = 0; i < n; i++) { sortedId[i] = Number(keys[i] >> 28n); sortedAt[i] = Number(keys[i] & 0xfffffffn); }
const wayOf = new Uint32Array(n);
for (let w = 0; w < oneway.length; w++) wayOf.fill(w, start[w], start[w + 1]);
const first = (id) => { let lo = 0; let hi = n; while (lo < hi) { const mid = (lo + hi) >>> 1; if (sortedId[mid] < id) lo = mid + 1; else hi = mid; } return lo; };
say('roads indexed');

// 3. Where each road point is: a second read of the nodes only.
const NONE = 0x7fffffff;
const lat = new Int32Array(n).fill(NONE); const lon = new Int32Array(n);
readOsm(osm, {
  onNodes(ids, lats, lons) {
    let p = first(ids[0]);
    for (let i = 0; i < ids.length; i++) {
      if (i && ids[i] < ids[i - 1]) p = first(ids[i]);
      while (p < n && sortedId[p] < ids[i]) p++;
      for (; p < n && sortedId[p] === ids[i]; p++) { lat[sortedAt[p]] = Math.round(lats[i] * 1e7); lon[sortedAt[p]] = Math.round(lons[i] * 1e7); }
    }
  },
  onWay: () => false,
});
say('road points placed');

const graph = {
  waysAt(id) { const out = []; for (let p = first(id); p < n && sortedId[p] === id; p++) { const at = sortedAt[p]; const way = wayOf[at]; out.push({ way, pos: at - start[way] }); } return out; },
  way: (w) => ({ refs: refs.subarray(start[w], start[w + 1]), oneway: oneway[w], minor: minor[w], name: names[w] }),
  coord(id) { const p = first(id); if (p >= n || sortedId[p] !== id) return undefined; const at = sortedAt[p]; return lat[at] === NONE ? undefined : [lon[at] / 1e7, lat[at] / 1e7]; },
};
const { features, unknown, counts } = controls(graph, points);
const crossbucks = railCrossings(rail);
features.push(...crossbucks);
counts.railCrossingPoints = rail.length; counts.railCrossings = crossbucks.length;
say('controls worked out');

mkdirSync(OUT, { recursive: true });
writeFileSync(`${OUT}/controls.geojson`, `{"type":"FeatureCollection","features":[\n${features.map((f) => JSON.stringify(f)).join(',\n')}\n]}\n`);
const csv = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : v);
writeFileSync(`${OUT}/unknown.csv`, `kind,latitude,longitude,what the data says,streets,OpenStreetMap point\n${unknown.map((u) =>
  [u.kind === 'give_way' ? 'yield' : u.kind, u.lat.toFixed(6), u.lon.toFixed(6), u.says, u.streets, `https://www.openstreetmap.org/node/${u.id}`].map(csv).join(',')).join('\n')}\n`);
const report = { built: new Date().toISOString(), osm, osmModified: statSync(osm).mtime, ...counts,
  signalPointsPerIntersection: +(counts.signalPoints / Math.max(1, counts.signalIntersections)).toFixed(2) };
writeFileSync(`${OUT}/report.json`, JSON.stringify(report, null, 2));
console.log(report);
