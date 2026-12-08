import { describe, it, expect } from 'vitest';
import { addDataLayer, removeDataLayer, setLayerVisible, setBasemapStyle } from '../../src/layers/registry.js';
import { guardLayers, arrangeGuards, isGuard, GUARD_IMAGE, SHIELD_LAYER, SPARE_LAYER, SPARE } from '../../src/layers/guard.js';
import { pointsLayer, linesLayer } from '../../src/layers/overlays.js';

// Shields keep clear of data (docs/themes-prd.md, revision 3). A stand-in map: the real one needs WebGL.
function fakeMap(style) {
  let st = structuredClone(style);
  const images = new Set();
  const find = (id) => st.layers.find((l) => l.id === id);
  return {
    getContainer: () => ({ dataset: {} }), getStyle: () => structuredClone(st), once: () => {},
    addSource: (id, src) => { st.sources[id] = src; }, getSource: (id) => st.sources[id], removeSource: (id) => { delete st.sources[id]; },
    addLayer: (l, before) => { const at = before ? st.layers.findIndex((x) => x.id === before) : -1; at < 0 ? st.layers.push(structuredClone(l)) : st.layers.splice(at, 0, structuredClone(l)); },
    removeLayer: (id) => { st.layers = st.layers.filter((l) => l.id !== id); },
    getLayer: (id) => find(id), hasImage: (id) => images.has(id), addImage: (id) => images.add(id),
    setLayoutProperty: (id, k, v) => { const l = find(id); l.layout = { ...l.layout, [k]: v }; },
    setPaintProperty: (id, k, v) => { const l = find(id); l.paint = { ...l.paint, [k]: v }; },
    setStyle: (next, { transformStyle } = {}) => { st = structuredClone(transformStyle ? transformStyle(st, next) : next); },
  };
}
const base = (shields = true) => ({ version: 8, sources: { basemap: { type: 'vector', url: 'x' } }, layers: [
  { id: 'earth', type: 'background' }, { id: 'water_label_lakes', type: 'symbol', source: 'basemap', 'source-layer': 'water' },
  ...(shields ? [{ id: SHIELD_LAYER, type: 'symbol', source: 'basemap', 'source-layer': 'roads', layout: { 'symbol-placement': 'line', 'icon-image': 'x', 'text-field': ['get', 'shield_text'] } }] : []),
  { id: 'roads_labels_major', type: 'symbol', source: 'basemap', 'source-layer': 'roads' }, { id: 'places_locality', type: 'symbol', source: 'basemap', 'source-layer': 'places' }] });
const ids = (map) => map.getStyle().layers.map((l) => l.id);
const dots = (o = {}) => ({ id: 'crashes', name: 'Crashes', group: 'data', source: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
  layers: [{ id: 'crashes-dots', type: 'circle', source: 'crashes', paint: { 'circle-radius': 6, 'circle-stroke-width': 1.5 } }], ...o });
const TOKENS = new Proxy({}, { get: () => '#123456' });

describe('the hidden twin of a data layer', () => {
  it('is an invisible, always-placed marker the size of the dot, for points only', () => {
    const [g] = guardLayers(dots().layers);
    expect(g).toMatchObject({ id: 'crashes-dots-keep-clear', type: 'symbol', source: 'crashes' });
    expect(g.layout).toMatchObject({ 'icon-image': GUARD_IMAGE, 'icon-allow-overlap': true, 'icon-ignore-placement': false });
    expect(g.layout['icon-size'] * 16).toBe(2 * 6 + 2 * 1.5 + 1); // dot, outline, 1 px of air
    expect(JSON.stringify(g.filter)).toContain('geometry-type');
    expect(isGuard(g)).toBe(true);
  });
  it('follows a dot sized by a value or by zoom', () => {
    const byValue = ['interpolate', ['linear'], ['to-number', ['get', 'severity']], 1, 4, 5, 9];
    expect(guardLayers([{ id: 'a', type: 'circle', source: 's', paint: { 'circle-radius': byValue } }])[0].layout['icon-size']).toEqual(['/', ['+', ['*', 2, byValue], 1], 16]);
    const byZoom = ['interpolate', ['linear'], ['zoom'], 10, 3, 16, 8];
    expect(guardLayers([{ id: 'a', type: 'circle', source: 's', paint: { 'circle-radius': byZoom } }])[0].layout['icon-size']).toEqual(['interpolate', ['linear'], ['zoom'], 10, 7 / 16, 16, 17 / 16]);
  });
  it('covers icons at points with a size the app can give, and leaves lines, areas and labels alone', () => {
    const layers = [{ id: 'icons', type: 'symbol', source: 's', layout: { 'icon-image': 'signal' } }, { id: 'names', type: 'symbol', source: 's', layout: { 'text-field': 'x' } },
      { id: 'line', type: 'line', source: 's' }, { id: 'area', type: 'fill', source: 's' }, { id: 'arrows', type: 'symbol', source: 's', layout: { 'symbol-placement': 'line', 'icon-image': 'a' } }];
    expect(guardLayers(layers).map((g) => g.id)).toEqual(['icons-keep-clear']);
    expect(guardLayers(layers, { size: 32 })[0].layout['icon-size']).toBe(2);
  });
  it('keeps the data layer\'s own filter, source layer and zoom range', () => {
    const [g] = guardLayers([{ id: 'a', type: 'circle', source: 's', 'source-layer': 'crashes', minzoom: 9, maxzoom: 18, filter: ['==', ['get', 'fatal'], true] }]);
    expect(g).toMatchObject({ 'source-layer': 'crashes', minzoom: 9, maxzoom: 18 });
    expect(g.filter.at(-1)).toEqual(['==', ['get', 'fatal'], true]);
  });
});

