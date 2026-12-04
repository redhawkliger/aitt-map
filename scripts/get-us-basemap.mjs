// Stage 1 of the US map: the whole US basemap, zoom 0 to 15, cut into PMTiles pieces of 512 MB or less.
// A plain script: no AI, no upload. Everything lands in data/us/ (large files, not in git).
//
//   npm run basemap:us                         download, then cut
//   npm run basemap:us -- --step=download      only download the US from the Protomaps build
//   npm run basemap:us -- --step=cut           only cut an already downloaded US file into pieces
//   npm run basemap:us -- --build=20261203     pin the Protomaps daily build (default: newest complete one)
//
// What it writes:
//   data/us/src/us-<build>.pmtiles       the whole US in one file (about 18 GB; kept to compare the pieces against)
//   data/us/v<build>/world-z0-6.pmtiles  the zoomed-out map of the whole world, zoom 0 to 6
//   data/us/v<build>/<z>-<x>-<y>.pmtiles the pieces: one square of the tile grid each, zoom 7 to 15
//   data/us/pieces.json                  the list the browser's piece router reads (src/pieces.js)
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync, statSync, rmSync, readFileSync, renameSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureTool, latestBuild, MAX_ZOOM, PMTILES_VERSION } from './get-basemap.mjs';
import { checkBasemap } from './check-basemap.mjs';
import { tileBounds, tileAt } from '../src/pieces.js';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const OUT = join(ROOT, 'data', 'us');
export const REGION = join(ROOT, 'scripts', 'us-outline.geojson'); // 50 states, DC, Puerto Rico, US Virgin Islands
/** Cloudflare's free plan caches files up to 512 MB. 500 million bytes is under that however the MB is counted. */
export const PIECE_LIMIT = 500_000_000;
export const OVERVIEW_MAX = 6; // the zoomed-out file holds zoom 0..6; the pieces hold 7..15
const START_ZOOM = 5; // try squares this big first; split any that come out over the limit
const DEEPEST = 12; // a square this small over the limit means something is wrong

/**
 * The squares at START_ZOOM that touch the outline's boxes. Each box is taken a hair wider, around the back of the
 * world too: the download keeps tiles that only touch the outline's edge (Alaska's edge at 180° touches the last
 * column on the far side), and those need a square as well.
 */
export function startTiles(region, zoom = START_ZOOM, eps = 1e-6) {
  const n = 2 ** zoom;
  const col = (lon) => Math.floor(((lon + 180) / 360) * n); // may be -1 or n: wrapped below
  const out = new Map();
  for (const poly of region.coordinates) {
    const lons = poly[0].map((p) => p[0]);
    const lats = poly[0].map((p) => p[1]);
    const y0 = tileAt(0, Math.max(...lats) + eps, zoom)[1];
    const y1 = tileAt(0, Math.min(...lats) - eps, zoom)[1];
    for (let c = col(Math.min(...lons) - eps); c <= col(Math.max(...lons) + eps); c++) {
      const x = ((c % n) + n) % n;
      for (let y = y0; y <= y1; y++) out.set(`${x}/${y}`, [zoom, x, y]);
    }
  }
  return [...out.values()];
}

/** A tile's box, pulled in a hair so the cut does not also take the row of tiles just outside each edge. */
export function cutBox(z, x, y, eps = 1e-6) {
  const [w, s, e, n] = tileBounds(z, x, y);
  return [w + eps, s + eps, e - eps, n - eps];
}

function run(exe, args) {
  execFileSync(exe, args, { stdio: ['ignore', 'ignore', 'inherit'] });
}

function download(exe, build, src) {
  if (existsSync(src)) { console.log(`have ${src}`); return; }
  mkdirSync(dirname(src), { recursive: true });
  const part = src + '.part';
  console.log(`downloading the US from Protomaps build ${build} (about 18 GB) → ${src}`);
  execFileSync(exe, ['extract', `https://build.protomaps.com/${build}.pmtiles`, part, `--region=${REGION}`,
    `--maxzoom=${MAX_ZOOM}`, '--download-threads=8'], { stdio: 'inherit' });
  renameSync(part, src);
}

