import { test, expect } from '@playwright/test';

// The picture of the last view (src/last-view.js) on the production build: kept on a visit, shown on the next visit
// to the same view before the live map has drawn, and never with anything but the base map in it.
const PREVIEW = process.env.PREVIEW_URL ?? 'http://localhost:5198';
const PLACE = '/demo/#15/33.9095/-118.3265';
const idle = (page) => page.waitForFunction(() => window.__mapIdle === true, null, { timeout: 60_000 });
const picture = (page) => page.locator('.aitt-last-view img');
const kept = (page) => page.evaluate(async () => (await (await caches.open('aitt-map-last-view')).keys()).map((k) => k.url));
const saved = (page) => page.evaluate(() => performance.getEntriesByName('aitt-last-view-save').map((e) => e.detail));
/** Keeps the map's worker back, so the page stays as it is before the live map has drawn anything. */
async function hold(page) {
  let release;
  const held = new Promise((done) => { release = done; });
  await page.route(/maplibre-gl-worker/, async (route) => { await held; await route.continue().catch(() => {}); });
  return release;
}
/** A first visit that keeps its picture. */
async function firstVisit(context, address = PLACE) {
  const page = await context.newPage();
  await page.goto(PREVIEW + address);
  await idle(page);
  await expect.poll(() => saved(page), { timeout: 15_000 }).toHaveLength(1);
  return page;
}

test('a visit keeps a small picture of the view, and the next visit shows it before the live map has drawn', async ({ context }) => {
  const first = await firstVisit(context);
  const [cost] = await saved(first);
  expect(cost.kept).toBe(true);
  expect(cost.type).toBe('image/webp');
  expect(cost.bytes).toBeGreaterThan(10_000);
  expect(cost.bytes).toBeLessThan(400 * 1024);
  expect(await kept(first)).toHaveLength(1);
  await first.close();

  const page = await context.newPage();
  const blocked = [];
  page.on('console', (m) => { if (/Content Security Policy|Refused to/i.test(m.text())) blocked.push(m.text()); });
  const release = await hold(page);
  await page.goto(PREVIEW + PLACE);
  await expect.poll(() => picture(page).evaluate((i) => i.complete && i.naturalWidth > 0).catch(() => false)).toBe(true);
  expect(await picture(page).evaluate((i) => [i.naturalWidth, i.naturalHeight])).toEqual(await page.evaluate(() => [innerWidth * devicePixelRatio, innerHeight * devicePixelRatio]));
  await expect(page.locator('.maplibregl-canvas')).toHaveCount(1); // the live map is being built underneath
  release();
  await idle(page);
  await expect(picture(page)).toHaveCount(0);
  expect(blocked).toEqual([]);
});

for (const [why, address] of [
  ['another place', '/demo/#15/33.9195/-118.3265'],
  ['another zoom', '/demo/#14/33.9095/-118.3265'],
  ['another look', '/demo/?theme=grayscale#15/33.9095/-118.3265'],
  ['a look the picture\'s name does not tell apart', '/demo/?stateShields=0#15/33.9095/-118.3265'],
]) {
  test(`no picture of the wrong view: ${why}`, async ({ context }) => {
    await (await firstVisit(context)).close();
    const page = await context.newPage();
    const release = await hold(page);
    await page.goto(PREVIEW + address);
    await expect(page.locator('.maplibregl-canvas')).toHaveCount(1);
    await page.waitForTimeout(500);
    await expect(picture(page)).toHaveCount(0);
    release();
    await idle(page);
  });
}

test('no picture in a window of another size', async ({ context }) => {
  await (await firstVisit(context)).close();
  const page = await context.newPage();
  await page.setViewportSize({ width: 1100, height: 700 });
  const release = await hold(page);
  await page.goto(PREVIEW + PLACE);
  await expect(page.locator('.maplibregl-canvas')).toHaveCount(1);
  await page.waitForTimeout(500);
  await expect(picture(page)).toHaveCount(0);
  release();
  await idle(page);
});

test('the picture goes at once when the map is moved', async ({ context }) => {
  await (await firstVisit(context)).close();
  const page = await context.newPage();
  const release = await hold(page);
  await page.goto(PREVIEW + PLACE);
  await expect(picture(page)).toHaveCount(1);
  await expect(page.locator('.maplibregl-ctrl-zoom-in')).toHaveCount(1);
  await page.locator('.maplibregl-ctrl-zoom-in').click();
  await expect(picture(page)).toHaveCount(0);
  release();
  await idle(page);
});

test('no picture is taken while anything but the base map shows', async ({ context }) => {
  const page = await firstVisit(context);
  const before = await kept(page);
  expect(before).toHaveLength(1);
  // The road details are on the map by now (they are added after the first view): moving about keeps no picture.
  for (const lat of [33.9195, 33.9295]) {
    await page.evaluate((y) => { window.__mapIdle = false; window.__map.jumpTo({ center: [-118.3265, y] }); }, lat);
    await idle(page);
    await page.waitForTimeout(3200); // longer than the pause between two pictures
  }
  expect(await kept(page)).toEqual(before);
  expect(await saved(page)).toHaveLength(1);
});

test('when the store fails, the map opens as usual', async ({ context }) => {
  await (await firstVisit(context)).close();
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.addInitScript(() => { caches.open = () => Promise.reject(new Error('storage is off')); });
  await page.goto(PREVIEW + PLACE);
  await idle(page);
  await expect(picture(page)).toHaveCount(0);
  expect(await page.evaluate(() => window.__map.loaded())).toBe(true);
  expect(errors).toEqual([]);
});
