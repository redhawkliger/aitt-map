/**
 * The camera for a page that shows data on the map (a crash profile): the map looks at the data, not the other way
 * round. Two views:
 *   flat    straight down. The data is framed; the person may pan and zoom, never rotate or tilt.
 *   tilted  for 3D columns. The data is framed at a fixed tilt and direction and the view is locked: the person can
 *           only zoom in and out, about the middle of the view, within a few levels of the framed zoom.
 * Call flat() or tilted() again with other points (the crashes just picked) and the view moves to them.
 *
 * A point is [lon, lat] or [lon, lat, height in metres] (the top of a column), so tall columns stay in view.
 */
const EARTH = 40075016.686; // metres round the equator
const WORLD = 512; // MapLibre's world size in pixels at zoom 0
const rad = (d) => (d * Math.PI) / 180;

const worldX = (lon) => ((lon + 180) / 360) * WORLD;
const worldY = (lat) => (0.5 - Math.log(Math.tan(Math.PI / 4 + rad(lat) / 2)) / (2 * Math.PI)) * WORLD;
const lonOf = (x) => (x / WORLD) * 360 - 180;
const latOf = (y) => (Math.atan(Math.exp((0.5 - y / WORLD) * 2 * Math.PI)) * 2 - Math.PI / 2) * (180 / Math.PI);

const sides = (p) => (typeof p === 'number' ? { top: p, right: p, bottom: p, left: p } : { top: 0, right: 0, bottom: 0, left: 0, ...p });

/**
 * The centre and zoom at which every point is inside the map's box (less the padding), seen at `pitch` and `bearing`.
 * Worked out with the camera's own geometry, so nothing has to be drawn first. Exported for tests.
 * @param {[number, number, number?][]} points
 * @param {{width: number, height: number, pitch?: number, bearing?: number, padding?: number|object, maxZoom?: number, fov?: number}} o
 *        fov: the camera's vertical field of view in degrees (MapLibre's default is 36.87).
 * @returns {{center: [number, number], zoom: number}|null}  null when there are no points or the box has no size
 */
export function fitView(points, { width, height, pitch = 0, bearing = 0, padding = 0, maxZoom = 17.5, fov = 36.87 }) {
  const pts = (points ?? []).filter((p) => Number.isFinite(p?.[0]) && Number.isFinite(p?.[1]));
  if (!pts.length || !(width > 0) || !(height > 0)) return null;
  const pad = sides(padding);
  const box = { l: pad.left, r: width - pad.right, t: pad.top, b: height - pad.bottom };
  if (box.r - box.l < 20 || box.b - box.t < 20) return null;
  const t = rad(pitch); const b = rad(bearing);
  const [sinT, cosT, sinB, cosB] = [Math.sin(t), Math.cos(t), Math.sin(b), Math.cos(b)];
  const x0 = pts.reduce((s, p) => s + worldX(p[0]), 0) / pts.length;
  const y0 = pts.reduce((s, p) => s + worldY(p[1]), 0) / pts.length;
  // Each point on the ground, in zoom-0 pixels: x to the right of the screen, y up the screen, z above the ground.
  // A point with a height counts twice: its foot and its top.
  const ground = pts.flatMap((p) => {
    const e = worldX(p[0]) - x0; const n = y0 - worldY(p[1]);
    const at = [e * cosB - n * sinB, e * sinB + n * cosB];
    const z = p[2] > 0 ? p[2] / ((EARTH * Math.cos(rad(p[1]))) / WORLD) : 0;
    return z ? [[...at, 0], [...at, z]] : [[...at, 0]];
  });
  const d = height / 2 / Math.tan(rad(fov) / 2); // camera to the centre of the view, in pixels
  // Where the points land on screen with the camera looking at (cx, cy) at scale s; null when one is behind the camera.
  const screen = (cx, cy, s) => {
    let [l, r, top, bot] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const [gx, gy, gz] of ground) {
      const [x, y, z] = [(gx - cx) * s, (gy - cy) * s, gz * s];
      const depth = y * sinT - z * cosT + d;
      if (depth < d * 0.15) return null;
      const px = width / 2 + (x * d) / depth; const py = height / 2 - ((y * cosT + z * sinT) * d) / depth;
      l = Math.min(l, px); r = Math.max(r, px); top = Math.min(top, py); bot = Math.max(bot, py);
    }
    return { l, r, t: top, b: bot };
  };
  const sMax = 2 ** maxZoom;
  // The largest scale at which `ok` holds (it holds when zoomed far out and fails from some scale on).
  const largest = (ok) => {
    let [lo, hi] = [2 ** -2, sMax];
    if (ok(hi)) return hi;
    for (let i = 0; i < 40; i++) { const mid = Math.sqrt(lo * hi); if (ok(mid)) lo = mid; else hi = mid; }
    return lo;
  };
  let cx = (Math.min(...ground.map((g) => g[0])) + Math.max(...ground.map((g) => g[0]))) / 2;
  let cy = (Math.min(...ground.map((g) => g[1])) + Math.max(...ground.map((g) => g[1]))) / 2;
  let s = sMax;
  // Size first, then slide the camera so the data sits in the middle of the free area; a tilt moves things, so repeat.
  for (let i = 0; i < 6; i++) {
    s = largest((k) => { const q = screen(cx, cy, k); return q && q.r - q.l <= box.r - box.l && q.b - q.t <= box.b - box.t; });
    const q = screen(cx, cy, s);
    cx += ((q.l + q.r) / 2 - (box.l + box.r) / 2) / s;
    cy -= ((q.t + q.b) / 2 - (box.t + box.b) / 2) / (s * cosT);
  }
  s = largest((k) => { const q = screen(cx, cy, k); return q && q.l >= box.l - 0.5 && q.r <= box.r + 0.5 && q.t >= box.t - 0.5 && q.b <= box.b + 0.5; });
  const e = cx * cosB + cy * sinB; const n = -cx * sinB + cy * cosB;
  return { center: [lonOf(x0 + e), latOf(y0 - n)], zoom: Math.log2(s) };
}

