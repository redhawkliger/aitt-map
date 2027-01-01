import 'maplibre-gl/dist/maplibre-gl.css';
import '../src/theme/map-tokens.css';
import '../src/theme/controls.css';
import '../src/theme/panel.css';
import '../src/theme/measure.css';
import '../src/theme/search.css';
import '../src/theme/import.css';
import '../src/theme/themes.css';
import { PLACES } from './places.js';
import { dataUrl, numbers } from './urls.js';
import { createMap, warmPieces, viewFromHash, DEFAULT_CENTER, DEFAULT_ZOOM, buildStyle, readTokens, loadSkin, useSkin, ATTRIBUTION, addDataLayer, mountLayerPanel, setLayerVisible,
  mountMeasureBar, trafficLayer, installTrafficIcons, mountImport, convertedLayer, IMPORT_COLORS, createSearch, mountSearchBox,
  THEMES, themeStyle, useTheme, themeTokens, mountThemePicker, contourTiles, setBasemapStyle, shieldStats, pointsLayer, setLayerData, removeDataLayer, listLayers, maplibregl } from '../src/index.js';

const q = new URLSearchParams(location.search);
const env = { dev: import.meta.env.DEV, origin: location.origin };
const BASEMAP = dataUrl(q.get('basemap'), import.meta.env.VITE_BASEMAP_URL ?? '/data/california.pmtiles', env);
// The map is drawn with the Day skin, the only one (owner, 2026-12-06). ?skin=<address of a skin file> tries your
// own file; a broken one shows Day. There is no style picker: the panel, icons and lines use the Day colours.
const skinArg = q.get('skin');
const skin = skinArg && /[/.]/.test(skinArg) ? await loadSkin(skinArg) : useSkin(skinArg ?? 'day');
window.__skin = skin.id;
const variant = 'day';
const asked = numbers(q.get('center'), 2);
const center = asked && Math.abs(asked[1]) <= 90 ? asked : undefined;
const zoom = numbers(q.get('zoom'))?.[0];
const pitch = numbers(q.get('pitch'))?.[0] ?? 0;

document.getElementById('map').dataset.mapVariant = variant;
const abs = (u) => new URL(u, location.href).href;
// Ground heights (npm run terrain:us): ?terrain=1 (or the address of a terrain pieces list) adds hill shading.
// The demo has no way to turn 3D on (ground, buildings or globe): this release is flat (owner, 2026-12-10).
const TERRAIN = q.has('terrain') ? dataUrl(q.get('terrain') === '1' ? null : q.get('terrain'), import.meta.env.VITE_TERRAIN_URL ?? '/data/us/terrain/pieces.json', env) : null;
// Themes: whole base-map looks on the same tiles (src/themes/). Day is the default; ?theme=<id> opens another, and
// the picker at the bottom right switches without a reload. A theme with contour lines or hill shading (Topo) reads
// the ground heights even without ?terrain=1. A review server can open on another theme (VITE_DEFAULT_THEME); the
// published demo sets nothing, so it opens on Day.
// ?quiet=1: the base steps back, as on a page that shows its own data (crash columns); for pictures of the themes.
const QUIET = q.get('quiet') === '1';
let theme = useTheme(q.get('theme') ?? import.meta.env.VITE_DEFAULT_THEME ?? 'day');
window.__theme = theme.id;
window.__shieldStats = shieldStats; // how many route shields were drawn, and how long it took
const TERRAIN_LIST = dataUrl(null, import.meta.env.VITE_TERRAIN_URL ?? '/data/us/terrain/pieces.json', env);
const styleOpts = (terrainUrl) => ({ basemapUrl: 'pmtiles://' + abs(BASEMAP), attribution: ATTRIBUTION,
  terrain: terrainUrl ? { url: 'pmtiles://' + abs(terrainUrl) } : null, stateShields: q.get('stateShields') !== '0', ...(QUIET ? { quiet: true } : {}) });
