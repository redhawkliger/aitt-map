// Stage 5 of the US map: turn a big layer file into map tiles on the workstation. A plain script: no AI, no upload.
// Small files (under about 20 MB) need none of this: drop them on the map and the browser reads them.
//
//   npm run layer -- <file>                              a shapefile (.shp or .zip), GeoPackage, GeoJSON, file geodatabase, KML...
//   npm run layer -- <file> --name="ZIP code areas"      the name shown in the layer panel
//   npm run layer -- <file> --projection=EPSG:2227       for a file with no projection (.prj) file
//   npm run layer -- <file> --label=NAME --maxzoom=14 --layer=<name inside the file> --out=data/layers
//
// What it writes (data/layers/, large files, not in git):
//   <id>.pmtiles   the layer as vector tiles, zoom 0 to 14 (the map draws closer zooms from the zoom 14 tiles)
//   <id>.json      what the map needs to show it: name, kind of shapes, box, table columns. In the demo: ?layer=/data/layers/<id>.json
//
// Tools (free, open source): GDAL reads the file and moves it to longitude/latitude; Planetiler cuts the tiles.
//   GDAL_HOME  folder of a GDAL install (default: ogr2ogr on PATH, or ../../tools/gdal/env)
//   JAVA       Java 21+ for Planetiler (default: java on PATH)
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync, statSync, rmSync, createWriteStream } from 'node:fs';
import { join, dirname, basename, resolve, delimiter } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import { labelZoom } from '../src/import/layer.js';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const PLANETILER_VERSION = '0.10.2';
/** Cloudflare's free plan caches files up to 512 MB (see scripts/get-us-basemap.mjs). */
const CACHE_LIMIT = 500_000_000;

/** "TIGER Roads (2024).shp" -> "tiger-roads-2024": the file name and layer id. */
export const layerId = (name) => String(name).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'layer';

/** GDAL's geometry type name -> what the map draws. */
export function kindOf(type) {
  const t = String(type ?? '').toLowerCase().replace(/s+/g, '');
  if (t.includes('point')) return 'points';
  if (t.includes('line') || t.includes('curve')) return 'lines';
  if (t.includes('polygon') || t.includes('surface')) return 'polygons';
  return 'mixed';
}

const lonLat = (b) => b && b[0] >= -180.01 && b[2] <= 180.01 && b[1] >= -90.01 && b[3] <= 90.01;

/**
 * What to do about a layer's projection: use what the file says, use what the user gave, take it as
 * longitude/latitude when the numbers fit, or stop and ask.
 * @returns {{s_srs?: string, label: string}}
 */
export function projectionPlan({ hasCrs, extent, projection }) {
  if (projection) return { s_srs: /^\d+$/.test(projection) ? `EPSG:${projection}` : projection, label: String(projection) };
  if (hasCrs) return { label: 'from the file' };
  if (lonLat(extent)) return { s_srs: 'EPSG:4326', label: 'longitude and latitude (the file names no projection)' };
  throw new Error('This file has no projection (.prj) file, and its coordinates are not longitude and latitude.\n' +
    'Run it again and say which projection it is in, for example:  --projection=EPSG:2227  (California zone 3, feet).\n' +
    'The State Plane and UTM codes are listed in src/import/us-projections.js.');
}

/**
 * The Planetiler schema for one layer: every shape from zoom 0; the table columns from `tableZoom` on. Zoomed far
 * out a dense layer is a pattern, not a table: leaving the columns out there keeps those tiles small and quick.
 */
export function layerYaml({ id, gpkg, kind, fields, tableZoom = 0 }) {
  const geoms = { points: ['point'], lines: ['line'], polygons: ['polygon'], mixed: ['polygon', 'line', 'point'] }[kind];
  const attrs = fields.map((f) => `          - key: ${JSON.stringify(f)}\n            tag_value: ${JSON.stringify(f)}${tableZoom > 0 ? `\n            min_zoom: ${tableZoom}` : ''}`).join('\n');
  const feature = (g) => `      - source: src\n        geometry: ${g}\n        min_zoom: 0\n${attrs ? `        attributes:\n${attrs}\n` : ''}`;
  return `schema_name: ${JSON.stringify(id)}\nis_overlay: true\nsources:\n  src:\n    type: geopackage\n    local_path: ${JSON.stringify(gpkg.replace(/\\/g, '/'))}\n` +
    `layers:\n  - id: ${JSON.stringify(id)}\n    features:\n${geoms.map(feature).join('')}`;
}

