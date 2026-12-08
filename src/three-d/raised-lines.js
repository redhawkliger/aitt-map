/**
 * Raised lines (docs/3d-prd.md): in 3D with real ground, MapLibre lays a line on the ground and then draws the
 * buildings over it, so a route line vanishes behind them. This draws every GeoJSON line layer (the apps' data lines)
 * once more, after the buildings, following the ground but never hidden by a building. Basemap roads are left alone.
 * It is part of the 3D code: loaded only when 3D is switched on, and it does nothing while the ground is flat.
 */
const CIRC = 2 * Math.PI * 6371008.8; // metres round the Earth
const RAD = Math.PI / 180;
export const RAISED = '-raised';
const STEP_M = 20; // a line gets a point at least every 20 m, so it follows the hills
const MAX_POINTS = 150000;

/** Longitude/latitude to MapLibre's 0..1 world square. */
export const mercX = (lng) => (lng + 180) / 360;
export const mercY = (lat) => 0.5 - Math.log(Math.tan(Math.PI / 4 + (lat * RAD) / 2)) / (2 * Math.PI);
const metres = (a, b) => { // good enough for spacing points
  const k = Math.cos(((a[1] + b[1]) / 2) * RAD);
  return Math.hypot((b[0] - a[0]) * k, b[1] - a[1]) * RAD * 6371008.8;
};

/** Every line of a GeoJSON object as { coords: [lng, lat][], properties }. Polygons and points are left out. */
export function linesOf(geojson) {
  const out = [];
  const take = (g, properties) => {
    if (!g) return;
    if (g.type === 'LineString') out.push({ coords: g.coordinates, properties });
    else if (g.type === 'MultiLineString') for (const c of g.coordinates) out.push({ coords: c, properties });
    else if (g.type === 'GeometryCollection') for (const x of g.geometries) take(x, properties);
  };
  const walk = (o) => {
    if (!o) return;
    if (o.type === 'FeatureCollection') o.features.forEach(walk);
    else if (o.type === 'Feature') take(o.geometry, o.properties ?? {});
    else take(o, {});
  };
  walk(geojson);
  return out.filter((l) => Array.isArray(l.coords) && l.coords.length > 1);
}

/** Add points so no stretch is longer than `step` metres; repeated points are dropped. */
export function densify(coords, step = STEP_M) {
  const out = [];
  for (let i = 0; i < coords.length; i += 1) {
    const b = coords[i];
    const a = out[out.length - 1];
    if (!a) { out.push([b[0], b[1]]); continue; }
    const d = metres(a, b);
    if (d === 0) continue;
    const n = Math.ceil(d / step);
    for (let k = 1; k <= n; k += 1) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  }
  return out;
}

/**
 * Work out a paint value for one feature. Covers what the data layers use: a plain value, match, step and a linear
 * interpolate, on a property. Anything else gives `fallback`.
 */
export function paintValue(expr, properties, fallback) {
  if (!Array.isArray(expr)) return expr ?? fallback;
  const input = (e) => {
    if (!Array.isArray(e)) return e;
    if (e[0] === 'get') return properties?.[e[1]];
    if (e[0] === 'to-number' || e[0] === 'number') { const v = Number(input(e[1])); return Number.isFinite(v) ? v : (e.length > 2 ? input(e[2]) : 0); }
    if (e[0] === 'to-string' || e[0] === 'string') return String(input(e[1]) ?? '');
    if (e[0] === 'coalesce') { for (const x of e.slice(1)) { const v = input(x); if (v != null) return v; } return undefined; }
    return undefined;
  };
  const [op] = expr;
  if (op === 'match') {
    const v = input(expr[1]);
    for (let i = 2; i < expr.length - 1; i += 2) if ([].concat(expr[i]).includes(v)) return paintValue(expr[i + 1], properties, fallback);
    return paintValue(expr[expr.length - 1], properties, fallback);
  }
  if (op === 'step') {
    const v = input(expr[1]);
    let out = expr[2];
    for (let i = 3; i < expr.length - 1; i += 2) if (v >= expr[i]) out = expr[i + 1];
    return paintValue(out, properties, fallback);
  }
  if (op === 'interpolate' && expr[1]?.[0] === 'linear') {
    const v = input(expr[2]);
    const stops = expr.slice(3);
    if (typeof v !== 'number' || Number.isNaN(v) || typeof stops[1] !== 'number') return fallback;
    if (v <= stops[0]) return stops[1];
    for (let i = 2; i < stops.length; i += 2) {
      if (v <= stops[i]) return stops[i - 1] + ((stops[i + 1] - stops[i - 1]) * (v - stops[i - 2])) / (stops[i] - stops[i - 2]);
    }
    return stops[stops.length - 1];
  }
  return fallback;
}

