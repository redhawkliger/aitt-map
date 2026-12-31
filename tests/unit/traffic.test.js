import { describe, it, expect } from 'vitest';
import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import { buildStyle, MAP_SLOTS, VARIANTS } from '../../src/style/build.js';
import { readFileSync } from 'node:fs';
import { trafficLayer, TRAFFIC_ICONS, ICONS_FROM, LEGS_FROM } from '../../src/layers/traffic.js';
import { featureFilter } from '@maplibre/maplibre-gl-style-spec';

function fakeTokens() {
  const t = {}; let i = 1;
  for (const v of VARIANTS) for (const s of MAP_SLOTS) t[`--map-${v}-${s}`] = '#' + (i++).toString(16).padStart(6, '0');
  return t;
}
const COLOR = /^#[0-9a-f]{6}$/i;
const colorsIn = (v, out = []) => {
  if (typeof v === 'string' && COLOR.test(v)) out.push(v.toLowerCase());
  else if (v && typeof v === 'object') Object.values(v).forEach((x) => colorsIn(x, out));
  return out;
};
const URL_ = 'pmtiles://http://localhost/data/traffic.pmtiles';

describe('traffic-control layer', () => {
  const tokens = fakeTokens();
  for (const v of VARIANTS) {
    it(`${v}: makes a valid style when added on top of the basemap`, () => {
      const base = buildStyle(tokens, v, { basemapUrl: 'pmtiles://http://localhost/data/california.pmtiles', glyphs: 'http://localhost/f/{fontstack}/{range}.pbf' });
      const t = trafficLayer(tokens, v, URL_);
      const st = { ...base, sources: { ...base.sources, [t.id]: t.source }, layers: [...base.layers, ...t.layers] };
      expect(validateStyleMin(st)).toEqual([]);
    });
  }
  it('every colour comes from the tokens', () => {
    const allowed = new Set(Object.values(tokens));
    const t = trafficLayer(tokens, 'night', URL_);
    expect(colorsIn(t.layers).filter((c) => !allowed.has(c))).toEqual([]);
    for (const icon of Object.values(TRAFFIC_ICONS)) for (const slot of icon.slots) expect(MAP_SLOTS).toContain(slot);
  });
  it('signals, stop and yield signs, bike lanes, bus stops and lane/speed labels are all drawn; crosswalks are not', () => {
    const t = trafficLayer(tokens, 'night', URL_);
    const ids = t.layers.map((l) => l.id);
    for (const id of ['traffic-bike', 'traffic-control', 'traffic-bus', 'traffic-lanes-label']) expect(ids).toContain(id);
    const kinds = JSON.stringify(t.layers.find((l) => l.id === 'traffic-control').filter);
    for (const k of ['traffic_signals', 'stop', 'give_way']) expect(kinds).toContain(k);
    expect(kinds).not.toContain('"crossing"');
    expect(Object.keys(TRAFFIC_ICONS)).not.toContain('crossing');
    expect(t.group).toBe('data');
    expect(t.name).toBe('Road details');
  });
  it('icons and lane labels only appear from zoom 16, so corridor and city views stay quiet', () => {
    const t = trafficLayer(tokens, 'night', URL_);
    expect(ICONS_FROM).toBe(16);
    for (const id of ['traffic-control', 'traffic-rail', 'traffic-bus', 'traffic-lanes-label']) expect(t.layers.find((l) => l.id === id).minzoom, id).toBeGreaterThanOrEqual(16);
  });
  const control = () => trafficLayer(tokens, 'night', URL_).layers.find((l) => l.id === 'traffic-control');
  const shown = (zoom, properties) => featureFilter(control().filter, 'layers[0].filter').filter({ zoom }, { type: 1, properties });
  it('an all-way stop has a sign on each leg from zoom 17 and nothing below it: the sign for its middle is never drawn', () => {
    expect(LEGS_FROM).toBe(17);
    const middle = { kind: 'stop', allway: 1, mid: 1 }, leg = { kind: 'stop', allway: 1, est: 1 };
    expect([shown(16, middle), shown(16, leg)]).toEqual([false, false]);
    expect([shown(17, middle), shown(17, leg)]).toEqual([false, true]);
    expect([shown(19, middle), shown(19, leg)]).toEqual([false, true]);
  });
  it('a signal shows from zoom 16; stop, yield and rail-crossing signs only from zoom 17, where their words can be read', () => {
    for (const zoom of [16, 17, 19]) expect(shown(zoom, { kind: 'traffic_signals' }), `signal at ${zoom}`).toBe(true);
    for (const kind of ['stop', 'give_way']) expect([16, 16.9, 17, 19].map((zoom) => shown(zoom, { kind })), kind).toEqual([false, false, true, true]);
    expect(trafficLayer(tokens, 'night', URL_).layers.find((l) => l.id === 'traffic-rail').minzoom).toBe(17);
  });
  it('a sign with words has one picture, the complete one: no small stop sign or crossbuck without its words', () => {
    for (const kind of ['stop', 'give_way', 'level_crossing']) expect(TRAFFIC_ICONS[kind].close, kind).toBe(true);
    for (const kind of ['traffic_signals', 'bus', 'bus_quiet', 'mini_roundabout']) expect(TRAFFIC_ICONS[kind].close, kind).toBeUndefined();
    expect(TRAFFIC_ICONS.stop.draw.length).toBe(3); // (canvas, size, colours): no "small" way to draw it
    const said = [];
    const g = new Proxy({}, { get: (_, k) => (k === 'fillText' ? (w) => said.push(w) : () => {}), set: () => true });
    TRAFFIC_ICONS.stop.draw(g, 24, {}); // its letters are strokes, not type: the word is the icon's own
    expect(TRAFFIC_ICONS.stop.word).toBe('STOP');
    TRAFFIC_ICONS.level_crossing.draw(g, 88, {});
    expect(said.join(' ')).toBe('CROSS ING RAIL ROAD');
    expect(JSON.stringify(trafficLayer(tokens, 'night', URL_).layers.find((l) => l.id === 'traffic-rail').layout['icon-image'])).not.toContain('-s-');
  });
  it('no icon is ever drawn on another; from zoom 17 the signs, each beside its own leg, may touch', () => {
    expect(control().layout['icon-allow-overlap']).toBeUndefined();
    expect(control().layout['icon-ignore-placement']).toBeUndefined();
    expect(control().layout['icon-padding']).toEqual(['step', ['zoom'], 1, 17, 0]);
    expect(TRAFFIC_ICONS.stop.px.large).toBe(24); // 12 m at zoom 17; scripts/controls.mjs puts the signs 14 m or more apart
    expect(JSON.stringify(control().layout['symbol-sort-key'])).toContain('"traffic_signals",0'); // a signal is placed first
  });
  it('a rail crossing is a layer of its own that never overlaps: it comes before the signals, so it gives way to them', () => {
    const t = trafficLayer(tokens, 'night', URL_);
    const ids = t.layers.map((l) => l.id);
    const rail = t.layers.find((l) => l.id === 'traffic-rail');
    expect(JSON.stringify(rail.filter)).toContain('level_crossing');
    expect(JSON.stringify(control().filter)).not.toContain('level_crossing');
    expect(rail.layout['icon-allow-overlap']).toBeUndefined();
    expect(ids.indexOf('traffic-rail')).toBeLessThan(ids.indexOf('traffic-bus'));
    expect(ids.indexOf('traffic-bus')).toBeLessThan(ids.indexOf('traffic-control'));
  });
  it('each icon has a small picture for below zoom 17 and a large one from it, never one picture shrunk', () => {
    const image = JSON.stringify(control().layout['icon-image']);
    expect(image).toContain('"-s-night"');
    expect(image).toContain('"-night"');
    const size = control().layout['icon-size'];
    expect(Math.min(...size.slice(3).filter((_, i) => i % 2 === 1))).toBeGreaterThanOrEqual(1);
  });
});

