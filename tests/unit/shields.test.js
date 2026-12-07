import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { SHIELD_KINDS, BOX_STATES, SHIELD_COLORS, shieldKind, shieldKindExpression, shieldParts, shieldSvg, shieldImage, shieldLayer } from '../../src/style/shields.js';
import { THEMES, themeStyle } from '../../src/style/theme.js';
import { skinStyle } from '../../src/style/skin.js';

const OPTS = { basemapUrl: 'pmtiles://http://localhost/data/us/pieces.json', glyphs: 'http://localhost/fonts/{fontstack}/{range}.pbf', sprite: 'http://localhost/sprites/v4/light' };
// network names as they are in our US tiles
const NETWORKS = { 'US:I': 'i', 'US:I:Alternate': 'i', 'US:I:Business:Loop': 'ibus', 'US:I:Business:Spur': 'ibus', 'US:US': 'us', 'US:US:Spur': 'us', 'US:US:Truck': 'us', 'US:US:Bypass': 'us',
  'US:CA': 'ca', 'US:CA:Business': 'ca', 'US:NY': 'circle', 'US:NJ': 'circle', 'US:NY:Truck': 'circle', 'US:TX': 'box', 'US:IL': 'box', 'US:IN': 'box', 'US:IA': 'circle', 'US:ID': 'circle',
  'US:TX:Loop': 'box', 'US:CA:CR': 'county', 'US:NJ:CR': 'county', 'US:NJ:CR:Spur': 'county', 'US:NJ:Bergen': 'county', 'US:NY:Suffolk': 'county', 'US:NJ:Essex:Spur': 'county',
  'US:NY:Parkway:LI': 'other', 'US:NY:Parkway:NYC': 'other', 'US:NJ:GSP': 'other', 'US:TX:NTTA': 'other', 'US:TX:FM': 'box', 'NL:S-road': 'other', 'e-road': 'other', '': 'other' };
// A small reader for the few map-style operators the shield rules use; the browser test checks the real map agrees.
function evaluate(e, props) {
  if (!Array.isArray(e)) return e;
  const [op, ...a] = e;
  const v = (x) => evaluate(x, props);
  const hit = (key, label) => (Array.isArray(label) ? label.includes(key) : label === key);
  switch (op) {
    case 'literal': return a[0];
    case 'get': return props[a[0]] ?? null;
    case 'coalesce': return a.map(v).find((x) => x !== null && x !== undefined) ?? null;
    case 'length': return v(a[0]).length;
    case 'slice': return v(a[0]).slice(v(a[1]), a.length > 2 ? v(a[2]) : undefined);
    case 'index-of': return v(a[1]).indexOf(v(a[0]));
    case 'concat': return a.map(v).join('');
    case '==': return v(a[0]) === v(a[1]);
    case '!=': return v(a[0]) !== v(a[1]);
    case '>=': return v(a[0]) >= v(a[1]);
    case '<=': return v(a[0]) <= v(a[1]);
    case 'any': return a.some(v);
    case 'case': { for (let i = 0; i + 1 < a.length; i += 2) if (v(a[i])) return v(a[i + 1]); return v(a.at(-1)); }
    case 'match': { const key = v(a[0]); for (let i = 1; i + 1 < a.length; i += 2) if (hit(key, a[i])) return v(a[i + 1]); return v(a.at(-1)); }
    default: throw new Error(`operator ${op} is not in the test reader`);
  }
}

