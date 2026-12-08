/**
 * See-through buildings (docs/3d-prd.md). In 3D nothing is lifted: route lines, crash dots, road names and route
 * shields stay on the ground, as on the flat map. A building that stands between the camera and one of them is drawn
 * see-through, so the data behind it stays in view. All other buildings stay solid.
 *
 * How: every building in the tile file has a number (its feature id). This file works out, on screen, which buildings
 * cover a piece of data, and marks those with the feature state `see`. The style (index.js) draws a marked building
 * in the faint layer and leaves it out of the solid ones. Loaded with the 3D code only.
 */
const CIRC = 40075016.686; // metres round the equator
const RAD = Math.PI / 180;
export const SEE = 'see';
export const CELL = 4; // the screen is checked in squares of 4 px
export const mercX = (lng) => (lng + 180) / 360;
export const mercY = (lat) => (1 - Math.log(Math.tan(Math.PI / 4 + (lat * RAD) / 2)) / Math.PI) / 2;

/** A line with a point at least every `step` metres, so it can follow the hills. */
export function densify(coords, step = 20) {
  const out = [];
  for (let i = 0; i < coords.length; i += 1) {
    const b = coords[i];
    if (i) {
      const a = coords[i - 1];
      const m = Math.hypot((b[0] - a[0]) * Math.cos(a[1] * RAD), b[1] - a[1]) * (CIRC / 360);
      const n = Math.min(2000, Math.ceil(m / step));
      for (let k = 1; k < n; k += 1) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
    }
    out.push(b);
  }
  return out;
}

/** The parts of the screen that hold data to keep in view: a grid of squares, each marked or not. */
export function makeMask(width, height, cell = CELL) {
  const w = Math.ceil(width / cell), h = Math.ceil(height / cell);
  const bits = new Uint8Array(w * h);
  const mask = { w, h, cell, bits, count: 0,
    box(x1, y1, x2, y2) {
      const a = Math.max(0, Math.floor(x1 / cell)), b = Math.min(w - 1, Math.floor(x2 / cell));
      const c = Math.max(0, Math.floor(y1 / cell)), d = Math.min(h - 1, Math.floor(y2 / cell));
      for (let y = c; y <= d; y += 1) for (let x = a; x <= b; x += 1) { if (!bits[y * w + x]) mask.count += 1; bits[y * w + x] = 1; }
    },
    disc(x, y, r) {
      const a = Math.max(0, Math.floor((x - r) / cell)), b = Math.min(w - 1, Math.floor((x + r) / cell));
      const c = Math.max(0, Math.floor((y - r) / cell)), d = Math.min(h - 1, Math.floor((y + r) / cell));
      for (let cy = c; cy <= d; cy += 1) for (let cx = a; cx <= b; cx += 1) {
        if (Math.hypot((cx + 0.5) * cell - x, (cy + 0.5) * cell - y) > r + cell * 0.5) continue;
        if (!bits[cy * w + cx]) mask.count += 1;
        bits[cy * w + cx] = 1;
      }
    },
    /** a line from a to b, r px to each side; the part off the screen is skipped */
    segment(ax, ay, bx, by, r) {
      let t0 = 0, t1 = 1;
      const dx = bx - ax, dy = by - ay;
      for (const [p, q] of [[-dx, ax + r], [dx, width + r - ax], [-dy, ay + r], [dy, height + r - ay]]) {
        if (p === 0) { if (q < 0) return; } else if (p < 0) t0 = Math.max(t0, q / p); else t1 = Math.min(t1, q / p);
      }
      if (t0 > t1) return;
      const n = Math.max(1, Math.ceil((Math.hypot(dx, dy) * (t1 - t0)) / cell));
      for (let i = 0; i <= n; i += 1) { const t = t0 + ((t1 - t0) * i) / n; mask.disc(ax + dx * t, ay + dy * t, r); }
    } };
  return mask;
}

