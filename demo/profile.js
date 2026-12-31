// The map behind a crash profile page, on made-up crashes along Crenshaw Blvd in Hawthorne. Two things in one page:
//   the worked example of what an app calls (look=after, the default), and
//   the way the same data looked before those calls existed (look=before), for the before and after pictures.
// Links: ?view=flat|tilt  &look=before|after  &pick=all|rosecrans  &base=day|quiet  &bare=1 (no buttons, for pictures)
import 'maplibre-gl/dist/maplibre-gl.css';
import '../src/theme/map-tokens.css';
import '../src/theme/controls.css';
import { dataUrl } from './urls.js';
import { createMap, skinStyle, ATTRIBUTION, addDataLayer, setLayerData, setLayerVisible, columnsLayer, columnsData, columnTops, dataView } from '../src/index.js';

const q = new URLSearchParams(location.search);
const env = { dev: import.meta.env.DEV, origin: location.origin };
const BASEMAP = dataUrl(q.get('basemap'), import.meta.env.VITE_BASEMAP_URL ?? '/data/california.pmtiles', env);
const before = q.get('look') === 'before';
const quiet = !before && q.get('base') !== 'day';
if (q.get('bare') === '1') document.body.classList.add('bare');

// Severity colours as a crash page would bring them (the app's own; the map only draws them).
const SEV = [['O', '#686c71', 'Property damage'], ['C', '#5dacba', 'Possible injury'], ['B', '#f6c330', 'Minor injury'],
  ['A', '#fd811b', 'Serious injury'], ['K', '#e62b34', 'Fatal']];
const LON = -118.32655; // Crenshaw Blvd runs north-south here
// [name, latitude, crashes by severity in the order O, C, B, A, K]
// Places along Crenshaw Blvd. Latitudes of real crossings are from OpenStreetMap; 149th, 141st and 137th St do not
// cross Crenshaw in that data and are made-up sample points between crossings.
const PLACES = [['Marine Ave', 33.8946, [9, 5, 3, 1, 0]], ['149th St', 33.8964, [3, 1, 1, 0, 0]], ['147th St', 33.8983, [7, 4, 2, 1, 0]],
  ['144th St', 33.90082, [2, 2, 0, 0, 0]], ['Rosecrans Ave', 33.9019, [16, 9, 6, 3, 1]], ['141st St', 33.904, [4, 1, 1, 0, 0]],
  ['139th St', 33.90556, [5, 3, 2, 0, 1]], ['137th St', 33.9078, [2, 1, 0, 1, 0]], ['135th St', 33.90921, [8, 5, 2, 1, 0]],
  ['132nd St', 33.91235, [3, 2, 1, 0, 0]], ['131st St', 33.9135, [6, 3, 3, 2, 0]]];
const places = PLACES.map(([name, lat, n], i) => ({ id: i, name, lat, lon: LON, n }));

// The same made-up crashes on every visit: a small fixed random-number maker.
let seed = 20261230;
const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
const crashes = places.flatMap((p) => p.n.flatMap((k, s) => Array.from({ length: k }, () => ({ place: p.id, sev: SEV[s][0], color: SEV[s][1],
  lat: p.lat + (rnd() - 0.5) * 0.0009, lon: p.lon + (rnd() - 0.5) * 0.00028 }))));

const picks = { all: places, rosecrans: places.filter((p) => ['144th St', 'Rosecrans Ave', '141st St'].includes(p.name)) };
let pick = picks[q.get('pick')] ? q.get('pick') : 'all';
let tilt = q.get('view') === 'tilt';

const dots = (list) => ({ type: 'FeatureCollection', features: crashes.filter((c) => list.some((p) => p.id === c.place)).map((c) => ({ type: 'Feature',
  geometry: { type: 'Point', coordinates: [c.lon, c.lat] }, properties: { color: c.color, big: c.sev === 'K' || c.sev === 'A', rank: 'OCBAK'.indexOf(c.sev) } })) });
const line = { type: 'Feature', geometry: { type: 'LineString', coordinates: [[LON, PLACES[0][1]], [LON, PLACES.at(-1)[1]]] } };
const dotLayers = [{ id: 'crashes', type: 'circle', source: 'crashes', layout: { 'circle-sort-key': ['get', 'rank'] },
  paint: { 'circle-color': ['get', 'color'], 'circle-radius': ['case', ['get', 'big'], 6, 4.5], 'circle-opacity': 0.9,
    'circle-stroke-color': '#14181C', 'circle-stroke-width': 1.5, 'circle-pitch-alignment': 'map' } }];
const corridor = { id: 'corridor', name: 'Corridor', group: 'data', source: { type: 'geojson', data: line },
  layers: [{ id: 'corridor', type: 'line', source: 'corridor', layout: { 'line-cap': 'round' }, paint: { 'line-color': '#0B8F5E', 'line-width': 5, 'line-opacity': 0.45 } }] };

const style = (url) => skinStyle('day', { basemapUrl: `pmtiles://${url}`, attribution: ATTRIBUTION, ...(quiet ? { quiet: true } : {}) });
const box = document.getElementById('map');
const bar = document.querySelector('.pf-bar');
const button = (label, on, press) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.setAttribute('aria-pressed', String(on)); b.onclick = press; bar.append(b); };
const link = (o) => { const n = new URLSearchParams(location.search); for (const [k, v] of Object.entries(o)) n.set(k, v); location.search = n; };

