import 'maplibre-gl/dist/maplibre-gl.css';
import '../src/theme/map-tokens.css';
import '../src/theme/controls.css';
import '../src/theme/panel.css';
import '../src/theme/measure.css';
import '../src/theme/search.css';
import '../src/theme/import.css';
import '../src/theme/themes.css';
import { PLACES } from './places.js';
import { dataUrl } from './urls.js';
import { createMap, warmPieces, DEFAULT_CENTER, DEFAULT_ZOOM, buildStyle, readTokens, loadSkin, useSkin, ATTRIBUTION, addDataLayer, mountLayerPanel, setLayerVisible,
  mountMeasureBar, trafficLayer, installTrafficIcons, mountImport, convertedLayer, IMPORT_COLORS, createSearch, mountSearchBox,
  THEMES, themeStyle, useTheme, themeTokens, mountThemePicker, load3D, TERRAIN_ATTRIBUTION, linesLayer, contourTiles, setBasemapStyle, shieldStats, pointsLayer, setLayerData, removeDataLayer, listLayers, maplibregl } from '../src/index.js';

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
// Themes: whole base-map looks on the same tiles (src/themes/). Day is the default; ?theme=<id> opens another, and
// the picker at the bottom right switches without a reload. A theme with contour lines or hill shading (Topo) reads
// the ground heights even without ?terrain=1.
let theme = useTheme(q.get('theme') ?? 'day');
const start3D = q.get('3d') === '1' && theme.id === 'day'; // ?3d=1 opens Day with the 3D button already pressed
window.__theme = theme.id;
window.__shieldStats = shieldStats; // how many route shields were drawn, and how long it took
const TERRAIN_LIST = dataUrl(null, import.meta.env.VITE_TERRAIN_URL ?? '/data/us/terrain/pieces.json', env);
const styleOpts = (terrainUrl) => ({ basemapUrl: 'pmtiles://' + abs(BASEMAP), attribution: ATTRIBUTION,
  terrain: terrainUrl ? { url: 'pmtiles://' + abs(terrainUrl), threeD: q.get('relief') === '3d', exaggeration: Number(q.get('exaggeration') ?? 1) } : null,
  globe: q.get('globe') === '1', buildings3d: q.get('buildings') === '3d', stateShields: q.get('stateShields') !== '0' });
