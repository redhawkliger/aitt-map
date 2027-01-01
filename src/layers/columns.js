/**
 * 3D columns: a count at a place (crashes at an intersection), as a round column made of stacked slabs (one slab per
 * category: severity, year...). Drawn round enough to look round (64 sides), solid, with a soft shadow on the ground so
 * a column stands on the road instead of floating over it.
 *
 * Make the map with createMap({ smooth: true }): without it the edges of any 3D shape are jagged.
 *
 *   addDataLayer(map, columnsLayer({ id: 'columns', name: 'Crashes by place', columns }));
 *   setLayerData(map, 'columns', columnsData(columns));      // new data later
 *
 * A column: { lon, lat, radius (metres), slabs: [{ height (metres), color, ...your own properties }], ...your own }
 * Slabs are stacked in the order given, first at the bottom. Your own properties come back on a hover or click.
 */
export const COLUMN_SIDES = 64;
// The shadow under a column: dark ink, mostly see-through. The see-through part is in the colour, not in
// fill-opacity, because the layer registry sets that from the layer's own opacity slider.
const GROUND = 'rgba(20, 24, 28, 0.05)';

/** The outline of a round column: a polygon ring of `sides` points, `radius` metres round [lon, lat]. */
export function columnRing(lon, lat, radius, sides = COLUMN_SIDES) {
  const dLat = radius / 111320; const dLon = radius / (111320 * Math.cos((lat * Math.PI) / 180));
  const ring = Array.from({ length: sides }, (_, i) => {
    const a = (i / sides) * Math.PI * 2;
    return [lon + Math.cos(a) * dLon, lat + Math.sin(a) * dLat];
  });
  return [[...ring, ring[0]]];
}

/**
 * The GeoJSON for a set of columns (for setLayerData).
 * @param {{lon: number, lat: number, radius?: number, slabs: {height: number, color: string}[]}[]} columns
 * @param {{gap?: number, shadow?: boolean, outline?: {color: string, width?: number, height?: number}}} [o]
 *        gap: metres of air between two slabs of one column (0: none).
 *        outline: a rim in this colour round the foot, round the top and between two slabs. MapLibre cannot outline a
 *        3D shape, so a rim is a thin ring a little wider than the column (width: how much wider, as a share of the
 *        radius, 0.08; height: how thick, in metres, a tenth of the radius). The top of the column keeps its colour.
 */
export function columnsData(columns, { gap = 0, shadow = true, outline = null } = {}) {
  const features = [];
  for (const { lon, lat, radius = 12, slabs = [], ...own } of columns ?? []) {
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
    const stack = slabs.filter((s) => s.height > 0);
    if (!stack.length) continue;
    // Three discs of shadow, one inside the other, so it is darker near the column: a soft edge without a blur.
    if (shadow) for (const k of [2.1, 1.7, 1.35]) features.push({ type: 'Feature', properties: { part: 'ground' },
      geometry: { type: 'Polygon', coordinates: columnRing(lon, lat, radius * k) } });
    const ring = columnRing(lon, lat, radius);
    const rims = [];
    // A ring with a hole: its outer edge stands out from the column, its inner edge is hidden just inside the wall.
    const rimRing = outline ? [columnRing(lon, lat, radius * (1 + (outline.width ?? 0.08)))[0], columnRing(lon, lat, radius * 0.97)[0].slice().reverse()] : null;
    const thick = outline ? outline.height ?? radius * 0.1 : 0;
    const rim = (at) => rims.push({ type: 'Feature', geometry: { type: 'Polygon', coordinates: rimRing },
      properties: { part: 'rim', color: outline.color, base: Math.max(0, at - thick / 2), top: at + thick / 2 } });
    if (outline) rim(0);
    let base = 0;
    for (const { height, color, ...slab } of stack) {
      features.push({ type: 'Feature', geometry: { type: 'Polygon', coordinates: ring },
        properties: { ...own, ...slab, part: 'slab', color, base: base + (base ? gap : 0), top: base + height } });
      base += height;
      if (outline) rim(base);
    }
    features.push(...rims);
  }
  return { type: 'FeatureCollection', features };
}

/** The top of every column as [lon, lat, height], for dataView().tilted() so tall columns stay in view. */
export const columnTops = (columns) => (columns ?? []).filter((c) => Number.isFinite(c.lon) && Number.isFinite(c.lat))
  .map((c) => [c.lon, c.lat, (c.slabs ?? []).reduce((h, s) => h + Math.max(0, s.height || 0), 0)]);

/**
 * A layer for addDataLayer. Map layer ids: `${id}` (the columns: use it for hover and click) and `${id}-ground`.
 * @param {{id: string, name: string, columns?: object[], gap?: number, shadow?: boolean, visible?: boolean,
 *          outline?: {color: string, width?: number, height?: number}}} o
 *        outline: see columnsData; give setLayerData the same outline (columnsData(columns, { outline })).
 */
export function columnsLayer({ id, name, columns = [], gap = 0, shadow = true, visible = true, outline = null }) {
  return { id, name, group: 'data', visible,
    source: { type: 'geojson', data: columnsData(columns, { gap, shadow, outline }) },
    layers: [
      { id: `${id}-ground`, type: 'fill', source: id, filter: ['==', ['get', 'part'], 'ground'],
        paint: { 'fill-color': GROUND, 'fill-antialias': true } },
      // Solid, not see-through: a see-through column shows its own far side and the slabs under it, which muddies
      // the colours people read the legend by.
      // The rims are in the same layer as the slabs, so the nearer of the two is the one seen.
      { id, type: 'fill-extrusion', source: id, filter: outline ? ['in', ['get', 'part'], ['literal', ['slab', 'rim']]] : ['==', ['get', 'part'], 'slab'],
        paint: { 'fill-extrusion-color': ['get', 'color'], 'fill-extrusion-base': ['get', 'base'],
          'fill-extrusion-height': ['get', 'top'], 'fill-extrusion-opacity': 1,
          // No darkening toward the foot: a slab keeps the colour the legend shows for it, from top to bottom.
          'fill-extrusion-vertical-gradient': false } },
    ] };
}