/**
 * Cut `src` into squares of the tile grid, each one file of PIECE_LIMIT bytes or less holding minzoom..maxzoom.
 * A square that comes out too big is split in four. Used for the basemap and for the terrain.
 */
export async function cutSquares({ exe, src, dir, rel, minzoom, maxzoom }) {
  const pieces = [];
  const cutOne = async (z, x, y) => {
    const name = `${z}-${x}-${y}.pmtiles`;
    const file = join(dir, name);
    run(exe, ['extract', src, file, `--bbox=${cutBox(z, x, y).join(',')}`, `--minzoom=${minzoom}`, `--maxzoom=${maxzoom}`, '--quiet']);
    const bytes = statSync(file).size;
    const { tiles } = await checkBasemap(file);
    if (!tiles) { rmSync(file); return; } // nothing of the US in this square
    if (bytes > PIECE_LIMIT) {
      rmSync(file);
      if (z >= DEEPEST) throw new Error(`Square ${z}/${x}/${y} is still ${bytes} bytes; cannot split further`);
      console.log(`  ${z}/${x}/${y}: ${(bytes / 1e6).toFixed(0)} MB, splitting in four`);
      for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) await cutOne(z + 1, 2 * x + dx, 2 * y + dy);
      return;
    }
    console.log(`  ${z}/${x}/${y}: ${(bytes / 1e6).toFixed(1)} MB`);
    pieces.push({ z, x, y, file: rel(name), bytes, tiles });
  };
  for (const [z, x, y] of startTiles(JSON.parse(readFileSync(REGION, 'utf8')))) await cutOne(z, x, y);
  return pieces.sort((a, b) => a.z - b.z || a.x - b.x || a.y - b.y);
}

async function cut(exe, build, src) {
  const dir = join(OUT, `v${build}`);
  mkdirSync(dir, { recursive: true });
  const rel = (name) => `v${build}/${name}`;

  // The zoomed-out map covers the whole world, so Canada, Mexico and the oceans are not blank around the US.
  const overview = join(dir, `world-z0-${OVERVIEW_MAX}.pmtiles`);
  if (!existsSync(overview)) {
    run(exe, ['extract', `https://build.protomaps.com/${build}.pmtiles`, overview, `--maxzoom=${OVERVIEW_MAX}`, '--quiet']);
  }

  const pieces = await cutSquares({ exe, src, dir, rel, minzoom: OVERVIEW_MAX + 1, maxzoom: MAX_ZOOM });

  const overviewBytes = statSync(overview).size;
  const list = {
    format: 1, build, minzoom: 0, maxzoom: MAX_ZOOM, bounds: [-180, -85.0511, 180, 85.0511],
    limitBytes: PIECE_LIMIT, totalBytes: overviewBytes + pieces.reduce((a, p) => a + p.bytes, 0),
    tool: `pmtiles ${PMTILES_VERSION}`, created: new Date().toISOString().slice(0, 10),
    overview: { file: rel(`world-z0-${OVERVIEW_MAX}.pmtiles`), maxzoom: OVERVIEW_MAX, bytes: overviewBytes },
    pieces,
  };
  writeFileSync(join(OUT, 'pieces.json'), JSON.stringify(list, null, 1) + '\n');
  console.log(`build ${build}: ${pieces.length + 1} files, ${(list.totalBytes / 1e9).toFixed(2)} GB → ${join(OUT, 'pieces.json')}`);
}

async function main() {
  const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1];
  const step = arg('step') ?? 'all';
  const exe = ensureTool();
  const build = arg('build') ?? await latestBuild();
  const src = join(OUT, 'src', `us-${build}.pmtiles`);
  if (step === 'all' || step === 'download') download(exe, build, src);
  if (step === 'all' || step === 'cut') await cut(exe, build, src);
}

if (process.argv[1]?.endsWith('get-us-basemap.mjs')) await main();
