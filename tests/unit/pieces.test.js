import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { indexPieces, pieceFor, tileBounds, tileAt, tilesInView } from '../../src/pieces.js';

describe('the tiles a window shows when the map opens', () => {
  const opening = JSON.parse(readFileSync('demo/opening.json', 'utf8'));
  const names = (tiles) => tiles.map((t) => `${t.x}/${t.y}`).sort();
  it('are the ones the demo page asks for early, for the usual window', () => {
    const tiles = tilesInView(opening.center, opening.zoom, 1440, 900, 15);
    expect(tiles.every((t) => t.z === 15)).toBe(true);
    expect(names(tiles)).toEqual(['5273/12685', '5273/12686', '5273/12687', '5274/12685', '5274/12686', '5274/12687', '5275/12685', '5275/12686', '5275/12687', '5276/12685', '5276/12686', '5276/12687']);
    for (const name of names(tiles)) expect(opening.basemap.tiles[name], name).toBeDefined();
  });
  it('start with the one under the middle', () => {
    const [x, y] = tileAt(opening.center[0], opening.center[1], 15);
    expect(tilesInView(opening.center, opening.zoom, 1440, 900, 15)[0]).toEqual({ z: 15, x, y });
    expect(tilesInView(opening.center, 15, 1, 1, 15)).toEqual([{ z: 15, x, y }]);
  });
  it('are the deepest tiles, stretched, when the map is zoomed in past them', () => {
    const tiles = tilesInView(opening.center, 17, 1440, 900, 15);
    expect(tiles.every((t) => t.z === 15)).toBe(true);
    expect(tiles.length).toBeLessThanOrEqual(4); // one tile is 2048 px wide there
  });
  it('are never more than asked for, and stay on the map at its edges', () => {
    expect(tilesInView([0, 0], 3.5, 8000, 6000, 15, 12).length).toBe(12);
    const top = tilesInView([179.9, 85], 2, 1440, 900);
    expect(top.every((t) => t.x >= 0 && t.x < 4 && t.y >= 0 && t.y < 4)).toBe(true);
  });
});
import { startTiles, cutBox, PIECE_LIMIT } from '../../scripts/get-us-basemap.mjs';

// A small made-up list: one big square (5/5/12), and next to it a square split in four of which one is ocean.
const LIST = {
  overview: { file: 'world.pmtiles', maxzoom: 6 },
  pieces: [
    { z: 5, x: 5, y: 12, file: 'a.pmtiles' },
    { z: 8, x: 48, y: 96, file: 'b.pmtiles' }, // under 7/24/48
    { z: 8, x: 49, y: 96, file: 'c.pmtiles' },
    { z: 8, x: 48, y: 97, file: 'd.pmtiles' }, // 8/49/97 is missing: ocean
  ],
};
const index = indexPieces(LIST);

describe('piece router', () => {
  it('sends zoomed-out tiles to the overview file', () => {
    expect(pieceFor(index, 0, 0, 0)).toBe('world.pmtiles');
    expect(pieceFor(index, 6, 10, 24)).toBe('world.pmtiles');
  });
  it('sends a deep tile to the piece whose square holds it', () => {
    expect(pieceFor(index, 7, 20, 48)).toBe('a.pmtiles'); // 5/5/12 covers 7/20..23/48..51
    expect(pieceFor(index, 15, 5 * 1024 + 7, 12 * 1024 + 900)).toBe('a.pmtiles');
    expect(pieceFor(index, 8, 49, 96)).toBe('c.pmtiles');
    expect(pieceFor(index, 15, 48 * 128 + 5, 97 * 128 + 5)).toBe('d.pmtiles');
  });
  it('sends a tile above several pieces to one of them (each holds it)', () => {
    expect(['b.pmtiles', 'c.pmtiles', 'd.pmtiles']).toContain(pieceFor(index, 7, 24, 48));
  });
  it('answers null where no piece covers the tile', () => {
    expect(pieceFor(index, 8, 49, 97)).toBeNull(); // the ocean quarter
    expect(pieceFor(index, 12, 49 * 16, 97 * 16)).toBeNull();
    expect(pieceFor(index, 10, 0, 0)).toBeNull();
  });
  it('never sends one tile to two different pieces', () => {
    for (let i = 0; i < 2000; i++) {
      const z = 7 + (i % 9);
      const x = (48 << (z - 8) >> 0) + (i * 7919) % (2 << Math.max(0, z - 8));
      const y = (96 << (z - 8) >> 0) + (i * 104729) % (2 << Math.max(0, z - 8));
      if (z < 8) continue;
      const file = pieceFor(index, z, x, y);
      const own = LIST.pieces.find((p) => p.z === 8 && p.x === x >> (z - 8) && p.y === y >> (z - 8));
      expect(file).toBe(own ? own.file : null);
    }
  });
  it('refuses a list where two pieces cover the same square', () => {
    expect(() => indexPieces({ ...LIST, pieces: [...LIST.pieces, { z: 5, x: 5, y: 12, file: 'e.pmtiles' }] })).toThrow(/5\/5\/12/);
  });
});

