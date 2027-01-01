import { describe, it, expect } from 'vitest';
import { planUpload, publicUrls } from '../../scripts/upload-r2.mjs';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PMTiles } from 'pmtiles';
import { regionList, hostedList, UPLOAD_LIMIT } from '../../scripts/get-us-terrain.mjs';
import { writePmtiles, splitPiece, quarters } from '../../scripts/split-piece.mjs';
import { FileSource } from '../../scripts/check-basemap.mjs';
import { BBOX } from '../../scripts/get-basemap.mjs';
import { indexPieces, pieceFor, tileAt } from '../../src/pieces.js';

describe('R2 upload plan', () => {
  const plan = planUpload({ build: '20261114', roadDetails: '20261116', fonts: ['Overpass Regular/0-255.pbf', 'Overpass Bold/256-511.pbf'] });

  it('the basemap goes up under its exact build date, so rollback is a one-line change', () => {
    const b = plan.find((x) => x.local === 'data/california.pmtiles');
    expect(b.key).toBe('basemap/v20261114.pmtiles');
    expect(b.contentType).toBe('application/octet-stream');
  });
  it('road details go up under their own build date', () => {
    const r = plan.find((x) => x.local === 'data/traffic.pmtiles');
    expect(r.key).toBe('layers/road-details-v20261116.pmtiles');
  });
  it('no aerial photos are planned any more (owner dropped Satellite, 2026-11-16)', () => {
    expect(plan.filter((x) => x.key.startsWith('imagery/'))).toEqual([]);
  });
  it('fonts keep their folder names and are marked as protobuf', () => {
    const f = plan.filter((x) => x.key.startsWith('fonts/'));
    expect(f.map((x) => x.key)).toEqual(['fonts/Overpass Regular/0-255.pbf', 'fonts/Overpass Bold/256-511.pbf']);
    expect(f.every((x) => x.contentType === 'application/x-protobuf' && x.local.startsWith('public/fonts/'))).toBe(true);
  });
  it('builds the public URLs the demo and other apps use', () => {
    expect(publicUrls('https://tiles.aitransportationtools.com/', '20261114', '20261116')).toEqual({
      basemapUrl: 'https://tiles.aitransportationtools.com/basemap/v20261114.pmtiles',
      roadDetailsUrl: 'https://tiles.aitransportationtools.com/layers/road-details-v20261116.pmtiles',
      glyphs: 'https://tiles.aitransportationtools.com/fonts/{fontstack}/{range}.pbf',
    });
  });
  it('without a terrain list nothing of the terrain is planned and no address is given', () => {
    expect(plan.filter((x) => x.key.startsWith('terrain/'))).toEqual([]);
    expect(publicUrls('https://t.example', '20261114', '20261116').terrainUrl).toBeUndefined();
  });
});

describe('terrain for the hosted map (Topo hill shading and contour lines)', () => {
  // The squares of the real cut around California, and two that are far away.
  const piece = (z, x, y, bytes = 100) => ({ z, x, y, file: `v1/${z}-${x}-${y}.pmtiles`, bytes, tiles: 1 });
  const us = { format: 1, kind: 'terrain', minzoom: 0, maxzoom: 12, totalBytes: 0, overview: { file: 'v1/us-z0-6.pmtiles', maxzoom: 6, bytes: 10 },
    pieces: [piece(5, 4, 11), piece(5, 4, 12), piece(6, 10, 23), piece(6, 10, 24), piece(6, 10, 25), piece(6, 11, 23), piece(6, 11, 24), piece(6, 11, 25),
      piece(6, 12, 24), piece(5, 9, 11), piece(6, 9, 26)] };
  const ca = regionList(us, BBOX, 'California');

  it('keeps only the pieces under the California basemap, and the zoomed-out file', () => {
    expect(ca.pieces.map((p) => p.file)).toEqual(['v1/5-4-11.pmtiles', 'v1/5-4-12.pmtiles', 'v1/6-10-23.pmtiles', 'v1/6-10-24.pmtiles',
      'v1/6-10-25.pmtiles', 'v1/6-11-23.pmtiles', 'v1/6-11-24.pmtiles', 'v1/6-11-25.pmtiles']);
    expect(ca.overview).toEqual(us.overview);
    expect(ca.totalBytes).toBe(810);
    expect(ca.region).toEqual({ name: 'California', bbox: BBOX });
    expect(ca.kind).toBe('terrain'); // so the ground is flat, not broken, outside the pieces
  });
  it('every corner and the middle of the basemap has a piece at the deepest zoom; New York has none', () => {
    const index = indexPieces(ca);
    const [w, s2, e, n] = BBOX;
    for (const [lon, lat] of [[w + 0.01, s2 + 0.01], [w + 0.01, n - 0.01], [e - 0.01, s2 + 0.01], [e - 0.01, n - 0.01], [-119.55, 37.74]]) {
      expect(pieceFor(index, 12, ...tileAt(lon, lat, 12)), `${lon},${lat}`).toMatch(/^v1\/\d/);
    }
    expect(pieceFor(index, 12, ...tileAt(-74, 40.7, 12))).toBeNull();
    expect(pieceFor(index, 4, ...tileAt(-74, 40.7, 4))).toBe('v1/us-z0-6.pmtiles');
  });
  it('the pieces go up under terrain/, the list last, and the list address is given to the deploy', () => {
    const plan = planUpload({ build: '20261114', fonts: [], terrain: ca });
    const t = plan.filter((x) => x.key.startsWith('terrain/'));
    expect(t.length).toBe(10);
    expect(t[0]).toEqual({ local: 'data/us/terrain/v1/us-z0-6.pmtiles', key: 'terrain/v1/us-z0-6.pmtiles', contentType: 'application/octet-stream' });
    expect(t.at(-1)).toEqual({ local: 'data/us/terrain/california.json', key: 'terrain/california.json', contentType: 'application/json' });
    // The list names its files relative to itself: "v1/…" next to terrain/california.json is terrain/v1/….
    for (const p of ca.pieces) expect(new URL(p.file, 'https://t.example/terrain/california.json').pathname).toBe(`/terrain/${p.file}`);
    expect(publicUrls('https://t.example/', '20261114', undefined, true).terrainUrl).toBe('https://t.example/terrain/california.json');
  });
});

