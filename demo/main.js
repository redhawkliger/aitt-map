import 'maplibre-gl/dist/maplibre-gl.css';
import '../src/theme/map-tokens.css';
import '../src/theme/controls.css';
import '../src/theme/panel.css';
import '../src/theme/measure.css';
import '../src/theme/search.css';
import '../src/theme/import.css';
import { PLACES } from './places.js';
import { dataUrl } from './urls.js';
import { createMap, warmPieces, DEFAULT_CENTER, DEFAULT_ZOOM, buildStyle, readTokens, loadSkin, useSkin, ATTRIBUTION, addDataLayer, mountLayerPanel, setLayerVisible,
  mountMeasureBar, trafficLayer, installTrafficIcons, mountImport, convertedLayer, IMPORT_COLORS, createSearch, mountSearchBox } from '../src/index.js';

const q = new URLSearchParams(location.search);
const env = { dev: import.meta.env.DEV, origin: location.origin };
const BASEMAP = dataUrl(q.get('basemap'), import.meta.env.VITE_BASEMAP_URL ?? '/data/california.pmtiles', env);
// The map is drawn with the Day skin, the only one (owner, 2026-12-06). ?skin=<address of a skin file> tries your
// own file; a broken one shows Day. There is no style picker: the panel, icons and lines use the Day colours.
const skinArg = q.get('skin');
const skin = skinArg && /[/.]/.test(skinArg) ? await loadSkin(skinArg) : useSkin(skinArg ?? 'day');
window.__skin = skin.id;
const variant = 'day';
const center = q.get('center')?.split(',').map(Number);
const zoom = q.has('zoom') ? Number(q.get('zoom')) : undefined;
const pitch = q.has('pitch') ? Number(q.get('pitch')) : 0;

document.getElementById('map').dataset.mapVariant = variant;
const abs = (u) => new URL(u, location.href).href;
// Ground heights (npm run terrain:us): ?terrain=1 (or the address of a terrain pieces list) adds hill shading;
// &relief=3d lifts the ground, &globe=1 makes the zoomed-out map a globe, &buildings=3d adds 3D buildings.
const TERRAIN = q.has('terrain') ? dataUrl(q.get('terrain') === '1' ? null : q.get('terrain'), import.meta.env.VITE_TERRAIN_URL ?? '/data/us/terrain/pieces.json', env) : null;
const styleFor = () => buildStyle(readTokens(), skin, { basemapUrl: 'pmtiles://' + abs(BASEMAP), attribution: ATTRIBUTION,
  terrain: TERRAIN ? { url: 'pmtiles://' + abs(TERRAIN), threeD: q.get('relief') === '3d', exaggeration: Number(q.get('exaggeration') ?? 1) } : null,
  globe: q.get('globe') === '1', buildings3d: q.get('buildings') === '3d' });
if (TERRAIN) warmPieces(abs(TERRAIN), center ?? DEFAULT_CENTER, zoom ?? DEFAULT_ZOOM);
// ?layer=<address of a converted layer's .json file>[,<another>]: big layers made by npm run layer. Their small
// files are asked for now, and the layers go on the map as soon as it can take them, alongside the base map.
const converted = Promise.all((q.get('layer')?.split(',') ?? []).filter(Boolean).map((address, i) =>
  convertedLayer(dataUrl(address, '', env), { color: IMPORT_COLORS[i % IMPORT_COLORS.length] })
    .catch((err) => { console.warn('Layer not shown:', err.message); return null; })));
const map = await createMap({
  onStyle: (m) => converted.then((list) => { for (const l of list) if (l) addDataLayer(m, l.spec); }),
  container: document.getElementById('map'),
  basemapUrl: BASEMAP,
  style: () => styleFor(),
  hash: true,
  ...(center ? { center } : {}), ...(zoom !== undefined ? { zoom } : {}),
});
window.__map = map;
let addRoadDetails = () => {};
let detailsAdded = !map;
if (map) {
  const tokens = readTokens();
  // Road details for all four apps: signals, stop and yield signs, lane and speed labels, bike lanes and
  // bus stops (data/traffic.pmtiles, npm run traffic). ?traffic=<file> overrides it (checked like any link address).
  const trafficUrl = 'pmtiles://' + abs(dataUrl(q.get('traffic'), import.meta.env.VITE_ROAD_DETAILS_URL ?? '/data/traffic.pmtiles', env));
  // Added just after the base map first appears, so the first view stays fast on a phone (the 2 s gate); the details
  // fill in a moment later. ?layers=<id>,... turns layers on at load (handy for links and screenshots).
  addRoadDetails = () => {
    installTrafficIcons(map, tokens);
    addDataLayer(map, trafficLayer(tokens, variant, trafficUrl));
    for (const id of q.get('layers')?.split(',') ?? []) setLayerVisible(map, id, true);
    detailsAdded = true;
    map.triggerRepaint();
  };
  const panel = document.createElement('div');
  map.getContainer().appendChild(panel);
  // "Add a layer": a shapefile or GeoJSON file from this computer, read in the browser (or dropped on the map).
  const importBox = document.createElement('div');
  window.__import = mountImport(map, importBox, { onAdded: (l) => { (window.__imported ??= []).push({ id: l.id, name: l.name, kind: l.kind, count: l.count, ms: l.ms }); } });
  mountLayerPanel(map, panel, { footer: importBox });
  window.__layers = converted.then((list) => list.map((l) => l?.info ?? null));
  const bar = document.createElement('div');
  map.getContainer().appendChild(bar);
  const measure = mountMeasureBar(map, bar, { colors: (v) => ({ color: tokens[`--map-${v}-measure`],
    halo: tokens[`--map-${v}-label-halo`] }) });
  Object.defineProperty(window, '__measure', { get: () => measure.current() });
}
if (map && pitch) map.setPitch(pitch);
// "Ready" for tests and screenshots: idle with the road details on the map.
map?.on('idle', () => { if (detailsAdded) window.__mapIdle = true; });
// First idle, in ms since navigation started: the phone timing gate reads it. Then the road details go on.
map?.once('idle', () => { window.__mapIdleAt = performance.now(); addRoadDetails(); addSearch(); });
// MapLibre 6 can fire its first idle while createMap is still resolving, before the lines above run; a still map
// then never fires another. One more redraw guarantees an idle after we start listening.
map?.triggerRepaint();

// Search: Photon on this computer when it is running, our own search files otherwise. ?photon=off uses the files only;
// ?search=<folder> points at other search files.
// Mounted after the first view, so the box costs the first view nothing.
const addSearch = () => {
  const box = document.createElement('div');
  map.getContainer().appendChild(box);
  const engine = createSearch({ base: dataUrl(q.get('search'), import.meta.env.VITE_SEARCH_URL ?? '/data/us/search', env),
    photon: q.get('photon') === 'off' ? null : (import.meta.env.VITE_PHOTON_URL ?? 'http://localhost:2322') });
  window.__search = { engine, box: mountSearchBox(map, box, engine) };
};

// "Go to": the three test places.
if (map) {
  const label = document.createElement('label');
  label.className = 'aitt-goto';
  const select = document.createElement('select');
  select.setAttribute('aria-label', 'Go to');
  select.append(new Option('Go to…', ''), ...PLACES.map((p) => new Option(p.name, p.id)));
  select.addEventListener('change', () => {
    const p = PLACES.find((x) => x.id === select.value);
    if (p) map.jumpTo({ center: p.center, zoom: p.zoom, pitch: 0, bearing: 0 });
    select.value = '';
  });
  label.append(select);
  map.getContainer().appendChild(label);
}
