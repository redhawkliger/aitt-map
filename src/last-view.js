/**
 * A picture of the view the map last opened at, kept in the visitor's browser and shown the next time the map opens
 * at that same view: something to look at while the live map loads underneath.
 *
 *  - The picture is the base map only. It is taken while nothing an app added is showing, so an app's data (crash
 *    counts that have since changed) can never come back on screen from an old picture.
 *  - It is taken inside the map's own "idle" event, in the same frame the map finished drawing, so the map needs no
 *    preserveDrawingBuffer.
 *  - Its name holds the map position, the window size and screen sharpness, the map file and the look: a picture is
 *    only ever shown over exactly the map it was taken from.
 *  - A few pictures are kept (LAST_VIEW_MAX), each about 100 KB. If anything fails, the map opens as it always did.
 *
 * lastViewKey, lastViewFromHash and showLastView use nothing outside themselves: a page can write their text into
 * itself and show the picture before the map code has even arrived (the demo does, see demo/open.js).
 */
export const LAST_VIEW_STORE = 'aitt-map-last-view';
export const LAST_VIEW_MAX = 8;
export const LAST_VIEW_BYTES = 100 * 1024;
const SAVE_EVERY = 3000; // ms between two pictures: moving about does not keep the page busy saving

/**
 * The name a picture is kept under.
 * @param {{center: [number, number], zoom: number, bearing?: number, pitch?: number, width: number, height: number,
 *          ratio?: number, file: string, theme: string}} v
 *        center: lon, lat. width, height: the map's size in CSS px. ratio: device pixels per CSS px.
 *        file: the address of the map file (a new map has a new address). theme: the look and its version.
 */
export function lastViewKey(v) {
  var zoom = Math.round(v.zoom * 100) / 100;
  // As fine as the map writes its view into the web address: under a pixel at this zoom.
  var places = Math.max(0, Math.ceil((zoom * Math.LN2 + Math.log(512 / 360 / 0.5)) / Math.LN10));
  var n = function (x, p) { return String(Number(Number(x || 0).toFixed(p))); };
  return '/aitt-last-view?at=' + [n(zoom, 2), n(v.center[1], places), n(v.center[0], places), n(v.bearing, 1), n(v.pitch, 0)].join('/')
    + '&size=' + Math.round(v.width) + 'x' + Math.round(v.height) + '@' + n(v.ratio || 1, 2)
    + '&file=' + encodeURIComponent(v.file) + '&theme=' + encodeURIComponent(v.theme);
}

