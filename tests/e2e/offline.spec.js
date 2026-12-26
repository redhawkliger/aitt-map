import { test, expect } from '@playwright/test';

test('an unreachable basemap shows the offline message', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/demo/?basemap=/data/missing.pmtiles');
  await expect(page.locator('.aitt-map-offline')).toHaveText('Map data is offline', { timeout: 5_000 });
  expect(errors).toEqual([]);
});

test('an unreachable list of map pieces shows the offline message', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/demo/?basemap=/data/missing-pieces.json');
  await expect(page.locator('.aitt-map-offline')).toHaveText('Map data is offline', { timeout: 5_000 });
  expect(errors).toEqual([]);
});

test('without WebGL the map says so instead of crashing', async ({ page }) => {
  await page.addInitScript(() => {
    const orig = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (t, ...a) {
      return /webgl/i.test(t) ? null : orig.call(this, t, ...a);
    };
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/demo/');
  await expect(page.locator('.aitt-map-offline')).toHaveText(
    "This browser can't draw the map (WebGL is off)", { timeout: 5_000 });
  expect(errors).toEqual([]);
});

test('a missing extra layer does not take the whole map offline', async ({ page }) => {
  await page.goto('/demo/?traffic=/data/no-such-file.pmtiles&center=-122.0436,37.5934&zoom=17');
  await page.waitForFunction(() => window.__mapIdle === true, null, { timeout: 30_000 });
  await page.waitForTimeout(1500);
  await expect(page.locator('.aitt-map-offline')).toHaveCount(0);
});

const idle = async (page) => { await page.waitForTimeout(600); await page.waitForFunction(() => window.__map.loaded(), null, { timeout: 30_000 }); };

test('one failed map piece does not blank a working map', async ({ page }) => {
  await page.goto('/demo/?center=-122.0436,37.5934&zoom=15');
  await page.waitForFunction(() => window.__mapIdle === true, null, { timeout: 30_000 });
  let aborted = 0;
  await page.route('**/data/california.pmtiles', (r) => (aborted++ < 1 ? r.abort() : r.continue()));
  await page.evaluate(() => window.__map.jumpTo({ center: [-122.27, 37.80], zoom: 14 }));
  await idle(page);
  expect(aborted).toBeGreaterThan(0);
  await expect(page.locator('.aitt-map-offline')).toHaveCount(0);
});

test('when the map data comes back, the offline message goes away', async ({ page }) => {
  await page.goto('/demo/?center=-122.0436,37.5934&zoom=15');
  await page.waitForFunction(() => window.__mapIdle === true, null, { timeout: 30_000 });
  await page.route('**/data/california.pmtiles', (r) => r.abort());
  await page.evaluate(() => window.__map.jumpTo({ center: [-118.25, 34.05], zoom: 13 }));
  await expect(page.locator('.aitt-map-offline')).toHaveText('Map data is offline', { timeout: 15_000 });
  await page.unroute('**/data/california.pmtiles');
  await page.evaluate(() => window.__map.jumpTo({ center: [-121.89, 37.33], zoom: 13 }));
  await expect(page.locator('.aitt-map-offline')).toHaveCount(0, { timeout: 15_000 });
});

test('a missing icon sheet does not say the map is offline', async ({ page }) => {
  await page.route('**/sprites/**', (r) => r.fulfill({ status: 404, body: 'Not Found' }));
  await page.goto('/demo/?center=-122.0436,37.5934&zoom=15');
  await page.waitForFunction(() => window.__mapIdle === true, null, { timeout: 30_000 });
  await expect(page.locator('.aitt-map-offline')).toHaveCount(0);
});

// The message covers the map, so nobody can move it to make it ask again: the map has to come back by itself.
test('when the map data comes back, so does the map, without anyone touching it', async ({ page }) => {
  await page.goto('/demo/?center=-122.0436,37.5934&zoom=15');
  await page.waitForFunction(() => window.__mapIdle === true, null, { timeout: 30_000 });
  await page.route('**/data/california.pmtiles', (r) => r.abort());
  await page.evaluate(() => window.__map.jumpTo({ center: [-118.25, 34.05], zoom: 13 }));
  await expect(page.locator('.aitt-map-offline')).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(2500); // every piece in view has failed by now: none is still on its way
  await page.unroute('**/data/california.pmtiles');
  await expect(page.locator('.aitt-map-offline')).toHaveCount(0, { timeout: 20_000 });
  await expect.poll(() => page.evaluate(() => window.__map.queryRenderedFeatures().filter((f) => f.sourceLayer === 'roads').length), { timeout: 15_000 }).toBeGreaterThan(100);
});

test('a map that could not start does start once its data is there', async ({ page }) => {
  await page.route('**/data/california.pmtiles', (r) => r.abort());
  await page.goto('/demo/?center=-122.0436,37.5934&zoom=15');
  await expect(page.locator('.aitt-map-offline')).toBeVisible({ timeout: 15_000 });
  await page.unroute('**/data/california.pmtiles');
  await expect(page.locator('.aitt-map-offline')).toHaveCount(0, { timeout: 20_000 });
  await expect.poll(() => page.evaluate(() => window.__map.queryRenderedFeatures().filter((f) => f.sourceLayer === 'roads').length), { timeout: 15_000 }).toBeGreaterThan(100);
});

test('one piece that keeps failing is asked for again, and is not called an outage', async ({ page }) => {
  await page.goto('/demo/?center=-122.0436,37.5934&zoom=15');
  await page.waitForFunction(() => window.__mapIdle === true, null, { timeout: 30_000 });
  const asked = await page.evaluate(async () => {
    const map = window.__map;
    const tile = map.style.tileManagers.basemap;
    let n = 0;
    const real = map.refreshTiles.bind(map);
    map.refreshTiles = (id, tiles) => { n += tiles.length; fail(); };
    const id = { canonical: { z: 15, x: 5274, y: 12690, key: 'one' } };
    const fail = () => map.fire(Object.assign(new (class { constructor() { this.type = 'error'; } })(), { sourceId: 'basemap', tile: { tileID: id }, error: new Error('no') }));
    fail();
    await new Promise((done) => { setTimeout(done, 14_000); });
    map.refreshTiles = real;
    return n;
  });
  expect(asked).toBeGreaterThanOrEqual(2);
  await expect(page.locator('.aitt-map-offline')).toHaveCount(0);
});

// Some pieces missing for good (one file of the map gone), the rest fine: the good part must never be covered for long.
test('pieces that stay missing do not cover the part of the map that works', async ({ page }) => {
  await page.goto('/demo/?center=-122.0436,37.5934&zoom=15');
  await page.waitForFunction(() => window.__mapIdle === true, null, { timeout: 30_000 });
  const covered = await page.evaluate(async () => {
    const map = window.__map;
    const bad = [1, 2, 3, 4].map((x) => ({ canonical: { z: 15, x, y: 1 } }));
    const fail = () => { for (const tileID of bad) map.fire({ type: 'error', sourceId: 'basemap', tile: { tileID }, error: new Error('no') }); };
    const real = map.refreshTiles.bind(map);
    map.refreshTiles = (id, tiles) => { real(id, tiles.filter((t) => t.y > 1)); setTimeout(fail, 1000); };
    fail(); // four in a row: this looks like an outage at first
    const at = [];
    for (let i = 0; i < 20; i++) { await new Promise((d) => { setTimeout(d, 1000); }); at.push(!!document.querySelector('.aitt-map-offline')); }
    return at;
  });
  expect(covered.slice(8)).toEqual(Array(12).fill(false)); // found out within a few seconds, and it stays that way
});
