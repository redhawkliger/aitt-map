import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import { readLayerFiles, listProjections, shpBox, NeedsProjectionError, TooLargeError, BROWSER_LIMIT } from '../../src/import/read.js';
import { importedLayer, convertedLayer, labelZoom, IMPORT_COLORS } from '../../src/import/layer.js';
import { skinStyle, lintStyle, contrast } from '../../src/style/skin.js';
import { metres } from '../../src/search/text.js';
import { layerId, kindOf, projectionPlan, layerYaml } from '../../scripts/convert-layer.mjs';

const file = (name) => ({ name, bytes: new Uint8Array(readFileSync(new URL(`../fixtures/import/${name}`, import.meta.url))) });
const block = JSON.parse(readFileSync(new URL('../fixtures/import/block.geojson', import.meta.url), 'utf8'));
const corners = (data) => data.features.map((f) => f.geometry.coordinates[0]);
// Every corner of the source has a corner of the result within 1 m (a shapefile may store a ring the other way round).
const sameShapes = (got, want) => { for (let i = 0; i < want.length; i++) for (const c of want[i]) expect(Math.min(...got[i].map((g) => metres(g, c)))).toBeLessThan(1); };

describe('reading a layer file in the browser', () => {
  it('reads a zipped shapefile: shapes, table and kind', async () => {
    const [l] = await readLayerFiles([file('points.zip')]);
    expect(l).toMatchObject({ name: 'points', kind: 'points', count: 3, projection: 'from its .prj file' });
    expect(l.fields).toEqual(['name', 'kind']);
    expect(l.data.features.map((f) => f.properties.name)).toEqual(['City Hall', 'Station', 'Library']);
    expect(metres(l.data.features[0].geometry.coordinates, [-122.0863, 37.5963])).toBeLessThan(0.01);
    expect(l.bounds[0]).toBeCloseTo(-122.0863, 4);
  });
  it('a State Plane shapefile (California zone 3, feet) lands in the right place, within 1 m', async () => {
    const [l] = await readLayerFiles([file('parcels-2227.zip')]);
    expect(l.kind).toBe('polygons');
    sameShapes(corners(l.data), corners(block));
    expect(l.data.features[0].properties).toMatchObject({ apn: '087-0021-004', acres: 1.5 });
  });
  it('a shapefile with no .prj file and feet for coordinates asks which projection', async () => {
    const files = [file('parcels-noprj.shp'), file('parcels-noprj.dbf')];
    const err = await readLayerFiles(files).catch((e) => e);
    expect(err).toBeInstanceOf(NeedsProjectionError);
    expect(err.message).toMatch(/no projection file/);
    expect(shpBox(files[0].bytes)[0]).toBeGreaterThan(1000); // feet, not degrees
  });
  it('...and lands in the right place once told (by EPSG number or proj4 text)', async () => {
    const files = [file('parcels-noprj.shp'), file('parcels-noprj.dbf')];
    for (const projection of [2227, 'EPSG:2227', '+proj=lcc +lat_0=36.5 +lon_0=-120.5 +lat_1=38.4333333333333 +lat_2=37.0666666666667 +x_0=2000000.0001016 +y_0=500000.0001016 +datum=NAD83 +units=us-ft +no_defs']) {
      const [l] = await readLayerFiles(files, { projection });
      sameShapes(corners(l.data), corners(block));
    }
  });
  it('the wrong projection is refused instead of drawn in the wrong place', async () => {
    const files = [file('parcels-noprj.shp'), file('parcels-noprj.dbf')];
    await expect(readLayerFiles(files, { projection: 4326 })).rejects.toThrow(/does not land on the map/);
  });
  it('reads GeoJSON, and a single shape that is not a collection', async () => {
    const [l] = await readLayerFiles([file('block.geojson')]);
    expect(l).toMatchObject({ name: 'block', kind: 'polygons', count: 2 });
    const one = { name: 'one.json', bytes: new TextEncoder().encode('{"type":"LineString","coordinates":[[-122,37],[-121,38]]}') };
    expect((await readLayerFiles([one]))[0]).toMatchObject({ kind: 'lines', count: 1, bounds: [-122, 37, -121, 38] });
  });
  it('says what is wrong in plain words', async () => {
    await expect(readLayerFiles([file('parcels-noprj.dbf')])).rejects.toThrow(/Pick the \.shp file together/);
    await expect(readLayerFiles([{ name: 'notes.txt', bytes: new Uint8Array(3) }])).rejects.toThrow(/No shapefile/);
    await expect(readLayerFiles([{ name: 'bad.geojson', bytes: new TextEncoder().encode('{{{') }])).rejects.toThrow(/not valid GeoJSON/);
  });
  it('a damaged or cut-off file is refused in plain words, never drawn with parts missing', async () => {
    const shp = file('parcels-noprj.shp').bytes; const dbf = file('parcels-noprj.dbf').bytes;
    const read = (...parts) => readLayerFiles(parts.map(([name, bytes]) => ({ name, bytes })), { projection: 2227 });
    await expect(read(['x.zip', new TextEncoder().encode('PK nonsense')])).rejects.toThrow('"x.zip" cannot be opened as a zip file');
    for (const size of [0, 60, 190, shp.length - 8]) await expect(read(['x.shp', shp.subarray(0, size)]), `shp ${size}`).rejects.toThrow('"x.shp" is damaged or cut short');
    for (const size of [0, 20, 60, dbf.length - 30]) await expect(read(['x.shp', shp], ['x.dbf', dbf.subarray(0, size)]), `dbf ${size}`).rejects.toThrow('"x.dbf" is damaged or cut short');
    const wild = dbf.slice(); wild.fill(255, 4, 8); // says it has four thousand million rows
    await expect(read(['x.shp', shp], ['x.dbf', wild])).rejects.toThrow('"x.dbf" is damaged or cut short');
    expect((await read(['x.shp', shp], ['x.dbf', dbf]))[0].count).toBe(2);
  });
  it('refuses a file over the limit and points at the workstation converter', async () => {
    const err = await readLayerFiles([file('points.zip')], { limit: 50 }).catch((e) => e);
    expect(err).toBeInstanceOf(TooLargeError);
    expect(err.message).toMatch(/npm run layer/);
    expect(BROWSER_LIMIT).toBe(20 * 1024 * 1024);
  });
  it('offers every State Plane zone and UTM, each with a name', async () => {
    const list = await listProjections();
    expect(list.length).toBeGreaterThan(500);
    expect(list.find((p) => p.code === 2227).name).toBe('NAD83 / California zone 3 (ftUS)');
    for (const code of [4326, 3857, 26910, 2263, 2229, 6420]) expect(list.some((p) => p.code === code), String(code)).toBe(true);
  });
});