/** The view a link opens at ("#zoom/lat/lon/bearing/pitch"), or null when the address has none. */
export function lastViewFromHash(hash) {
  var p = String(hash || '').replace(/^#/, '').split('&')[0].split('/').map(function (s) { return s === '' ? NaN : Number(s); });
  if (p.length < 3 || p.length > 5 || !p.every(isFinite) || Math.abs(p[1]) > 90) return null;
  return { zoom: p[0], center: [p[2], p[1]], bearing: p[3] || 0, pitch: p[4] || 0 };
}

/**
 * Shows the picture kept under `key`, if there is one, over `parent` (under the map's buttons). Never throws.
 * @param {{key: string, store: string, parent?: Element, fixed?: boolean}} o  fixed: cover the whole window
 * @returns {{key: string, gone: boolean, shown: boolean, showMs?: number, done: (now?: boolean) => void}}
 *          done() takes the picture away: softly once the live map has drawn, at once (true) when the map is moved.
 */
export function showLastView(o) {
  var box = null;
  var handle = { key: o.key, gone: false, shown: false, done: function (now) {
    if (handle.gone) return;
    handle.gone = true;
    if (!box) return;
    if (now) { box.remove(); return; }
    box.style.opacity = 0;
    setTimeout(function () { box.remove(); }, 200);
  } };
  try {
    var t0 = performance.now();
    // Opening the store costs time, so it is only looked in once something was kept there: a mark says so.
    if (localStorage.getItem(o.store) !== '1') { handle.gone = true; return handle; }
    caches.open(o.store).then(function (s) { return s.match(o.key); }).then(function (r) { return r && r.blob(); }).then(function (blob) {
      if (!blob || handle.gone) { handle.gone = true; return; }
      var url = URL.createObjectURL(blob);
      var img = new Image();
      img.alt = '';
      img.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;max-width:none';
      box = document.createElement('div');
      box.className = 'aitt-last-view';
      box.setAttribute('aria-hidden', 'true');
      box.style.cssText = 'position:' + (o.fixed ? 'fixed' : 'absolute') + ';inset:0;overflow:hidden;z-index:1;pointer-events:none;transition:opacity .15s';
      img.onload = function () {
        URL.revokeObjectURL(url);
        handle.shown = true;
        handle.showMs = performance.now() - t0;
        try { performance.measure('aitt-last-view-show', { start: t0, end: t0 + handle.showMs }); } catch (e) { /* an older browser */ }
      };
      img.onerror = function () { URL.revokeObjectURL(url); handle.done(true); };
      img.src = url;
      box.appendChild(img);
      (o.parent || document.documentElement).appendChild(box);
      // A picture of another window size would be stretched, and a map that never comes must not hide behind one.
      addEventListener('resize', function () { handle.done(true); });
      setTimeout(function () { handle.done(); }, 15000);
    }).catch(function () { handle.done(true); handle.gone = true; });
  } catch (e) { handle.gone = true; } // no storage here (a private window, a server): nothing is shown
  return handle;
}

/** The names to forget so that `max` pictures are left. `names` are oldest first. */
export function toForget(names, max = LAST_VIEW_MAX) {
  return names.slice(0, Math.max(0, names.length - Math.max(0, max)));
}

/** True while everything drawn comes from the base map: every layer is one of `base`, or hidden. */
export function baseMapOnly(map, base) {
  for (const id of map.getLayersOrder()) if (!base.has(id) && map.getLayoutProperty(id, 'visibility') !== 'none') return false;
  return true;
}

const blobOf = (canvas, type, quality) => new Promise((done) => { canvas.toBlob(done, type, quality); });

/**
 * The picture as a small file: WebP, coarser until it is about LAST_VIEW_BYTES (JPEG where a browser writes no WebP).
 * Null when it cannot be made small enough: a picture four times the size is not worth keeping.
 */
export async function encodeLastView(canvas, toBlob = blobOf) {
  let last = null;
  for (const quality of canvas.width * canvas.height > 3_000_000 ? [0.5, 0.3, 0.15] : [0.75, 0.5, 0.3]) {
    last = await toBlob(canvas, 'image/webp', quality);
    if (!last) return null;
    if (last.type !== 'image/webp') { last = await toBlob(canvas, 'image/jpeg', 0.6); break; }
    if (last.size <= 1.5 * LAST_VIEW_BYTES) break;
  }
  return last && last.size <= 4 * LAST_VIEW_BYTES ? last : null;
}

/** Keeps one picture under `key` and forgets the oldest beyond `max`. Never throws; false when nothing was kept. */
export async function storeLastView(key, blob, { store = LAST_VIEW_STORE, max = LAST_VIEW_MAX, env = globalThis } = {}) {
  try {
    const s = await env.caches.open(store);
    await s.delete(key); // kept again: it becomes the newest
    await s.put(key, new Response(blob, { headers: { 'content-type': blob.type } }));
    env.localStorage.setItem(store, '1');
    for (const name of toForget((await s.keys()).map((k) => k.url), max)) await s.delete(name);
    return true;
  } catch { return false; } // the disk is full, storage is off, a private window
}

const watched = new WeakMap(); // map -> what keepLastView knows about it

/**
 * Keeps a picture of the base map each time the map has settled somewhere new, as long as only the base map shows.
 * createMap({lastView}) calls this; an app does not have to.
 * @param {import('maplibre-gl').Map} map
 * @param {{file: string, theme: string, layers: string[], store?: string, max?: number}} o
 *        layers: the ids of the base map's own layers. Anything else on the map must be hidden for a picture.
 */
export function keepLastView(map, { file, theme, layers, store = LAST_VIEW_STORE, max = LAST_VIEW_MAX }) {
  const state = { on: true, key: null, at: 0, busy: false, saved: null };
  const base = new Set(layers);
  watched.set(map, state);
  let styles = 0;
  map.on('style.load', () => { if (++styles > 1) state.on = false; }); // another look: its pictures are not ours to name
  map.on('idle', () => {
    if (!state.on || state.busy) return;
    try {
      const t0 = performance.now();
      const container = map.getContainer();
      const canvas = map.getCanvas();
      const width = container.clientWidth, height = container.clientHeight;
      if (!width || !height || !canvas.width || container.querySelector('.aitt-map-offline')) return;
      const c = map.getCenter();
      const key = lastViewKey({ center: [c.lng, c.lat], zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch(),
        width, height, ratio: canvas.width / width, file, theme });
      if (key === state.key || (state.key && t0 - state.at < SAVE_EVERY)) return;
      if (!baseMapOnly(map, base)) return;
      // The map's own drawing is only there until this frame is handed to the screen: copied now, made small later.
      const copy = document.createElement('canvas');
      copy.width = canvas.width; copy.height = canvas.height;
      copy.getContext('2d').drawImage(canvas, 0, 0);
      const grabMs = performance.now() - t0;
      Object.assign(state, { key, at: t0, busy: true });
      (globalThis.requestIdleCallback ?? setTimeout)(async () => {
        try {
          const t1 = performance.now();
          if (blank(copy)) return;
          const blob = await encodeLastView(copy);
          const t2 = performance.now();
          const kept = !!blob && await storeLastView(key, blob, { store, max });
          state.saved = { key, kept, bytes: blob?.size ?? 0, type: blob?.type ?? '', grabMs, encodeMs: t2 - t1, storeMs: performance.now() - t2 };
          try { performance.measure('aitt-last-view-save', { start: t1, end: performance.now(), detail: state.saved }); } catch { /* an older browser */ }
        } catch { /* no picture this time */ } finally { state.busy = false; }
      });
    } catch { /* the map goes on without a picture */ }
  });
}

/** True when a copied picture has nothing in it (the map's drawing was already gone): never kept. */
function blank(copy) {
  const small = document.createElement('canvas');
  small.width = small.height = 8;
  const g = small.getContext('2d');
  g.drawImage(copy, 0, 0, 8, 8);
  const px = g.getImageData(0, 0, 8, 8).data;
  for (let i = 3; i < px.length; i += 4) if (px[i] !== 0) return false;
  return true;
}

/** Stops keeping pictures of this map (its look changed). Pictures already kept stay. */
export function stopLastView(map) { const s = watched.get(map); if (s) s.on = false; }

/** What the last picture of this map cost: {key, kept, bytes, grabMs, encodeMs, storeMs}, or null before the first. */
export function lastViewSaved(map) { return watched.get(map)?.saved ?? null; }