const inRing = (x, y, r) => {
  let inside = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    if ((r[i + 1] > y) !== (r[j + 1] > y) && x < ((r[j] - r[i]) * (y - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) inside = !inside;
  }
  return inside;
};
const inQuad = (x, y, q) => {
  let sign = 0;
  for (let i = 0; i < 8; i += 2) {
    const j = (i + 2) % 8;
    const c = (q[j] - q[i]) * (y - q[i + 1]) - (q[j + 1] - q[i + 1]) * (x - q[i]);
    if (c !== 0) { if (sign && Math.sign(c) !== sign) return false; sign = Math.sign(c); }
  }
  return sign !== 0;
};

/**
 * Does a building, as it shows on screen, cover a marked square? `base` and `top` are its outline on screen at the
 * foot and at the roof (flat x, y lists, the same points in the same order). The shape on screen is the foot, the
 * roof and every wall between them.
 */
export function covers(mask, base, top) {
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const r of [base, top]) for (let i = 0; i < r.length; i += 2) {
    if (r[i] < x1) x1 = r[i]; if (r[i] > x2) x2 = r[i];
    if (r[i + 1] < y1) y1 = r[i + 1]; if (r[i + 1] > y2) y2 = r[i + 1];
  }
  const { w, h, cell, bits } = mask;
  const a = Math.max(0, Math.floor(x1 / cell)), b = Math.min(w - 1, Math.floor(x2 / cell));
  const c = Math.max(0, Math.floor(y1 / cell)), d = Math.min(h - 1, Math.floor(y2 / cell));
  const quad = new Float64Array(8);
  for (let cy = c; cy <= d; cy += 1) for (let cx = a; cx <= b; cx += 1) {
    if (!bits[cy * w + cx]) continue;
    const x = (cx + 0.5) * cell, y = (cy + 0.5) * cell;
    if (inRing(x, y, top) || inRing(x, y, base)) return true;
    for (let i = 0, j = base.length - 2; i < base.length; j = i, i += 2) {
      quad[0] = base[j]; quad[1] = base[j + 1]; quad[2] = base[i]; quad[3] = base[i + 1];
      quad[4] = top[i]; quad[5] = top[i + 1]; quad[6] = top[j]; quad[7] = top[j + 1];
      if (inQuad(x, y, quad)) return true;
    }
  }
  return false;
}

/** Screen position of a point given in world units (x, y 0..1, z as height), or null behind the camera. */
export function toScreen(m, x, y, z, width, height, out, at) {
  const cw = m[3] * x + m[7] * y + m[11] * z + m[15];
  if (cw <= 0) return false;
  out[at] = ((m[0] * x + m[4] * y + m[8] * z + m[12]) / cw * 0.5 + 0.5) * width;
  out[at + 1] = (0.5 - (m[1] * x + m[5] * y + m[9] * z + m[13]) / cw * 0.5) * height;
  return true;
}

/** Which labels count: road names and route shields of the basemap, and any label an app adds as data. */
export const isDataLabel = (layer, source) => layer.type === 'symbol' && (source?.type === 'geojson' || layer.sourceLayer === 'roads');

const FLAT = new Set(['background', 'fill', 'line', 'raster', 'hillshade', 'color-relief']); // drawn onto the ground
const running = new WeakMap();

/**
 * Keep the data in view on this map: start watching, and mark the buildings in the way as see-through.
 * @param {import('maplibre-gl').Map} map
 * @param {{source?: string, sourceLayer?: string, layer?: string, labels?: Function}} [o]
 * @returns {() => void} stop
 */
