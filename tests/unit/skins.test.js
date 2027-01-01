import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { SKINS, checkSkin, useSkin, skinStyle, lintStyle, contrast, MAX_FONT_FAMILIES } from '../../src/style/skin.js';
import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import { skinProblems } from '../../scripts/check-skin.mjs';

const opts = { basemapUrl: 'pmtiles://http://localhost/data/us/pieces.json', glyphs: 'http://localhost/fonts/{fontstack}/{range}.pbf', sprite: 'http://localhost/sprites/v4/light' };

describe('default skins', () => {
  it('is Day alone (owner, 2026-12-06)', () => {
    expect(SKINS.map((s) => s.name)).toEqual(['Day']);
  });
  for (const skin of SKINS) {
    it(`${skin.name}: the file is complete and every label reads against its halo`, () => {
      expect(checkSkin(skin)).toEqual([]);
    });
    it(`${skin.name}: builds a valid style where no label may overlap, with at most ${MAX_FONT_FAMILIES} font families`, () => {
      const style = skinStyle(skin, opts);
      expect(validateStyleMin(style).map((e) => e.message)).toEqual([]);
      const lint = lintStyle(style);
      expect(lint.problems).toEqual([]);
      expect(lint.families.length).toBeGreaterThan(0);
      expect(lint.families.length).toBeLessThanOrEqual(MAX_FONT_FAMILIES);
    });
    it(`${skin.name}: state names are spelled out from zoom 4 and sit on top of the other labels`, () => {
      const style = skinStyle(skin, opts);
      const top = style.layers.filter((l) => l.type === 'symbol' && l.source === 'basemap').at(-1);
      expect(style.layers.at(-1).source).toBe('state-names'); // the four names the zoomed-out tiles lack
      expect(top.id).toBe('places_region');
      expect(top.layout['text-field'][3]).toBe(4);
    });
  }
});

describe('terrain', () => {
  const withTerrain = { ...opts, terrain: { url: 'pmtiles://http://localhost/data/us/terrain/pieces.json', threeD: true }, globe: true, buildings3d: true };
  for (const skin of SKINS) {
    it(`${skin.name}: labels stay readable over hill shading, and the shading sits under water, roads and names`, () => {
      const style = skinStyle(skin, withTerrain);
      expect(validateStyleMin(style).map((e) => e.message)).toEqual([]);
      expect(lintStyle(style).problems).toEqual([]);
      const ids = style.layers.map((l) => l.id);
      expect(ids.indexOf('hillshade')).toBeGreaterThan(0);
      expect(ids.indexOf('hillshade')).toBeLessThan(ids.indexOf('water'));
      expect(style.layers.filter((l) => l.type === 'symbol').every((l) => ids.indexOf(l.id) > ids.indexOf('hillshade'))).toBe(true);
      expect(style.sources.terrain.attribution).toMatch(/mapterhorn\.com\/attribution/);
      expect(style.sources.terrain).toMatchObject({ type: 'raster-dem', encoding: 'terrarium', tileSize: 512 });
      expect(style.terrain.source).toBe('terrain-3d');
      expect(style.projection).toEqual({ type: 'globe' });
      expect(style.sky).toBeTruthy();
      expect(style.layers.some((l) => l.type === 'fill-extrusion')).toBe(true);
    });
  }
  it('a style built without terrain has none of it', () => {
    const style = skinStyle('day', opts);
    expect(style.sources.terrain).toBeUndefined();
    expect(style.terrain).toBeUndefined();
    expect(style.projection).toBeUndefined();
    expect(style.layers.some((l) => l.type === 'hillshade')).toBe(false);
  });
  it('the lint catches a label with no real halo over hill shading', () => {
    const style = skinStyle('day', withTerrain);
    style.layers.push({ id: 'thin', type: 'symbol', source: 'basemap', layout: { 'text-field': 'x' }, paint: { 'text-color': '#000000', 'text-halo-color': '#FFFFFF', 'text-halo-width': 0.4 } });
    expect(lintStyle(style).problems).toEqual(['thin: halo under 1 px over hill shading']);
  });
});

