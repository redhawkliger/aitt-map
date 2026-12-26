/**
 * Route shields: the sign a route number sits on. One shared set for every theme, drawn here as our own SVG paths
 * from the MUTCD descriptions (docs/themes-prd.md, revision 2). No sprite files and nothing to download: the map
 * asks for a shield by name, "aitt-shield/<kind>/<a|b|c>", and it is drawn the first time it is missing.
 *   i       Interstate, M1-1: red band over blue, white number
 *   ibus    Business Interstate, M1-2: the same shape, green
 *   us      US route, M1-4: black number on a white shield
 *   circle  State route, M1-5: black number on a white circle (an oval for three digits or more)
 *   ca      California's own shield: white number on a green spade
 *   box     States whose own marker is a plain white rectangle
 *   county  County route, M1-6: yellow number on a blue pentagon
 *   other   Anything else (parkways, turnpikes, routes outside the US): a plain white rounded sign
 * a, b and c are the widths for 1-2, 3, and 4-5 characters.
 */
export const SHIELD_KINDS = ['i', 'ibus', 'us', 'circle', 'ca', 'box', 'county', 'other'];
/** States whose own route marker is a plain white rectangle with a black edge. */
export const BOX_STATES = ['TX', 'IL', 'IN', 'MA', 'ME', 'CT'];
/** A third part of the network name that is a kind of state route, not a county. */
const STATE_SUFFIXES = ['Truck', 'Business', 'Alternate', 'Spur', 'Bypass', 'Loop', 'Scenic', 'Connector', 'Business:Loop', 'Business:Spur', 'FM', 'RM'];
/** Third parts that are a named road with its own sign we do not draw: a plain sign. */
const NAMED_ROADS = ['GSP', 'Turnpike', 'NJTP', 'ACE', 'Toll', 'PIP', 'NTTA'];
const H = 24;
const WIDTH = { a: 24, b: 31, c: 38 };
const RATIO = 4; // drawn at four times screen size: stays crisp on sharp screens and in print
export const SHIELD_COLORS = { blue: '#003F87', red: '#B01C2E', green: '#006B54', yellow: '#FFCD00', white: '#FFFFFF', black: '#111111' };
const C = SHIELD_COLORS;
/** Drawing time so far, for the speed check: how many shields were drawn and how long it took. */
export const shieldStats = { count: 0, ms: 0 };

/** The kind of shield for a network name from the map data ("US:I", "US:US", "US:CA", "US:CA:CR", ...). */
export function shieldKind(network, { stateShields = true } = {}) {
  const n = network ?? '';
  const state = (st) => (!stateShields ? 'circle' : st === 'CA' ? 'ca' : BOX_STATES.includes(st) ? 'box' : 'circle');
  if (n === 'US:I') return 'i';
  if (n.startsWith('US:I:')) return n.includes('Business') ? 'ibus' : 'i';
  if (n === 'US:US' || n.startsWith('US:US:')) return 'us';
  if (!n.startsWith('US:')) return 'other';
  if (n.length === 5) return state(n.slice(3, 5));
  if (n[5] !== ':') return 'other';
  const rest = n.slice(6);
  if (rest.startsWith('CR')) return 'county';
  if (STATE_SUFFIXES.includes(rest)) return state(n.slice(3, 5));
  if (rest.startsWith('Parkway') || NAMED_ROADS.includes(rest)) return 'other';
  return 'county'; // "US:NJ:Bergen": a county's own network
}

/** Future and business routes: a road's main route goes before these. */
const SIDE_ROUTES = ['US:I:Future', 'US:I:Business'];
const LISTED = [2, 3, 4, 5]; // the tiles' places for a road's other routes
const STATE_CODES = ('AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY').split(' ');
const str = (name) => ['to-string', ['get', name]]; // a missing value reads as ''

/**
 * The route a road's shield shows, as map-style expressions: its network and its number ('' for no shield).
 * The tiles list every route a road carries (network_1, _2, _3) and repeat the first one as network / shield_text.
 *  - A route no longer in use ("US:US:Historic", "US:CA:Old") never shows: on a shield it would look like a current
 *    one. Another route on the same road shows instead (CA 263 is also Historic US 99), or there is no shield.
 *  - A future or business route can come first too: the road's main route wins.
 *  - Some roads have only the written number, ref "CA 187", and no route: that number is read when it is plainly a
 *    state, US or Interstate route. Ramps are left out.
 */
