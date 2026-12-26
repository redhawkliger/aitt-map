/**
 * Read a layer file in the browser: a shapefile (one .zip, or its .shp + .dbf + .prj picked together) or GeoJSON.
 * Nothing is uploaded; the file is read where it is and turned into GeoJSON in longitude/latitude.
 * Files over BROWSER_LIMIT are refused with a pointer to the workstation converter (npm run layer).
 */
// The shapefile, projection and unzip code (about 100 KB) is loaded when a file is opened, not with the map: on a phone
// it would hold up the first view for something most visits never use.

/** About 20 MB of shapes and table: past this the browser gets slow, and the converter makes map tiles instead. */
export const BROWSER_LIMIT = 20 * 1024 * 1024;

/** The file has no projection (.prj) and its numbers are not longitude/latitude: ask the user which one it is. */
export class NeedsProjectionError extends Error {
  constructor(layer, box) {
    super(`"${layer}" has no projection file (.prj), and its coordinates are not longitude and latitude. Which projection is it in?`);
    this.name = 'NeedsProjectionError'; this.layer = layer; this.box = box;
  }
}
/** The file is too big to open in the browser. */
export class TooLargeError extends Error {
  constructor(layer, bytes, limit) {
    super(`"${layer}" is ${(bytes / 1048576).toFixed(0)} MB. Files over ${(limit / 1048576).toFixed(0)} MB are converted on the workstation: npm run layer -- <file>`);
    this.name = 'TooLargeError'; this.layer = layer; this.bytes = bytes;
  }
}

let projections; // loaded on first need (175 KB): [[epsg, name, proj4 text], ...]
/** US projections a shapefile is likely to be in: longitude/latitude, every State Plane zone, UTM. */
export async function listProjections() {
  projections ??= (await import('./us-projections.js')).default;
  return projections.map(([code, name]) => ({ code, name }));
}
/** proj4 text for a choice: an EPSG number (or "EPSG:2227") from listProjections, or proj4 / WKT text as given. */
export async function projectionText(choice) {
  const m = /^(?:EPSG:)?(\d+)$/i.exec(String(choice).trim());
  if (!m) return String(choice);
  await listProjections();
  const hit = projections.find((p) => p[0] === Number(m[1]));
  if (!hit) throw new Error(`EPSG:${m[1]} is not in the list of US projections`);
  return hit[2];
}

const ext = (name) => name.slice(name.lastIndexOf('.') + 1).toLowerCase();
const stem = (name) => name.slice(name.lastIndexOf('/') + 1).replace(/\.[^.]+$/, '');
const text = (bytes) => new TextDecoder().decode(bytes);
const lonLat = (b) => b[0] >= -180.01 && b[2] <= 180.01 && b[1] >= -90.01 && b[3] <= 90.01;

/** The box [west, south, east, north] written in a .shp file's header, in the file's own units. */
export function shpBox(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return [36, 44, 52, 60].map((at) => v.getFloat64(at, true));
}

// Both files say how long they should be. One that is shorter lost its end (a broken download or copy): the readers would
// fail with programmers' words, or draw it with shapes or names missing.
const view = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);
const shpWhole = (b) => b.byteLength >= 100 && view(b).getInt32(24) * 2 <= b.byteLength;
const dbfWhole = (b) => {
  if (b.byteLength < 33) return false;
  const v = view(b); const start = v.getUint16(8, true); const row = v.getUint16(10, true);
  return start > 32 && row > 0 && start + row * v.getUint32(4, true) <= b.byteLength;
};
const damaged = (name) => new Error(`"${name}" is damaged or cut short. Copy or download it again.`);

function eachPoint(geom, fn) {
  if (!geom) return;
  if (geom.type === 'GeometryCollection') { for (const g of geom.geometries) eachPoint(g, fn); return; }
  const walk = (c) => { if (typeof c[0] === 'number') fn(c); else for (const k of c) walk(k); };
  walk(geom.coordinates);
}

const KINDS = { Point: 'points', MultiPoint: 'points', LineString: 'lines', MultiLineString: 'lines', Polygon: 'polygons', MultiPolygon: 'polygons' };

/** What a layer holds: its kind, how many shapes, its box and its table columns. */
export function describe(data) {
  const box = [Infinity, Infinity, -Infinity, -Infinity];
  const kinds = new Set(); const fields = new Set();
  for (const f of data.features) {
    if (!f.geometry) continue;
    kinds.add(KINDS[f.geometry.type] ?? 'mixed');
    eachPoint(f.geometry, (c) => { if (c[0] < box[0]) box[0] = c[0]; if (c[1] < box[1]) box[1] = c[1]; if (c[0] > box[2]) box[2] = c[0]; if (c[1] > box[3]) box[3] = c[1]; });
  }
  for (const f of data.features.slice(0, 50)) for (const k of Object.keys(f.properties ?? {})) fields.add(k);
  return { kind: kinds.size === 1 ? [...kinds][0] : 'mixed', count: data.features.length, bounds: box, fields: [...fields] };
}

