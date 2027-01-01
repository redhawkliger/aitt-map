/**
 * The piece router. A big basemap is cut into several PMTiles files ("pieces"), each small enough for Cloudflare to
 * cache (512 MB). A small JSON list (pieces.json, written by scripts/get-us-basemap.mjs) says which piece holds
 * which part of the map; these functions pick the piece for one tile.
 *
 * The list: { minzoom, maxzoom, overview: { file, maxzoom }, pieces: [{ z, x, y, file }] }
 *  - the overview file holds every tile up to overview.maxzoom (the zoomed-out map);
 *  - each piece is one square of the tile grid (z/x/y) and holds every deeper tile inside that square, plus the few
 *    tiles above it down to overview.maxzoom + 1 (so a zoomed-out tile over four pieces is in all four, identical).
 */

/** The lon/lat box of a tile: [west, south, east, north]. */
export function tileBounds(z, x, y) {
  const n = 2 ** z;
  const lon = (c) => (c / n) * 360 - 180;
  const lat = (r) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * r) / n))) * 180) / Math.PI;
  return [lon(x), lat(y + 1), lon(x + 1), lat(y)];
}

/** The tile at `zoom` that holds a lon/lat point: [x, y]. */
export function tileAt(lon, lat, zoom) {
  const n = 2 ** zoom;
  const r = (lat * Math.PI) / 180;
  const clamp = (v) => Math.min(n - 1, Math.max(0, Math.floor(v)));
  return [clamp(((lon + 180) / 360) * n), clamp(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n)];
}

const key = (z, x, y) => `${z}/${x}/${y}`;

/**
 * Read a pieces list once into a fast lookup.
 * @param {{overview: {file: string, maxzoom: number}, pieces: {z:number, x:number, y:number, file:string}[]}} list
 */
export function indexPieces(list) {
  const first = list.overview.maxzoom + 1;
  const own = new Map(); // the square each piece covers
  const above = new Map(); // tiles above a piece's square: any one piece under them will do (they all hold it)
  let deepest = first;
  for (const p of list.pieces) {
    if (own.has(key(p.z, p.x, p.y))) throw new Error(`Two map pieces cover ${key(p.z, p.x, p.y)}`);
    own.set(key(p.z, p.x, p.y), p.file);
    deepest = Math.max(deepest, p.z);
    for (let z = p.z - 1; z >= first; z--) {
      const k = key(z, p.x >> (p.z - z), p.y >> (p.z - z));
      if (!above.has(k)) above.set(k, p.file);
    }
  }
  return { overview: list.overview, own, above, deepest };
}

/**
 * The file that holds tile z/x/y, or null when no piece covers it (open ocean, or outside the mapped country).
 * @param {ReturnType<typeof indexPieces>} index
 */
export function pieceFor(index, z, x, y) {
  if (z <= index.overview.maxzoom) return index.overview.file;
  for (let pz = Math.min(z, index.deepest); pz >= 0; pz--) {
    const file = index.own.get(key(pz, x >> (z - pz), y >> (z - pz)));
    if (file) return file;
  }
  return index.above.get(key(z, x, y)) ?? null;
}