function gdal() {
  const home = [process.env.GDAL_HOME, join(ROOT, '..', '..', 'tools', 'gdal', 'env')].filter(Boolean).find((d) => existsSync(d));
  const exe = process.platform === 'win32' ? '.exe' : '';
  for (const bin of home ? [join(home, 'Library', 'bin'), join(home, 'bin')] : []) {
    if (!existsSync(join(bin, 'ogr2ogr' + exe))) continue;
    const share = existsSync(join(home, 'Library', 'share')) ? join(home, 'Library', 'share') : join(home, 'share');
    return { ogr2ogr: join(bin, 'ogr2ogr' + exe), ogrinfo: join(bin, 'ogrinfo' + exe),
      env: { ...process.env, PATH: bin + delimiter + process.env.PATH, GDAL_DATA: join(share, 'gdal'), PROJ_DATA: join(share, 'proj') } };
  }
  return { ogr2ogr: 'ogr2ogr', ogrinfo: 'ogrinfo', env: process.env };
}

async function planetilerJar() {
  const jar = join(ROOT, 'bin', `planetiler-${PLANETILER_VERSION}.jar`);
  if (existsSync(jar)) return jar;
  mkdirSync(dirname(jar), { recursive: true });
  const url = `https://github.com/onthegomap/planetiler/releases/download/v${PLANETILER_VERSION}/planetiler.jar`;
  console.log(`downloading ${url}`);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  await pipeline(Readable.fromWeb(res.body), createWriteStream(jar));
  return jar;
}

/**
 * Convert one layer file. Returns the contents of the .json file it wrote.
 * @param {string} file
 * @param {{name?: string, projection?: string, label?: string, layer?: string, maxzoom?: number, out?: string, quiet?: boolean}} [o]
 */