async function themeStyleFor(t) {
  const wantsGround = t.look?.hillshade || t.look?.contours;
  const contours = t.look?.contours ? await contourTiles(maplibregl, abs(TERRAIN_LIST)).catch((err) => { console.warn('No contour lines:', err.message); return null; }) : null;
  return themeStyle(t, { ...styleOpts(TERRAIN ?? (wantsGround ? TERRAIN_LIST : null)), contours });
}
// The 3D theme: its code, its buildings and the ground are fetched only when it is picked (or opened by ?theme=3d).
const BUILDINGS_3D = dataUrl(q.get('buildings'), import.meta.env.VITE_BUILDINGS_3D_URL ?? '/data/buildings-3d.pmtiles', env);
async function style3D() {
  const kit = await load3D();
  window.__3d = kit;
  const ground = q.get('ground') === '0' ? null : 'pmtiles://' + abs(TERRAIN_LIST);
  return kit.threeDStyle(buildStyle(readTokens(), skin, styleOpts(null)), { buildingsUrl: 'pmtiles://' + abs(BUILDINGS_3D), terrainUrl: ground, terrainAttribution: TERRAIN_ATTRIBUTION });
}
const firstThemeStyle = start3D ? await style3D() : theme.id === 'day' ? null : await themeStyleFor(theme);
const styleFor = () => firstThemeStyle ?? buildStyle(readTokens(), skin, styleOpts(TERRAIN));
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
  // The data layers read their colours by name; each theme brings its own under its id.
  const tokens = { ...readTokens(), ...Object.assign({}, ...THEMES.filter((t) => t.id !== 'day').map(themeTokens)) };
  // Road details for all four apps: signals, stop and yield signs, lane and speed labels, bike lanes and
  // bus stops (data/traffic.pmtiles, npm run traffic). ?traffic=<file> overrides it (checked like any link address).
  const trafficUrl = 'pmtiles://' + abs(dataUrl(q.get('traffic'), import.meta.env.VITE_ROAD_DETAILS_URL ?? '/data/traffic.pmtiles', env));
  // Added just after the base map first appears, so the first view stays fast on a phone (the 2 s gate); the details
  // fill in a moment later. ?layers=<id>,... turns layers on at load (handy for links and screenshots).
  addRoadDetails = () => {
    installTrafficIcons(map, tokens);
    // Road details keep their Day signs and colours on every theme (their icons are made for the old looks only).
    const details = trafficLayer(tokens, variant, trafficUrl);
    addDataLayer(map, { ...details, restyle: () => details.layers });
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
  // Sample crash dots, to judge how data reads on a theme: drawn in the theme's own data colour, sized by severity.
  // ?sample=1 shows them at load. They are made up, scattered over the view.
  const sampleCrashes = () => {
    const b = map.getBounds();
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    return { type: 'FeatureCollection', features: Array.from({ length: 160 }, () => ({ type: 'Feature',
      geometry: { type: 'Point', coordinates: [b.getWest() + rnd() * (b.getEast() - b.getWest()), b.getSouth() + rnd() * (b.getNorth() - b.getSouth())] },
      properties: { severity: 1 + Math.floor(rnd() * rnd() * 5) } })) };
  };
  const showSample = (on) => {
    const has = listLayers(map).some((l) => l.id === 'sample-crashes');
    if (on && !has) addDataLayer(map, pointsLayer(tokens, theme.dataVariant ?? theme.id, { id: 'sample-crashes', name: 'Sample crashes (made up)', data: sampleCrashes(),
      radius: { by: 'severity', range: [1, 5], px: [4, 9] }, shieldsAvoid: q.get('shieldsAvoid') !== '0' }));
    else if (on) setLayerData(map, 'sample-crashes', sampleCrashes());
    else if (has) removeDataLayer(map, 'sample-crashes');
  };
  // For the browser tests: put made-up dots on the map the way an app does (pointsLayer, in the current theme's colours).
  window.__data = { add: (o) => addDataLayer(map, pointsLayer(tokens, theme.dataVariant ?? theme.id, o)), remove: (id) => removeDataLayer(map, id),
    line: (o) => addDataLayer(map, linesLayer(tokens, theme.dataVariant ?? theme.id, o)),
    raw: (spec) => addDataLayer(map, spec), show: (id, on) => setLayerVisible(map, id, on) };
  // ?sample=1: made-up crash dots and two route lines round the centre of the view, for showing the map with data on.
  if (q.get('sample') === '1') {
    const c = map.getCenter(); let seed = 3; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const route = (id, name, pts) => window.__data.line({ id, name, width: 5, data: { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: pts.map(([x, y]) => [c.lng + x, c.lat + y]) } } });
    route('sample-route-a', 'Route A (sample)', [[-0.006, -0.004], [-0.002, -0.001], [0.002, 0.0005], [0.006, 0.004]]);
    route('sample-route-b', 'Route B (sample)', [[-0.005, 0.0035], [-0.001, 0.0015], [0.001, -0.002], [0.0045, -0.0035]]);
    window.__data.add({ id: 'sample-crashes', name: 'Crashes (sample)', radius: { by: 'severity', range: [1, 5], px: [5, 10] }, data: { type: 'FeatureCollection',
      features: Array.from({ length: 70 }, (_, i) => ({ type: 'Feature', properties: { severity: 1 + (i % 5) }, geometry: { type: 'Point', coordinates: [c.lng + (rnd() - 0.5) * 0.012, c.lat + (rnd() - 0.5) * 0.009] } })) } });
  }
  // The 3D button (Day only for now; themes without 3D do not show it): tilt, raised buildings and real ground on the
  // current map. Press again for the flat map. Nothing of 3D is fetched before the first press.
  let on3D = start3D;
  const b3d = document.createElement('button');
  Object.assign(b3d, { type: 'button', className: 'aitt-3d-toggle', textContent: '3D', title: '3D view: raised buildings and terrain' });
  b3d.style.cssText = 'position:absolute;right:12px;bottom:64px;z-index:2;padding:8px 14px;border-radius:10px;border:1px solid #d0d5dd;font:600 14px Overpass,sans-serif;cursor:pointer';
  const paint3D = () => { b3d.setAttribute('aria-pressed', String(on3D)); b3d.hidden = theme.id !== 'day'; b3d.style.background = on3D ? '#1f5fbf' : '#fff'; b3d.style.color = on3D ? '#fff' : '#1d2433'; };
  const set3D = async (on) => {
    window.__mapIdle = false;
    if (on) { const style = await style3D(); on3D = true; setBasemapStyle(map, style, 'day'); window.__3d.enter3D(map); }
    else { on3D = false; setBasemapStyle(map, buildStyle(readTokens(), skin, styleOpts(TERRAIN)), 'day'); window.__3d.leave3D(map); }
    window.__3dOn = on3D;
    paint3D();
  };
  b3d.addEventListener('click', () => set3D(!on3D));
  map.getContainer().appendChild(b3d);
  paint3D();
  if (on3D) window.__3d.enter3D(map, { animate: false });
  const themeBox = document.createElement('div');
  map.getContainer().appendChild(themeBox);
  window.__themes = mountThemePicker(themeBox, { themes: THEMES, current: theme.id,
    sample: { label: 'Show sample crash dots', on: q.get('sample') === '1', onChange: showSample },
    onPick: async (t) => {
      window.__mapIdle = false;
      const style = t.id === 'day' ? buildStyle(readTokens(), skin, styleOpts(TERRAIN)) : await themeStyleFor(t);
      if (on3D) { on3D = false; window.__3dOn = false; window.__3d.leave3D(map); }
      theme = t;
      setBasemapStyle(map, style, t.id);
      paint3D();
      map.getContainer().dataset.mapVariant = variant; // the buttons and panels keep their light look on every theme
      map.getContainer().dataset.mapTheme = t.id;
      window.__theme = t.id;
      const u = new URL(location.href);
      if (t.id === 'day') u.searchParams.delete('theme'); else u.searchParams.set('theme', t.id);
      history.replaceState(null, '', u);
    } });
  if (q.get('sample') === '1') map.once('idle', () => showSample(true));
  const bar = document.createElement('div');
  map.getContainer().appendChild(bar);
  const measure = mountMeasureBar(map, bar, { colors: () => ({ color: tokens[`--map-${theme.dataVariant ?? theme.id}-measure`],
    halo: tokens[`--map-${theme.dataVariant ?? theme.id}-label-halo`] }) });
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
