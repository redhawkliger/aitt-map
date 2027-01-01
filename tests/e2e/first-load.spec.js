import { test, expect } from '@playwright/test';
import { existsSync } from 'node:fs';

// What the first view downloads, on the production build. The phone timing gates (gate-phone, terrain) measure the
// seconds; these say why: nothing is asked for twice, and the tile under the view is asked for early.
const PREVIEW = process.env.PREVIEW_URL ?? 'http://localhost:5198';
const HAVE_US = existsSync('data/us/pieces.json') && existsSync('data/us/terrain/pieces.json');

/** Opens the page and returns every map-data request up to the first idle, in order. */
async function firstView(page, address, { holdWorker = false } = {}) {
  const asked = [];
  page.on('request', (r) => { if (/\.pmtiles|\/data\/.+\.json/.test(r.url())) asked.push(`${new URL(r.url()).pathname} ${r.headers().range}`); });
  let release;
  const held = new Promise((done) => { release = done; });
  if (holdWorker) await page.route(/maplibre-gl-worker/, async (route) => { await held; await route.continue(); });
  await page.goto(PREVIEW + address);
  return { asked, release, idle: () => page.waitForFunction(() => window.__mapIdleAt !== undefined, null, { timeout: 60_000 }) };
}
const twice = (list) => list.filter((x, i) => list.indexOf(x) !== i);

for (const [name, address, needsUS] of [
  ['one basemap file', '/demo/', false],
  ['the US pieces', '/demo/?basemap=/data/us/pieces.json', true],
  ['the US pieces with terrain', '/demo/?basemap=/data/us/pieces.json&terrain=1', true],
  ['a shared link to another place', '/demo/#13/34.05/-118.25', false],
]) {
  test(`the first view asks for nothing twice: ${name}`, async ({ page }) => {
    test.skip(needsUS && !HAVE_US, 'the US pieces are not built on this computer');
    const { asked, idle } = await firstView(page, address);
    await idle();
    expect(asked.length).toBeGreaterThan(2);
    expect(twice(asked)).toEqual([]);
    // one list each for the basemap and the ground heights: the page preloads the very list the map reads
    const lists = asked.filter((a) => a.includes('.json'));
    expect(lists.filter((a) => a.includes('/terrain/')).length).toBe(address.includes('terrain=1') ? 1 : 0);
  });
}

test('one basemap file: the tile under the view is read while the map worker is still loading', async ({ page }) => {
  const { asked, release, idle } = await firstView(page, '/demo/', { holdWorker: true });
  await expect.poll(() => asked.length, { timeout: 15_000 }).toBeGreaterThanOrEqual(3); // header, index, tile
  release();
  await idle();
  expect(twice(asked)).toEqual([]);
});

test('a shared link reads the place in the link early, not the default place', async ({ browser }) => {
  const early = async (address) => {
    const page = await browser.newPage();
    const { asked, release } = await firstView(page, address, { holdWorker: true });
    await expect.poll(() => asked.length, { timeout: 15_000 }).toBeGreaterThanOrEqual(3);
    const got = [...asked];
    release();
    await page.close();
    return got;
  };
  const link = await early('/demo/#13/34.05/-118.25');
  expect(link).toEqual(await early('/demo/?center=-118.25,34.05&zoom=13'));
  expect(link).not.toEqual(await early('/demo/'));
});