describe('road details on a theme that asks for quiet lines (look.details)', () => {
  const tokens = fakeTokens();
  const look = { bike: { color: '#9DB8A8', width: 1.5 }, lanes: { inside: true, from: 17 } };
  const L = (id, l) => trafficLayer(tokens, 'day', URL_, l).layers.find((x) => x.id === id);
  it('without a look the layers are exactly as before', () => {
    expect(trafficLayer(tokens, 'day', URL_, undefined)).toEqual(trafficLayer(tokens, 'day', URL_));
    expect(trafficLayer(tokens, 'day', URL_, {})).toEqual(trafficLayer(tokens, 'day', URL_));
    expect(L('traffic-lanes-label').layout['text-offset']).toEqual([0, 1.15]);
    expect(L('traffic-lanes-label').metadata).toBeUndefined();
  });
  it('bike paths and lanes are a thin line in the theme\'s colour', () => {
    for (const id of ['traffic-bike', 'traffic-bike-lane']) expect(L(id, look).paint, id).toMatchObject({ 'line-color': '#9DB8A8', 'line-width': 1.5 });
  });
  it('lane counts sit in the middle of the road, from the zoom it is wide enough, and under the map\'s names', () => {
    const l = L('traffic-lanes-label', look);
    expect(l.layout['text-offset']).toEqual([0, 0]);
    expect(l.minzoom).toBe(17);
    expect(l.metadata).toEqual({ under: 'labels' });
    expect(l.layout['text-pitch-alignment']).toBe('viewport');
  });
  it('Streets asks for this, in a colour quiet enough for a base map', async () => {
    const { THEMES } = await import('../../src/style/theme.js');
    const d = THEMES.find((t) => t.id === 'streets').look.details;
    // Lane counts stay beside the road for now: the review's small-text probe (map-review/views.json) reads the count beside W 135th St.
    expect(d).toMatchObject({ bike: look.bike, lanes: { from: 17 } });
    expect(Object.keys(d).sort()).toEqual(['bike', 'bus', 'intersections', 'lanes']);
    expect(L('traffic-lanes-label', d).minzoom).toBe(17);
    // Bus stops: the small solid grey bus (no square, no colour), and only from zoom 17 (on Day the blue square from 16, as before).
    expect(L('traffic-bus', d).layout['icon-image']).toBe('tc-bus_quiet-day');
    expect(L('traffic-bus', d).filter).toEqual(['>=', ['zoom'], 17]);
    expect(L('traffic-bus').filter).toBeUndefined();
    expect(TRAFFIC_ICONS.bus_quiet.slots).toEqual(['tc-label', 'tc-white']); // grey and white only
    const drawn = { fill: 0, stroke: 0 };
    TRAFFIC_ICONS.bus_quiet.draw(new Proxy({}, { get: (_, k) => (k in drawn ? () => drawn[k]++ : () => {}), set: () => true }), 14, {});
    expect(drawn.fill).toBeGreaterThan(0); // a solid shape,
    expect(drawn.stroke).toBe(0); // not an outline
    expect(L('traffic-lanes-label', d).layout['text-offset']).toEqual([0, 1.15]);
    for (const t of THEMES.filter((x) => x.id !== 'streets')) expect(t.look?.details, t.id).toBeUndefined();
  });
});