describe('shields keep clear of a marked data layer', () => {
  it('a map with no marked layer keeps its style: nothing is added', () => {
    const map = fakeMap(base());
    const before = ids(map);
    addDataLayer(map, dots());
    expect(ids(map)).toEqual([...before, 'crashes-dots']);
  });
  it('a marked layer gets its twin just above the shields and spare shield spots just under them', () => {
    const map = fakeMap(base());
    addDataLayer(map, dots({ shieldsAvoid: true }));
    expect(ids(map)).toEqual(['earth', 'water_label_lakes', SPARE_LAYER, SHIELD_LAYER, 'crashes-dots-keep-clear', 'roads_labels_major', 'places_locality', 'crashes-dots']);
    const spare = map.getLayer(SPARE_LAYER);
    expect(spare.layout).toMatchObject({ 'symbol-spacing': SPARE.spacing, 'icon-padding': SPARE.padding, 'text-padding': SPARE.padding, 'text-field': ['get', 'shield_text'] });
    expect(map.hasImage(GUARD_IMAGE)).toBe(true);
    expect(map.getLayer('crashes-dots').type).toBe('circle'); // the app's own layer is not touched
  });
  it('hiding or removing the layer takes the spare spots away again', () => {
    const map = fakeMap(base());
    const before = ids(map);
    addDataLayer(map, dots({ shieldsAvoid: true }));
    setLayerVisible(map, 'crashes', false);
    expect(map.getLayer(SPARE_LAYER)).toBeUndefined();
    expect(map.getLayer('crashes-dots-keep-clear').layout.visibility).toBe('none');
    setLayerVisible(map, 'crashes', true);
    expect(map.getLayer(SPARE_LAYER)).toBeDefined();
    removeDataLayer(map, 'crashes');
    expect(ids(map)).toEqual(before);
  });
  it('a layer that starts hidden costs nothing until it is switched on', () => {
    const map = fakeMap(base());
    const before = ids(map);
    addDataLayer(map, dots({ shieldsAvoid: true, visible: false }));
    expect(ids(map)).toEqual(before);
    setLayerVisible(map, 'crashes', true);
    expect(ids(map)).toContain(SPARE_LAYER);
  });
  it('a style with no shield layer gets no twin (it would only push other names away)', () => {
    const map = fakeMap(base(false));
    addDataLayer(map, dots({ shieldsAvoid: true }));
    expect(ids(map).some((id) => id.endsWith('keep-clear') || id === SPARE_LAYER)).toBe(false);
  });
  it('a theme swap keeps the twin above the new shields, and the layer restyled', () => {
    const map = fakeMap(base());
    addDataLayer(map, { ...pointsLayer(TOKENS, 'day', { id: 'crashes', name: 'Crashes', data: { type: 'FeatureCollection', features: [] } }) });
    const next = base(); next.layers[0].paint = { 'background-color': '#eee' };
    setBasemapStyle(map, next, 'grayscale');
    expect(ids(map)).toEqual(['earth', 'water_label_lakes', SPARE_LAYER, SHIELD_LAYER, 'crashes-points-keep-clear', 'roads_labels_major', 'places_locality', 'crashes-points']);
    setLayerVisible(map, 'crashes', false);
    setBasemapStyle(map, base(), 'day');
    expect(ids(map)).not.toContain(SPARE_LAYER);
    expect(ids(map)).toContain('crashes-points-keep-clear');
  });
  it('arrangeGuards is a no-op without twins', () => {
    expect(arrangeGuards(base().layers).map((l) => l.id)).toEqual(base().layers.map((l) => l.id));
  });
});

describe('the ready-made overlays', () => {
  const o = { id: 'c', name: 'C', data: { type: 'FeatureCollection', features: [] } };
  it('dots are marked by default, and can opt out', () => {
    expect(pointsLayer(TOKENS, 'day', o).shieldsAvoid).toBe(true);
    expect(pointsLayer(TOKENS, 'day', { ...o, shieldsAvoid: false }).shieldsAvoid).toBe(false);
  });
  it('lines are not marked: a corridor along a freeway would remove its shields', () => {
    expect(linesLayer(TOKENS, 'day', o).shieldsAvoid).toBeUndefined();
  });
});