let ctx2d;
const colorCache = new Map();
/** Any CSS colour to [r, g, b, a], each 0..1. */
function rgba(css) {
  if (colorCache.has(css)) return colorCache.get(css);
  ctx2d ??= Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
  ctx2d.clearRect(0, 0, 1, 1);
  ctx2d.fillStyle = '#000';
  ctx2d.fillStyle = String(css);
  ctx2d.fillRect(0, 0, 1, 1);
  const d = ctx2d.getImageData(0, 0, 1, 1).data;
  const out = [d[0] / 255, d[1] / 255, d[2] / 255, d[3] / 255];
  colorCache.set(css, out);
  return out;
}

const VERT = `#version 300 es
in vec3 a_prev; in vec3 a_pos; in vec3 a_next; in float a_side; in float a_width; in vec4 a_color;
uniform mat4 u_matrix; uniform float u_px; // u_px: one screen pixel at the map centre, in world units
out float v_side; out float v_hw; out vec4 v_color;
void main() {
  // The line is widened on the ground, as MapLibre's own lines are, so it narrows with distance when the map is tilted.
  vec2 d1 = a_pos.xy - a_prev.xy, d2 = a_next.xy - a_pos.xy;
  float l1 = length(d1), l2 = length(d2);
  d1 = l1 > 0.0 ? d1 / l1 : (l2 > 0.0 ? d2 / l2 : vec2(1.0, 0.0));
  d2 = l2 > 0.0 ? d2 / l2 : d1;
  vec2 t = d1 + d2;
  t = length(t) > 1e-3 ? normalize(t) : d1;
  vec2 n = vec2(-t.y, t.x);
  float hw = a_width * 0.5 + 0.5;
  float len = hw / max(dot(n, vec2(-d1.y, d1.x)), 0.5);
  gl_Position = u_matrix * vec4(a_pos.xy + n * len * a_side * u_px, a_pos.z, 1.0);
  v_side = a_side; v_hw = hw; v_color = a_color;
}`;
const FRAG = `#version 300 es
precision mediump float;
in float v_side; in float v_hw; in vec4 v_color;
uniform float u_opacity;
out vec4 o;
void main() {
  float a = clamp(v_hw - abs(v_side) * v_hw, 0.0, 1.0) * v_color.a * u_opacity;
  o = vec4(v_color.rgb * a, a);
}`;

const STRIDE = 15; // prev xyz, pos xyz, next xyz, side, width, rgba

