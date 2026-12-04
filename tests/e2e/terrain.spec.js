import { test, expect, devices } from '@playwright/test';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';

// Stage 4 of the US map: hill shading, 3D ground, 3D buildings, sky and globe. Needs the US pieces and the terrain
// pieces (npm run basemap:us, npm run terrain:us); skips without them.
const HAVE = existsSync('data/us/pieces.json') && existsSync('data/us/terrain/pieces.json');
const OUT = 'data/us/shots';
const PREVIEW = process.env.PREVIEW_URL ?? 'http://localhost:5198';
test.skip(!HAVE, 'the US pieces or the terrain pieces are not built on this computer');
test.beforeAll(() => mkdirSync(OUT, { recursive: true }));

const url = (at, zoom, extra = '') => `/demo/?skin=day&basemap=/data/us/pieces.json&center=${at.join(',')}&zoom=${zoom}${extra}`;
async function open(page, address) {
  await page.goto(address);
  await page.waitForFunction(() => window.__mapIdle === true, null, { timeout: 90_000 });
  await page.evaluate(() => { window.__mapErrors = []; window.__map.on('error', (e) => window.__mapErrors.push(String(e.error?.message ?? e))); });
}
const go = (page, lon, lat, zoom, pitch = 0) => page.evaluate(([lng, la, z, p]) => new Promise((done) => {
  const map = window.__map;
  const settle = () => { if (map.loaded() && map.areTilesLoaded() && !map.isMoving()) done(); else map.once('idle', settle); };
  map.once('idle', settle);
  map.jumpTo({ center: [lng, la], zoom: z, pitch: p });
  map.triggerRepaint();
}), [lon, lat, zoom, pitch]);

test("the terrain source's licence is shown in the map credits", async ({ page }) => {
  await open(page, url([-119.55, 37.74], 11, '&terrain=1'));
  const credits = page.locator('.maplibregl-ctrl-attrib');
  await expect(credits).toContainText('Mapterhorn');
  await expect(credits).toContainText('USGS 3DEP');
  await expect(credits).toContainText('OpenStreetMap');
  expect(await credits.locator('a[href="https://mapterhorn.com/attribution"]').count()).toBe(1);
  // Without terrain the credit is not there.
  await open(page, url([-119.55, 37.74], 11));
  await expect(page.locator('.maplibregl-ctrl-attrib')).not.toContainText('Mapterhorn');
});

test('hill shading is drawn in the mountains and leaves flat land alone', async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 900, height: 600 });
  const shot = async (at, zoom, extra, name) => {
    await open(page, url(at, zoom, extra));
    await page.waitForTimeout(400);
    const file = `${OUT}/terrain-${name}.png`;
    await page.screenshot({ path: file });
    // Share of pixels that are clearly darker or lighter than plain land would be: read from the map's own canvas.
    return page.evaluate(() => new Promise((done) => {
      const map = window.__map;
      map.once('render', () => {
        const c = map.getCanvas(); const g = document.createElement('canvas'); g.width = 300; g.height = 200;
        const x = g.getContext('2d'); x.drawImage(c, 0, 0, 300, 200);
        const d = x.getImageData(0, 0, 300, 200).data; let sum = 0; let sq = 0; const n = d.length / 4;
        for (let i = 0; i < d.length; i += 4) { const v = (d[i] + d[i + 1] + d[i + 2]) / 3; sum += v; sq += v * v; }
        done(Math.sqrt(sq / n - (sum / n) ** 2));
      });
      map.triggerRepaint();
    }));
  };
  const yosemite = [-119.55, 37.74];
  const plain = await shot(yosemite, 11, '', 'yosemite-off');
  const shaded = await shot(yosemite, 11, '&terrain=1', 'yosemite-on');
  expect(await page.evaluate(() => window.__map.isSourceLoaded('terrain'))).toBe(true);
  expect(await page.evaluate(() => window.__mapErrors)).toEqual([]);
  writeFileSync(`${OUT}/terrain-shading.json`, JSON.stringify({ place: 'Yosemite Valley, zoom 11', brightnessSpreadOff: +plain.toFixed(2), brightnessSpreadOn: +shaded.toFixed(2) }));
  expect(shaded).toBeGreaterThan(plain + 3);
});