describe('skin checks', () => {
  const day = SKINS[0];
  it('measures contrast', () => {
    expect(contrast('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
    expect(contrast('#777777', '#FFFFFF')).toBeLessThan(4.5);
  });
  it('names what is wrong with a skin', () => {
    const { water, ...rest } = day.colors;
    expect(checkSkin({ ...day, colors: rest })).toEqual(['colour "water" is missing']);
    expect(checkSkin({ ...day, colors: { ...day.colors, water: 'blue' } })[0]).toMatch(/"water" must look like/);
    expect(checkSkin({ ...day, colors: { ...day.colors, 'label-road': '#DDDDDD' } })[0]).toMatch(/contrast/);
    expect(checkSkin('nonsense')).toEqual(['The skin is not a JSON object']);
  });
  it('falls back to Day when a skin is broken, and says why', () => {
    const said = [];
    expect(useSkin({ id: 'mine', name: 'Mine', colors: { bg: '#000000' } }, (p) => said.push(...p)).id).toBe('day');
    expect(said.length).toBeGreaterThan(10);
    expect(useSkin('no-such-skin', () => {}).id).toBe('day');
    for (const gone of ['night', 'planner', 'newspaper', 'retro']) expect(useSkin(gone, () => {}).id).toBe('day');
    expect(useSkin('day').id).toBe('day');
    expect(skinStyle({ broken: true }, opts).name).toBe('aitt-day');
  });
  it('the lint catches a layer that allows overlap and text that cannot be read', () => {
    const style = skinStyle('day', opts);
    style.layers.push({ id: 'bad', type: 'symbol', source: 'basemap', layout: { 'text-field': 'x', 'text-allow-overlap': true }, paint: { 'text-color': '#EEEEEE', 'text-halo-color': '#FFFFFF' } });
    expect(lintStyle(style).problems).toEqual(['bad: text-allow-overlap lets labels overlap', 'bad: text #EEEEEE on halo #FFFFFF has contrast 1.16']);
  });
});

describe('one checker for every skin, whoever made it (npm run skin:check)', () => {
  const day = SKINS[0];
  it('passes the default skin, as an object or as the text of a file', () => {
    expect(skinProblems(day)).toEqual([]);
    expect(skinProblems(JSON.stringify(day))).toEqual([]);
  });
  it('a skin made by hand passes or fails on the same rules', () => {
    const mine = { id: 'ink', name: 'Ink', dark: false, effects: { noPois: true }, colors: { ...day.colors, water: '#B9D8F3', 'road-highway': '#F2C14E' } };
    expect(skinProblems(mine)).toEqual([]);
    expect(skinProblems({ ...mine, colors: { ...mine.colors, 'label-road': '#F0F0F0' } })[0]).toMatch(/contrast/);
    expect(skinProblems({ ...mine, id: 'Has Spaces' })[0]).toMatch(/"id" must be/);
    const { water, ...rest } = mine.colors;
    expect(skinProblems({ ...mine, colors: rest })).toEqual(['colour "water" is missing']);
  });
  it('says so when the file is not JSON at all', () => {
    expect(skinProblems('{{{')[0]).toMatch(/not valid JSON/);
    expect(skinProblems('[]')).toEqual(['The skin is not a JSON object']);
  });
});

describe('skins made by the "describe it" agent (skins/*.json) pass the same checker', () => {
  const dir = new URL('../../skins/', import.meta.url);
  const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json')) : [];
  it.each(files)('%s', (f) => {
    expect(skinProblems(readFileSync(new URL(f, dir), 'utf8'))).toEqual([]);
  });
  it('there is at least one', () => expect(files.length).toBeGreaterThan(0));
});