/** One MapLibre custom layer that redraws the line layer `nativeId` above the buildings. */
function raisedLayer(nativeId) {
  let map; let gl; let prog; let vao; let vbuf; let ibuf; let loc;
  let lines = []; // { pts: [lng, lat][], properties }
  let anchor = [0, 0]; let count = 0; let verts = null;
  let paintKey = ''; let dirty = true; let last = 0; let timer = 0; let loadedFor = null;
  const sourceId = () => map.getLayer(nativeId)?.source;

  const load = async () => {
    const src = map.getSource(sourceId());
    if (!src?.getData) return;
    const token = (loadedFor = {});
    let data;
    try { data = await src.getData(); } catch { return; }
    if (token !== loadedFor || !map) return;
    let raw = linesOf(data);
    const total = raw.reduce((s, l) => s + l.coords.reduce((d, c, i) => (i ? d + metres(l.coords[i - 1], c) : 0), 0), 0);
    const step = Math.max(STEP_M, total / MAX_POINTS);
    lines = raw.map((l) => ({ pts: densify(l.coords, step), properties: l.properties })).filter((l) => l.pts.length > 1);
    raw = null;
    const first = lines[0]?.pts[0];
    anchor = first ? [mercX(first[0]), mercY(first[1])] : [0, 0];
    paintKey = ''; dirty = true;
    map.triggerRepaint();
  };

  // Fill the vertex buffer: positions (with the ground height as it is drawn now), colours and widths.
  const build = () => {
    const color = map.getPaintProperty(nativeId, 'line-color');
    const width = map.getPaintProperty(nativeId, 'line-width');
    const n = lines.reduce((s, l) => s + l.pts.length, 0);
    verts = new Float32Array(n * 2 * STRIDE);
    const index = new Uint32Array(Math.max(0, n - lines.length) * 6);
    const ground = !!map.getTerrain();
    let v = 0; let ix = 0; let base = 0;
    for (const l of lines) {
      const c = rgba(paintValue(color, l.properties, '#000000') ?? '#000000');
      const w = Number(paintValue(width, l.properties, 1)) || 1;
      const xyz = new Float64Array(l.pts.length * 3);
      l.pts.forEach((p, i) => {
        const h = ground ? map.queryTerrainElevation(p) ?? 0 : 0;
        xyz[i * 3] = mercX(p[0]) - anchor[0]; xyz[i * 3 + 1] = mercY(p[1]) - anchor[1]; xyz[i * 3 + 2] = h / (CIRC * Math.cos(p[1] * RAD));
      });
      for (let i = 0; i < l.pts.length; i += 1) {
        const a = Math.max(0, i - 1) * 3; const p = i * 3; const b = Math.min(l.pts.length - 1, i + 1) * 3;
        for (const side of [-1, 1]) {
          verts.set([xyz[a], xyz[a + 1], xyz[a + 2], xyz[p], xyz[p + 1], xyz[p + 2], xyz[b], xyz[b + 1], xyz[b + 2], side, w, c[0], c[1], c[2], c[3]], v);
          v += STRIDE;
        }
        if (i < l.pts.length - 1) { const q = base + i * 2; index.set([q, q + 1, q + 2, q + 1, q + 3, q + 2], ix); ix += 6; }
      }
      base += l.pts.length * 2;
    }
    count = ix;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbuf);
    gl.bufferData(gl.ARRAY_BUFFER, verts, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibuf);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.DYNAMIC_DRAW);
    gl.bindVertexArray(null);
    paintKey = JSON.stringify([color, width]);
    dirty = false; last = performance.now();
  };

  const onData = (e) => {
    if (e.dataType !== 'source') return;
    if (e.sourceId === sourceId() && e.sourceDataType !== 'visibility' && !e.tile) load();
    else if (e.sourceId === map.getTerrain()?.source) dirty = true; // new ground heights arrived
  };
  const onMove = () => { dirty = true; };

  return {
    id: nativeId + RAISED, type: 'custom', renderingMode: '2d',
    onAdd(m, g) {
      map = m; gl = g;
      const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(`raised lines: ${gl.getShaderInfoLog(s)}`); return s; };
      prog = gl.createProgram();
      gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(`raised lines: ${gl.getProgramInfoLog(prog)}`);
      loc = Object.fromEntries(['u_matrix', 'u_px', 'u_opacity'].map((u) => [u, gl.getUniformLocation(prog, u)]));
      vao = gl.createVertexArray(); vbuf = gl.createBuffer(); ibuf = gl.createBuffer();
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, vbuf);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibuf);
      let off = 0;
      for (const [name, size] of [['a_prev', 3], ['a_pos', 3], ['a_next', 3], ['a_side', 1], ['a_width', 1], ['a_color', 4]]) {
        const at = gl.getAttribLocation(prog, name);
        if (at >= 0) { gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, size, gl.FLOAT, false, STRIDE * 4, off * 4); }
        off += size;
      }
      gl.bindVertexArray(null);
      map.on('data', onData); map.on('moveend', onMove); map.on('terrain', onMove);
      load();
    },
    onRemove() {
      map.off('data', onData); map.off('moveend', onMove); map.off('terrain', onMove);
      clearTimeout(timer);
      gl.deleteProgram(prog); gl.deleteBuffer(vbuf); gl.deleteBuffer(ibuf); gl.deleteVertexArray(vao);
      map = null; loadedFor = null;
    },
    render(g, args) {
      const native = map.getLayer(nativeId);
      if (!native || !lines.length || map.getLayoutProperty(nativeId, 'visibility') === 'none') return;
      if (map.getZoom() < (native.minzoom ?? 0) || map.getZoom() >= (native.maxzoom ?? 25)) return;
      const key = JSON.stringify([map.getPaintProperty(nativeId, 'line-color'), map.getPaintProperty(nativeId, 'line-width')]);
      const now = performance.now();
      if (!verts || key !== paintKey || (dirty && now - last > 250)) build();
      else if (dirty) { clearTimeout(timer); timer = setTimeout(() => map?.triggerRepaint(), 260); } // heights are refreshed at most 4 times a second
      if (!count) return;
      const m = args.defaultProjectionData.mainMatrix;
      const mat = new Float32Array(16);
      for (let i = 0; i < 16; i += 1) mat[i] = m[i];
      for (let r = 0; r < 4; r += 1) mat[12 + r] = m[r] * anchor[0] + m[4 + r] * anchor[1] + m[12 + r]; // move the origin to the line: keeps full precision
      const opacity = map.getPaintProperty(nativeId, 'line-opacity');
      gl.useProgram(prog);
      gl.uniformMatrix4fv(loc.u_matrix, false, mat);
      gl.uniform1f(loc.u_px, 1 / (512 * 2 ** map.getZoom()));
      gl.uniform1f(loc.u_opacity, typeof opacity === 'number' ? opacity : 1);
      gl.disable(gl.DEPTH_TEST); gl.disable(gl.STENCIL_TEST); gl.disable(gl.CULL_FACE);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.bindVertexArray(vao);
      gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, 0);
      gl.bindVertexArray(null);
    },
  };
}

