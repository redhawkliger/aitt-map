import { describe, it, expect } from 'vitest';
import { linesOf, densify, paintValue, mercX, mercY } from '../../src/three-d/raised-lines.js';

// Raised lines (docs/3d-prd.md): the parts that need no map.
describe('raised lines', () => {
  it('finds every line in GeoJSON, with its properties, and leaves points and polygons out', () => {
    const fc = { type: 'FeatureCollection', features: [
      { type: 'Feature', properties: { k: 'a' }, geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] } },
      { type: 'Feature', properties: { k: 'b' }, geometry: { type: 'MultiLineString', coordinates: [[[0, 0], [1, 0]], [[2, 2], [3, 3]]] } },
      { type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [0, 0] } },
      { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] } },
      { type: 'Feature', properties: {}, geometry: null },
    ] };
    expect(linesOf(fc).map((l) => [l.coords.length, l.properties.k])).toEqual([[2, 'a'], [2, 'b'], [2, 'b']]);
    expect(linesOf({ type: 'LineString', coordinates: [[0, 0], [1, 1]] })).toHaveLength(1);
    expect(linesOf({ type: 'Feature', geometry: { type: 'LineString', coordinates: [[0, 0]] } })).toEqual([]);
  });
  it('adds points so the line can follow the hills: none more than the step apart, ends kept, repeats dropped', () => {
    const a = [-122.4, 37.79]; const b = [-122.39, 37.79]; // about 880 m
    const d = densify([a, a, b], 20);
    expect(d[0]).toEqual(a);
    expect(d[d.length - 1][0]).toBeCloseTo(b[0], 9);
    expect(d.length).toBeGreaterThan(44);
    expect(d.length).toBeLessThan(50);
    const gaps = d.slice(1).map((p, i) => (p[0] - d[i][0]) * Math.cos(37.79 * Math.PI / 180) * 111195);
    expect(Math.max(...gaps)).toBeLessThanOrEqual(20.01);
    expect(Math.min(...gaps)).toBeGreaterThan(0);
  });
  it('works out the colour and width the data layers ask for, per feature', () => {
    expect(paintValue('#123456', {}, 'x')).toBe('#123456');
    expect(paintValue(4, {}, 1)).toBe(4);
    const match = ['match', ['get', 'kind'], 'a', 'red', 'b', 'blue', 'grey'];
    expect([paintValue(match, { kind: 'a' }), paintValue(match, { kind: 'b' }), paintValue(match, { kind: 'z' })]).toEqual(['red', 'blue', 'grey']);
    const step = ['step', ['to-number', ['get', 'n']], 'c0', 10, 'c1', 20, 'c2'];
    expect([5, 10, 15, 25].map((n) => paintValue(step, { n }))).toEqual(['c0', 'c1', 'c1', 'c2']);
    const lin = ['interpolate', ['linear'], ['to-number', ['get', 'n']], 0, 2, 10, 12];
    expect([-5, 0, 5, 10, 50].map((n) => paintValue(lin, { n }, 1))).toEqual([2, 2, 7, 12, 12]);
    expect(paintValue(['case', true, 'a', 'b'], {}, 'fallback')).toBe('fallback'); // an expression it does not know
  });
  it('places points on MapLibre\'s world square', () => {
    expect(mercX(-180)).toBe(0); expect(mercX(0)).toBe(0.5); expect(mercY(0)).toBeCloseTo(0.5, 12);
    expect(mercY(85.0511287798)).toBeCloseTo(0, 6);
  });
});
