import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import { THEMES, TRIAL_THEMES, themeStyle, useTheme, checkTheme, themeTokens, MIN_DATA_CONTRAST, MAX_BASE_CHROMA, MIN_WATER_CONTRAST } from '../../src/style/theme.js';
import { skinStyle, lintStyle, contrast, MIN_CONTRAST, MAX_FONT_FAMILIES } from '../../src/style/skin.js';
import { trafficLayer, MAX_LANES } from '../../src/layers/traffic.js';
import { columnsLayer, columnsData } from '../../src/layers/columns.js';

const OPTS = { basemapUrl: 'pmtiles://http://localhost/data/us/pieces.json', glyphs: 'http://localhost/fonts/{fontstack}/{range}.pbf', sprite: 'http://localhost/sprites/v4/light' };
const WITH_GROUND = { ...OPTS, terrain: { url: 'pmtiles://http://localhost/data/us/terrain/pieces.json' } };
const fileOf = (id) => JSON.parse(readFileSync(new URL(`../../src/themes/trial/${id}.json`, import.meta.url), 'utf8'));
const chroma = (h) => { const v = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)); return Math.max(...v) - Math.min(...v); };
const hexes = (s) => JSON.stringify([s.layers.filter((l) => l.id !== 'roads_shields').map((l) => [l.paint, l.layout]), s.sky ?? null]).match(/#[0-9a-f]{6}/gi);
const day = TRIAL_THEMES.find((t) => t.id === 'calm-day');
const night = TRIAL_THEMES.find((t) => t.id === 'calm-night');
const L = (s, id) => s.layers.find((l) => l.id === id);
const at = (expr, zoom) => expr[expr.indexOf(zoom) + 1];

describe('themes on trial: Calm Day and Calm Night (working names)', () => {
  it('are two new themes beside the six, which stay as they were', () => {
    expect(TRIAL_THEMES.map((t) => [t.id, t.name, t.dark])).toEqual([['calm-day', 'Calm Day', false], ['calm-night', 'Calm Night', true]]);
    expect(THEMES.map((t) => t.id)).toEqual(['day', 'grayscale', 'planning', 'newspaper', 'topo', 'streets']);
    for (const t of TRIAL_THEMES) { expect(THEMES).not.toContain(t); expect(fileOf(t.id)).toEqual(t); expect(useTheme(t.id, () => {})).toBe(t); }
    // none of the options made for them is used by a theme in the picker
    for (const t of THEMES) {
      const look = t.look ?? {};
      for (const k of ['colorAt', 'edgeAt', 'bridgeShadow']) expect(look.roads?.[k], `${t.id} ${k}`).toBeUndefined();
      for (const k of ['buildingOpacity', 'light']) expect(look[k], `${t.id} ${k}`).toBeUndefined();
      expect(look.details?.laneLines, t.id).toBeUndefined();
      expect(look.hillshade?.until, t.id).toBeUndefined();
    }
    expect(themeStyle('day', OPTS)).toEqual(skinStyle('day', OPTS));
  });
  for (const t of TRIAL_THEMES) {
    it(`${t.name} passes the theme checks, the label rules and the style check, flat, over hill shading and quiet`, () => {
      expect(checkTheme(t)).toEqual([]);
      for (const opts of [OPTS, WITH_GROUND, { ...WITH_GROUND, quiet: true }]) {
        const s = themeStyle(t, opts);
        expect(s.name).toBe(`aitt-${t.id}`);
        expect(validateStyleMin(s)).toEqual([]);
        const { problems, families } = lintStyle(s);
        const quietWater = (p) => { const m = /^water_\w+: text .* has contrast ([\d.]+)/.exec(p); return m && Number(m[1]) >= MIN_WATER_CONTRAST; };
        expect(problems.filter((p) => !quietWater(p))).toEqual([]);
        expect(families.length).toBeLessThanOrEqual(MAX_FONT_FAMILIES);
        // a quiet base under data: no saturated hue (the rule of every theme but Day)
        for (const h of hexes(s)) expect(chroma(h), `${t.id} ${h}`).toBeLessThanOrEqual(MAX_BASE_CHROMA);
      }
    });
    it(`${t.name}: names read on their halo, and the data colour stands out from land, water, main roads and freeways`, () => {
      const c = t.colors;
      for (const slot of ['label-road', 'label-road-major', 'label-place', 'label-place-major', 'poi', 'tc-label']) expect(contrast(c[slot], c['label-halo']), slot).toBeGreaterThanOrEqual(MIN_CONTRAST);
      expect(contrast(c['label-water'], c.water)).toBeGreaterThanOrEqual(MIN_CONTRAST);
      for (const slot of ['earth', 'water', 'road-major', 'road-highway']) expect(contrast(c.measure, c[slot]), slot).toBeGreaterThanOrEqual(MIN_DATA_CONTRAST);
      for (const stops of Object.values(t.look.roads.colorAt)) for (const [, col] of stops) expect(contrast(c.measure, col), col).toBeGreaterThanOrEqual(MIN_DATA_CONTRAST);
      expect(themeTokens(t)[`--map-${t.id}-measure`]).toBe(c.measure.toLowerCase());
    });
    it(`${t.name}: no 3D buildings, buildings flat in one solid colour from zoom 15, hill shading under the water`, () => {
      const s = themeStyle(t, WITH_GROUND);
      expect(s.layers.some((l) => l.type === 'fill-extrusion')).toBe(false);
      expect(s.terrain).toBeUndefined();
      expect(L(s, 'buildings').paint).toMatchObject({ 'fill-color': t.colors.building, 'fill-opacity': ['step', ['zoom'], 0, 15, 1] });
      const ids = s.layers.map((l) => l.id);
      expect(ids.indexOf('hillshade')).toBeGreaterThan(-1);
      expect(ids.indexOf('hillshade')).toBeLessThan(ids.indexOf('water'));
      // soft, and gone close up, where the ground heights are coarser than the streets
      const k = L(s, 'hillshade').paint['hillshade-exaggeration'];
      expect(k).toEqual(['interpolate', ['linear'], ['zoom'], 12, t.look.hillshade.strength, 15, 0]);
      expect(t.look.hillshade.strength).toBeLessThanOrEqual(0.3);
      expect(themeStyle(t, OPTS).layers.some((l) => l.type === 'hillshade')).toBe(false); // no ground heights, no shading
      // the shoreline: a line round the water, darker than the water
      const shore = L(s, 'water_shore').paint['line-color'];
      expect(contrast(shore, t.colors.earth)).toBeGreaterThan(contrast(t.colors.water, t.colors.earth) * (t.dark ? 0.8 : 1));
      expect(shore).toBe(t.look.outline.water.color);
    });
    it(`${t.name}: a soft shadow under every bridge, below the bridge and above the roads under it`, () => {
      const s = themeStyle(t, OPTS);
      const ids = s.layers.map((l) => l.id);
      for (const deck of ['roads_bridges_minor', 'roads_bridges_link', 'roads_bridges_major', 'roads_bridges_highway']) {
        const shadow = L(s, `${deck}_shadow`);
        expect(shadow.filter, deck).toEqual(L(s, deck).filter);
        expect(shadow.paint['line-opacity']).toBeLessThanOrEqual(0.4);
        expect(at(shadow.paint['line-width'], 18)).toBeGreaterThan(at(L(s, deck).paint['line-width'], 18));
        expect(at(shadow.paint['line-blur'], 18)).toBeGreaterThan(0);
        expect(ids.indexOf(shadow.id)).toBeGreaterThan(ids.indexOf('roads_highway'));
        expect(ids.indexOf(shadow.id)).toBeLessThan(ids.indexOf('roads_bridges_other_casing'));
      }
      expect(themeStyle('streets', OPTS).layers.some((l) => /_shadow$/.test(l.id))).toBe(false);
    });
    it(`${t.name}: real route shields, the shared set`, () => {
      expect(L(themeStyle(t, OPTS), 'roads_shields').layout).toEqual(L(themeStyle('day', OPTS), 'roads_shields').layout);
    });
    it(`${t.name}: the road details: one signal per intersection and signs on their legs as on Streets, and lane lines`, () => {
      const tokens = { ...Object.fromEntries(['day', 'night'].flatMap((v) => ['tc-bike', 'tc-label', 'label-halo'].map((slot) => [`--map-${v}-${slot}`, '#123456']))) };
      const own = trafficLayer(tokens, t.dark ? 'night' : 'day', 'pmtiles://http://localhost/t.pmtiles', t.look.details);
      const streets = trafficLayer(tokens, t.dark ? 'night' : 'day', 'pmtiles://http://localhost/t.pmtiles', THEMES.find((x) => x.id === 'streets').look.details);
      for (const id of ['traffic-control', 'traffic-rail', 'traffic-bus']) expect(own.layers.find((l) => l.id === id), id).toEqual(streets.layers.find((l) => l.id === id));
      expect(t.look.details.intersections.road).toEqual({ major: t.colors['road-major'], minor: t.colors['road-minor'] });
      expect(own.layers.filter((l) => /^traffic-lane-/.test(l.id)).map((l) => l.id)).toEqual([...Array.from({ length: MAX_LANES - 1 }, (_, i) => `traffic-lane-${i + 1}`), 'traffic-lane-centre', 'traffic-lane-end']);
      // white lines can be read on the main road close up, and on the freeway once it has gone grey
      const ll = t.look.details.laneLines;
      expect(contrast(ll.white, t.colors['road-major'])).toBeGreaterThanOrEqual(3);
      expect(contrast(ll.white, t.look.roads.colorAt.highway.at(-1)[1])).toBeGreaterThanOrEqual(3);
      expect(t.look.roads.colorAt.highway.at(-1)[0]).toBeLessThanOrEqual(ll.from);
      expect(t.look.roads.colorAt.major.at(-1)).toEqual([16, t.colors['road-major']]); // the corners at a signal (from zoom 16) are this colour
    });
  }
  it('Calm Day: the colours asked for, with the few that a check moved', () => {
    const s = themeStyle(day, OPTS);
    expect(L(s, 'earth').paint['fill-color']).toBe('#F5F4F0');
    expect(L(s, 'water').paint['fill-color']).toBe('#B2DCF8');
    expect(day.colors).toMatchObject({ park: '#D7EAD0', wood: '#C7DFBE', building: '#EAE7E0', casing: '#C2C9D0', 'road-minor': '#FFFFFF', 'road-major': '#8A95A3', 'label-road-major': '#323842', 'label-place-major': '#323842' });
    // side streets: white with a thin grey edge
    expect(JSON.stringify(L(s, 'roads_minor').paint['line-color'])).not.toMatch(/#(?!FFFFFF)[0-9A-F]{6}/i);
    expect(L(s, 'roads_minor_casing').paint['line-color']).toBe('#C2C9D0');
    // main roads: a slate tint zoomed out, never white; darker close up, bridges too
    for (const id of ['roads_major', 'roads_bridges_major']) {
      expect(L(s, id).paint['line-color']).toEqual(['interpolate', ['linear'], ['zoom'], 10, '#D2D8E0', 13.5, '#C8D0DA', 15.2, '#C8D0DA', 16, '#8A95A3']);
      expect(JSON.stringify(L(s, id).paint['line-color'])).not.toContain('#FFFFFF');
    }
    // freeways and their ramps: champagne with an edge to zoom 15, grey by 16.5
    for (const id of ['roads_highway', 'roads_bridges_highway', 'roads_link', 'roads_bridges_link']) expect(L(s, id).paint['line-color'], id).toEqual(['interpolate', ['linear'], ['zoom'], 15, '#F5E2AD', 16.5, '#76818F']);
    expect(L(s, 'roads_highway_casing_late').paint['line-color']).toEqual(['interpolate', ['linear'], ['zoom'], 15, '#D6BE8E', 16.5, '#5F6975']);
    expect(L(s, 'roads_tunnels_highway').paint['line-color']).toBe(day.colors.tunnel); // a tunnel stays a tunnel
    expect(L(s, 'water_shore').paint).toEqual({ 'line-color': '#8FB7D5', 'line-width': 1 });
    // what moved from the starting list, and why (the checks are the tests above)
    expect(chroma('#F7E3AA')).toBeGreaterThan(MAX_BASE_CHROMA); // freeway: asked for, too colourful by 5
    expect(chroma('#DEC07B')).toBeGreaterThan(MAX_BASE_CHROMA); // freeway edge
    expect(chroma('#8EC6EC')).toBeGreaterThan(MAX_BASE_CHROMA); // shoreline
    expect(day.colors['label-road']).toBe('#616A77'); // small names: #646D7A is 4.47 on the quiet base's halo, under 4.5
  });
  it('Calm Night: dark slate land and roads, muted amber freeways, pale names, nothing that glows', () => {
    const s = themeStyle(night, OPTS);
    expect(night.effects).toEqual({});
    expect(s.layers.some((l) => /_glow$/.test(l.id))).toBe(false);
    expect(L(s, 'earth').paint['fill-color']).toBe('#181F28');
    expect(L(s, 'water').paint['fill-color']).toBe('#12263D');
    expect(night.colors).toMatchObject({ park: '#1E3029', wood: '#182721', building: '#242C38', 'road-minor': '#26303D', 'road-major': '#3A485C', 'label-road-major': '#E8EEF5', 'label-place-major': '#E8EEF5', 'label-road': '#99A6B8' });
    expect(L(s, 'roads_major').paint['line-color']).toEqual(['interpolate', ['linear'], ['zoom'], 10, '#2C3848', 13.5, '#323F50', 15.2, '#323F50', 16, '#3A485C']);
    expect(at(L(s, 'roads_highway').paint['line-color'], 15)).toBe('#A4885C');
    expect(at(L(s, 'roads_highway_casing_late').paint['line-color'], 15)).toBe('#6B4F24');
    expect(L(s, 'water_shore').paint['line-color']).toBe('#1D3B5D');
    expect(chroma('#A97F3C')).toBeGreaterThan(MAX_BASE_CHROMA); // the amber asked for: too colourful for a base under data
    expect(s.sprite).toBe(OPTS.sprite);
  });
  it('the new theme options are checked in plain words', () => {
    const bad = checkTheme({ ...day, look: { ...day.look, buildingOpacity: 2, light: { intensity: 4 }, hillshade: { ...day.look.hillshade, until: 2 },
      roads: { ...day.look.roads, colorAt: { street: [[10, '#FFFFFF']], major: [[16, '#8A95A3'], [12, 'grey']] }, bridgeShadow: { color: 'black', opacity: 0.9 } },
      details: { ...day.look.details, laneLines: { from: 12, white: 'white', yellow: '#E6C35A', quiet: 3, widths: { highway: 16, major: 12, minor: 10 } } } } }).join(' | ');
    for (const part of ['look.buildingOpacity', 'look.light.intensity', 'look.hillshade.until', 'look.roads.colorAt: "street" is not a road class', 'look.roads.colorAt.major must be',
      'look.roads.bridgeShadow.color', 'look.roads.bridgeShadow.opacity', 'look.details.laneLines.from', 'look.details.laneLines.white', 'look.details.laneLines.quiet', 'look.details.laneLines.widths.major']) expect(bad).toContain(part);
  });
});

describe('lane lines (look.details.laneLines)', () => {
  const tokens = Object.fromEntries(['tc-bike', 'tc-label', 'label-halo'].map((slot) => [`--map-day-${slot}`, '#123456']));
  const layers = (look) => trafficLayer(tokens, 'day', 'pmtiles://http://localhost/t.pmtiles', look).layers;
  const own = layers(day.look.details);
  const lane = (id) => own.find((l) => l.id === id);
  it('are not drawn unless a theme asks', () => {
    expect(layers(THEMES.find((t) => t.id === 'streets').look.details).some((l) => /^traffic-lane-/.test(l.id))).toBe(false);
    expect(layers().some((l) => /^traffic-lane-/.test(l.id))).toBe(false);
  });
  it('close up only, under the names, over the corners and under the crosswalks', () => {
    const ids = own.map((l) => l.id);
    for (const l of own.filter((x) => /^traffic-lane-/.test(x.id))) { expect(l.minzoom, l.id).toBeGreaterThanOrEqual(17); expect(l.metadata).toEqual({ under: 'labels' }); }
    expect(ids.indexOf('traffic-lane-1')).toBeGreaterThan(ids.indexOf('traffic-corner'));
    expect(ids.indexOf('traffic-lane-end')).toBeLessThan(ids.indexOf('traffic-crosswalk'));
    expect(ids.indexOf('traffic-lane-end')).toBeGreaterThan(ids.indexOf('traffic-lane-centre'));
    expect(lane('traffic-lane-1').paint['line-opacity']).toEqual(['interpolate', ['linear'], ['zoom'], 17, 0, 17.5, 1]);
  });
  it('only where the data has a lane count: a street without one has no line', () => {
    for (const l of own.filter((x) => /^traffic-lane-(\d|centre)/.test(x.id))) {
      expect(l['source-layer']).toBe('streets');
      expect(JSON.stringify(l.filter), l.id).toContain('["has","lanes"]');
      expect(JSON.stringify(l.filter), l.id).toContain('[">=",["get","lanes"],2]');
    }
  });
  it('a white dashed line between lanes, a double yellow only between the two directions of a street that is not one-way', () => {
    const white = lane('traffic-lane-2');
    expect(white.paint).toMatchObject({ 'line-color': '#FFFFFF', 'line-dasharray': [10, 30] });
    expect(white.paint['line-gap-width']).toBeUndefined();
    const yellow = lane('traffic-lane-centre');
    expect(yellow.paint['line-color']).toBe(day.look.details.laneLines.yellow);
    expect(yellow.paint['line-gap-width']).toBeDefined(); // two lines
    expect(yellow.paint['line-dasharray']).toBeUndefined();
    // where the middle is: never on a one-way street; from lanes:forward and lanes:backward when they add up; else only an even count
    const centre = ['case', ['in', ['coalesce', ['get', 'oneway'], ''], ['literal', ['yes', '-1']]], -1,
      ['all', ['has', 'lanes_fwd'], ['has', 'lanes_bwd'], ['==', ['+', ['get', 'lanes_fwd'], ['get', 'lanes_bwd']], ['get', 'lanes']]], ['get', 'lanes_bwd'],
      ['==', ['%', ['get', 'lanes'], 2], 0], ['/', ['get', 'lanes'], 2], -1];
    expect(yellow.filter.slice(-2)).toEqual([['>', centre, 0], ['<', centre, ['get', 'lanes']]]);
    expect(white.filter.at(-1)).toEqual(['!=', centre, 2]); // the white line gives way to the yellow one
    // an odd count with no split (a middle turn lane?) is not guessed: no lines at all
    expect(JSON.stringify(white.filter)).toContain(JSON.stringify(['any', ['in', ['coalesce', ['get', 'oneway'], ''], ['literal', ['yes', '-1']]],
      ['all', ['has', 'lanes_fwd'], ['has', 'lanes_bwd'], ['==', ['+', ['get', 'lanes_fwd'], ['get', 'lanes_bwd']], ['get', 'lanes']]], ['==', ['%', ['get', 'lanes'], 2], 0]]));
  });
  it('are spaced across the road as the theme draws it, and stop at a signal', () => {
    const w = day.look.details.laneLines.widths;
    expect(w).toEqual({ highway: 16, major: 13, minor: 10 });
    for (const k of Object.keys(w)) expect(day.look.roads.widthAt[k].find((s) => s[0] === 16)[1]).toBe(w[k]);
    expect(JSON.stringify(lane('traffic-lane-3').paint['line-offset'])).toContain(JSON.stringify(['*', ['-', ['/', 3, ['get', 'lanes']], 0.5], ['match', ['get', 'highway'], ['motorway', 'trunk'], 16, ['primary', 'secondary', 'tertiary'], 13, 10]]));
    const end = lane('traffic-lane-end');
    expect(end['source-layer']).toBe('intersection');
    expect(end.paint['line-color']).toEqual(['case', ['==', ['get', 'on'], 'major'], day.colors['road-major'], day.colors['road-minor']]);
    expect(layers({ ...day.look.details, intersections: undefined }).some((l) => l.id === 'traffic-lane-end')).toBe(false);
  });
  it('step back when the page shows its own data', () => {
    const quiet = layers({ ...day.look.details, quiet: true });
    for (const l of quiet.filter((x) => /^traffic-lane-(\d|centre)/.test(x.id))) expect(l.paint['line-opacity'].at(-1), l.id).toBe(0.3);
    expect(quiet.find((l) => l.id === 'traffic-control')).toEqual(own.find((l) => l.id === 'traffic-control'));
  });
  it('make a valid style on both themes', () => {
    for (const t of TRIAL_THEMES) {
      const base = themeStyle(t, OPTS);
      const spec = trafficLayer({ ...tokens, '--map-night-tc-bike': '#123456', '--map-night-tc-label': '#123456', '--map-night-label-halo': '#123456' }, t.dark ? 'night' : 'day', 'pmtiles://http://localhost/t.pmtiles', t.look.details);
      expect(validateStyleMin({ ...base, sources: { ...base.sources, traffic: spec.source }, layers: [...base.layers, ...spec.layers] }).map((e) => e.message)).toEqual([]);
    }
  });
});

describe('a rim round 3D columns (MapLibre cannot outline a 3D shape)', () => {
  const columns = [{ lon: -122.02157, lat: 37.58726, radius: 16, name: 'made up', slabs: [{ height: 70, color: '#0D9488' }, { height: 28, color: '#EA8A12' }, { height: 0, color: '#DC2626' }] }];
  it('without an outline the columns are exactly as before', () => {
    expect(columnsData(columns, { outline: null })).toEqual(columnsData(columns));
    expect(columnsLayer({ id: 'c', name: 'C', columns, outline: null })).toEqual(columnsLayer({ id: 'c', name: 'C', columns }));
    expect(columnsData(columns).features.some((f) => f.properties.part === 'rim')).toBe(false);
  });
  it('with one: a thin ring at the foot, between two slabs and at the top, a little wider than the column, its middle open', () => {
    const data = columnsData(columns, { outline: { color: '#1F2933' } });
    const rims = data.features.filter((f) => f.properties.part === 'rim');
    expect(rims.map((f) => [f.properties.base, f.properties.top, f.properties.color])).toEqual([[0, 0.8, '#1F2933'], [69.2, 70.8, '#1F2933'], [97.2, 98.8, '#1F2933']]);
    for (const f of rims) {
      expect(f.geometry.coordinates).toHaveLength(2); // an outer edge and a hole: the top of the column keeps its colour
      const r = (ring) => Math.hypot((ring[0][0] + 122.02157) * 111320 * Math.cos((37.58726 * Math.PI) / 180), (ring[0][1] - 37.58726) * 111320);
      expect(r(f.geometry.coordinates[0])).toBeCloseTo(16 * 1.08, 2);
      expect(r(f.geometry.coordinates[1])).toBeLessThan(16);
      expect(f.properties.name).toBeUndefined(); // a rim is not a crash count: nothing of the app's own on it
    }
    expect(data.features.filter((f) => f.properties.part === 'slab').map((f) => [f.properties.base, f.properties.top])).toEqual([[0, 70], [70, 98]]);
  });
  it('the rims are drawn in the layer of the slabs, and the layer is valid', () => {
    const spec = columnsLayer({ id: 'columns', name: 'Crashes by place', columns, outline: { color: '#FFFFFF' } });
    expect(spec.layers.find((l) => l.id === 'columns').filter).toEqual(['in', ['get', 'part'], ['literal', ['slab', 'rim']]]);
    const base = themeStyle('calm-night', OPTS);
    expect(validateStyleMin({ ...base, sources: { ...base.sources, columns: spec.source }, layers: [...base.layers, ...spec.layers] })).toEqual([]);
    // a little light on the sides only, so a column keeps the colour of its legend
    expect(base.light).toEqual({ anchor: 'viewport', color: '#FFFFFF', intensity: 0.15 });
    expect(themeStyle('streets', OPTS).light).toBeUndefined();
  });
});