describe('the imported layer on the map', () => {
  const opts = { basemapUrl: 'pmtiles://http://localhost/data/us/pieces.json', glyphs: 'http://localhost/fonts/{fontstack}/{range}.pbf', sprite: 'http://localhost/sprites/v4/light' };
  const base = skinStyle('day', opts);
  const add = (spec) => {
    const at = base.layers.findIndex((l) => l.type === 'symbol');
    const layers = [...base.layers]; layers.splice(at, 0, ...spec.layers);
    return { ...base, sources: { ...base.sources, ...spec.sources }, layers };
  };
  for (const kind of ['points', 'lines', 'polygons', 'mixed']) {
    it(`${kind}: makes a valid style, drawn under the map's own names`, () => {
      const spec = importedLayer({ id: 'mine', name: 'Mine', data: block, kind, label: 'apn' });
      expect(spec).toMatchObject({ group: 'data', under: 'labels', removable: true });
      const style = add(spec);
      expect(validateStyleMin(style).map((e) => e.message)).toEqual([]);
      expect(lintStyle(style).problems).toEqual([]); // no overlap allowed, text reads against its halo
    });
  }
  it('line widths are plain pixel numbers, the same at every zoom', () => {
    for (const kind of ['lines', 'polygons', 'mixed']) {
      const lines = importedLayer({ id: 'a', name: 'A', data: block, kind }).layers.filter((l) => l.type === 'line');
      expect(lines.length).toBeGreaterThan(0);
      for (const l of lines) expect(typeof l.paint['line-width']).toBe('number');
    }
  });
  it('a label never forces its way in: no overlap or ignore-placement settings', () => {
    const label = importedLayer({ id: 'a', name: 'A', data: block, kind: 'points', label: 'apn' }).layers.at(-1);
    expect(label.type).toBe('symbol');
    expect(Object.keys(label.layout).filter((k) => /overlap|ignore-placement/.test(k))).toEqual([]);
    expect(contrast(label.paint['text-color'], label.paint['text-halo-color'])).toBeGreaterThanOrEqual(4.5);
  });
  it('labels and full outlines of a dense layer wait until its shapes are far enough apart', () => {
    const us = [-179.2, -14.6, 179.9, 71.4];
    expect(labelZoom(33791, us)).toBe(7); // ZIP code areas
    expect(labelZoom(3235, us)).toBeLessThan(7); // counties come in sooner
    expect(labelZoom(26480, [-122.35, 37.45, -121.49, 37.9])).toBe(15); // a county's streets
    expect(labelZoom(3, [-122.1, 37.5, -122, 37.6])).toBeLessThan(12);
    expect(labelZoom(0, us)).toBe(0);
    const spec = importedLayer({ id: 'z', name: 'Z', data: block, kind: 'polygons', label: 'apn', labelMinzoom: 7 });
    expect(spec.layers.map((l) => [l.id, l.minzoom])).toEqual([['z-fill', undefined], ['z-outline', 5], ['z-label', 7]]);
  });
  it('takes GeoJSON or converted tiles, not both or neither', () => {
    expect(() => importedLayer({ id: 'a', name: 'A' })).toThrow(/needs "data"/);
    const t = importedLayer({ id: 'zips', name: 'ZIPs', kind: 'polygons', tiles: { url: 'pmtiles://http://localhost/data/layers/zips.pmtiles', sourceLayer: 'zips' } });
    expect(t.sources.zips).toEqual({ type: 'vector', url: 'pmtiles://http://localhost/data/layers/zips.pmtiles' });
    expect(t.layers.every((l) => l['source-layer'] === 'zips')).toBe(true);
    expect(new Set(IMPORT_COLORS).size).toBe(IMPORT_COLORS.length);
  });
  it('reads the small file the converter writes next to the tiles', async () => {
    const info = { format: 1, id: 'zips', name: 'ZIP code areas', tiles: 'zips.pmtiles', sourceLayer: 'zips', kind: 'polygons', label: 'ZCTA5CE20' };
    const get = async () => ({ ok: true, json: async () => info });
    const { spec } = await convertedLayer('http://localhost/data/layers/zips.json', {}, get);
    expect(spec.sources.zips.url).toBe('pmtiles://http://localhost/data/layers/zips.pmtiles');
    expect(spec.layers.map((l) => l.id)).toEqual(['zips-fill', 'zips-outline', 'zips-label']);
    await expect(convertedLayer('http://localhost/x.json', {}, async () => ({ ok: true, json: async () => ({}) }))).rejects.toThrow(/not a converted layer file/);
    await expect(convertedLayer('http://localhost/x.json', {}, async () => ({ ok: false, status: 404 }))).rejects.toThrow(/HTTP 404/);
  });
});