const watching = new WeakMap();
// MapLibre's own copy of a raised line stays on the map, so clicks and the panel work as before, but is blurred away
// to nothing: otherwise the line would be drawn twice where no building stands in front. The odd number marks it as ours.
export const HIDE_BLUR = 98765;
const hide = (map, id, on) => {
  const now = map.getPaintProperty(id, 'line-blur');
  if (on ? now === HIDE_BLUR : now !== HIDE_BLUR) return;
  // At once, with no fade: on 3D ground MapLibre keeps the first frame of a fade as its picture of the ground.
  map.setPaintProperty(id, 'line-blur-transition', { duration: 0, delay: 0 });
  map.setPaintProperty(id, 'line-blur', on ? HIDE_BLUR : undefined);
};
const dataLines = (map) => map.getLayersOrder().filter((id) => { const l = map.getLayer(id); return l?.type === 'line' && map.getSource(l.source)?.type === 'geojson'; });
/**
 * Keep every GeoJSON line layer drawn above the buildings while the map has 3D ground. Call once per map (enter3D
 * does): it follows layers being added, removed, hidden and restyled, and takes its layers away when the ground goes
 * flat again. Returns a function that stops it.
 */
export function raiseLines(map) {
  if (watching.has(map)) return watching.get(map);
  let busy = false;
  const sync = () => {
    if (busy || !map.style) return;
    busy = true;
    try {
      const order = map.getLayersOrder();
      const all = dataLines(map);
      const want = map.getTerrain() ? all : [];
      for (const id of all) hide(map, id, want.includes(id));
      for (const id of order) if (id.endsWith(RAISED) && map.getLayer(id)?.type === 'custom' && !want.includes(id.slice(0, -RAISED.length))) map.removeLayer(id);
      for (const id of want) {
        const now = map.getLayersOrder();
        const above = now[now.indexOf(id) + 1];
        if (above === id + RAISED) continue;
        if (map.getLayer(id + RAISED)) map.moveLayer(id + RAISED, above); else map.addLayer(raisedLayer(id), above);
      }
    } catch { /* the style is mid-swap: the next styledata event runs this again */ } finally { busy = false; }
  };
  const events = ['styledata', 'terrain', 'aitt:layers'];
  for (const e of events) map.on(e, sync);
  const stop = () => {
    for (const e of events) map.off(e, sync);
    try {
      for (const id of map.getLayersOrder()) if (id.endsWith(RAISED) && map.getLayer(id)?.type === 'custom') map.removeLayer(id);
      for (const id of dataLines(map)) hide(map, id, false);
    } catch { /* the map is gone */ }
    watching.delete(map);
  };
  watching.set(map, stop);
  sync();
  return stop;
}