describe('route shields (docs/themes-prd.md, revision 2)', () => {
  it('each kind of route gets its own shield', () => {
    for (const [network, kind] of Object.entries(NETWORKS)) expect(shieldKind(network), network).toBe(kind);
    expect(shieldKind(undefined)).toBe('other');
    expect(new Set(Object.values(NETWORKS))).toEqual(new Set(SHIELD_KINDS));
  });
  it('the map-style rule gives the same answer as shieldKind, with and without state shields', () => {
    for (const stateShields of [true, false]) {
      const expr = shieldKindExpression({ stateShields });
      for (const network of Object.keys(NETWORKS)) expect(evaluate(expr, { network }), network).toBe(shieldKind(network, { stateShields }));
      expect(evaluate(expr, {})).toBe('other');
    }
    expect(shieldKind('US:CA', { stateShields: false })).toBe('circle'); // the fallback: the generic M1-5 state shield
    expect(shieldKind('US:TX', { stateShields: false })).toBe('circle');
    expect(shieldKind('US:I', { stateShields: false })).toBe('i');
  });
  it('MUTCD colours: Interstate red over blue, US black on white, state black on white, county yellow on blue', () => {
    const fills = (kind) => shieldParts(kind).map((p) => p.fill);
    expect(fills('i')).toEqual([SHIELD_COLORS.white, SHIELD_COLORS.blue, SHIELD_COLORS.red, SHIELD_COLORS.white]);
    expect(fills('ibus')).toEqual([SHIELD_COLORS.white, SHIELD_COLORS.green, SHIELD_COLORS.white]);
    expect(fills('us')).toEqual([SHIELD_COLORS.black, SHIELD_COLORS.white]);
    expect(fills('circle')).toEqual([SHIELD_COLORS.black, SHIELD_COLORS.white]);
    expect(fills('box')).toEqual([SHIELD_COLORS.black, SHIELD_COLORS.white]);
    expect(fills('ca')).toEqual([SHIELD_COLORS.white, SHIELD_COLORS.green]);
    expect(fills('county')).toEqual([SHIELD_COLORS.yellow, SHIELD_COLORS.blue]);
    expect(shieldParts('nope')).toBeNull();
    expect(BOX_STATES).not.toContain('CA');
  });
  it('every shield is a well-formed SVG of our own paths, in three widths, and every kind has its own shape', () => {
    const shapes = new Set();
    for (const kind of SHIELD_KINDS) for (const size of ['a', 'b', 'c']) {
      const svg = shieldSvg(kind, size);
      expect(svg).toMatch(new RegExp(`^<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${{ a: 24, b: 31, c: 38 }[size]} 24"`));
      expect(svg.endsWith('</svg>')).toBe(true);
      expect(svg).not.toMatch(/NaN|undefined|<image|href|<text/); // paths only: no pictures, no linked files
      for (const d of svg.match(/ d="[^"]+"/g)) expect(d).toMatch(/^ d="M[-\d., MLHVQCAZ]+Z"$/);
      for (const id of svg.match(/id="[^"]+"/g) ?? []) expect(id).toContain(`aitt-${kind}-${size}-`); // safe to put several on one page
      expect((svg.match(/<clipPath/g) ?? []).length).toBe((svg.match(/clip-path=/g) ?? []).length);
      if (size === 'a') shapes.add(shieldParts(kind, size).map((p) => p.d + p.fill).join('|'));
    }
    expect(shapes.size).toBe(SHIELD_KINDS.length);
    expect(shieldParts('box')[0].fill).not.toBe(shieldParts('other')[0].fill);
    expect(shieldSvg('i', 'z')).toBeNull();
    expect(shieldImage('aitt-shield/i/a')).toBeNull(); // no canvas outside a browser: the browser test covers drawing
    expect(shieldImage('aitt-pat/hatch/000000')).toBeNull();
  });
  it('no third-party shield sprites are used or shipped for route numbers', () => {
    const layer = themeStyle('day', OPTS).layers.find((l) => l.id === 'roads_shields');
    expect(JSON.stringify(layer.layout['icon-image'])).toContain('aitt-shield/');
    expect(JSON.stringify(layer.layout['icon-image'])).not.toMatch(/generic_shield|US:I-|char/);
    expect(readdirSync(new URL('../../src/style/', import.meta.url)).some((f) => /\.(png|svg)$/.test(f))).toBe(false);
    expect(readFileSync(new URL('../../src/style/shields.js', import.meta.url), 'utf8')).not.toMatch(/https?:\/\/(?!www\.w3\.org)/);
  });
  it('one shared set: Day, Grayscale, Planning, Topo and Newspaper have the very same shield layer, and so do the skins', () => {
    const day = themeStyle('day', OPTS).layers.find((l) => l.id === 'roads_shields');
    for (const t of THEMES) expect(themeStyle(t, OPTS).layers.find((l) => l.id === 'roads_shields'), t.id).toEqual(day);
    for (const skin of ['day', 'night']) expect(skinStyle(skin, OPTS).layers.find((l) => l.id === 'roads_shields').layout).toEqual(day.layout);
    // the label font the map has already loaded: a bolder one was an extra download and cost 150 ms on a phone's first view
    expect(day.layout['text-font']).toEqual(['Overpass SemiBold']);
  });
  it('the number is readable on its sign, and sits in the blue field of an Interstate shield', () => {
    const layer = shieldLayer({ id: 'roads_shields', layout: {}, paint: {} });
    const colour = (network) => evaluate(layer.paint['text-color'], { network, shield_text: '5' });
    expect(colour('US:I')).toBe('#FFFFFF');
    expect(colour('US:CA')).toBe('#FFFFFF');
    expect(colour('US:US')).toBe('#111111');
    expect(colour('US:NY')).toBe('#111111');
    expect(colour('US:CA:CR')).toBe('#FFCD00');
    const image = (network, shield_text) => evaluate(layer.layout['icon-image'], { network, shield_text }).toString();
    expect(image('US:I', '5')).toBe('aitt-shield/i/a');
    expect(image('US:I', '880')).toBe('aitt-shield/i/b');
    expect(image('US:CA', '17')).toBe('aitt-shield/ca/a');
    expect(image('US:NJ:Bergen', '503A')).toBe('aitt-shield/county/c');
    expect(evaluate(layer.layout['text-offset'], { network: 'US:I', shield_text: '5' })[1]).toBeGreaterThan(0.3);
    const off = shieldLayer({ layout: {}, paint: {} }, { stateShields: false });
    expect(evaluate(off.layout['icon-image'], { network: 'US:CA', shield_text: '17' }).toString()).toBe('aitt-shield/circle/a');
  });
});
