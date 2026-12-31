import { describe, it, expect } from 'vitest';
import { firstRoad, addDataLayer, setLayerVisible, setLayerOpacity, setLayerFade, listLayers, setBasemapVariant, useBasemap, setLayerData, LayerExistsError }
  from '../../src/layers/registry.js';

// A stand-in for maplibregl.Map with just the style calls the registry uses (the real map needs WebGL).
function fakeMap(style) {
  let st = structuredClone(style);
  const find = (id) => st.layers.find((l) => l.id === id);
  return {
    getContainer: () => ({ dataset: {} }),
    getStyle: () => structuredClone(st),
    addSource: (id, src) => { st.sources[id] = src; },
    getSource: (id) => st.sources[id],
    addLayer: (l, before) => {
      const at = before ? st.layers.findIndex((x) => x.id === before) : -1;
      at < 0 ? st.layers.push(structuredClone(l)) : st.layers.splice(at, 0, structuredClone(l));
    },
    getLayer: (id) => find(id),
    setLayoutProperty: (id, k, v) => { const l = find(id); l.layout = { ...l.layout, [k]: v }; },
    setPaintProperty: (id, k, v) => { const l = find(id); l.paint = { ...l.paint, [k]: v }; },
    getLayoutProperty: (id, k) => find(id).layout?.[k],
    getPaintProperty: (id, k) => find(id).paint?.[k],
    setStyle: (next, { transformStyle } = {}) => { st = structuredClone(transformStyle ? transformStyle(st, next) : next); },
  };
}
const base = (name) => ({ version: 8, name, sources: { basemap: { type: 'vector', url: 'x' } },
  layers: [{ id: 'earth', type: 'background' }, { id: 'labels', type: 'symbol', source: 'basemap', 'source-layer': 'places' }] });
const crashes = { id: 'crashes', name: 'Crashes', group: 'data', source: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
  layers: [{ id: 'crashes-dots', type: 'circle', source: 'crashes', paint: { 'circle-radius': 4 } }] };
const photos = { id: 'naip', name: 'Aerial photos', group: 'imagery', source: { type: 'raster', url: 'pmtiles://x', tileSize: 256 },
  layers: [{ id: 'naip-raster', type: 'raster', source: 'naip' }], visible: false };