describe('intersections drawn as intersections (look.details.intersections)', () => {
  const tokens = fakeTokens();
  const ix = { from: 16, road: { major: '#EAE3D6', minor: '#FFFFFF' }, marks: { major: '#FFFFFF', minor: '#C2C9D0' }, curb: '#C2C9D0' };
  const layers = (l) => trafficLayer(tokens, 'day', URL_, l).layers;
  const NEW = ['traffic-corner', 'traffic-curb', 'traffic-crosswalk', 'traffic-stop-line'];
  it('only a theme that asks gets them: Day and every other theme draw none', async () => {
    for (const id of NEW) expect(layers().find((l) => l.id === id), id).toBeUndefined();
    const { THEMES } = await import('../../src/style/theme.js');
    for (const t of THEMES) expect(layers(t.look?.details).some((l) => NEW.includes(l.id)), t.id).toBe(t.id === 'streets');
  });
  it('they lie on the ground, from zoom 16: corners and kerbs under the map\'s road surfaces, so no road is cut by one; crosswalks and stop lines on the roads, under the names', () => {
    const ls = layers({ intersections: ix });
    expect(ls.slice(0, 4).map((l) => l.id)).toEqual(NEW);
    for (const l of ls.slice(0, 4)) expect(l, l.id).toMatchObject({ 'source-layer': 'intersection', minzoom: 16 });
    // Crosswalks and stop lines can come later than the corners: at zoom 16 the bars are 1.5 px and run together.
    expect(layers({ intersections: { ...ix, marksFrom: 17 } }).slice(0, 4).map((l) => l.minzoom)).toEqual([16, 16, 17, 17]);
    expect(ls.slice(0, 4).map((l) => l.metadata.under)).toEqual(['roads', 'roads', 'labels', 'labels']);
    expect(ls.slice(4).filter((l) => l.id !== 'traffic-marks-guard')).toEqual(layers()); // the icons and lines are untouched
  });
  it('nothing is written on a crosswalk or a stop line: unseen marks along them are placed before the lane counts', () => {
    const ls = layers({ intersections: { ...ix, marksFrom: 17 }, lanes: { from: 17 } });
    const ids = ls.map((l) => l.id);
    const guard = ls.find((l) => l.id === 'traffic-marks-guard');
    expect(ids.indexOf('traffic-marks-guard')).toBeGreaterThan(ids.indexOf('traffic-lanes-label')); // later in the list is placed first
    expect(ids.indexOf('traffic-marks-guard')).toBeLessThan(ids.indexOf('traffic-control')); // a signal still wins
    expect(guard.filter).toEqual(['in', ['get', 'part'], ['literal', ['crosswalk', 'stop']]]);
    expect(guard).toMatchObject({ minzoom: 17, paint: { 'text-opacity': 0 }, layout: { 'symbol-placement': 'line', 'text-padding': 6 } });
    expect(guard.layout['text-allow-overlap']).toBeUndefined();
    expect(ls.find((l) => l.id === 'traffic-lanes-label').layout['text-allow-overlap']).toBeUndefined(); // so the counts give way
    expect(layers({ lanes: { from: 17 } }).some((l) => l.id === 'traffic-marks-guard')).toBe(false); // no intersections drawn, nothing to guard
  });
  it('corners are road surface in the road\'s own colour; crosswalks are bars, twice as wide each zoom', () => {
    const ls = layers({ intersections: ix });
    expect(ls[0].type).toBe('fill');
    expect(ls[0].paint['fill-color']).toEqual(['case', ['==', ['get', 'on'], 'major'], '#EAE3D6', '#FFFFFF']);
    expect(ls[2].paint['line-dasharray']).toEqual([0.5, 0.5]);
    expect(ls[2].paint['line-width']).toEqual(['interpolate', ['exponential', 2], ['zoom'], 16, 3, 22, 192]);
    expect(ls[3].paint['line-dasharray']).toBeUndefined(); // a stop line is solid
  });
  it('Streets\' corners match its road colours and the widths the shapes were cut to', async () => {
    const { THEMES, checkTheme, INTERSECTION_WIDTHS } = await import('../../src/style/theme.js');
    const { CORNER } = await import('../../scripts/controls.mjs');
    const { CROSSWALK_PX16 } = await import('../../src/layers/traffic.js');
    const t = THEMES.find((x) => x.id === 'streets');
    expect(t.look.details.intersections.road).toEqual({ major: t.colors['road-major'], minor: t.colors['road-minor'] });
    for (const k of ['major', 'minor']) expect(t.look.roads.widthAt[k].find((s) => s[0] === 16)[1]).toBe(INTERSECTION_WIDTHS[k]);
    expect(CROSSWALK_PX16).toBe(CORNER.walk);
    expect(checkTheme(t)).toEqual([]);
    const wrong = checkTheme({ ...t, look: { ...t.look, details: { ...t.look.details, intersections: { from: 12, road: { major: '#000000', minor: '#FFFFFF' }, marks: { major: 'white', minor: '#C2C9D0' } } } } }).join(' | ');
    for (const p of ['intersections.from', 'intersections.road.major', 'intersections.marks.major']) expect(wrong).toContain(p);
    expect(t.look.details.intersections.marksFrom).toBe(17);
    expect(checkTheme({ ...t, look: { ...t.look, details: { ...t.look.details, intersections: { ...t.look.details.intersections, marksFrom: 15 } } } }).join(' | ')).toContain('intersections.marksFrom');
  });
});

describe('traffic labels and credits', () => {
  const tokens = fakeTokens();
  it('a one-lane street says "1 lane", not "1 lanes"', () => {
    const f = JSON.stringify(trafficLayer(tokens, 'night', URL_).layers.find((l) => l.id === 'traffic-lanes-label').layout['text-field']);
    expect(f).toContain('" lane"');
    expect(f).toContain('" lanes"');
  });
  it('does not repeat the OpenStreetMap credit the basemap already shows', () => {
    expect(trafficLayer(tokens, 'night', URL_).source.attribution).toBeUndefined();
  });
});

describe('road details in every map style', () => {
  it('every style has every colour it needs in map-tokens.css', () => {
    const css = readFileSync(new URL('../../src/theme/map-tokens.css', import.meta.url), 'utf8');
    const defined = new Set([...css.matchAll(/(--map-[\w-]+)\s*:\s*#[0-9a-fA-F]{6}/g)].map((m) => m[1]));
    const missing = VARIANTS.flatMap((v) => MAP_SLOTS.map((s) => `--map-${v}-${s}`)).filter((k) => !defined.has(k));
    expect(missing).toEqual([]);
  });
});