describe('tile maths', () => {
  it('tileBounds and tileAt agree', () => {
    for (const [z, x, y] of [[0, 0, 0], [5, 5, 12], [10, 163, 395], [15, 5241, 12663]]) {
      const [w, s, e, n] = tileBounds(z, x, y);
      expect(tileAt((w + e) / 2, (s + n) / 2, z)).toEqual([x, y]);
    }
    expect(tileBounds(0, 0, 0)[0]).toBe(-180);
    expect(tileBounds(10, 163, 395)[0]).toBeCloseTo(-122.6953125, 9);
  });
  it('the cut box stays inside its own tile at zoom 15', () => {
    const [w, s, e, n] = cutBox(8, 40, 98);
    expect(tileAt(w, n, 15)).toEqual([40 * 128, 98 * 128]);
    expect(tileAt(e, s, 15)).toEqual([41 * 128 - 1, 99 * 128 - 1]);
  });
});

describe('US outline', () => {
  const region = JSON.parse(readFileSync('scripts/us-outline.geojson', 'utf8'));
  it('is closed rings of lon/lat that hold a place in every corner of the country', () => {
    expect(region.type).toBe('MultiPolygon');
    for (const poly of region.coordinates) expect(poly[0][0]).toEqual(poly[0].at(-1));
    const inside = ([lon, lat]) => region.coordinates.some((poly) => {
      let hit = false;
      const r = poly[0];
      for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
        if ((r[i][1] > lat) !== (r[j][1] > lat) && lon < ((r[j][0] - r[i][0]) * (lat - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) hit = !hit;
      }
      return hit;
    });
    const places = { Seattle: [-122.33, 47.61], 'San Diego': [-117.16, 32.72], 'Key West': [-81.78, 24.56],
      'Lubec, Maine': [-66.99, 44.86], Brownsville: [-97.5, 25.9], 'Northwest Angle': [-95.15, 49.36],
      Buffalo: [-78.88, 42.89], Detroit: [-83.05, 42.33], 'El Paso': [-106.49, 31.76], Honolulu: [-157.86, 21.31],
      Anchorage: [-149.9, 61.22], Juneau: [-134.42, 58.3], Utqiagvik: [-156.79, 71.29], Attu: [172.9, 52.9],
      'San Juan': [-66.1, 18.46], 'St. Croix': [-64.75, 17.73], Hilo: [-155.09, 19.72], Nantucket: [-70.1, 41.28] };
    for (const [name, at] of Object.entries(places)) expect(inside(at), name).toBe(true);
    for (const [name, at] of Object.entries({ Toronto: [-79.38, 43.65], Montreal: [-73.57, 45.5], Monterrey: [-100.31, 25.67] })) {
      expect(inside(at), name).toBe(false);
    }
  });
  it('starts from squares that cover every part of the outline', () => {
    const tiles = startTiles(region);
    const has = (lon, lat) => { const [x, y] = tileAt(lon, lat, 5); return tiles.some((t) => t[1] === x && t[2] === y); };
    for (const at of [[-122.33, 47.61], [-81.78, 24.56], [-157.86, 21.31], [-156.79, 71.29], [172.9, 52.9], [-66.1, 18.46]]) {
      expect(has(...at)).toBe(true);
    }
    // Squares that only touch the outline's edge: across the 180° line from Alaska, and just west of Puerto Rico.
    expect(tiles.some((t) => t[1] === 31 && t[2] === 6)).toBe(true);
    expect(tiles.some((t) => t[1] === 9 && t[2] === 14)).toBe(true);
  });
});

// The real list, when the US map has been built on this computer (npm run basemap:us).
describe.skipIf(!existsSync('data/us/pieces.json'))('the built US pieces list', () => {
  it('routes a place in the middle of the country at every zoom', () => {
    const list = JSON.parse(readFileSync('data/us/pieces.json', 'utf8'));
    const idx = indexPieces(list);
    for (let z = 0; z <= 15; z++) expect(pieceFor(idx, z, ...tileAt(-98.5, 39.8, z)), `zoom ${z}`).toBeTruthy();
    for (const p of list.pieces) expect(p.bytes).toBeLessThanOrEqual(PIECE_LIMIT);
  });
});
