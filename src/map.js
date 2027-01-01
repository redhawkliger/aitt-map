import { installPatterns } from './style/patterns.js';
import * as maplibregl from 'maplibre-gl';
// MapLibre 6 runs its tile work in a separate worker file. The build has to ship that file and tell MapLibre where it
// is; otherwise the built site shows controls but no map ("Worker failed to load").
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
maplibregl.setWorkerUrl(workerUrl);
// MapLibre prepares map pieces in one background worker unless told otherwise. Three draw the first view about 0.1 s
// sooner on a desktop; more than three gained nothing. A phone keeps one: each worker loads its own copy of the worker
// file, which made the first view there 0.5 s later. (No navigator or matchMedia: the package is being read on a server.)
const cores = globalThis.navigator?.hardwareConcurrency || 4;
const touch = globalThis.matchMedia?.('(pointer: coarse)').matches ?? true;
maplibregl.setWorkerCount(touch ? 1 : Math.max(1, Math.min(3, Math.floor(cores / 2))));
import { PMTiles, Protocol } from 'pmtiles';
import { KeptSource } from './kept.js';
import { BLANK_PNG } from './blank-tile.js';
import { indexPieces, pieceFor, tileAt, tilesInView } from './pieces.js';
import { LAST_VIEW_STORE, lastViewKey, lastViewFromHash, showLastView, keepLastView } from './last-view.js';
import { layers, namedFlavor } from '@protomaps/basemaps';

export const DEFAULT_CENTER = [-122.0436, 37.5934]; // Union City Blvd at Dyer St (trafficiq/contract example)
export const DEFAULT_ZOOM = 15;
export const ATTRIBUTION = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors · <a href="https://protomaps.com">Protomaps</a>';

