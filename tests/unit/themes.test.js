import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { THEMES, themeStyle, useTheme, checkTheme, themeTokens, MIN_DATA_CONTRAST } from '../../src/style/theme.js';
import { skinStyle, lintStyle, contrast, MAX_FONT_FAMILIES } from '../../src/style/skin.js';
import { patternImage, patternName } from '../../src/style/patterns.js';
import { RAMP } from '../../src/layers/overlays.js';

const OPTS = { basemapUrl: 'pmtiles://http://localhost/data/us/pieces.json', glyphs: 'http://localhost/fonts/{fontstack}/{range}.pbf', sprite: 'http://localhost/sprites/v4/light' };
const WITH_GROUND = { ...OPTS, terrain: { url: 'pmtiles://http://localhost/data/us/terrain/pieces.json' }, contours: 'aitt-dem-contour://{z}/{x}/{y}?x=1' };
const others = THEMES.filter((t) => t.id !== 'day');
const fileOf = (id) => JSON.parse(readFileSync(new URL(`../../src/themes/${id}.json`, import.meta.url), 'utf8'));

describe('map themes (docs/themes-prd.md)', () => {
  it('Day comes first and the five new themes follow', () => {
    expect(THEMES.map((t) => t.name)).toEqual(['Day', 'Grayscale', 'Planning', 'Newspaper', 'Topo', 'Pop']);
    expect(readdirSync(new URL('../../src/themes/', import.meta.url)).filter((f) => f.endsWith('.json')).sort()).toEqual(['grayscale.json', 'newspaper.json', 'planning.json', 'pop.json', 'topo.json']);
  });
  it('test 1: Day from the theme builder is today\'s Day style, exactly', () => {
    expect(themeStyle('day', OPTS)).toEqual(skinStyle('day', OPTS));
    expect(JSON.stringify(themeStyle('day', WITH_GROUND))).toBe(JSON.stringify(skinStyle('day', { ...OPTS, terrain: WITH_GROUND.terrain })));
    expect(useTheme('no-such-theme', () => {}).id).toBe('day');
    expect(useTheme({ id: 'broken' }, () => {}).id).toBe('day');
  });
  for (const t of THEMES) {
    it(`test 2: ${t.name} passes the skin checks and the label rules`, () => {
      expect(checkTheme(t)).toEqual([]);
      for (const opts of [OPTS, WITH_GROUND]) {
        const { problems, families } = lintStyle(themeStyle(t, opts));
        expect(problems).toEqual([]);
        expect(families.length).toBeLessThanOrEqual(MAX_FONT_FAMILIES);
      }
    });
    it(`tests 3 and 4: ${t.name} has a tag and data colours that stand out`, () => {
      expect(t.bestFor.length).toBeGreaterThan(5);
      for (const slot of ['measure', ...RAMP]) expect(t.colors[slot]).toMatch(/^#[0-9a-f]{6}$/i);
      for (const slot of ['earth', 'water', 'road-major', 'road-highway']) expect(contrast(t.colors.measure, t.colors[slot]), slot).toBeGreaterThanOrEqual(MIN_DATA_CONTRAST);
      expect(themeTokens(t)[`--map-${t.id}-measure`]).toBe(t.colors.measure.toLowerCase());
    });
  }
  it('each new theme file is complete on its own and its label fonts are in public/fonts', () => {
    for (const t of others) {
      expect(fileOf(t.id)).toEqual(t);
      for (const f of Object.values(t.fonts ?? {})) expect(existsSync(new URL(`../../public/fonts/${f}/0-255.pbf`, import.meta.url)), f).toBe(true);
    }
  });
  it('Grayscale: every base-map colour is a grey', () => {
    const s = themeStyle('grayscale', OPTS);
    const hexes = JSON.stringify(s.layers).match(/#[0-9a-f]{6}/gi);
    expect(hexes.length).toBeGreaterThan(50);
    for (const h of hexes) expect(h.slice(1, 3).toLowerCase() === h.slice(3, 5).toLowerCase() && h.slice(3, 5).toLowerCase() === h.slice(5, 7).toLowerCase(), h).toBe(true);
    expect(s.layers.find((l) => l.id === 'roads_highway').paint['line-color']).toBe('#FFFFFF');
  });
  it('Planning: roads are all white and ranked by width; no shop icons; buildings only from zoom 15', () => {
    const s = themeStyle('planning', OPTS);
    const at18 = (id) => s.layers.find((l) => l.id === id).paint['line-width'].at(-1);
    for (const id of ['roads_highway', 'roads_major', 'roads_minor', 'roads_other', 'roads_link']) expect(JSON.stringify(s.layers.find((l) => l.id === id).paint['line-color'])).not.toMatch(/#(?!FFFFFF)[0-9A-F]{6}/i);
    expect(at18('roads_highway')).toBeGreaterThan(at18('roads_major'));
    expect(at18('roads_major')).toBeGreaterThan(at18('roads_minor'));
    expect(s.layers.some((l) => l.id === 'pois')).toBe(false);
    expect(s.layers.find((l) => l.id === 'buildings').paint['fill-opacity']).toEqual(['step', ['zoom'], 0, 15, 0.5]);
    // no layer of a theme may differ from Day in minzoom or maxzoom alone: a style swap would not undo it
    const dayZooms = Object.fromEntries(skinStyle('day', OPTS).layers.map((l) => [l.id, [l.minzoom, l.maxzoom]]));
    for (const t of THEMES) for (const l of themeStyle(t, OPTS).layers) if (dayZooms[l.id]) expect([l.minzoom, l.maxzoom], `${t.id} ${l.id}`).toEqual(dayZooms[l.id]);
    expect(s.layers.find((l) => l.id === 'landuse_built').paint['fill-color']).toBe('#F4F2ED');
    expect(THEMES[2].colors.water).toBe('#D6E7EF');
    expect(THEMES[2].colors.park).toBe('#DCEBD2');
  });
  it('tests 5 and 6: Newspaper is one ink on newsprint, serif, capitals, and hatches only when zoomed in', () => {
    const s = themeStyle('newspaper', OPTS);
    const sat = (h) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)); return Math.max(r, g, b) - Math.min(r, g, b); };
    for (const h of JSON.stringify(s.layers).match(/#[0-9a-f]{6}/gi)) expect(sat(h), h).toBeLessThanOrEqual(30); // greys and paper tones only
    const patterns = s.layers.filter((l) => l.paint?.['fill-pattern']);
    expect(patterns.map((l) => l.id).sort()).toEqual(['buildings_pattern', 'landuse_park_pattern', 'water_pattern']);
    for (const l of patterns) expect(l.minzoom).toBeGreaterThanOrEqual(11);
    expect(s.layers.find((l) => l.id === 'places_locality').layout['text-transform']).toBe('uppercase');
    expect(JSON.stringify(s.layers.filter((l) => l.type === 'symbol').map((l) => l.layout['text-font']))).not.toContain('Overpass');
    expect(s.layers.some((l) => l.id === 'roads_shields')).toBe(false);
    expect(JSON.stringify(s)).not.toMatch(/esri|arcgis/i);
  });
  it('Topo draws contour lines and hill shading from our terrain, and nothing extra without it', () => {
    const s = themeStyle('topo', WITH_GROUND);
    expect(s.sources.contours.tiles).toEqual([WITH_GROUND.contours]);
    expect(s.layers.filter((l) => l.source === 'contours').map((l) => l.id)).toEqual(['contours', 'contours_index', 'contours_label']);
    expect(s.layers.some((l) => l.type === 'hillshade')).toBe(true);
    const bare = themeStyle('topo', OPTS);
    expect(bare.sources.contours).toBeUndefined();
    expect(bare.layers.some((l) => l.source === 'contours')).toBe(false);
  });
  it('Pop uses the rounded font and round road ends', () => {
    const s = themeStyle('pop', OPTS);
    expect(s.layers.find((l) => l.id === 'roads_labels_major').layout['text-font']).toEqual(['Nunito ExtraBold']);
    expect(s.layers.find((l) => l.id === 'roads_major').layout['line-cap']).toBe('round');
  });
  it('a broken theme file is caught in plain words', () => {
    const bad = { ...THEMES[3], look: { patterns: [{ on: 'sky', kind: 'zigzag', ink: 'black', minzoom: 3 }], roads: { edge: { motorway: '#000000' } } } };
    const p = checkTheme(bad).join(' | ');
    for (const part of ['only water, park or buildings', 'zigzag', 'pattern ink', 'minzoom', 'not a road class']) expect(p).toContain(part);
    expect(checkTheme({ ...THEMES[1], bestFor: '' })).toContain('"bestFor" is missing');
    expect(checkTheme({ ...THEMES[1], colors: { ...THEMES[1].colors, measure: '#F0F0F0' } }).join(' ')).toContain('data colour');
  });
  it('patterns are small see-through images in the ink colour', () => {
    const img = patternImage(patternName('hatch', '#1a1a1a'));
    expect(img.data.length).toBe(img.width * img.height * 4);
    const alphas = [...img.data].filter((_, i) => i % 4 === 3);
    expect(Math.max(...alphas)).toBeGreaterThan(120); // a thin line: never fully solid
    expect(Math.min(...alphas)).toBe(0);
    expect([...img.data.slice(0, 3)]).toEqual([0x1a, 0x1a, 0x1a]);
    expect(patternImage('townspot')).toBeNull();
    expect(patternImage('aitt-pat/nope/000000')).toBeNull();
  });
});
