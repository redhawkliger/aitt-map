import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { createExpression, featureFilter } from '@maplibre/maplibre-gl-style-spec';
import { SHIELD_KINDS, BOX_STATES, SHIELD_COLORS, shieldKind, shieldKindExpression, shieldParts, shieldSvg, shieldImage, shieldLayer } from '../../src/style/shields.js';
import { THEMES, themeStyle } from '../../src/style/theme.js';
import { skinStyle } from '../../src/style/skin.js';

const OPTS = { basemapUrl: 'pmtiles://http://localhost/data/us/pieces.json', glyphs: 'http://localhost/fonts/{fontstack}/{range}.pbf', sprite: 'http://localhost/sprites/v4/light' };
// network names as they are in our US tiles
const NETWORKS = { 'US:I': 'i', 'US:I:Alternate': 'i', 'US:I:Business:Loop': 'ibus', 'US:I:Business:Spur': 'ibus', 'US:US': 'us', 'US:US:Spur': 'us', 'US:US:Truck': 'us', 'US:US:Bypass': 'us',
  'US:CA': 'ca', 'US:CA:Business': 'ca', 'US:NY': 'circle', 'US:NJ': 'circle', 'US:NY:Truck': 'circle', 'US:TX': 'box', 'US:IL': 'box', 'US:IN': 'box', 'US:IA': 'circle', 'US:ID': 'circle',
  'US:TX:Loop': 'box', 'US:CA:CR': 'county', 'US:NJ:CR': 'county', 'US:NJ:CR:Spur': 'county', 'US:NJ:Bergen': 'county', 'US:NY:Suffolk': 'county', 'US:NJ:Essex:Spur': 'county',
  'US:NY:Parkway:LI': 'other', 'US:NY:Parkway:NYC': 'other', 'US:NJ:GSP': 'other', 'US:TX:NTTA': 'other', 'US:TX:FM': 'box', 'NL:S-road': 'other', 'e-road': 'other', '': 'other' };
