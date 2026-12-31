#!/usr/bin/env node
// Is each study intersection marked where the two streets really cross? A picture shows that something is off; this says how far.
//   node map-review/ground.mjs <network.json> <streets.json> <main street name> [limit in feet, default 50]
// network.json: { intersections: [{ name, lat, lon }] }   streets.json: OpenStreetMap street lines (GeoJSON) with names
import fs from 'node:fs';
const [netFile, streetFile, main, limitArg] = process.argv.slice(2), limit = Number(limitArg ?? 50);
if (!main) { console.error('Use: node map-review/ground.mjs <network.json> <streets.json> "Crenshaw Boulevard" [feet]'); process.exit(2); }
const { intersections } = JSON.parse(fs.readFileSync(netFile, 'utf8')), streets = JSON.parse(fs.readFileSync(streetFile, 'utf8')).features;
const kx = 111320 * Math.cos((intersections[0].lat * Math.PI) / 180), ky = 110540, metres = (a, b) => Math.hypot((a[0] - b[0]) * kx, (a[1] - b[1]) * ky);
// each street as points about 4 metres apart, so the closest pair of points on two streets is their crossing
const points = (name) => streets.filter((f) => f.properties.name === name && f.geometry.type === 'LineString').flatMap((f) => f.geometry.coordinates.slice(1).flatMap((q, i) => {
  const p = f.geometry.coordinates[i], n = Math.max(1, Math.round(metres(p, q) / 4));
  return Array.from({ length: n + 1 }, (_, k) => [p[0] + ((q[0] - p[0]) * k) / n, p[1] + ((q[1] - p[1]) * k) / n]); }));
const road = points(main); let off = 0;
for (const x of intersections) {
  const near = road.filter((p) => Math.abs(p[1] - x.lat) * ky < 450 && Math.abs(p[0] - x.lon) * kx < 450), side = points(x.name); let best = [Infinity, null];
  for (const p of near) for (const q of side) { const d = metres(p, q); if (d < best[0]) best = [d, p]; }
  if (best[0] > 15) { console.log(`${x.name}: can't check, the saved streets don't show it crossing ${main}`); continue; }
  const ft = Math.round(metres(best[1], [x.lon, x.lat]) * 3.281); if (ft > limit) off++;
  console.log(`${x.name}: marked ${ft} feet from where the streets cross${ft > limit ? '  <-- WRONG PLACE' : ''}`);
}
console.log(off ? `${off} marked more than ${limit} feet off.` : 'All checked intersections are where they should be.');
process.exit(off ? 1 : 0);