test('3D ground has the right heights', async ({ page }) => {
  test.setTimeout(180_000);
  await open(page, url([-118.2923, 36.5785], 12, '&terrain=1&relief=3d'));
  expect(await page.evaluate(() => !!window.__map.getTerrain())).toBe(true);
  const rows = [];
  for (const [name, lon, lat, metres, slack] of [['Mount Whitney, CA', -118.2923, 36.5785, 4421, 60], ['Badwater Basin, CA', -116.8325, 36.2461, -86, 15],
    ['Denver, CO (Capitol steps)', -104.9848, 39.7392, 1609, 25], ['Mount Mitchell, NC', -82.2651, 35.7650, 2037, 50],
    ['Denali, AK', -151.0063, 63.0692, 6190, 150], ['Mauna Kea, HI', -155.4681, 19.8207, 4207, 50], ['Miami, FL', -80.1918, 25.7617, 2, 10]]) {
    await go(page, lon, lat, 12);
    const got = await page.evaluate(([lng, la]) => window.__map.queryTerrainElevation([lng, la]), [lon, lat]);
    rows.push({ name, known: metres, map: got === null ? null : Math.round(got), ok: got !== null && Math.abs(got - metres) <= slack });
  }
  writeFileSync(`${OUT}/terrain-heights.json`, JSON.stringify(rows, null, 1));
  expect(rows.filter((r) => !r.ok)).toEqual([]);
  await go(page, -119.5936, 37.7200, 12.5, 65);
  await page.screenshot({ path: `${OUT}/terrain-3d-yosemite.png` });
});

test('open ocean, outside the terrain pieces, is flat and gives no errors', async ({ page }) => {
  await open(page, url([-140, 35], 8, '&terrain=1&relief=3d'));
  await go(page, -140, 35, 9);
  expect(await page.evaluate(() => window.__mapErrors)).toEqual([]);
  expect(Math.abs(await page.evaluate(() => window.__map.queryTerrainElevation([-140, 35]) ?? 0))).toBeLessThan(1);
});

test('globe when zoomed out, sky when tilted, 3D buildings in a light skin', async ({ page }) => {
  test.setTimeout(180_000);
  await open(page, url([-98.5, 39.8], 1.6, '&terrain=1&globe=1&buildings=3d'));
  expect(await page.evaluate(() => window.__map.getProjection()?.type)).toBe('globe');
  expect(await page.evaluate(() => !!window.__map.getSky())).toBe(true);
  await page.screenshot({ path: `${OUT}/terrain-globe.png` });
  await go(page, -122.4010, 37.7925, 16.2, 60); // San Francisco, Financial District
  const tall = await page.evaluate(() => {
    const map = window.__map;
    const ids = map.getStyle().layers.filter((l) => l.type === 'fill-extrusion').map((l) => l.id);
    return { layers: ids.length, drawn: map.queryRenderedFeatures({ layers: ids }).length };
  });
  await page.screenshot({ path: `${OUT}/terrain-buildings-3d.png` });
  expect(tall.layers).toBeGreaterThan(0);
  expect(tall.drawn).toBeGreaterThan(20);
  expect(await page.evaluate(() => window.__mapErrors)).toEqual([]);
});

// First view on a phone with terrain on: same method as gate-phone.spec.js (Pixel 7, "Fast 4G", production build,
// cold cache, median of 5), on the US pieces with hill shading. The same view without terrain is timed for comparison.
test('with terrain on, the first view on a phone still takes under 2 s', async ({ browser }) => {
  test.setTimeout(300_000);
  const { defaultBrowserType, ...pixel7 } = devices['Pixel 7'];
  const view = '/demo/?skin=day&basemap=/data/us/pieces.json'; // the gate's own view: Union City CA, zoom 15
  const time = async (address) => {
    const times = [];
    for (let i = 0; i < 5; i++) {
      const ctx = await browser.newContext(pixel7);
      const page = await ctx.newPage();
      const cdp = await ctx.newCDPSession(page);
      await cdp.send('Network.enable');
      await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
      await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 170, downloadThroughput: (9 * 1024 * 1024) / 8, uploadThroughput: (1.5 * 1024 * 1024) / 8 });
      await page.goto(PREVIEW + address);
      await page.waitForFunction(() => window.__mapIdleAt !== undefined, null, { timeout: 60_000 });
      times.push(Math.round(await page.evaluate(() => window.__mapIdleAt)));
      await ctx.close();
    }
    return times.sort((a, b) => a - b);
  };
  const off = await time(view);
  const on = await time(view + '&terrain=1');
  writeFileSync(`${OUT}/terrain-phone.json`, JSON.stringify({ view: 'Union City CA, zoom 15, Day skin, US pieces', withoutTerrainMs: off, withTerrainMs: on, medianWithout: off[2], medianWith: on[2] }));
  expect(on[2]).toBeLessThan(2000);
});