const PIECES_URL = /^pmtiles:\/\/(.+?\.json)(?:\/(\d+)\/(\d+)\/(\d+))?$/;
const piecesLists = new Map(); // list address -> Promise<{list, index}>
/** Fetch a pieces list once. A failed fetch is forgotten, so the next tile tries again. */
function loadPieces(url) {
  if (!piecesLists.has(url)) {
    piecesLists.set(url, fetch(url)
      .then((res) => { if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`); return res.json(); })
      .then((list) => ({ list, index: indexPieces(list) }))
      .catch((err) => { piecesLists.delete(url); throw err; }));
  }
  return piecesLists.get(url);
}

let seaLevel = null;
/** A height tile that is 0 m everywhere (terrarium coding: red 128, green 0, blue 0), made once. */
function seaLevelTile() {
  seaLevel ??= (async () => {
    const c = new OffscreenCanvas(64, 64);
    const g = c.getContext('2d');
    g.fillStyle = 'rgb(128,0,0)';
    g.fillRect(0, 0, 64, 64);
    return new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer());
  })();
  return seaLevel;
}

let readTile = null;
const LIST_WAIT = 300; // ms: the longest the map waits for a pieces list before it is built anyway
const warmed = new Map(); // tile address -> Promise of a tile read ahead of the map, handed over once
const WARM_FOR = 15_000; // ms: a tile read ahead that the map never asked for is let go after this long
/**
 * Read the first view's tiles before the map asks. MapLibre only asks for its first tile once its worker is up;
 * doing this meanwhile saves the first view two or three round trips. The map gets these same tiles when it asks,
 * so nothing is downloaded twice. Best effort: a failure here is silent, the map's own request will report it.
 * Without `size` it is the one tile under `center`; with it, every tile the window shows (on a phone still the one:
 * more requests there held up the map's worker file).
 * @param {string} url  address of a pieces list (….json) or of one basemap file (….pmtiles)
 * @param {{width: number, height: number}} [size]  the map's size on the page, in CSS px
 * @returns {Promise<void>}  settles once the first read is on its way (never fails, and never takes over LIST_WAIT).
 *          Wait for it before building the map: that keeps the page busy for a few hundred ms on a phone, and a read
 *          that has not gone out by then waits until it is done.
 */
export function warmPieces(url, center, zoom, size) {
  if (!/\.(json|pmtiles)$/.test(url) || !center) return Promise.resolve();
  addProtocol();
  const file = `pmtiles://${new URL(url, location.href).href}`;
  readTile({ url: file, type: 'json' }, new AbortController()).then(({ data }) => {
    const z = Math.max(0, Math.min(Math.floor(zoom ?? 0), data.maxzoom));
    const [x, y] = tileAt(center[0], center[1], z);
    const all = size?.width > 0 && size?.height > 0 && !touch ? tilesInView(center, zoom ?? 0, size.width, size.height, data.maxzoom) : [{ z, x, y }];
    for (const t of all) {
      const tile = `${file}/${t.z}/${t.x}/${t.y}`;
      if (warmed.has(tile)) continue;
      const read = readTile({ url: tile, type: 'arrayBuffer' }, new AbortController());
      warmed.set(tile, read);
      read.catch(() => warmed.delete(tile));
      setTimeout(() => { if (warmed.get(tile) === read) warmed.delete(tile); }, WARM_FOR);
    }
  }).catch(() => {});
  if (!/\.json$/.test(url)) return Promise.resolve(); // one file: its first read went out just now
  // A pieces list: the read goes out right after the list is in (the timer lets it).
  const sent = loadPieces(new URL(url, location.href).href).catch(() => {}).then(() => new Promise((done) => { setTimeout(done); }));
  return Promise.race([sent, new Promise((done) => { setTimeout(done, LIST_WAIT); })]);
}

/** The view a link opens at ("#zoom/lat/lon"), or null when the address has none. */
export function viewFromHash(hash) {
  const [zoom, lat, lon] = (hash ?? '').replace(/^#/, '').split('&')[0].split('/').map((v) => (v === '' ? NaN : Number(v)));
  return [zoom, lat, lon].every(Number.isFinite) && Math.abs(lat) <= 90 ? { center: [lon, lat], zoom } : null;
}

/** Read one tile through the map's own reader (pieces lists, retries): for code that cuts its own tiles from ours. */
export function readMapTile(url, abort = new AbortController()) {
  addProtocol();
  return readTile({ url, type: 'arrayBuffer' }, abort);
}

let protocolAdded = false;
function addProtocol() {
  if (protocolAdded) return;
  const protocol = new Protocol();
  const FILE = /^pmtiles:\/\/(.+?)(?:\/\d+\/\d+\/\d+)?$/;
  // Each map file is read through our own source (src/kept.js), which keeps hosted pieces for the next visit.
  const open = (url, how) => { const file = FILE.exec(url)?.[1]; if (file && !protocol.tiles.has(file)) protocol.add(new PMTiles(new KeptSource(file, how))); };
  readTile = async (params, abort) => {
    // A basemap address ending in .json is a list of pieces (src/pieces.js), not one file: send each tile to the
    // piece that holds it. Everything after that (range requests, caching, the retry below) is the same.
    const listed = PIECES_URL.exec(params.url);
    if (listed) {
      const [, listUrl, z, x, y] = listed;
      const { list, index } = await loadPieces(listUrl);
      if (z === undefined) {
        return { data: { tilejson: '3.0.0', scheme: 'xyz', tiles: [`pmtiles://${listUrl}/{z}/{x}/{y}`],
          minzoom: list.minzoom, maxzoom: list.maxzoom, bounds: list.bounds } };
      }
      const file = pieceFor(index, +z, +x, +y);
      // Outside the mapped area: an empty tile, not an error. For ground heights "empty" is a flat tile at sea level.
      if (!file) return { data: list.kind === 'terrain' ? await seaLevelTile() : new Uint8Array() };
      params = { ...params, url: `pmtiles://${new URL(file, listUrl).href}/${z}/${x}/${y}` };
    }
    let r;
    open(params.url);
    try {
      r = await protocol.tilev4(params, abort);
    } catch (err) {
      // pmtiles keeps a failed directory read in its cache, so one dropped request would break every piece in that
      // area for good. Start that file afresh and try once more.
      if (abort.signal.aborted) throw err;
      const key = FILE.exec(params.url)?.[1];
      if (key) protocol.tiles.delete(key);
      // Anything but a failed request may be a kept piece that went bad: read past what was kept.
      open(params.url, { fresh: !err?.fromNetwork });
      r = await protocol.tilev4(params, abort);
    }
    if (r.data === null && listed && piecesLists.has(listed[1]) && (await piecesLists.get(listed[1])).list.kind === 'terrain') return { data: await seaLevelTile() };
    return r.data === null && params.type !== 'json' ? { data: BLANK_PNG } : r;
  };
  maplibregl.addProtocol('pmtiles', (params, abort) => {
    const ahead = warmed.get(params.url);
    if (!ahead) return readTile(params, abort);
    warmed.delete(params.url); // handed over once: the map keeps its own copy from here
    return ahead.catch(() => readTile(params, abort));
  });
  protocolAdded = true;
}

/** A stand-in style (plain Protomaps dark) used until a Signal Flow style is passed in. */
export function standInStyle(basemapUrl) {
  return {
    version: 8,
    glyphs: 'https://protomaps.github.io/basemaps-assets/fonts/{fontstack}/{range}.pbf',
    sprite: 'https://protomaps.github.io/basemaps-assets/sprites/v4/dark',
    sources: { basemap: { type: 'vector', url: 'pmtiles://' + basemapUrl, attribution: ATTRIBUTION } },
    layers: layers('basemap', namedFlavor('dark'), { lang: 'en' }),
  };
}

/**
 * How the map responds to the hand. One wheel notch at the stock rate (1/450) zooms 0.15 of a level, which feels
 * sluggish; 1/100 gives about half a level. Apps can pass their own values to createMap({feel}).
 */
// Basemap pieces that must fail in a row before the map says it is offline.
const OFFLINE_AFTER = 3;
// Failed pieces are asked for again after this long, then after twice as long each time, up to the longest wait.
const RETRY_MS = 4000;
const RETRY_MAX_MS = 60_000;

export const FEEL = { wheelZoomRate: 1 / 100, trackpadZoomRate: 1 / 70, fadeDuration: 120 };

/**
 * @param {{container: HTMLElement, basemapUrl: string, style?: object|((url:string)=>object),
 *          center?: [number,number], zoom?: number, feel?: Partial<typeof FEEL>, hash?: boolean,
 *          controls?: boolean, onStyle?: (map: maplibregl.Map) => void, lastView?: {theme: string}}} opts
 *        hash: keep the view in the web address (#zoom/lat/lon) so a link opens the same place.
 *        controls: zoom buttons, a compass that resets north, and a scale bar in feet/miles (default true).
 *        onStyle: called once, as soon as layers can be added (before the first tiles arrive), so a data layer
 *        loads alongside the base map instead of after it.
 *        lastView: keep a picture of the base map in the visitor's browser and show it the next time the map opens at
 *        the same view, until the live map has drawn (src/last-view.js). theme names the look and its version, for
 *        example "day@3": change it whenever the base map looks different, so an old picture is never shown. A
 *        picture is only taken while nothing but the base map shows (add your layers hidden, or after the first view).
 * @returns {Promise<maplibregl.Map>}
 */
export async function createMap({ container, basemapUrl, style, center = DEFAULT_CENTER, zoom = DEFAULT_ZOOM,
  feel = {}, hash = false, controls = true, onStyle, lastView }) {
  if (!hasWebGL()) {
    globalThis.__aittLastView?.done(true);
    showMessage(container, "This browser can't draw the map (WebGL is off)");
    return null;
  }
  addProtocol();
  const absolute = new URL(basemapUrl, location.href).href;
  const start = (hash && viewFromHash(location.hash)) || { center, zoom }; // a shared link opens at its own place
  // The picture this browser kept of the map at this very view, shown until the live map has drawn (src/last-view.js).
  // A page may have put it up already, before this code arrived: that one is taken over if it is of the same view.
  let picture = null;
  try {
    const early = globalThis.__aittLastView;
    const key = lastView?.theme ? lastViewKey({ ...((hash && lastViewFromHash(location.hash)) || { center, zoom }),
      width: container.clientWidth, height: container.clientHeight, ratio: globalThis.devicePixelRatio, file: absolute, theme: lastView.theme }) : null;
    if (early && early.key !== key) early.done(true);
    if (key) picture = early?.key === key ? early : showLastView({ key, store: LAST_VIEW_STORE, parent: container });
  } catch { /* the map opens without a picture */ }
  await warmPieces(absolute, start.center, start.zoom, { width: container.clientWidth, height: container.clientHeight });
  const s = typeof style === 'function' ? style(absolute) : style ?? standInStyle(absolute);
  const f = { ...FEEL, ...feel };
  const map = new maplibregl.Map({ container, style: s, center, zoom, hash, fadeDuration: f.fadeDuration,
    attributionControl: { compact: false } });
  if (picture) {
    map.once('movestart', () => picture.done(true)); // a still picture over a moving map would look frozen
    map.once('idle', () => picture.done());
  }
  if (lastView?.theme && Array.isArray(s?.layers)) keepLastView(map, { file: absolute, theme: lastView.theme, layers: s.layers.map((l) => l.id) });
  installPatterns(map); // theme fill patterns are drawn when a style first asks for one
  map.scrollZoom.setWheelZoomRate(f.wheelZoomRate);
  map.scrollZoom.setZoomRate(f.trackpadZoomRate);
  if (controls) {
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');
    map.addControl(new maplibregl.ScaleControl({ unit: 'imperial', maxWidth: 120 }), 'bottom-left');
  }
  // A basemap that can't be read (PC asleep, wrong URL) shows a plain message, never a blank map or a stack trace.
  // Only the basemap counts: a missing icon sheet or extra layer leaves the map up. One failed piece (a phone
  // network hiccup) is not an outage: the message waits for several failures in a row, and goes away again as
  // soon as a basemap piece loads (the PC woke up, the network came back).
  let down = false;
  const inARow = new Set(); // different pieces that failed since the last one that loaded
  // The message covers the map, so nobody can move it to make it ask again: it asks again by itself.
  const failed = new Map(); // pieces to ask for again
  const known = new Set(); // pieces that failed before and have not loaded since: failing again is no news
  const good = new Map(); // the last pieces that loaded
  let noSource = false; // the basemap file or list itself could not be read
  let timer = null; let wait = RETRY_MS;
  const retryLater = () => {
    timer ??= setTimeout(() => {
      timer = null; wait = Math.min(wait * 2, RETRY_MAX_MS);
      const source = map.getSource('basemap');
      if (!source) return;
      const pieces = [...failed.values()];
      failed.clear();
      if (noSource) { noSource = false; source.setUrl(source.url); }
      // While the message is up, the pieces that worked too: if one of them loads, the map is mostly fine and the
      // message goes. (By name: refreshTiles for a whole source leaves its failed pieces waiting for ever.)
      else if (down) map.refreshTiles('basemap', [...pieces, ...good.values()]);
      else if (pieces.length) map.refreshTiles('basemap', pieces);
    }, wait);
  };
  map.on('remove', () => clearTimeout(timer));
  const goDown = () => { down = true; picture?.done(true); showMessage(container, 'Map data is offline'); };
  map.on('error', (e) => {
    const fromBasemap = e.sourceId ? e.sourceId === 'basemap' : (e.error?.message ?? '').includes(absolute);
    if (!fromBasemap) return;
    if (!e.tile) { noSource = true; goDown(); } // the file itself (its header) can't be read
    else {
      const { z, x, y } = e.tile.tileID.canonical;
      const key = `${z}/${x}/${y}`;
      failed.set(key, { z, x, y });
      if (!known.has(key)) inARow.add(key);
      known.add(key);
      if (inARow.size >= OFFLINE_AFTER) goDown();
    }
    retryLater();
  });
  map.on('sourcedata', (e) => {
    if (e.sourceId !== 'basemap' || !e.tile || e.tile.state !== 'loaded') return;
    const { z, x, y } = e.tile.tileID.canonical;
    const key = `${z}/${x}/${y}`;
    failed.delete(key); known.delete(key);
    good.delete(key); good.set(key, { z, x, y });
    if (good.size > 40) good.delete(good.keys().next().value);
    if (!failed.size) wait = RETRY_MS;
    inARow.clear(); noSource = false;
    if (down) { down = false; hideMessage(container); }
  });
  if (onStyle) map.once('style.load', () => onStyle(map));
  await new Promise((resolve) => {
    map.once('load', resolve);
    const early = (e) => { if (down) { map.off('error', early); resolve(); } };
    map.on('error', early);
    map.once('load', () => map.off('error', early));
  });
  return map;
}

/**
 * Turn the 3D ground on or off on a map whose style was built with `terrain` (hill shading stays as it is).
 * Tilt the map (right-drag, or two fingers) to see the slopes.
 */
export function setGround3D(map, on, exaggeration = 1) {
  const shade = map.getStyle().sources.terrain;
  if (!shade) return false;
  if (on && !map.getSource('terrain-3d')) map.addSource('terrain-3d', { ...shade });
  map.setTerrain(on ? { source: 'terrain-3d', exaggeration } : null);
  return true;
}

/** True when the browser can make a WebGL context (MapLibre 5 needs WebGL2). */
export function hasWebGL() {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch { return false; }
}

function hideMessage(container) {
  container.querySelector('.aitt-map-offline')?.remove();
}

function showMessage(container, text) {
  let el = container.querySelector('.aitt-map-offline');
  if (!el) {
    el = document.createElement('div');
    el.className = 'aitt-map-offline';
    el.setAttribute('role', 'status');
    Object.assign(el.style, { position: 'absolute', inset: '0', display: 'grid', placeItems: 'center', zIndex: 10,
      font: '500 16px Overpass, system-ui, sans-serif', color: 'var(--sf-text, #e6e8eb)',
      background: 'var(--sf-surface, #0b0d10)' });
    container.appendChild(el);
  }
  el.textContent = text;
}
