import { describe, it, expect } from 'vitest';
import { existsSync } from 'node:fs';
import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import { THEMES, themeStyle } from '../../src/style/theme.js';
import { trafficLayer } from '../../src/layers/traffic.js';
import { fieldsUsed, openFile } from '../../scripts/check-map-files.mjs';

// Do the map files hold everything the styles read? A layer or field that is missing draws nothing and says nothing.
const OPTS = { basemapUrl: 'pmtiles://http://localhost/b.pmtiles', glyphs: 'http://localhost/fonts/{fontstack}/{range}.pbf', sprite: 'http://localhost/sprites/v4/light',
  terrain: { url: 'pmtiles://http://localhost/t.json' }, contours: 'aitt-dem-contour://{z}/{x}/{y}?x=1' };
const holds = async (file) => {
  const { map, close } = await openFile(file);
  const meta = await map.getMetadata();
  await close();
  return Object.fromEntries(meta.vector_layers.map((l) => [l.id, Object.keys(l.fields)]));
};
const missing = (used, has) => Object.entries(used).flatMap(([layer, fields]) => (!has[layer] ? [`no layer "${layer}"`]
  // "pgf:" names are optional spellings for scripts such as Devanagari: the style uses the plain name without them.
  : [...fields.keys()].filter((f) => !f.startsWith('pgf:') && !has[layer].includes(f)).map((f) => `${layer}.${f} (read by ${[...new Set(fields.get(f))].slice(0, 3).join(', ')})`)));

describe('the map files hold what the styles read', () => {
  for (const file of ['data/california.pmtiles', 'data/us/v20261203/7-20-49.pmtiles']) {
    for (const t of THEMES) {
      it.skipIf(!existsSync(file))(`${t.name} on ${file}`, async () => { expect(missing(fieldsUsed(themeStyle(t, OPTS), 'basemap'), await holds(file))).toEqual([]); });
    }
  }
  const tokens = new Proxy({}, { get: () => '#123456' });
  const details = trafficLayer(tokens, 'day', 'pmtiles://http://localhost/x.pmtiles');
  it.skipIf(!existsSync('data/traffic.pmtiles'))('road details on data/traffic.pmtiles', async () => {
    expect(missing(fieldsUsed(details, 'traffic'), await holds('data/traffic.pmtiles'))).toEqual([]);
  });
  it('every style, with the road details on it, is a valid MapLibre style', () => {
    for (const t of THEMES) {
      const s = themeStyle(t, OPTS);
      expect(validateStyleMin({ ...s, sources: { ...s.sources, traffic: details.source }, layers: [...s.layers, ...details.layers] }).map((e) => e.message), t.name).toEqual([]);
    }
  });
});