describe('hosted terrain pieces small enough for the sign-in upload', () => {
  const piece = (z, x, y, bytes) => ({ z, x, y, file: `v1/${z}-${x}-${y}.pmtiles`, bytes, tiles: 1 });
  const us = { kind: 'terrain', totalBytes: 0, overview: { file: 'v1/us-z0-6.pmtiles', maxzoom: 6, bytes: 10 },
    pieces: [piece(5, 4, 12, 100), piece(6, 10, 23, UPLOAD_LIMIT + 1), piece(6, 11, 24, UPLOAD_LIMIT + 1)] };

  it('a piece over the limit is replaced by its quarters that touch the basemap; the rest stay as they are', async () => {
    const ca = await hostedList(us, BBOX, 'California', UPLOAD_LIMIT, async (p) => quarters(p.z, p.x, p.y).map((q) => piece(q.z, q.x, q.y, 7)));
    // 6/10/23's top two quarters (row 46) are north of the basemap; 6/11/24 is inside it whole.
    expect(ca.pieces.map((p) => p.file)).toEqual(['v1/5-4-12.pmtiles', 'v1/7-20-47.pmtiles', 'v1/7-21-47.pmtiles',
      'v1/7-22-48.pmtiles', 'v1/7-22-49.pmtiles', 'v1/7-23-48.pmtiles', 'v1/7-23-49.pmtiles']);
    expect(ca.totalBytes).toBe(10 + 100 + 6 * 7);
    expect(Math.max(...ca.pieces.map((p) => p.bytes))).toBeLessThanOrEqual(UPLOAD_LIMIT);
  });

  it('splitting copies every tile byte for byte into the right quarter', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'aitt-split-'));
    try {
      // A piece for square 6/10/23 holding zoom 7 and 8; two tiles are identical (stored once).
      const tiles = [];
      for (const q of quarters(6, 10, 23)) {
        tiles.push({ ...q, data: new Uint8Array([q.x, q.y, 7]) });
        for (const d of quarters(q.z, q.x, q.y)) tiles.push({ ...d, data: new Uint8Array(d.x === 40 ? [1, 2, 3] : [d.x, d.y, 8, 8]) });
      }
      const src = join(dir, '6-10-23.pmtiles');
      writePmtiles(src, tiles, { tileType: 4, tileCompression: 1, bounds: [-123.75, 40.98, -118.13, 45.09], metadata: { name: 'test' } });
      const parts = await splitPiece(src, { z: 6, x: 10, y: 23 }, dir);
      expect(parts.map((p) => p.name)).toEqual(['7-20-46.pmtiles', '7-21-46.pmtiles', '7-20-47.pmtiles', '7-21-47.pmtiles']);
      expect(parts.every((p) => p.tiles === 5)).toBe(true);
      const source = new FileSource(join(dir, '7-21-47.pmtiles'));
      try {
        const p = new PMTiles(source);
        const h = await p.getHeader();
        expect([h.minZoom, h.maxZoom, h.tileType, h.numAddressedTiles]).toEqual([7, 8, 4, 5]);
        expect(await p.getMetadata()).toEqual({ name: 'test' });
        expect([...new Uint8Array((await p.getZxy(8, 43, 95)).data)]).toEqual([43, 95, 8, 8]);
        expect(await p.getZxy(8, 41, 95)).toBeUndefined(); // that tile belongs to another quarter
      } finally { await source.close(); }
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});