export function seeThrough(map, { source = 'buildings-3d', sourceLayer = 'building', layer = 'buildings-3d-see', labels = isDataLabel } = {}) {
  if (running.has(map)) return running.get(map);
  let pieces = null; // the buildings in the loaded tiles: { id, top, base, cx, cy, lat, ring (world x, y), elev }
  let heightsOld = true;
  let marked = new Set();
  let timer = 0, last = 0;
  const stats = { buildings: 0, seeThrough: 0, ms: 0, lines: 0, dots: 0, labels: 0 };

  const readBuildings = () => {
    pieces = [];
    if (!map.getSource(source)) return;
    for (const f of map.querySourceFeatures(source, { sourceLayer })) {
      if (f.id == null) continue;
      const top = Number(f.properties.top) || 0, base = Number(f.properties.base) || 0;
      for (const poly of f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates) {
        const outer = poly[0];
        const n = outer.length - 1; // the last point repeats the first
        if (n < 3) continue;
        const ring = new Float64Array(n * 2);
        let lng = 0, lat = 0;
        for (let i = 0; i < n; i += 1) { ring[i * 2] = mercX(outer[i][0]); ring[i * 2 + 1] = mercY(outer[i][1]); lng += outer[i][0]; lat += outer[i][1]; }
        pieces.push({ id: f.id, top, base, lng: lng / n, lat: lat / n, ring, elev: 0 });
      }
    }
    heightsOld = true;
  };
  const readHeights = () => {
    const ground = !!map.getTerrain();
    for (const p of pieces) p.elev = ground ? map.queryTerrainElevation([p.lng, p.lat]) ?? 0 : 0;
    heightsOld = false;
  };

  const dataLayers = () => {
    const lines = [], dots = [], names = new Set();
    for (const id of map.getLayersOrder()) {
      const l = map.getLayer(id);
      if (!l || map.getLayoutProperty(id, 'visibility') === 'none') continue;
      const src = map.getSource(l.source);
      if (l.type === 'symbol') { if (labels(l, src)) names.add(id); }
      else if (src?.type === 'geojson' && l.type === 'line') lines.push(id);
      else if (src?.type === 'geojson' && l.type === 'circle') dots.push(id);
    }
    return { lines, dots, names };
  };

  /** Mark on the mask the data now drawn: lines, dots and the labels MapLibre has placed. */
  const drawMask = (mask, m, width, height) => {
    const { lines, dots, names } = dataLayers();
    const ground = !!map.getTerrain();
    const pt = [0, 0];
    const project = (c) => toScreen(m, mercX(c[0]), mercY(c[1]), (ground ? map.queryTerrainElevation(c) ?? 0 : 0) / (CIRC * Math.cos(c[1] * RAD)), width, height, pt, 0);
    const num = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
    stats.lines = 0; stats.dots = 0; stats.labels = 0;
    if (lines.length) for (const f of map.queryRenderedFeatures({ layers: lines })) {
      const r = Math.max(2, num(f.layer?.paint?.['line-width'], 5) / 2);
      for (const line of f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.type === 'MultiLineString' ? f.geometry.coordinates : []) {
        let px = 0, py = 0, had = false;
        for (const c of densify(line)) {
          const ok = project(c);
          if (ok && had) mask.segment(px, py, pt[0], pt[1], r);
          had = ok; px = pt[0]; py = pt[1];
        }
        stats.lines += 1;
      }
    }
    if (dots.length) for (const f of map.queryRenderedFeatures({ layers: dots })) {
      const r = num(f.layer?.paint?.['circle-radius'], 8) + num(f.layer?.paint?.['circle-stroke-width'], 1);
      for (const c of f.geometry.type === 'Point' ? [f.geometry.coordinates] : f.geometry.type === 'MultiPoint' ? f.geometry.coordinates : []) {
        if (project(c)) { mask.disc(pt[0], pt[1], r); stats.dots += 1; }
      }
    }
    // Labels: MapLibre keeps the screen boxes of the labels it has placed. There is no public call for them, so this
    // reads its placement record; if a later MapLibre moves it, labels are left out and the rest still works.
    try {
      const placement = map.style.placement;
      const index = placement.collisionIndex;
      const pad = (index.grid.width - width) / 2;
      const wanted = new Map();
      const want = (key) => {
        let ok = wanted.get(key.bucketInstanceId);
        if (ok === undefined) {
          const q = placement.retainedQueryData[key.bucketInstanceId];
          ok = !!q && q.featureIndex.bucketLayerIDs[q.bucketIndex].some((id) => names.has(id));
          wanted.set(key.bucketInstanceId, ok);
        }
        return ok;
      };
      for (const g of [index.grid, index.ignoredGrid]) {
        for (let i = 0; i < g.boxKeys.length; i += 1) if (want(g.boxKeys[i])) { mask.box(g.bboxes[i * 4] - pad, g.bboxes[i * 4 + 1] - pad, g.bboxes[i * 4 + 2] - pad, g.bboxes[i * 4 + 3] - pad); stats.labels += 1; }
        for (let i = 0; i < g.circleKeys.length; i += 1) if (want(g.circleKeys[i])) mask.disc(g.circles[i * 3] - pad, g.circles[i * 3 + 1] - pad, g.circles[i * 3 + 2]);
      }
    } catch { /* no placement record: labels are not counted */ }
  };

  // The faint layer has to be drawn after every line and area, or a line behind it is not drawn at all (MapLibre
  // lays lines on the ground in batches, and a batch drawn after a building is hidden by it). Dots and labels stay above.
  const keepOrder = () => {
    if (!map.getLayer(layer)) return;
    const ids = map.getLayersOrder();
    let lastFlat = -1;
    ids.forEach((id, i) => { if (id !== layer && FLAT.has(map.getLayer(id)?.type)) lastFlat = i; });
    const at = ids.indexOf(layer);
    if (at < lastFlat) map.moveLayer(layer, ids[lastFlat + 1]);
  };

  const update = () => {
    timer = 0; last = performance.now();
    if (!map.style || !map.getSource(source)) return;
    keepOrder();
    if (!pieces) readBuildings();
    if (heightsOld) readHeights();
    const tr = map.transform ?? map._camera?.transform; // the camera: MapLibre 6 keeps it on its camera object
    if (!tr) return;
    const m = tr.getProjectionDataForCustomLayer?.(true)?.mainMatrix;
    const { width, height } = tr;
    const next = new Set();
    if (m && pieces.length) {
      const mask = makeMask(width, height);
      drawMask(mask, m, width, height);
      let base = new Float64Array(64), top = new Float64Array(64);
      if (mask.count) for (const p of pieces) {
        if (next.has(p.id)) continue;
        const n = p.ring.length;
        if (base.length < n) { base = new Float64Array(n * 2); top = new Float64Array(n * 2); }
        const k = 1 / (CIRC * Math.cos(p.lat * RAD));
        const zb = (p.elev + (p.base > 0 ? p.base : -10)) * k, zt = (p.elev + p.top) * k;
        let ok = true;
        for (let i = 0; i < n && ok; i += 2) ok = toScreen(m, p.ring[i], p.ring[i + 1], zb, width, height, base, i) && toScreen(m, p.ring[i], p.ring[i + 1], zt, width, height, top, i);
        if (ok && covers(mask, base.subarray(0, n), top.subarray(0, n))) next.add(p.id);
      }
    }
    for (const id of marked) if (!next.has(id)) map.removeFeatureState({ source, sourceLayer, id }, SEE);
    for (const id of next) if (!marked.has(id)) map.setFeatureState({ source, sourceLayer, id }, { [SEE]: true });
    marked = next;
    stats.buildings = new Set(pieces.map((p) => p.id)).size; stats.seeThrough = next.size; stats.ms = Math.round(performance.now() - last);
  };
  // while the map moves: at most 8 times a second; once more when it comes to rest
  const soon = () => { if (!timer) timer = setTimeout(update, Math.max(0, 120 - (performance.now() - last))); };
  const onSource = (e) => {
    if (e.sourceId === source) { if (e.tile || e.sourceDataType === 'content') { pieces = null; soon(); } }
    else if (e.dataType === 'source' && (map.getSource(e.sourceId)?.type === 'geojson' || map.getTerrain()?.source === e.sourceId)) { if (map.getTerrain()?.source === e.sourceId) heightsOld = true; soon(); }
  };
  const onTerrain = () => { heightsOld = true; soon(); };
  const onStyle = () => { if (!map.getSource(source)) { marked = new Set(); pieces = null; } soon(); };
  map.on('move', soon); map.on('idle', soon); map.on('sourcedata', onSource); map.on('terrain', onTerrain); map.on('styledata', onStyle); map.on('aitt:layers', soon);
  const stop = () => {
    clearTimeout(timer);
    map.off('move', soon); map.off('idle', soon); map.off('sourcedata', onSource); map.off('terrain', onTerrain); map.off('styledata', onStyle); map.off('aitt:layers', soon);
    if (map.getSource(source)) for (const id of marked) map.removeFeatureState({ source, sourceLayer, id }, SEE);
    running.delete(map);
  };
  stop.stats = stats;
  stop.now = update;
  running.set(map, stop);
  soon();
  return stop;
}
