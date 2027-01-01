import { FONTS } from '../style/build.js';

/** Colours given to imported layers in turn: strong, and apart from each other and from the Day map. */
export const IMPORT_COLORS = ['#C2185B', '#1565C0', '#E65100', '#6A1B9A', '#00796B', '#5D4037'];
const TEXT = '#1B2733'; const HALO = '#FFFFFF';

/**
 * The zoom from which a layer's labels are worth drawing: where its shapes sit about 90 screen pixels apart on
 * average. Thirty thousand ZIP codes labelled on a view of the whole country would cost seconds and show nothing.
 * @param {number} count  how many shapes
 * @param {number[]} bounds  [west, south, east, north]
 */
export function labelZoom(count, bounds) {
  if (!count || !bounds) return 0;
  const y = (lat) => 0.5 - Math.log(Math.tan(Math.PI / 4 + Math.max(-85, Math.min(85, lat)) * Math.PI / 360)) / (2 * Math.PI);
  const part = Math.max(1e-12, ((bounds[2] - bounds[0]) / 360) * (y(bounds[1]) - y(bounds[3])));
  // +1: a layer's box is always roomier than the layer (the US box holds a lot of ocean).
  return Math.max(0, Math.min(15, Math.ceil(Math.log2((90 * Math.sqrt(count / part)) / 512)) + 1));
}

/**
 * The spec (for addDataLayer) of an imported layer: a file read in the browser (`data`, GeoJSON) or one converted on
 * the workstation (`tiles`, a PMTiles file from npm run layer).
 *
 * It is drawn under the map's own names: place and street names stay on top, readable, and an imported label only
 * shows where it covers none of them. Line widths are fixed in screen pixels, so a line looks the same at every zoom.
 *
 * @param {{id: string, name: string, data?: object, tiles?: {url: string, sourceLayer: string, minzoom?: number, maxzoom?: number, bounds?: number[]},
 *          kind?: 'points'|'lines'|'polygons'|'mixed', color?: string, label?: string, labelMinzoom?: number,
 *          lineWidth?: number, visible?: boolean}} o   label: a table column to print on each shape;
 *          labelMinzoom: the zoom the labels start at (see labelZoom); area outlines start two zooms before
 */
export function importedLayer(o) {
  if (!o.data === !o.tiles) throw new Error('An imported layer needs "data" (GeoJSON) or "tiles" (a converted file), not both');
  const color = o.color ?? IMPORT_COLORS[0];
  const width = o.lineWidth ?? 2;
  const kind = o.kind ?? 'mixed';
  const outlineZoom = Math.max(0, (o.labelMinzoom ?? 0) - 2);
  const src = o.tiles ? { source: o.id, 'source-layer': o.tiles.sourceLayer } : { source: o.id };
  const is = (...types) => ['in', ['geometry-type'], ['literal', types]];
  const want = (k) => kind === k || kind === 'mixed';
  const layers = [];
  if (want('polygons')) {
    layers.push({ id: `${o.id}-fill`, type: 'fill', ...src, filter: is('Polygon', 'MultiPolygon'),
      paint: { 'fill-color': color, 'fill-opacity': 0.18, 'fill-outline-color': color } });
    // Zoomed far out on a dense layer the fill's own hairline edge is enough; the full outline starts with the labels' neighbourhood.
    layers.push({ id: `${o.id}-outline`, type: 'line', ...src, filter: is('Polygon', 'MultiPolygon'), ...(outlineZoom > 0 ? { minzoom: outlineZoom } : {}),
      layout: { 'line-join': 'round' }, paint: { 'line-color': color, 'line-width': Math.max(1, width - 0.5) } });
  }
  if (want('lines')) {
    layers.push({ id: `${o.id}-line`, type: 'line', ...src, filter: is('LineString', 'MultiLineString'),
      layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': color, 'line-width': width } });
  }
  if (want('points')) {
    layers.push({ id: `${o.id}-point`, type: 'circle', ...src, filter: is('Point', 'MultiPoint'),
      paint: { 'circle-color': color, 'circle-radius': 5, 'circle-stroke-color': HALO, 'circle-stroke-width': 1.5 } });
  }
  if (o.label) {
    layers.push({ id: `${o.id}-label`, type: 'symbol', ...src, ...(o.labelMinzoom ? { minzoom: o.labelMinzoom } : {}),
      layout: { 'text-field': ['to-string', ['get', o.label]], 'text-font': [FONTS.semibold], 'text-size': 12,
        'symbol-placement': kind === 'lines' ? 'line' : 'point', 'text-padding': 4,
        ...(kind === 'points' ? { 'text-anchor': 'top', 'text-offset': [0, 0.7] } : {}) },
      paint: { 'text-color': TEXT, 'text-halo-color': HALO, 'text-halo-width': 1.6 } });
  }
  const source = o.tiles
    ? { type: 'vector', url: o.tiles.url }
    : { type: 'geojson', data: o.data, tolerance: 0.2, buffer: 64 };
  return { id: o.id, name: o.name, group: 'data', under: 'labels', removable: true, visible: o.visible ?? true,
    sources: { [o.id]: source }, layers };
}

/**
 * The spec of a layer converted on the workstation, from the small .json file the converter writes next to the
 * .pmtiles file (npm run layer). `color`, `label` and `id` may be overridden.
 * @param {string} infoUrl  address of the .json file
 */
export async function convertedLayer(infoUrl, over = {}, get = (...a) => fetch(...a)) {
  const abs = new URL(infoUrl, globalThis.location?.href ?? 'http://localhost/').href;
  const res = await get(abs);
  if (!res.ok) throw new Error(`Could not read the layer file ${infoUrl} (HTTP ${res.status})`);
  const info = await res.json();
  if (info?.format !== 1 || !info.tiles || !info.sourceLayer) throw new Error(`${infoUrl} is not a converted layer file`);
  return { info, spec: importedLayer({ id: info.id, name: info.name, kind: info.kind, label: info.label ?? undefined, labelMinzoom: info.labelMinzoom,
    tiles: { url: 'pmtiles://' + new URL(info.tiles, abs).href, sourceLayer: info.sourceLayer }, ...over }) };
}