// The map's own expression engine, so a rule that passes here is one the map can read.
function evaluate(e, props) {
  const made = createExpression(e, 'layers[0].layout.text-field');
  if (made.result === 'error') throw new Error(made.value.map((x) => x.message).join('; '));
  return made.value.evaluate({ zoom: 12 }, { type: 2, properties: props });
}
/** What the shield layer draws for a road: "<kind> <number>", or null when it gets no shield. */
function drawn(props) {
  const layer = themeStyle('day', OPTS).layers.find((l) => l.id === 'roads_shields');
  if (!featureFilter(layer.filter, 'layers[0].filter').filter({ zoom: 12 }, { type: 2, properties: props })) return null;
  return `${evaluate(layer.layout['icon-image'], props).toString().split('/')[1]} ${evaluate(layer.layout['text-field'], props)}`;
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
  // Properties as they are in the California tiles (build 20261114).
  const major = { kind: 'major_road' };
  it('a road that is also a historic, future or business route shows its current route number', () => {
    const hist = { ...major, network: 'US:US:Historic', shield_text: '99', network_1: 'US:US:Historic', shield_text_1: '99' };
    expect(drawn({ ...hist, ref: 'CA 263;US 99 Hist', network_2: 'US:CA', shield_text_2: '263' })).toBe('ca 263');
    expect(drawn({ ...hist, ref: 'CA 273;US 99 Hist', network_2: 'US:CA', shield_text_2: '273' })).toBe('ca 273');
    expect(drawn({ ...major, ref: 'I 5 BUS;CA 265;US 99 Hist', network: 'US:I:Business:Loop', shield_text: '5', network_1: 'US:I:Business:Loop', shield_text_1: '5',
      network_2: 'US:US:Historic', shield_text_2: '99', network_3: 'US:CA', shield_text_3: '265' })).toBe('ca 265');
    expect(drawn({ kind: 'highway', ref: 'CA 15', network: 'US:I:Future', shield_text: '15', network_1: 'US:I:Future', shield_text_1: '15', network_2: 'US:CA', shield_text_2: '15' })).toBe('ca 15');
    // on its own, a business route keeps its own green shield
    expect(drawn({ ...major, network: 'US:I:Business:Loop', shield_text: '80', network_1: 'US:I:Business:Loop', shield_text_1: '80' })).toBe('ibus 80');
    // two current routes: the first one still wins
    expect(drawn({ kind: 'highway', network: 'US:I', shield_text: '15', network_1: 'US:I', shield_text_1: '15', network_2: 'US:CA', shield_text_2: '18' })).toBe('i 15');
  });
  /** A road with these routes, listed the way the tiles list them. */
  const road = (...routes) => Object.assign({ ...major, network: routes[0][0], shield_text: routes[0][1] },
    ...routes.map(([network, text], i) => ({ [`network_${i + 1}`]: network, [`shield_text_${i + 1}`]: text })));
  it('a historic or old route never gets a shield: it would look like a route in use', () => {
    expect(drawn(road(['US:US:Historic', '40']))).toBeNull(); // 16th Street, Sacramento
    expect(drawn(road(['US:US:Historic', '6'], ['US:US:Historic', '99']))).toBeNull(); // San Fernando Road
    expect(drawn(road(['US:US:Old', '66']))).toBeNull();
    expect(drawn(road(['US:CA:Old', '42']))).toBeNull(); // Manchester Avenue, Los Angeles
    expect(drawn(road(['US:CA:Historic', '163']))).toBeNull();
    expect(drawn(road(['US:US:Historic', '80'], ['US:CA:Historic', '163']))).toBeNull();
    expect(drawn(road(['US:US:Historic', '66'], ['US:Auto:Trail', 'NOTR']))).toBeNull(); // an old named trail, not a route number
    // a county whose name starts with "Old" is not an old route
    expect(drawn(road(['US:KY:Oldham', '12']))).toBe('county 12');
  });
  it('a historic or old route gives way to any route in use on the same road, however far down the list', () => {
    expect(drawn(road(['US:US:Historic', '6'], ['US:US:Historic', '66'], ['US:US:Historic', '99'], ['US:CA', '110']))).toBe('ca 110'); // Arroyo Seco Parkway
    expect(drawn(road(['US:US:Historic', '99'], ['US:CA:CR', 'A8']))).toBe('county A8'); // South Main Street
    expect(drawn(road(['US:US:Historic', '99'], ['US:CA:Business', '99']))).toBe('ca 99'); // Union Avenue
    expect(drawn(road(['US:US:Old', '101'], ['US:CA', '271']))).toBe('ca 271');
    // a main route goes before a county or business one
    expect(drawn(road(['US:US:Historic', '99'], ['US:CA:Business', '99'], ['US:CA', '204']))).toBe('ca 204');
    // the route in use is listed first: nothing changes
    expect(drawn(road(['US:I', '40'], ['US:US:Historic', '66']))).toBe('i 40');
    expect(drawn(road(['US:I:Business:Loop', '8'], ['US:US:Historic', '80']))).toBe('ibus 8');
  });
  it('a road with only its number written on it ("CA 187") gets the shield too', () => {
    for (const n of ['109', '114', '187', '222', '283']) expect(drawn({ ...major, ref: `CA ${n}` })).toBe(`ca ${n}`);
    expect(drawn({ kind: 'highway', ref: 'I 5' })).toBe('i 5');
    expect(drawn({ ...major, ref: 'US 50' })).toBe('us 50');
    expect(drawn({ ...major, ref: 'NV 28;CA 28' })).toBe('circle 28');
    // not a plain state, US or Interstate number: no shield, as before
    for (const ref of ['CR 112', 'NF 5', '49', 'US 40 Hist', 'CA 1 Business', 'CA 210U', 'I 405 HOV', 'State Route 21', 'M107', 'MEX 2', 'CR-747', 'CA ']) expect(drawn({ ...major, ref }), ref).toBeNull();
    expect(drawn({ kind: 'highway', ref: 'I 5', is_link: true })).toBeNull(); // a ramp
    expect(drawn(major)).toBeNull();
    expect(drawn({ kind: 'minor_road', ref: 'CA 187' })).toBeNull();
    expect(drawn({ ...major, network: 'US:CA', shield_text: '123456' })).toBeNull();
  });
});
