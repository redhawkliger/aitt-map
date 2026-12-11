// Stage 4 of the US map: ground heights (terrain) for the whole US, cut into PMTiles pieces of 512 MB or less.
// A plain script: no AI, no upload. Everything lands in data/us/terrain/ (large files, not in git).
//
//   npm run terrain:us                        download, then cut
//   npm run terrain:us -- --step=download     only download the US from Mapterhorn (about 23 GB)
//   npm run terrain:us -- --step=cut          only cut an already downloaded file into pieces
//   npm run terrain:us -- --step=california   only write the list of the pieces that cover California (for hosting)
//
// The heights come from Mapterhorn (https://mapterhorn.com): in the US, USGS 3DEP (public domain), with the
// Copernicus DEM as fill. Tiles are 512 px webp pictures in the "terrarium" height coding, zoom 0 to 12
// (about 15 m per pixel in the lower 48: enough for hill shading and 3D ground).
//
// What it writes:
//   data/us/terrain/src/us-terrain-z12.pmtiles   the whole US in one file (kept to compare the pieces against)
//   data/us/terrain/v1/us-z0-6.pmtiles           the zoomed-out heights, zoom 0 to 6
//   data/us/terrain/v1/<z>-<x>-<y>.pmtiles       the pieces: one square of the tile grid each, zoom 7 to 12
//   data/us/terrain/pieces.json                  the list the browser's piece router reads (src/pieces.js)
//   data/us/terrain/california.json              the same kind of list, with only the pieces under the California
//                                                basemap: the part that is hosted (scripts/upload-r2.mjs)
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync, statSync, renameSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureTool, PMTILES_VERSION, BBOX } from './get-basemap.mjs';
import { tileBounds } from '../src/pieces.js';
import { REGION, PIECE_LIMIT, OVERVIEW_MAX, cutSquares } from './get-us-basemap.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const OUT = join(ROOT, 'data', 'us', 'terrain');
export const TERRAIN_URL = 'https://download.mapterhorn.com/planet.pmtiles';
export const TERRAIN_MAX = 12;
export const TERRAIN_CREDIT = '<a href="https://mapterhorn.com/attribution">© Mapterhorn</a> (USGS 3DEP, Copernicus DEM)';
const VERSION = 'v1';

function download(exe, src) {
  if (existsSync(src)) { console.log(`have ${src}`); return; }
  mkdirSync(dirname(src), { recursive: true });
  console.log(`downloading US terrain from Mapterhorn (about 23 GB) → ${src}`);
  execFileSync(exe, ['extract', TERRAIN_URL, src + '.part', `--region=${REGION}`, `--maxzoom=${TERRAIN_MAX}`,
    '--download-threads=8'], { stdio: 'inherit' });
  renameSync(src + '.part', src);
}

async function cut(exe, src) {
  const dir = join(OUT, VERSION);
  mkdirSync(dir, { recursive: true });
  const rel = (name) => `${VERSION}/${name}`;
  const overview = join(dir, `us-z0-${OVERVIEW_MAX}.pmtiles`);
  if (!existsSync(overview)) {
    execFileSync(exe, ['extract', src, overview, `--maxzoom=${OVERVIEW_MAX}`, '--quiet'], { stdio: ['ignore', 'ignore', 'inherit'] });
  }
  const pieces = await cutSquares({ exe, src, dir, rel, minzoom: OVERVIEW_MAX + 1, maxzoom: TERRAIN_MAX });
  const overviewBytes = statSync(overview).size;
  const list = {
    format: 1, kind: 'terrain', encoding: 'terrarium', tileSize: 512, minzoom: 0, maxzoom: TERRAIN_MAX,
    bounds: [-180, -85.0511, 180, 85.0511], attribution: TERRAIN_CREDIT,
    limitBytes: PIECE_LIMIT, totalBytes: overviewBytes + pieces.reduce((a, p) => a + p.bytes, 0),
    tool: `pmtiles ${PMTILES_VERSION}`, created: new Date().toISOString().slice(0, 10),
    overview: { file: rel(`us-z0-${OVERVIEW_MAX}.pmtiles`), maxzoom: OVERVIEW_MAX, bytes: overviewBytes },
    pieces,
  };
  writeFileSync(join(OUT, 'pieces.json'), JSON.stringify(list, null, 1) + '\n');
  console.log(`terrain: ${pieces.length + 1} files, ${(list.totalBytes / 1e9).toFixed(2)} GB → ${join(OUT, 'pieces.json')}`);
}

/**
 * A pieces list for one part of the map: the same files, but only the pieces whose square touches `bbox`
 * ([west, south, east, north]). The zoomed-out file stays; outside the kept pieces the ground is flat, as it is
 * outside the whole set. Nothing is cut again, so a wider area later reuses the files already hosted.
 */
export function regionList(list, bbox, name) {
  const [w, s, e, n] = bbox;
  const pieces = list.pieces.filter((p) => {
    const [pw, ps, pe, pn] = tileBounds(p.z, p.x, p.y);
    return pw < e && pe > w && ps < n && pn > s;
  });
  return { ...list, region: { name, bbox }, totalBytes: list.overview.bytes + pieces.reduce((a, p) => a + p.bytes, 0), pieces };
}

function california() {
  const list = regionList(JSON.parse(readFileSync(join(OUT, 'pieces.json'), 'utf8')), BBOX, 'California');
  writeFileSync(join(OUT, 'california.json'), JSON.stringify(list, null, 1) + '\n');
  console.log(`California terrain: ${list.pieces.length + 1} files, ${(list.totalBytes / 1e9).toFixed(2)} GB → ${join(OUT, 'california.json')}`);
}

async function main() {
  const step = process.argv.find((a) => a.startsWith('--step='))?.split('=')[1] ?? 'all';
  if (step === 'california') return california(); // needs no tool: it only reads the list
  const exe = ensureTool();
  const src = join(OUT, 'src', `us-terrain-z${TERRAIN_MAX}.pmtiles`);
  if (step === 'all' || step === 'download') download(exe, src);
  if (step === 'all' || step === 'cut') { await cut(exe, src); california(); }
}

if (process.argv[1]?.endsWith('get-us-terrain.mjs')) await main();
