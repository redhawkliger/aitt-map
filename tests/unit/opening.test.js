import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { DEFAULT_CENTER, DEFAULT_ZOOM, THEMES } from '../../src/index.js';
import { makePositions } from '../../scripts/make-opening.mjs';

const o = JSON.parse(readFileSync('demo/opening.json', 'utf8'));
const HAVE = existsSync('data/california.pmtiles') && existsSync('data/traffic.pmtiles');

// If one of these fails, the opening view changed: run npm run opening (see scripts/make-opening.mjs).
describe('the prepared opening view', () => {
  it('is the view the map opens at', () => {
    expect(o.center).toEqual(DEFAULT_CENTER);
    expect(o.zoom).toBe(DEFAULT_ZOOM);
  });
  it.skipIf(!HAVE)('knows where its pieces are in the map files on this computer', async () => {
    const now = await makePositions();
    expect(o.basemap).toEqual(now.basemap);
    expect(o.roadDetails).toEqual(now.roadDetails);
  });
  it('has a picture of every style, for ordinary and sharp screens, none too heavy', () => {
    for (const { id } of THEMES) {
      expect(o.pictures[id].map((p) => p.x).sort(), id).toEqual([1, 1, 1, 2, 2, 2]);
      for (const p of o.pictures[id]) expect(statSync('public' + p.src).size, p.src).toBeLessThan(720 * 1024);
      const usual = o.pictures[id].find((p) => p.x === 1 && p.w === 1920);
      expect(statSync('public' + usual.src).size, usual.src).toBeLessThan(260 * 1024);
    }
  });
  it('ships no picture that is not used', () => {
    const used = Object.values(o.pictures).flat().map((p) => p.src.split('/').pop()).sort();
    expect(readdirSync('public/opening').sort()).toEqual(used);
  });
});