export function shownRoute() {
  const n = ['var', 'n'];
  const side = ['any', ...SIDE_ROUTES.map((r) => ['==', ['slice', n, 0, r.length], r])];
  const old = (name) => ['any', ['>=', ['index-of', ':Historic', name], 0], ['==', ['slice', name, -4], ':Old']];
  // "US:I", "US:US" or a state ("US:CA"): written short, because the map reads this rule several times over
  const main = (i) => ['all', ['!=', str(`shield_text_${i}`), ''], ['==', ['slice', str(`network_${i}`), 0, 3], 'US:'],
    ['any', ['==', ['length', str(`network_${i}`)], 5], ['==', str(`network_${i}`), 'US:I']]];
  const inUse = (i) => ['all', ['!=', str(`shield_text_${i}`), ''], ['!=', str(`network_${i}`), 'US:Auto:Trail'], ['!', old(str(`network_${i}`))]];
  const pick = (test, field) => LISTED.flatMap((i) => [test(i), str(`${field}_${i}`)]);
  const listed = (field) => ['let', 'n', str('network'), ['case', ['!', ['any', side, old(n)]], str(field),
    ...pick(main, field), side, str(field), ...pick(inUse, field), '']];
  // ref "CA 187;NV 28": the first number, cut into its letters and its digits
  const r = ['var', 'r'];
  const written = (then) => ['let', 'r', ['let', 'all', ['concat', str('ref'), ';'], ['slice', ['var', 'all'], 0, ['index-of', ';', ['var', 'all']]]],
    ['let', 'at', ['index-of', ' ', r], ['let', 'to', ['slice', r, 0, ['max', 0, ['var', 'at']]], 'num', ['slice', r, ['+', 1, ['var', 'at']]],
      ['case', ['any', ['has', 'is_link'], ['<=', ['to-number', ['var', 'num'], 0], 0]], '', then]]]];
  const known = (then) => ['match', ['var', 'to'], ['I', 'US', ...STATE_CODES], then, ''];
  return {
    network: ['case', ['has', 'shield_text'], listed('network'), written(known(['concat', 'US:', ['var', 'to']]))],
    number: ['case', ['has', 'shield_text'], listed('shield_text'), written(known(['var', 'num']))],
  };
}

/** The same rule as shieldKind, as a map-style expression on a network name (the road's "network" unless given). */
export function shieldKindExpression({ stateShields = true, network = ['coalesce', ['get', 'network'], ''] } = {}) {
  const n = ['var', 'net'];
  const part = (i, j) => (j === undefined ? ['slice', n, i] : ['slice', n, i, j]);
  const state = stateShields ? ['match', part(3, 5), 'CA', 'ca', BOX_STATES, 'box', 'circle'] : 'circle';
  return ['let', 'net', network, ['case',
    ['==', n, 'US:I'], 'i',
    ['==', part(0, 5), 'US:I:'], ['case', ['>=', ['index-of', 'Business', n], 0], 'ibus', 'i'],
    ['any', ['==', n, 'US:US'], ['==', part(0, 6), 'US:US:']], 'us',
    ['!=', part(0, 3), 'US:'], 'other',
    ['==', ['length', n], 5], state,
    ['!=', part(5, 6), ':'], 'other',
    ['==', part(6, 8), 'CR'], 'county',
    ['match', part(6), STATE_SUFFIXES, true, false], state,
    ['any', ['==', part(6, 13), 'Parkway'], ['match', part(6), NAMED_ROADS, true, false]], 'other',
    'county']];
}

const f = (v) => Math.round(v * 100) / 100;
const SHAPES = {
  interstate: (W, m) => `M${1 + m},${3 + m} Q${W / 2},${f(m * 0.6)} ${W - 1 - m},${3 + m} C${W - 0.5 - m},10 ${W - 2.5 - m},17.5 ${W / 2},${f(23.5 - m * 1.5)} C${2.5 + m},17.5 ${0.5 + m},10 ${1 + m},${3 + m} Z`,
  us: (W, m) => `M${2 + m},${1.5 + m} Q${f(W * 0.27)},${4.2 + m} ${W / 2},${1.2 + m} Q${f(W * 0.73)},${4.2 + m} ${W - 2 - m},${1.5 + m} Q${f(W - 2.6 - m)},5 ${f(W - 0.8 - m)},8.5 `
    + `C${f(W - 0.3 - m)},14 ${W - 3 - m},19.5 ${W / 2},${f(23.2 - m * 1.4)} C${3 + m},19.5 ${f(0.3 + m)},14 ${f(0.8 + m)},8.5 Q${f(2.6 + m)},5 ${2 + m},${1.5 + m} Z`,
  circle: (W, m) => { const rx = f((W - 1) / 2 - m); const ry = f(11.5 - m); return `M${f(0.5 + m)},12 A${rx},${ry} 0 1 0 ${f(W - 0.5 - m)},12 A${rx},${ry} 0 1 0 ${f(0.5 + m)},12 Z`; },
  box: (W, m) => { const r = f(Math.max(0.6, 2.6 - m)); const [x0, y0, x1, y1] = [0.6 + m, 2.5 + m, W - 0.6 - m, 21.5 - m].map(f);
    return `M${f(x0 + r)},${y0} H${f(x1 - r)} Q${x1},${y0} ${x1},${f(y0 + r)} V${f(y1 - r)} Q${x1},${y1} ${f(x1 - r)},${y1} H${f(x0 + r)} Q${x0},${y1} ${x0},${f(y1 - r)} V${f(y0 + r)} Q${x0},${y0} ${f(x0 + r)},${y0} Z`; },
  spade: (W, m) => `M${3 + m},${1 + m} H${W - 3 - m} Q${f(W - 0.6 - m)},${1 + m} ${f(W - 0.6 - m)},${f(3.6 + m)} C${f(W - 0.6 - m)},12 ${f(W - 3.5 - m)},18.5 ${W / 2},${f(23.4 - m * 1.4)} `
    + `C${f(3.5 + m)},18.5 ${f(0.6 + m)},12 ${f(0.6 + m)},${f(3.6 + m)} Q${f(0.6 + m)},${1 + m} ${3 + m},${1 + m} Z`,
  pentagon: (W, m) => `M${3 + m},${1 + m} L${W - 3 - m},${1 + m} L${f(W - 0.7 - m)},13 L${W / 2},${f(23.3 - m * 1.4)} L${f(0.7 + m)},13 Z`,
};
const band = (W, y0, y1) => `M0,${y0} H${W} V${y1} H0 Z`;