async function reproject(data, from) {
  const { default: proj4 } = await import('proj4');
  const tr = proj4(from, 'WGS84');
  for (const f of data.features) eachPoint(f.geometry, (c) => { const [x, y] = tr.forward([c[0], c[1]]); c[0] = x; c[1] = y; });
  return data;
}

function finish(name, data, projection) {
  data.features = (data.features ?? []).filter((f) => f && f.geometry);
  const info = describe(data);
  if (!info.count) throw new Error(`"${name}" has no shapes in it`);
  if (!info.bounds.every(Number.isFinite) || !lonLat(info.bounds)) throw new Error(`"${name}" does not land on the map with projection "${projection}". Pick another projection.`);
  return { name, data, projection, ...info };
}

/**
 * @param {ArrayLike<File | {name: string, bytes: Uint8Array}>} files  what the user dropped or picked
 * @param {{projection?: string|number, limit?: number}} [opts]  projection: used for files that have no .prj
 * @returns {Promise<{name: string, data: object, kind: 'points'|'lines'|'polygons'|'mixed', count: number,
 *           bounds: number[], fields: string[], projection: string}[]>}  one entry per layer found
 */
export async function readLayerFiles(files, { projection, limit = BROWSER_LIMIT } = {}) {
  const parts = new Map(); // "roads.shp" -> bytes, folders dropped
  for (const f of Array.from(files)) {
    // (A browser File has a bytes() method of its own, so test for the array, not for the name.)
    const bytes = f.bytes instanceof Uint8Array ? f.bytes : new Uint8Array(await f.arrayBuffer());
    if (ext(f.name) === 'zip') {
      const { unzipSync } = await import('fflate');
      // Only the parts we read are unpacked, and never more than the limit allows (a zip can hide a huge file).
      let inside;
      try { inside = unzipSync(bytes, { filter: (e) => {
        if (e.name.includes('__MACOSX') || !['shp', 'dbf', 'prj', 'cpg', 'geojson', 'json'].includes(ext(e.name))) return false;
        if (e.originalSize > limit) throw new TooLargeError(stem(e.name), e.originalSize, limit);
        return true;
      } }); } catch (err) {
        if (err instanceof TooLargeError) throw err;
        throw new Error(`"${f.name}" cannot be opened as a zip file. It may be damaged: copy or download it again.`);
      }
      for (const [name, b] of Object.entries(inside)) parts.set(name.slice(name.lastIndexOf('/') + 1), b);
    } else parts.set(f.name, bytes);
  }
  const names = [...parts.keys()];
  const part = (base, e) => parts.get(names.find((n) => stem(n) === base && ext(n) === e));
  const layers = [];
  for (const name of names) {
    const base = stem(name);
    if (ext(name) === 'shp') {
      const shpBytes = parts.get(name); const dbf = part(base, 'dbf'); const prj = part(base, 'prj'); const cpg = part(base, 'cpg');
      const size = shpBytes.byteLength + (dbf?.byteLength ?? 0);
      if (size > limit) throw new TooLargeError(base, size, limit);
      if (!shpWhole(shpBytes)) throw damaged(name);
      if (dbf && !dbfWhole(dbf)) throw damaged(`${base}.dbf`);
      const box = shpBox(shpBytes);
      let from; let label;
      if (prj) { from = text(prj); label = 'from its .prj file'; }
      else if (projection != null) { from = await projectionText(projection); label = String(projection); }
      else if (lonLat(box)) { from = undefined; label = 'longitude and latitude (no .prj file)'; }
      else throw new NeedsProjectionError(base, box);
      const [{ parseShp, combine }, { readTable }] = await Promise.all([import('shpjs'), import('./dbf.js')]);
      const data = combine([parseShp(shpBytes, from), dbf ? readTable(dbf, cpg && text(cpg)) : undefined]);
      layers.push(finish(base, data, label));
    } else if (['geojson', 'json'].includes(ext(name))) {
      const bytes = parts.get(name);
      if (bytes.byteLength > limit) throw new TooLargeError(base, bytes.byteLength, limit);
      let data;
      try { data = JSON.parse(text(bytes)); } catch { throw new Error(`"${name}" is not valid GeoJSON`); }
      if (data.type === 'Feature') data = { type: 'FeatureCollection', features: [data] };
      else if (data.type !== 'FeatureCollection') data = { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: data }] };
      if (!Array.isArray(data.features)) throw new Error(`"${name}" is not valid GeoJSON`);
      data.features = data.features.filter((f) => f && f.geometry);
      const box = describe(data).bounds;
      let label = 'longitude and latitude';
      if (!lonLat(box)) {
        if (projection == null) throw new NeedsProjectionError(base, box);
        await reproject(data, await projectionText(projection)); label = String(projection);
      }
      layers.push(finish(base, data, label));
    }
  }
  if (!layers.length) {
    const lone = names.find((n) => ['dbf', 'prj', 'cpg', 'shx'].includes(ext(n)));
    throw new Error(lone ? `Pick the .shp file together with "${lone}" (or drop the whole .zip)` : 'No shapefile (.zip or .shp) or GeoJSON file was found');
  }
  return layers;
}
