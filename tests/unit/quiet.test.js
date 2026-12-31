import { describe, it, expect } from 'vitest';
import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import { skinStyle, lintStyle, contrast } from '../../src/style/skin.js';
import day from '../../src/skins/day.json' with { type: 'json' };

const opts = { basemapUrl: 'pmtiles://http://localhost/b.pmtiles', glyphs: 'http://localhost/f/{fontstack}/{range}.pbf', sprite: 'http://localhost/s' };
const plain = skinStyle('day', opts);
const quiet = skinStyle('day', { ...opts, quiet: true });
const layer = (s, id) => s.layers.find((l) => l.id === id);
const chroma = (hex) => { const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)); return Math.max(...c) - Math.min(...c); };

describe('the quiet base: the map steps back so an app\'s data stands out', () => {
  it('is a valid style that passes the label rules', () => {
    expect(validateStyleMin(quiet)).toEqual([]);
    expect(lintStyle(quiet).problems).toEqual([]);
  });
  it('leaves the map alone unless asked', () => {
    expect(skinStyle('day', { ...opts, quiet: false })).toEqual(plain);
    expect(plain.sky).toBeUndefined();
  });
  it('water, parks and highways are paler; nothing is more colourful than before', () => {
    for (const id of ['water', 'landuse_urban_green', 'roads_highway']) {
      const [a, b] = [layer(plain, id), layer(quiet, id)].map((l) => l.paint['fill-color'] ?? l.paint['line-color']);
      expect(chroma(b), id).toBeLessThan(chroma(a) * 0.7);
    }
  });
  it('white roads still show on the land without an outline', () => {
    const land = layer(quiet, 'earth').paint['fill-color'];
    expect(contrast(layer(quiet, 'roads_major').paint['line-color'], land)).toBeGreaterThan(contrast('#FFFFFF', day.colors.earth));
  });
  it('names keep their colours, so they are as readable as on Day', () => {
    for (const id of ['roads_labels_minor', 'roads_labels_major', 'places_locality', 'places_subplace']) {
      expect(layer(quiet, id).paint['text-color'], id).toEqual(layer(plain, id).paint['text-color']);
      expect(layer(quiet, id).layout['text-size'], id).toEqual(layer(plain, id).layout['text-size']);
    }
  });
  it('no shop icons or one-way arrows; alleys, side-street outlines and buildings only when close', () => {
    expect(layer(quiet, 'pois')).toBeUndefined();
    expect(layer(quiet, 'roads_oneway')).toBeUndefined();
    expect(layer(quiet, 'roads_minor_casing').minzoom).toBe(15.5);
    expect(layer(quiet, 'roads_other').minzoom).toBe(16.5);
    expect(layer(quiet, 'roads_minor_service').minzoom).toBe(16.5);
    expect(layer(quiet, 'buildings_outline').minzoom).toBe(16);
    expect(layer(quiet, 'roads_minor').minzoom).toEqual(layer(plain, 'roads_minor').minzoom); // streets themselves: unchanged
    expect(layer(quiet, 'roads_shields')).toBeDefined();
  });
  it('a tilted quiet map fades into the distance', () => {
    expect(quiet.sky['fog-color']).toBe(layer(quiet, 'earth').paint['fill-color']);
  });
});