export async function convertLayer(file, o = {}) {
  const say = (...a) => { if (!o.quiet) console.log(...a); };
  const src = resolve(file);
  if (!existsSync(src)) throw new Error(`There is no file ${src}`);
  const out = resolve(o.out ?? join(ROOT, 'data', 'layers'));
  mkdirSync(out, { recursive: true });
  const g = gdal();
  const run = (exe, args) => execFileSync(exe, args, { env: g.env, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
  // A zipped shapefile is read in place through GDAL's /vsizip/.
  const input = /\.zip$/i.test(src) ? '/vsizip/' + src.replace(/\\/g, '/') : src;

  let info;
  try { info = JSON.parse(run(g.ogrinfo, ['-json', '-so', '-al', input])); } catch (err) {
    if (err.code === 'ENOENT') throw new Error('GDAL (ogr2ogr) was not found. Install it, or set GDAL_HOME to its folder.');
    throw new Error(`GDAL could not read ${src}: ${String(err.stderr || err.message).trim().split('\n')[0]}`);
  }
  const layers = info.layers.filter((l) => l.geometryFields?.length);
  if (!layers.length) throw new Error(`${src} has no layer with shapes in it`);
  const lyr = o.layer ? layers.find((l) => l.name === o.layer) : layers[0];
  if (!lyr) throw new Error(`${src} has no layer called "${o.layer}". It has: ${layers.map((l) => l.name).join(', ')}`);
  if (layers.length > 1 && !o.layer) say(`${layers.length} layers in the file; converting "${lyr.name}". Others (--layer=): ${layers.slice(1).map((l) => l.name).join(', ')}`);
  const geom = lyr.geometryFields[0];
  const plan = projectionPlan({ hasCrs: !!geom.coordinateSystem, extent: geom.extent, projection: o.projection });
  const name = o.name ?? basename(src).replace(/\.[^.]+$/, '');
  const id = layerId(o.id ?? name);
  const kind = kindOf(geom.type);
  const fields = (lyr.fields ?? []).map((f) => f.name);
  if (o.label && !fields.includes(o.label)) throw new Error(`There is no column "${o.label}". The columns are: ${fields.join(', ')}`);
  const maxzoom = Number(o.maxzoom ?? 14);

  const tmp = join(out, `.tmp-${id}`);
  rmSync(tmp, { recursive: true, force: true });
  mkdirSync(tmp, { recursive: true });
  try {
    const gpkg = join(tmp, 'layer.gpkg');
    say(`reading ${basename(src)} (${lyr.featureCount?.toLocaleString('en-US') ?? '?'} ${kind}, projection ${plan.label})`);
    run(g.ogr2ogr, ['-f', 'GPKG', gpkg, input, lyr.name, '-nln', 'layer', '-t_srs', 'EPSG:4326', ...(plan.s_srs ? ['-s_srs', plan.s_srs] : []),
      '-dim', 'XY', '-lco', 'SPATIAL_INDEX=NO', '-skipfailures']);
    const moved = JSON.parse(run(g.ogrinfo, ['-json', '-so', '-al', gpkg])).layers[0];
    const bounds = moved.geometryFields[0].extent;
    if (!moved.featureCount) throw new Error('No shapes came through the conversion');
    if (!lonLat(bounds)) throw new Error(`The layer does not land on the map with projection ${plan.label}; its box came out as ${bounds}`);

    const labelMinzoom = Math.min(maxzoom, labelZoom(moved.featureCount, bounds));
    const tableZoom = Math.max(0, labelMinzoom - 2);
    const yml = join(tmp, 'layer.yml');
    writeFileSync(yml, layerYaml({ id, gpkg, kind, fields, tableZoom }));
    const tiles = join(out, `${id}.pmtiles`);
    say(`cutting tiles, zoom 0 to ${maxzoom}`);
    const java = process.env.JAVA ?? process.env.JAVA_BIN ?? 'java';
    // Shapes are simplified by under a third of a screen pixel when zoomed out (not visible), and not at all at the deepest zoom: closer views are drawn from those tiles and must match the source.
    const r = spawnSync(java, ['-Xmx8g', '-jar', await planetilerJar(), 'generate-custom', `--schema=${yml}`, `--output=${tiles}`, '--force',
      '--minzoom=0', `--maxzoom=${maxzoom}`, '--simplify-tolerance=0.3', '--simplify-tolerance-at-max-zoom=0', `--tmpdir=${join(tmp, 'planetiler')}`],
      { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
    if (r.error?.code === 'ENOENT') throw new Error('Java was not found. Install Java 21 or newer, or set JAVA to its java program.');
    if (r.status !== 0) throw new Error(`Planetiler failed:\n${String(r.stdout + r.stderr).trim().split('\n').slice(-12).join('\n')}`);

    const bytes = statSync(tiles).size;
    const meta = { format: 1, id, name, tiles: `${id}.pmtiles`, sourceLayer: id, kind, count: moved.featureCount, bounds, fields,
      label: o.label ?? null, labelMinzoom, tableMinzoom: tableZoom, minzoom: 0, maxzoom, bytes,
      source: { file: basename(src), bytes: statSync(src).size, projection: plan.label },
      tools: `GDAL ${info.driverShortName ?? ''} + Planetiler ${PLANETILER_VERSION}`.replace('  ', ' '), created: new Date().toISOString().slice(0, 10) };
    writeFileSync(join(out, `${id}.json`), JSON.stringify(meta, null, 1) + '\n');
    say(`${name}: ${meta.count.toLocaleString('en-US')} ${kind}, ${(bytes / 1e6).toFixed(1)} MB → ${join(out, `${id}.pmtiles`)}`);
    if (bytes > CACHE_LIMIT) say(`note: over 500 MB, so Cloudflare's free cache will not hold it as one file; it must be cut into pieces before any upload.`);
    return meta;
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

if (process.argv[1]?.endsWith('convert-layer.mjs')) {
  const args = process.argv.slice(2);
  const opt = Object.fromEntries(args.filter((a) => a.startsWith('--')).map((a) => { const i = a.indexOf('='); return i < 0 ? [a.slice(2), true] : [a.slice(2, i), a.slice(i + 1)]; }));
  const file = args.find((a) => !a.startsWith('--'));
  if (!file) { console.error('Which file?  npm run layer -- <file> [--name=] [--projection=EPSG:xxxx] [--label=COLUMN]'); process.exit(2); }
  try { await convertLayer(file, opt); } catch (err) { console.error(String(err.message ?? err)); process.exit(1); }
}