async function themeStyleFor(t) {
  const wantsGround = t.look?.hillshade || t.look?.contours;
  const contours = t.look?.contours ? await contourTiles(maplibregl, abs(TERRAIN ?? TERRAIN_LIST)).catch((err) => { console.warn('No contour lines:', err.message); return null; }) : null;
  return themeStyle(t, { ...styleOpts(TERRAIN ?? (wantsGround ? TERRAIN_LIST : null)), contours });
}
const firstThemeStyle = theme.id === 'day' ? null : await themeStyleFor(theme);
const styleFor = () => firstThemeStyle ?? buildStyle(readTokens(), skin, styleOpts(TERRAIN));
const linked = viewFromHash(location.hash);
if (TERRAIN) await warmPieces(abs(TERRAIN), linked?.center ?? center ?? DEFAULT_CENTER, linked?.zoom ?? zoom ?? DEFAULT_ZOOM);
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
  smooth: true, // slanted edges of water, buildings and parks are smooth, also in a turned or tilted view
  ...(center ? { center } : {}), ...(zoom !== undefined ? { zoom } : {}),
});
window.__map = map;
// The picture of the opening view (demo/open.js) goes once the live map has drawn the same thing, or as soon as
// someone moves the map (demo/open.js sees to that before the map is ready); at once when there is no map.
if (!map) window.__opening?.done(true);
map?.once('movestart', () => window.__opening?.done(true));
map?.once('idle', () => window.__opening?.done());
let addRoadDetails = () => {};
let detailsAdded = !map;
if (map) {
  // The data layers read their colours by name; each theme brings its own under its id.
  // (A theme on trial is not in THEMES; it is opened by its id and brings its colours the same way.)
  const tokens = { ...readTokens(), ...Object.assign({}, ...THEMES.filter((t) => t.id !== 'day').map(themeTokens)), ...(THEMES.includes(theme) ? {} : themeTokens(theme)) };
  // Road details for all four apps: signals, stop and yield signs, lane and speed labels, bike lanes and
  // bus stops (data/traffic.pmtiles, npm run traffic). ?traffic=<file> overrides it (checked like any link address).
  const trafficUrl = 'pmtiles://' + abs(dataUrl(q.get('traffic'), import.meta.env.VITE_ROAD_DETAILS_URL ?? '/data/traffic.pmtiles', env));
  // Added just after the base map first appears, so the first view stays fast on a phone (the 2 s gate); the details
  // fill in a moment later. ?layers=<id>,... turns layers on at load (handy for links and screenshots).
  addRoadDetails = () => {
    installTrafficIcons(map, tokens);
    // Road details keep their Day signs and colours on every theme (their icons are made for the old looks only);
    // a theme may say how it wants the quiet parts drawn (its look.details: bike lines, lane counts).
    // A dark theme takes the night set of the same signs.
    const detailsFor = (id) => { const t = [...THEMES, theme].find((x) => x.id === id); const look = t?.look?.details;
      return trafficLayer(tokens, t?.dark ? 'night' : variant, trafficUrl, look && QUIET ? { ...look, quiet: true } : look); };
    const details = detailsFor(theme.id);
    addDataLayer(map, { ...details, restyle: (id) => detailsFor(id).layers });
    for (const id of q.get('layers')?.split(',') ?? []) {
      if (listLayers(map).some((l) => l.id === id)) setLayerVisible(map, id, true); else console.warn(`No layer called "${id}"`);
    }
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
    if (on && !has) addDataLayer(map, pointsLayer(tokens, theme.id, { id: 'sample-crashes', name: 'Sample crashes (made up)', data: sampleCrashes(),
      radius: { by: 'severity', range: [1, 5], px: [4, 9] }, shieldsAvoid: q.get('shieldsAvoid') !== '0' }));
    else if (on) setLayerData(map, 'sample-crashes', sampleCrashes());
    else if (has) removeDataLayer(map, 'sample-crashes');
  };
  // For the browser tests: put made-up dots on the map the way an app does (pointsLayer, in the current theme's colours).
  window.__data = { add: (o) => addDataLayer(map, pointsLayer(tokens, theme.id, o)), remove: (id) => removeDataLayer(map, id) };
  const themeBox = document.createElement('div');
  map.getContainer().appendChild(themeBox);
  let picks = 0;
  window.__themes = mountThemePicker(themeBox, { themes: THEMES, current: theme.id,
    sample: { label: 'Show sample crash dots', on: q.get('sample') === '1', onChange: showSample },
    onPick: async (t) => {
      window.__mapIdle = false;
      const mine = ++picks;
      const style = t.id === 'day' ? buildStyle(readTokens(), skin, styleOpts(TERRAIN)) : await themeStyleFor(t);
      if (mine !== picks) return; // another theme was picked while this one was loading
      theme = t;
      setBasemapStyle(map, style, t.id);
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
  const measure = mountMeasureBar(map, bar, { colors: () => ({ color: tokens[`--map-${theme.id}-measure`],
    halo: tokens[`--map-${theme.id}-label-halo`] }) });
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

// Search: Photon on this computer when it is running (development only: a published page has no business asking the
// visitor's own computer; give VITE_PHOTON_URL to build with a hosted one), our own search files otherwise. ?photon=off uses the files only;
// ?search=<folder> points at other search files.
// Mounted after the first view, so the box costs the first view nothing.
const addSearch = () => {
  const box = document.createElement('div');
  map.getContainer().appendChild(box);
  const engine = createSearch({ base: dataUrl(q.get('search'), import.meta.env.VITE_SEARCH_URL ?? '/data/us/search', env),
    photon: q.get('photon') === 'off' ? null : (import.meta.env.VITE_PHOTON_URL ?? (env.dev ? 'http://localhost:2322' : null)) });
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