/**
 * @param {import('maplibre-gl').Map} map
 * @param {{pitch?: number, padding?: number|{top?: number, right?: number, bottom?: number, left?: number},
 *          maxZoom?: number, zoomOut?: number, zoomIn?: number, duration?: number}} [defaults]
 *        pitch: the tilt of the tilted view, in degrees (55). padding: room kept free round the data, in pixels;
 *        give the side a legend or panel covers more. maxZoom: the closest the framing goes (one crash is not
 *        shown from 3 feet away). zoomOut, zoomIn: how many zoom levels the person may leave the framed zoom in
 *        the tilted view. duration: of the move to new data, in ms.
 * @returns {{flat: Function, tilted: Function, refit: Function, release: Function, readonly mode: 'flat'|'tilted'|null}}
 *        flat(points, {bearing, padding, animate}) and tilted(points, {bearing, pitch, padding, animate}) frame the
 *        points and return false when they cannot (no points). refit() goes back to the framed view after the person
 *        zoomed. release() gives the map back every movement and removes the listeners.
 */
export function dataView(map, defaults = {}) {
  const base = { pitch: 55, padding: 56, maxZoom: 17.5, zoomOut: 1.25, zoomIn: 3, duration: 700, ...defaults };
  const free = { minZoom: map.getMinZoom(), maxZoom: map.getMaxZoom() };
  let mode = null;
  let last = null; // what is framed now, so it can be framed again when the map's box changes size
  let turn = 0; // only the newest move sets the zoom limits when it ends

  // Zoom keys in the locked view (the map's own keyboard handler also pans and rotates, so it is off there).
  const keys = (e) => {
    if (mode !== 'tilted' || e.ctrlKey || e.metaKey || e.altKey) return;
    const step = e.key === '+' || e.key === '=' ? 1 : e.key === '-' || e.key === '_' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    map.easeTo({ zoom: map.getZoom() + step, duration: 250 });
  };
  map.getCanvas().addEventListener('keydown', keys);

  function hands(next) {
    map.dragRotate.disable(); map.touchPitch.disable();
    map.setMinZoom(free.minZoom); map.setMaxZoom(free.maxZoom); // the limits of the view before must not stop the move
    // Off first: MapLibre ignores enable({around}) on a handler that is already on.
    map.scrollZoom.disable(); map.touchZoomRotate.disable();
    if (next === 'tilted') {
      map.dragPan.disable(); map.doubleClickZoom.disable(); map.boxZoom.disable(); map.keyboard.disable();
      map.scrollZoom.enable({ around: 'center' }); map.touchZoomRotate.enable({ around: 'center' });
    } else {
      map.dragPan.enable(); map.doubleClickZoom.enable(); map.boxZoom.enable(); map.keyboard.enable();
      map.keyboard.disableRotation();
      map.scrollZoom.enable(); map.touchZoomRotate.enable();
    }
    map.touchZoomRotate.disableRotation();
    mode = next;
  }

  function frame(next, points, o = {}, animate = true) {
    const pitch = next === 'tilted' ? o.pitch ?? base.pitch : 0;
    const bearing = o.bearing ?? 0;
    last = { next, points, o };
    const c = map.getContainer();
    const cam = fitView(points, { width: c.clientWidth, height: c.clientHeight, pitch, bearing,
      padding: o.padding ?? base.padding, maxZoom: o.maxZoom ?? base.maxZoom, fov: map.getVerticalFieldOfView?.() });
    // No points: nothing to show. A box with no size (a hidden tab): framed when it gets one (the resize below).
    if (!cam) return false;
    const mine = ++turn;
    hands(next);
    if (pitch > map.getMaxPitch()) map.setMaxPitch(pitch);
    const view = { ...cam, pitch, bearing };
    const limit = () => {
      if (mine !== turn || mode !== 'tilted') return;
      map.setMinZoom(Math.max(free.minZoom, cam.zoom - base.zoomOut)); map.setMaxZoom(Math.min(free.maxZoom, cam.zoom + base.zoomIn));
    };
    if (animate && base.duration > 0) { map.once('moveend', limit); map.easeTo({ ...view, duration: base.duration }); } else { map.jumpTo(view); limit(); }
    return true;
  }

  const resized = () => { if (last) frame(last.next, last.points, last.o, false); };
  map.on('resize', resized);

  return {
    get mode() { return mode; },
    flat: (points, o) => frame('flat', points, o, o?.animate ?? true),
    tilted: (points, o) => frame('tilted', points, o, o?.animate ?? true),
    refit: (animate = true) => (last ? frame(last.next, last.points, last.o, animate) : false),
    release() {
      turn++; last = null; mode = null;
      map.off('resize', resized);
      map.getCanvas().removeEventListener('keydown', keys);
      map.setMinZoom(free.minZoom); map.setMaxZoom(free.maxZoom);
      map.dragPan.enable(); map.doubleClickZoom.enable(); map.boxZoom.enable(); map.keyboard.enable(); map.keyboard.enableRotation();
      map.scrollZoom.enable(); map.touchZoomRotate.enable(); map.touchZoomRotate.enableRotation();
      map.dragRotate.enable(); map.touchPitch.enable();
    },
  };
}