if (before) {
  // What the crash page did with package 1.1.0: no smoothing, 20-sided see-through columns, its own camera sums.
  const map = await createMap({ container: box, basemapUrl: BASEMAP, style, center: [LON, 33.904], zoom: 14, controls: false });
  window.__map = map;
  map.setMaxPitch(70);
  const ring = (lon, lat, r, n = 20) => { const dLat = r / 111320; const dLon = r / (111320 * Math.cos((lat * Math.PI) / 180));
    const pts = Array.from({ length: n }, (_, i) => { const a = (i / n) * Math.PI * 2; return [lon + Math.cos(a) * dLon, lat + Math.sin(a) * dLat]; }); return [[...pts, pts[0]]]; };
  const list = picks[pick];
  const m = (PLACES.at(-1)[1] - PLACES[0][1]) * 111320;
  const most = Math.max(...places.map((p) => p.n.reduce((a, b) => a + b, 0)));
  let [h, r] = [Math.max(120, m / 5), Math.max(10, m / 90)];
  if (pick !== 'all') { // its own sums for a picked group: sized to the picked crashes
    const own = crashes.filter((c) => list.some((p) => p.id === c.place));
    const span = Math.max(60, (Math.max(...own.map((c) => c.lat)) - Math.min(...own.map((c) => c.lat))) * 111320);
    [h, r] = [Math.min(h, Math.max(35, span / 3)), Math.min(r, Math.max(5, span / 45))];
  }
  const features = list.flatMap((p) => { let base = 0; return p.n.map((k, s) => ({ k, s })).filter((x) => x.k).map(({ k, s }) => {
    const f = { type: 'Feature', geometry: { type: 'Polygon', coordinates: ring(p.lon, p.lat, r) }, properties: { color: SEV[s][1], base: base + (base ? 1.5 : 0), top: base + (k * h) / most } };
    base += (k * h) / most; return f; }); });
  addDataLayer(map, corridor);
  addDataLayer(map, { id: 'crashes', name: 'Crashes', group: 'data', source: { type: 'geojson', data: dots(list) }, layers: dotLayers });
  if (tilt) addDataLayer(map, { id: 'columns', name: 'Columns', group: 'data', source: { type: 'geojson', data: { type: 'FeatureCollection', features } },
    layers: [{ id: 'columns', type: 'fill-extrusion', source: 'columns', paint: { 'fill-extrusion-color': ['get', 'color'], 'fill-extrusion-base': ['get', 'base'],
      'fill-extrusion-height': ['get', 'top'], 'fill-extrusion-opacity': 0.92 } }] });
  const lats = pick === 'all' ? list.map((p) => p.lat) : crashes.filter((c) => list.some((p) => p.id === c.place)).map((c) => c.lat);
  const w = box.clientWidth;
  const cam = map.cameraForBounds([[LON, Math.min(...lats)], [LON, Math.max(...lats)]], { padding: { top: 60, bottom: 150, left: Math.round(w * 0.1), right: Math.round(w * 0.1) }, bearing: -45, maxZoom: 17 });
  map.jumpTo({ ...cam, zoom: cam.zoom - (tilt ? 0.15 : 0), bearing: -45, pitch: tilt ? 55 : 0 });
} else {
  // What an app calls now. 1: a smooth map. 2: its data layers. 3: one camera helper that frames whatever is picked.
  const map = await createMap({ container: box, basemapUrl: BASEMAP, style, center: [LON, 33.904], zoom: 14, controls: false, smooth: true });
  window.__map = map;
  const most = Math.max(...places.map((p) => p.n.reduce((a, b) => a + b, 0)));
  // Column size follows what is picked, so one corner does not fill the view and a long road is not a row of needles.
  const columnsOf = (list) => {
    const span = Math.max(260, (Math.max(...list.map((p) => p.lat)) - Math.min(...list.map((p) => p.lat))) * 111320);
    const [tall, radius] = [span / 5, Math.max(7, span / 90)];
    return list.map((p) => ({ lon: p.lon, lat: p.lat, radius, name: p.name, total: p.n.reduce((a, b) => a + b, 0),
      slabs: p.n.map((k, s) => ({ height: (k * tall) / most, color: SEV[s][1], severity: SEV[s][2], count: k })) }));
  };
  addDataLayer(map, corridor);
  addDataLayer(map, { id: 'crashes', name: 'Crashes', group: 'data', source: { type: 'geojson', data: dots(picks[pick]) }, layers: dotLayers, shieldsAvoid: true });
  addDataLayer(map, columnsLayer({ id: 'columns', name: 'Crashes by place', columns: [], visible: false }));
  const view = dataView(map, { padding: { top: 70, right: 70, bottom: 70, left: 70 } });
  window.__view = view;
  const show = (animate = true) => {
    const list = picks[pick];
    const columns = columnsOf(list);
    setLayerData(map, 'crashes', dots(list));
    setLayerData(map, 'columns', columnsData(columns));
    setLayerVisible(map, 'columns', tilt);
    // Flat: north up, pan and zoom. Tilted: the columns' own view, locked; only zoom.
    const own = crashes.filter((c) => list.some((p) => p.id === c.place)).map((c) => [c.lon, c.lat]);
    if (tilt) view.tilted([...columnTops(columns), ...own], { bearing: -45, animate });
    else view.flat(own, { animate });
    bar.replaceChildren();
    button('Flat', !tilt, () => { tilt = false; show(); });
    button('Severity columns', tilt, () => { tilt = true; show(); });
    button('Whole road', pick === 'all', () => { pick = 'all'; show(); });
    button('Rosecrans Ave', pick === 'rosecrans', () => { pick = 'rosecrans'; show(); });
    button('Before', false, () => link({ look: 'before', view: tilt ? 'tilt' : 'flat', pick }));
  };
  show(false);
}
if (before) button('After', false, () => link({ look: 'after' }));