describe('layer registry', () => {
  it('adding the same id twice throws LayerExistsError', () => {
    const m = fakeMap(base('night'));
    addDataLayer(m, crashes);
    expect(() => addDataLayer(m, crashes)).toThrow(LayerExistsError);
  });

  it('opacity is clamped to 0..1', () => {
    const m = fakeMap(base('night'));
    addDataLayer(m, crashes);
    setLayerOpacity(m, 'crashes', 3);
    expect(listLayers(m)[0].opacity).toBe(1);
    expect(m.getPaintProperty('crashes-dots', 'circle-opacity')).toBe(1);
    setLayerOpacity(m, 'crashes', -2);
    expect(listLayers(m)[0].opacity).toBe(0);
    expect(m.getPaintProperty('crashes-dots', 'circle-opacity')).toBe(0);
  });

  it('listLayers reflects visibility changes', () => {
    const m = fakeMap(base('night'));
    addDataLayer(m, crashes);
    expect(listLayers(m)).toEqual([{ id: 'crashes', name: 'Crashes', group: 'data', visible: true, opacity: 1 }]);
    setLayerVisible(m, 'crashes', false);
    expect(listLayers(m)[0].visible).toBe(false);
    expect(m.getLayoutProperty('crashes-dots', 'visibility')).toBe('none');
  });

  it('aerial photos go under the labels, data goes on top', () => {
    const m = fakeMap(base('night'));
    addDataLayer(m, { ...photos, visible: true });
    addDataLayer(m, crashes);
    expect(m.getStyle().layers.map((l) => l.id)).toEqual(['earth', 'naip-raster', 'labels', 'crashes-dots']);
  });

  it('a layer that asks to lie under the roads goes below the first road surface, above the street edges, and stays there after a style swap', () => {
    const roads = (name) => ({ ...base(name), layers: [{ id: 'earth', type: 'background' },
      ...['roads_tunnels_minor', 'roads_minor_casing', 'roads_other', 'roads_major'].map((id) => ({ id, type: 'line', source: 'basemap', 'source-layer': 'roads' })),
      { id: 'labels', type: 'symbol', source: 'basemap', 'source-layer': 'places' }] });
    expect(firstRoad(roads('x').layers)).toBe('roads_other');
    const m = fakeMap(roads('night'));
    useBasemap(m, (v) => roads(v));
    const src = { type: 'geojson', data: { type: 'FeatureCollection', features: [] } };
    addDataLayer(m, { id: 'tc', name: 'Details', group: 'data', source: src, layers: [
      { id: 'corner', type: 'fill', source: 'tc', metadata: { under: 'roads' } }, { id: 'walk', type: 'line', source: 'tc', metadata: { under: 'labels' } },
      { id: 'icons', type: 'circle', source: 'tc' }] });
    const order = ['earth', 'roads_tunnels_minor', 'roads_minor_casing', 'corner', 'roads_other', 'roads_major', 'walk', 'labels', 'icons'];
    expect(m.getStyle().layers.map((l) => l.id)).toEqual(order);
    setBasemapVariant(m, 'day');
    expect(m.getStyle().layers.map((l) => l.id)).toEqual(order);
    // a basemap with no roads: under the names, as before
    const bare = fakeMap(base('night'));
    addDataLayer(bare, { id: 'tc', name: 'Details', group: 'data', source: src, layers: [{ id: 'corner', type: 'fill', source: 'tc', metadata: { under: 'roads' } }] });
    expect(bare.getStyle().layers.map((l) => l.id)).toEqual(['earth', 'corner', 'labels']);
  });

  it('setBasemapVariant keeps data layers and their settings', () => {
    const m = fakeMap(base('night'));
    useBasemap(m, (v) => base(v));
    addDataLayer(m, photos);
    addDataLayer(m, crashes);
    setLayerOpacity(m, 'crashes', 0.4);
    setLayerVisible(m, 'naip', true);
    setBasemapVariant(m, 'day');
    const st = m.getStyle();
    expect(st.name).toBe('day');
    expect(st.layers.map((l) => l.id)).toEqual(['earth', 'naip-raster', 'labels', 'crashes-dots']);
    expect(m.getPaintProperty('crashes-dots', 'circle-opacity')).toBe(0.4);
    expect(m.getLayoutProperty('naip-raster', 'visibility')).toBe('visible');
    expect(listLayers(m).map((l) => [l.id, l.visible, l.opacity])).toEqual([['naip', true, 1], ['crashes', true, 0.4]]);
  });

  it('a layer with restyle gets its colours for the new variant, and keeps its settings', () => {
    const m = fakeMap(base('night'));
    useBasemap(m, (v) => base(v));
    const dots = (v) => [{ id: 'tc-dots', type: 'circle', source: 'tc', paint: { 'circle-color': v === 'night' ? '#111111' : '#eeeeee' } }];
    addDataLayer(m, { id: 'tc', name: 'Traffic', group: 'data', source: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
      layers: dots('night'), restyle: dots });
    setLayerOpacity(m, 'tc', 0.5);
    setBasemapVariant(m, 'day');
    expect(m.getPaintProperty('tc-dots', 'circle-color')).toBe('#eeeeee');
    expect(m.getPaintProperty('tc-dots', 'circle-opacity')).toBe(0.5);
  });

  it('a hidden layer costs nothing until it is switched on (its source is added then)', () => {
    const m = fakeMap(base('night'));
    addDataLayer(m, photos);
    expect(m.getSource('naip')).toBeUndefined();
    expect(listLayers(m)).toEqual([{ id: 'naip', name: 'Aerial photos', group: 'imagery', visible: false, opacity: 1, fade: 0 }]);
    setLayerOpacity(m, 'naip', 0.5);
    setLayerVisible(m, 'naip', true);
    expect(m.getSource('naip')).toBeDefined();
    expect(m.getStyle().layers.map((l) => l.id)).toEqual(['earth', 'naip-raster', 'labels']);
    expect(m.getPaintProperty('naip-raster', 'raster-opacity')).toBe(0.5);
    expect(() => addDataLayer(m, photos)).toThrow(LayerExistsError);
  });

  it('a style swap keeps a never-shown layer pending, and it still appears when switched on', () => {
    const m = fakeMap(base('night'));
    useBasemap(m, (v) => base(v));
    addDataLayer(m, photos);
    setBasemapVariant(m, 'day');
    expect(m.getSource('naip')).toBeUndefined();
    setLayerVisible(m, 'naip', true);
    expect(m.getStyle().layers.map((l) => l.id)).toEqual(['earth', 'naip-raster', 'labels']);
  });

  it('a map layer id already used by a hidden layer is refused up front', () => {
    const m = fakeMap(base('night'));
    addDataLayer(m, photos); // hidden, so naip-raster is not on the map yet
    const clash = { id: 'b', name: 'B', group: 'data', source: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
      layers: [{ id: 'naip-raster', type: 'circle', source: 'b' }] };
    expect(() => addDataLayer(m, clash)).toThrow(LayerExistsError);
    expect(listLayers(m).map((l) => l.id)).toEqual(['naip']);
  });

  it('a layer whose source fails to add is not left half-registered', () => {
    const m = fakeMap(base('night'));
    m.addSource = () => { throw new Error('bad source'); };
    expect(() => addDataLayer(m, crashes)).toThrow('bad source');
    expect(listLayers(m)).toEqual([]);
  });

  it('setBasemapVariant without a registered basemap says so', () => {
    expect(() => setBasemapVariant(fakeMap(base('night')), 'day')).toThrow(/useBasemap/);
  });

  // One "Satellite" switch: statewide imagery underneath, crisp local photos on top, each from its own source.
  const satellite = () => ({ id: 'satellite', name: 'Satellite', group: 'imagery', visible: false,
    sources: { 'sat-usgs': { type: 'raster', tiles: ['https://x/{z}/{y}/{x}'], tileSize: 256, maxzoom: 16 },
      'sat-bay': { type: 'raster', url: 'pmtiles://bay', tileSize: 512 } },
    layers: [{ id: 'sat-usgs', type: 'raster', source: 'sat-usgs' }, { id: 'sat-bay', type: 'raster', source: 'sat-bay' }] });

  it('one layer can draw from several sources, all added when it is first shown', () => {
    const m = fakeMap(base('night'));
    addDataLayer(m, satellite());
    expect(m.getSource('sat-usgs')).toBeUndefined();
    setLayerVisible(m, 'satellite', true);
    expect(m.getSource('sat-usgs').maxzoom).toBe(16);
    expect(m.getSource('sat-bay').url).toBe('pmtiles://bay');
    const ids = m.getStyle().layers.map((l) => l.id);
    expect(ids.indexOf('sat-usgs')).toBeLessThan(ids.indexOf('sat-bay'));
    expect(ids.indexOf('sat-bay')).toBeLessThan(ids.indexOf('labels'));
  });

  it('a source id another layer already uses is refused', () => {
    const m = fakeMap(base('night'));
    addDataLayer(m, satellite());
    const clash = { ...crashes, id: 'other', sources: { 'sat-bay': crashes.source }, source: undefined,
      layers: [{ id: 'other-dots', type: 'circle', source: 'sat-bay' }] };
    expect(() => addDataLayer(m, clash)).toThrow(LayerExistsError);
  });

  it('all its sources survive a style swap', () => {
    const m = fakeMap(base('night'));
    useBasemap(m, base, 'night');
    addDataLayer(m, { ...satellite(), visible: true });
    setBasemapVariant(m, 'day');
    expect(m.getSource('sat-usgs')).toBeTruthy();
    expect(m.getSource('sat-bay')).toBeTruthy();
    expect(m.getLayer('sat-bay')).toBeTruthy();
  });

  it('fade lightens and softens photos for report backgrounds, and survives a style swap', () => {
    const m = fakeMap(base('night'));
    useBasemap(m, base, 'night');
    addDataLayer(m, { ...satellite(), visible: true });
    expect(listLayers(m)[0].fade).toBe(0);
    setLayerFade(m, 'satellite', 1);
    for (const id of ['sat-usgs', 'sat-bay']) {
      expect(m.getPaintProperty(id, 'raster-brightness-min')).toBeGreaterThanOrEqual(0.4);
      expect(m.getPaintProperty(id, 'raster-saturation')).toBeLessThanOrEqual(-0.5);
    }
    setLayerFade(m, 'satellite', 9);
    expect(listLayers(m)[0].fade).toBe(1);
    setBasemapVariant(m, 'day');
    expect(m.getPaintProperty('sat-bay', 'raster-brightness-min')).toBeGreaterThanOrEqual(0.4);
    setLayerFade(m, 'satellite', 0);
    expect(m.getPaintProperty('sat-bay', 'raster-brightness-min')).toBe(0);
    expect(m.getPaintProperty('sat-bay', 'raster-saturation')).toBe(0);
  });

  it('only photo layers offer fade', () => {
    const m = fakeMap(base('night'));
    addDataLayer(m, crashes);
    expect('fade' in listLayers(m)[0]).toBe(false);
  });

  it('new data given to a switched-off layer shows when it is switched on', () => {
    const m = fakeMap(base('night'));
    addDataLayer(m, { ...crashes, visible: false });
    const one = { type: 'FeatureCollection', features: [{ type: 'Feature', properties: { k: 'K' }, geometry: { type: 'Point', coordinates: [0, 0] } }] };
    setLayerData(m, 'crashes', one);
    setLayerVisible(m, 'crashes', true);
    expect(m.getSource('crashes').data).toEqual(one);
  });

  it('only GeoJSON layers take new data', () => {
    const m = fakeMap(base('night'));
    addDataLayer(m, photos);
    expect(() => setLayerData(m, 'naip', {})).toThrow(/not GeoJSON/);
  });
});
