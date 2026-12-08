import { describe, it, expect } from 'vitest';
import { makeMask, covers, toScreen, densify, isDataLabel, CELL } from '../../src/three-d/see-through.js';
import { threeDStyle, SOFT_MASSING } from '../../src/three-d/index.js';
import { themeStyle } from '../../src/style/theme.js';

// See-through buildings (docs/3d-prd.md): a building in front of a route line, a crash dot or a label is drawn faint.
const square = (x, y, s) => Float64Array.from([x, y, x + s, y, x + s, y + s, x, y + s]);

describe('see-through buildings', () => {
  it('marks the screen where data is: a dot, a box, and a line with its width; off-screen parts are skipped', () => {
    const m = makeMask(400, 200);
    expect([m.w, m.h, m.count]).toEqual([400 / CELL, 200 / CELL, 0]);
    m.disc(100, 100, 8);
    expect(m.bits[25 * m.w + 25]).toBe(1);
    expect(m.bits[25 * m.w + 29]).toBe(0); // 16 px away
    m.box(200, 20, 240, 40);
    expect(m.bits[7 * m.w + 55]).toBe(1);
    const before = m.count;
    m.segment(-5000, 150, 5000, 150, 3); // a very long line: only the part on screen is walked
    expect(m.bits[37 * m.w + 0] && m.bits[37 * m.w + 99]).toBe(1);
    expect(m.count - before).toBeLessThan(400);
    m.segment(0, -900, 400, -800, 3); // wholly off the screen
    m.disc(-50, -50, 8);
    expect(m.count - before).toBeLessThan(400);
  });
  it('a building covers data that is behind its roof, its foot or one of its walls, and nothing else', () => {
    // a tower: foot at (100..120, 150..170); the roof shows 80 px higher up the screen
    const base = square(100, 150, 20), top = square(100, 70, 20);
    const at = (x, y) => { const m = makeMask(400, 300); m.disc(x, y, 1); return covers(m, base, top); };
    expect(at(110, 80)).toBe(true); // behind the roof
    expect(at(110, 160)).toBe(true); // under the foot
    expect(at(110, 120)).toBe(true); // behind a wall, between foot and roof
    expect(at(140, 120)).toBe(false); // beside it
    expect(at(110, 190)).toBe(false); // in front of it, nearer the camera
    expect(at(110, 50)).toBe(false); // beyond the roof
    expect(covers(makeMask(400, 300), base, top)).toBe(false); // no data on screen
  });
  it('a leaning tower covers only its own slanted shape', () => {
    const base = square(100, 150, 20), top = square(160, 70, 20); // the roof shows up and to the right
    const at = (x, y) => { const m = makeMask(400, 300); m.disc(x, y, 1); return covers(m, base, top); };
    expect(at(140, 120)).toBe(true); // on the slanted wall
    expect(at(110, 90)).toBe(false); // inside the box round it, but not behind the tower
    expect(at(175, 150)).toBe(false);
  });
  it('places a point on screen, and gives up behind the camera', () => {
    const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    const out = [0, 0];
    expect(toScreen(I, 0, 0, 0, 800, 600, out, 0)).toBe(true);
    expect(out).toEqual([400, 300]);
    toScreen(I, 1, 1, 0, 800, 600, out, 0);
    expect(out).toEqual([800, 0]); // up on the map is up on the screen
    const behind = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1];
    expect(toScreen(behind, 0, 0, 0, 800, 600, out, 0)).toBe(false);
  });
  it('gives a long line a point at least every 20 m, so it follows the hills', () => {
    const d = densify([[-122.4, 37.79], [-122.39, 37.79]]); // about 880 m
    expect(d.length).toBeGreaterThan(44);
    expect(d[0]).toEqual([-122.4, 37.79]);
    expect(d[d.length - 1]).toEqual([-122.39, 37.79]);
  });
  it('counts road names, route shields and labels added as data; not place names or shop names', () => {
    expect(isDataLabel({ type: 'symbol', sourceLayer: 'roads' }, { type: 'vector' })).toBe(true);
    expect(isDataLabel({ type: 'symbol' }, { type: 'geojson' })).toBe(true);
    expect(isDataLabel({ type: 'symbol', sourceLayer: 'places' }, { type: 'vector' })).toBe(false);
    expect(isDataLabel({ type: 'symbol', sourceLayer: 'pois' }, { type: 'vector' })).toBe(false);
  });
  it('the style draws a marked building faint and leaves it out of the solid layers; nothing is lifted', () => {
    const OPTS = { basemapUrl: 'pmtiles://http://localhost/data/us/pieces.json', glyphs: 'http://localhost/fonts/{fontstack}/{range}.pbf', sprite: 'http://localhost/sprites/v4/light' };
    const s = threeDStyle(themeStyle('day', OPTS), { buildingsUrl: 'pmtiles://http://localhost/b.pmtiles', terrainUrl: 'pmtiles://http://localhost/t.json' });
    const by = (id) => s.layers.find((l) => l.id === id).paint;
    const see = ['boolean', ['feature-state', 'see'], false];
    expect(by('buildings-3d')['fill-extrusion-height']).toEqual(['case', see, 5e6, ['get', 'top']]);
    expect(by('buildings-3d-roof')['fill-extrusion-height'].slice(0, 3)).toEqual(['case', see, 5e6]);
    expect(by('buildings-3d-see')['fill-extrusion-height']).toEqual(['case', see, ['get', 'top'], 5e6]);
    expect(by('buildings-3d-see')['fill-extrusion-opacity']).toEqual(['interpolate', ['linear'], ['zoom'], 14.5, 0, 15.5, SOFT_MASSING.seeThrough]);
    expect(SOFT_MASSING.seeThrough).toBeLessThan(0.3);
    expect(s.layers.some((l) => l.type === 'custom' || /raised/.test(l.id))).toBe(false);
  });
});
