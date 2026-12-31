import { describe, it, expect } from 'vitest';
import { expression, validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import { signName, signNameExpression } from '../../src/style/street-names.js';
import { themeStyle, checkTheme, THEMES } from '../../src/style/theme.js';

const OPTS = { basemapUrl: 'pmtiles://http://localhost/data/california.pmtiles', glyphs: 'http://localhost/f/{fontstack}/{range}.pbf' };
const NAMES = [
  ['West 135th Street', 'W 135th St'], ['Crenshaw Boulevard', 'Crenshaw Blvd'], ['Ardath Avenue', 'Ardath Ave'], ['134th Place', '134th Pl'],
  ['South Van Ness Avenue', 'S Van Ness Ave'], ['East Imperial Highway', 'E Imperial Hwy'], ['North Sepulveda Drive', 'N Sepulveda Dr'],
  ['Marine Avenue', 'Marine Ave'], ['Rosecrans Avenue', 'Rosecrans Ave'], ['Galli Street', 'Galli St'],
  // the name itself is never shortened
  ['West Street', 'West St'], ['North Avenue', 'North Ave'], ['Avenue 26', 'Avenue 26'], ['Street of Dreams', 'Street of Dreams'],
  ['Broadway', 'Broadway'], ['The Strand', 'The Strand'], ['Laguna Dominguez Bike Path', 'Laguna Dominguez Bike Path'], ['Westchester Parkway', 'Westchester Pkwy'], ['', ''],
];

describe('street names as signs write them', () => {
  it('shortens the kind of street and a leading compass word, nothing else', () => {
    for (const [full, short] of NAMES) expect(signName(full), full).toBe(short);
  });
  it('the map expression gives the same names', () => {
    const made = expression.createExpression(signNameExpression(['get', 'name']), { type: 'string' });
    expect(made.result).toBe('success');
    for (const [full, short] of NAMES) expect(made.value.evaluate({ zoom: 17 }, { type: 2, properties: { name: full } }), full).toBe(short);
  });
});

describe('names in the Streets theme', () => {
  const style = themeStyle('streets', OPTS);
  const layer = (id) => style.layers.find((l) => l.id === id);
  it('is a valid style, and the theme file passes its checks', () => {
    expect(validateStyleMin(style)).toEqual([]);
    expect(checkTheme(THEMES.find((t) => t.id === 'streets'))).toEqual([]);
  });
  it('street names are written short, main roads and side streets alike', () => {
    for (const id of ['roads_labels_major', 'roads_labels_minor']) {
      const made = expression.createExpression(layer(id).layout['text-field'], { type: 'formatted' });
      expect(made.result, id).toBe('success');
      expect(String(made.value.evaluate({ zoom: 17 }, { type: 2, properties: { name: 'West 135th Street' } })), id).toBe('W 135th St');
    }
  });
  it('a name is not repeated within 240 px, so the two halves of a divided road carry one name between them', () => {
    // MapLibre drops a second label with the same text nearer than half the spacing, on whichever line it is.
    for (const id of ['roads_labels_major', 'roads_labels_minor']) expect(layer(id).layout['symbol-spacing'] / 2, id).toBeGreaterThanOrEqual(120 + 80);
  });
  it('main roads are named before side streets, so a side street never takes a main road\'s place', () => {
    const ids = style.layers.map((l) => l.id); // the later layer is placed first
    expect(ids.indexOf('roads_labels_major')).toBeGreaterThan(ids.indexOf('roads_labels_minor'));
  });
  it('a path name sits beside its line, a street name on it', () => {
    const made = expression.createExpression(layer('roads_labels_minor').layout['text-offset'], { type: 'array', value: 'number', length: 2 });
    expect(made.result).toBe('success');
    const at = (kind) => made.value.evaluate({ zoom: 17 }, { type: 2, properties: { kind } });
    expect(Math.abs(at('path')[1])).toBeGreaterThanOrEqual(0.8);
    expect(at('minor_road')).toEqual([0, 0]);
  });
  it('a channel name lies on a ribbon of the water colour', () => {
    const l = layer('water_waterway_label');
    expect(l.paint['text-halo-color']).toBe(layer('water').paint['fill-color']);
    expect(l.paint['text-halo-width']).toBeGreaterThanOrEqual(2);
  });
  it('a theme file with a repeat under 240 px, or a path name too near its line, is turned down', () => {
    const streets = THEMES.find((t) => t.id === 'streets');
    const withLabels = (labels) => ({ ...streets, look: { ...streets.look, labels: { ...streets.look.labels, ...labels } } });
    expect(checkTheme(withLabels({ repeat: { major: 200 } })).join()).toContain('repeat.major');
    expect(checkTheme(withLabels({ repeat: { lane: 400 } })).join()).toContain('"lane"');
    expect(checkTheme(withLabels({ pathNamesBeside: 0.3 })).join()).toContain('pathNamesBeside');
  });
  it('the other themes keep their full names', () => {
    for (const id of ['grayscale', 'planning', 'newspaper', 'topo']) {
      expect(JSON.stringify(themeStyle(id, OPTS).layers.find((l) => l.id === 'roads_labels_major').layout['text-field']), id).not.toContain('Blvd');
    }
  });
});