describe('the workstation converter', () => {
  it('names files safely', () => {
    expect(layerId('TIGER Roads (2024)')).toBe('tiger-roads-2024');
    expect(layerId('Señales  de Tráfico')).toBe('senales-de-trafico');
    expect(layerId('***')).toBe('layer');
  });
  it('knows points, lines and areas from GDAL type names', () => {
    expect(['Point', 'Multi Point', '3D Line String', 'MultiLineString', 'Polygon', 'MultiPolygon', 'Unknown (any)'].map(kindOf))
      .toEqual(['points', 'points', 'lines', 'lines', 'polygons', 'polygons', 'mixed']);
  });
  it('a file with no projection and feet for coordinates stops and asks', () => {
    expect(() => projectionPlan({ hasCrs: false, extent: [6000000, 2000000, 6100000, 2100000] })).toThrow(/--projection=EPSG:2227/);
    expect(projectionPlan({ hasCrs: false, extent: [6000000, 2000000, 6100000, 2100000], projection: '2227' })).toEqual({ s_srs: 'EPSG:2227', label: '2227' });
    expect(projectionPlan({ hasCrs: true, extent: [6000000, 2000000, 6100000, 2100000] })).toEqual({ label: 'from the file' });
    expect(projectionPlan({ hasCrs: false, extent: [-123, 37, -121, 38] }).s_srs).toBe('EPSG:4326');
  });
  it('writes a Planetiler schema with every column, from zoom 0', () => {
    const y = layerYaml({ id: 'roads', gpkg: 'C:\\tmp\\layer.gpkg', kind: 'lines', fields: ['FULLNAME', 'RT TYP'] });
    expect(y).toContain('local_path: "C:/tmp/layer.gpkg"');
    expect(y).toContain('geometry: line');
    expect(y).toContain('min_zoom: 0');
    expect(y).toContain('- key: "RT TYP"');
    expect(y).not.toContain('min_zoom: 5');
    expect(layerYaml({ id: 'roads', gpkg: 'a.gpkg', kind: 'lines', fields: ['FULLNAME'], tableZoom: 5 })).toMatch(/tag_value: "FULLNAME"\s+min_zoom: 5/);
    expect(layerYaml({ id: 'x', gpkg: 'a.gpkg', kind: 'mixed', fields: [] }).match(/geometry: /g).length).toBe(3);
  });
});
