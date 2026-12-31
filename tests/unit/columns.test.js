import { describe, it, expect } from 'vitest';
import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import { skinStyle } from '../../src/style/skin.js';
import { columnsLayer, columnsData, columnRing, columnTops, COLUMN_SIDES } from '../../src/layers/columns.js';

const columns = [
  { lon: -118.32655, lat: 33.9019, radius: 20, name: 'Rosecrans Ave', slabs: [{ height: 40, color: '#686c71', count: 16 }, { height: 0, color: '#5dacba' }, { height: 10, color: '#e62b34', count: 1 }] },
  { lon: -118.32655, lat: 33.904, radius: 20, name: '141st St', slabs: [] },
  { lon: NaN, lat: 33.9, slabs: [{ height: 5, color: '#000000' }] },
];

describe('3D columns', () => {
  it('a column is round: a closed ring of 64 points, all the same distance from the middle', () => {
    const [ring] = columnRing(-118.32655, 33.9019, 20);
    expect(ring).toHaveLength(COLUMN_SIDES + 1);
    expect(ring.at(-1)).toEqual(ring[0]);
    for (const [lon, lat] of ring) {
      const m = Math.hypot((lon + 118.32655) * 111320 * Math.cos((33.9019 * Math.PI) / 180), (lat - 33.9019) * 111320);
      expect(m).toBeCloseTo(20, 3);
    }
  });
  it('slabs are stacked in order; empty slabs, empty columns and columns with no place are left out', () => {
    const slabs = columnsData(columns).features.filter((f) => f.properties.part === 'slab').map((f) => f.properties);
    expect(slabs.map((s) => [s.base, s.top, s.color])).toEqual([[0, 40, '#686c71'], [40, 50, '#e62b34']]);
    expect(slabs[1]).toMatchObject({ name: 'Rosecrans Ave', count: 1 }); // the app's own properties come back on hover
    expect(columnsData(columns, { gap: 1 }).features.filter((f) => f.properties.part === 'slab').map((f) => f.properties.base)).toEqual([0, 41]);
  });
  it('each column stands on a soft shadow, unless asked not to', () => {
    expect(columnsData(columns).features.filter((f) => f.properties.part === 'ground')).toHaveLength(3);
    expect(columnsData(columns, { shadow: false }).features.every((f) => f.properties.part === 'slab')).toBe(true);
  });
  it('gives the top of each column, for the camera', () => {
    expect(columnTops(columns)).toEqual([[-118.32655, 33.9019, 50], [-118.32655, 33.904, 0]]);
  });
  it('is a valid layer on the Day map: solid columns, true to the legend colours', () => {
    const spec = columnsLayer({ id: 'columns', name: 'Crashes by place', columns });
    const base = skinStyle('day', { basemapUrl: 'pmtiles://http://localhost/b.pmtiles', glyphs: 'http://localhost/f/{fontstack}/{range}.pbf' });
    expect(validateStyleMin({ ...base, sources: { ...base.sources, columns: spec.source }, layers: [...base.layers, ...spec.layers] })).toEqual([]);
    const solid = spec.layers.find((l) => l.id === 'columns');
    expect(solid.type).toBe('fill-extrusion');
    expect(solid.paint['fill-extrusion-opacity']).toBe(1);
    expect(solid.paint['fill-extrusion-vertical-gradient']).toBe(false);
    expect(spec.group).toBe('data');
  });
});
