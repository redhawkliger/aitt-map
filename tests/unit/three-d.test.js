import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { threeDStyle, SOFT_MASSING, BUILDINGS_SOURCE } from '../../src/three-d/index.js';
import { THEMES_WITH_3D } from '../../src/themes/three-d.js';
import { themeStyle, THEMES } from '../../src/style/theme.js';

// The 3D theme (docs/3d-prd.md): Day plus raised buildings, loaded only when picked.
const OPTS = { basemapUrl: 'pmtiles://http://localhost/data/us/pieces.json', glyphs: 'http://localhost/fonts/{fontstack}/{range}.pbf', sprite: 'http://localhost/sprites/v4/light' };
const day = () => themeStyle('day', OPTS);
const O = { buildingsUrl: 'pmtiles://http://localhost/data/buildings-3d.pmtiles', terrainUrl: 'pmtiles://http://localhost/data/us/terrain/pieces.json' };

describe('the 3D theme', () => {
  it('is Day with raised buildings added: every Day layer is still there, unchanged and in order', () => {
    const d = day(); const s = threeDStyle(d, O);
    const added = ['buildings-3d', 'buildings-3d-roof', 'buildings-3d-see', 'hillshade-3d'];
    expect(s.layers.filter((l) => !added.includes(l.id))).toEqual(d.layers);
    expect(day()).toEqual(d); // the Day style it was given is not touched
  });
  it('raises buildings from ready heights, in the Soft massing look', () => {
    const s = threeDStyle(day(), O);
    const walls = s.layers.find((l) => l.id === 'buildings-3d'); const roof = s.layers.find((l) => l.id === 'buildings-3d-roof');
    expect(walls).toMatchObject({ type: 'fill-extrusion', source: BUILDINGS_SOURCE, 'source-layer': 'building', minzoom: 14.5 });
    expect(walls.paint).toMatchObject({ 'fill-extrusion-color': '#D7DBE0', 'fill-extrusion-vertical-gradient': true });
    expect(walls.paint['fill-extrusion-height'][3]).toEqual(['get', 'top']); // unless it is marked see-through (see-through.test.js)
    expect(walls.paint['fill-extrusion-base'][3]).toEqual(['get', 'base']);
    expect(walls.paint['fill-extrusion-opacity']).toEqual(['interpolate', ['linear'], ['zoom'], 14.5, 0, 15.5, 0.92]);
    expect(roof.paint['fill-extrusion-color']).toBe('#E9ECEF');
    expect(JSON.stringify(walls.paint['fill-extrusion-color'])).not.toContain('top'); // no height tint
    expect(s.light).toMatchObject({ anchor: 'map', color: '#FFFFFF' });
    expect(s.light.position[1]).toBe(315); // from the north-west
    expect(SOFT_MASSING).toMatchObject({ pitch: 55, maxPitch: 60 });
  });
  it('puts buildings under every name, so labels and data layers stay on top', () => {
    const ls = threeDStyle(day(), O).layers;
    expect(ls.findIndex((l) => l.id === 'buildings-3d-roof')).toBeLessThan(ls.findIndex((l) => l.type === 'symbol'));
  });
  it('has real ground at true height with very light shading, and only when given terrain', () => {
    const s = threeDStyle(day(), O);
    expect(s.terrain).toEqual({ source: 'terrain-3d', exaggeration: 1 });
    expect(s.layers.find((l) => l.id === 'hillshade-3d').paint['hillshade-shadow-color']).toBe('#AEB6BF');
    const flat = threeDStyle(day(), { buildingsUrl: O.buildingsUrl });
    expect(flat.terrain).toBeUndefined();
    expect(flat.layers.some((l) => l.type === 'hillshade')).toBe(false);
  });
  it('no other theme has a raised-buildings layer or the buildings source', () => {
    for (const t of THEMES) { const s = themeStyle(t.id, OPTS); expect(s.layers.some((l) => l.type === 'fill-extrusion'), t.id).toBe(false); expect(s.sources[BUILDINGS_SOURCE], t.id).toBeUndefined(); }
  });
  it('is loaded only on demand: the package never imports its code up front', () => {
    expect(THEMES_WITH_3D).toEqual(['day']); // a button on Day, not a theme
    expect(THEMES.some((t) => /3d/i.test(t.id) || /3d/i.test(t.name))).toBe(false);
    const entry = readFileSync(new URL('../../src/themes/three-d.js', import.meta.url), 'utf8');
    expect(entry).toMatch(/=> import\('\.\.\/three-d\/index\.js'\)/);
    for (const f of ['src/index.js', 'src/map.js', 'src/style/theme.js', 'src/style/build.js', 'src/themes/three-d.js'])
      expect(readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8'), f).not.toMatch(/^import .*three-d\/index/m);
  });
});