/** What a shield is made of: filled SVG paths, bottom first. `clip` keeps a part inside another shape. */
export function shieldParts(kind, size = 'a') {
  const W = WIDTH[size];
  const two = (shape, edge, fill, m = 1.1) => [{ d: SHAPES[shape](W, 0), fill: edge }, { d: SHAPES[shape](W, m), fill }];
  switch (kind) {
    case 'i': case 'ibus': {
      const inner = SHAPES.interstate(W, 0.9);
      const body = kind === 'i' ? C.blue : C.green;
      return [{ d: SHAPES.interstate(W, 0), fill: C.white }, { d: inner, fill: body },
        ...(kind === 'i' ? [{ d: band(W, 0, 8.2), fill: C.red, clip: inner }] : []), { d: band(W, 7.8, 8.6), fill: C.white, clip: inner }];
    }
    case 'us': return two('us', C.black, C.white);
    case 'circle': return two('circle', C.black, C.white);
    case 'box': return two('box', C.black, C.white);
    case 'ca': return two('spade', C.white, C.green, 0.9);
    case 'county': return two('pentagon', C.yellow, C.blue, 1.3);
    case 'other': return two('box', '#5A5F66', C.white, 0.9);
    default: return null;
  }
}

/** The shield as an SVG, for legends, reports and print. `size`: a (1-2 characters), b (3) or c (4-5). */
export function shieldSvg(kind, size = 'a') {
  const parts = shieldParts(kind, size);
  if (!parts || !WIDTH[size]) return null;
  const W = WIDTH[size];
  const clips = parts.filter((p) => p.clip).map((p, i) => `<clipPath id="aitt-${kind}-${size}-${i}"><path d="${p.clip}"/></clipPath>`).join('');
  let k = 0;
  const body = parts.map((p) => `<path d="${p.d}" fill="${p.fill}"${p.clip ? ` clip-path="url(#aitt-${kind}-${size}-${k++})"` : ''}/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">${clips ? `<defs>${clips}</defs>` : ''}${body}</svg>`;
}

export const shieldName = (kind, size) => `aitt-shield/${kind}/${size}`;

/** The image for a shield name, or null when the name is not one of ours (or there is no canvas to draw on). */
export function shieldImage(name) {
  const m = /^aitt-shield\/(\w+)\/([abc])$/.exec(name ?? '');
  const parts = m && shieldParts(m[1], m[2]);
  if (!parts || typeof document === 'undefined' || typeof Path2D === 'undefined') return null;
  const t0 = performance.now();
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH[m[2]] * RATIO;
  canvas.height = H * RATIO;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.scale(RATIO, RATIO);
  for (const p of parts) {
    ctx.save();
    if (p.clip) ctx.clip(new Path2D(p.clip));
    ctx.fillStyle = p.fill;
    ctx.fill(new Path2D(p.d));
    ctx.restore();
  }
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  shieldStats.count += 1;
  shieldStats.ms += performance.now() - t0;
  return { width: img.width, height: img.height, data: new Uint8Array(img.data.buffer), pixelRatio: RATIO };
}

/** The route-number layer, on the shared shields: the right shape for each kind of route, and a number that reads on it. */
export function shieldLayer(layer, { stateShields = true, font = 'Overpass SemiBold' } = {}) {
  const { network, number } = shownRoute();
  const kind = shieldKindExpression({ stateShields, network });
  const chars = ['length', number];
  return { ...layer,
    filter: ['all', ['match', ['get', 'kind'], ['highway', 'major_road'], true, false], ['let', 'chars', chars, ['all', ['>', ['var', 'chars'], 0], ['<=', ['var', 'chars'], 5]]]],
    layout: { ...layer.layout,
      'text-field': number,
      'icon-image': ['concat', 'aitt-shield/', kind, '/', ['step', chars, 'a', 3, 'b', 4, 'c']],
      'icon-size': 0.8, 'text-font': [font], 'text-size': 9.5, 'text-letter-spacing': 0.02,
      'text-offset': ['match', kind, ['i', 'ibus'], ['literal', [0, 0.36]], 'county', ['literal', [0, -0.05]], ['literal', [0, 0.04]]] },
    paint: { ...layer.paint, 'text-color': ['match', kind, ['i', 'ibus', 'ca'], C.white, 'county', C.yellow, C.black] } };
}
