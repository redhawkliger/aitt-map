// A yardstick for the size of a US buildings tile file: Overture's own buildings tiles (for inspection only, not for
// production use), counted over our US outline. Reads only the file's index, not the tiles. Nothing is downloaded to keep.
// Run: node scripts/3d/yardstick.mjs [release]
import { PMTiles, FetchSource, tileIdToZxy } from 'pmtiles';
import { readFileSync } from 'node:fs';

const release = process.argv[2] ?? '2026-11-18.0';
const url = `https://overturemaps-extras-us-west-2.s3.us-west-2.amazonaws.com/tiles/${release}/buildings.pmtiles`;
const outline = JSON.parse(readFileSync(new URL('../us-outline.geojson', import.meta.url), 'utf8')).coordinates.map((p) => p[0]);
const inside = (x, y) => outline.some((ring) => { let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [xi, yi] = ring[i]; const [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit; }
  return hit; });
const centre = (z, x, y) => { const n = 2 ** z; const lon = ((x + 0.5) / n) * 360 - 180; const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + 0.5)) / n))) * 180) / Math.PI; return [lon, lat]; };

const src = new FetchSource(url);
const p = new PMTiles(src);
const h = await p.getHeader();
console.log(JSON.stringify({ url, minZoom: h.minZoom, maxZoom: h.maxZoom, tileDataGB: +(h.tileDataLength / 1e9).toFixed(1), leafDirMB: +(h.leafDirectoryLength / 1e6).toFixed(1), tiles: h.numAddressedTiles }));
const meta = await p.getMetadata();
console.log('layers', JSON.stringify((meta.vector_layers ?? []).map((l) => [l.id, l.minzoom, l.maxzoom, Object.keys(l.fields ?? {}).length])));
const world = {}; const us = {}; const seen = new Set();
async function walk(offset, length) {
  const dir = await p.cache.getDirectory(src, offset, length, h);
  for (const e of dir) {
    if (e.runLength === 0) { await walk(h.leafDirectoryOffset + e.offset, e.length); continue; }
    const [z, x, y] = tileIdToZxy(e.tileId);
    if (seen.has(e.offset)) continue;
    seen.add(e.offset);
    world[z] = (world[z] ?? 0) + e.length;
    const [lon, lat] = centre(z, x, y);
    if (inside(lon, lat)) us[z] = (us[z] ?? 0) + e.length;
  }
}
await walk(h.rootDirectoryOffset, h.rootDirectoryLength);
for (const z of Object.keys(world)) console.log('zoom', z, 'world GB', (world[z] / 1e9).toFixed(2), 'US GB', ((us[z] ?? 0) / 1e9).toFixed(2));
console.log('US total GB', (Object.values(us).reduce((a, b) => a + b, 0) / 1e9).toFixed(2));
