import { test, expect } from '@playwright/test';
import sharp from 'sharp';

// The opening view on the production build: a picture at once, the live map under it, and nothing downloaded again
// on the next visit.
const PREVIEW = process.env.PREVIEW_URL ?? 'http://localhost:5198';
const idle = (page) => page.waitForFunction(() => window.__mapIdle === true, null, { timeout: 60_000 });
const picture = (page) => page.locator('#opening img');
/** Keeps the map's worker back, so the page stays as it is before the live map has drawn anything. */
async function hold(page) {
  let release;
  const held = new Promise((done) => { release = done; });
  await page.route(/maplibre-gl-worker/, async (route) => { await held; await route.continue().catch(() => {}); });
  return release;
}

test('the opening view is on screen before the live map has drawn, and gives way to it', async ({ page }) => {
  const blocked = [];
  page.on('console', (m) => { if (/Content Security Policy|Refused to/i.test(m.text())) blocked.push(m.text()); });
  const release = await hold(page);
  await page.goto(`${PREVIEW}/demo/`);
  await expect.poll(() => picture(page).evaluate((i) => i.complete && i.naturalWidth)).toBe(1440);
  release();
  await idle(page);
  await expect(picture(page)).toHaveCount(0);
  expect(blocked).toEqual([]);
});

for (const [how, act] of [
  ['dragged', async (page) => { await page.mouse.move(700, 400); await page.mouse.down(); await page.mouse.move(600, 350, { steps: 4 }); await page.mouse.up(); }],
  ['zoomed with the wheel', async (page) => { await page.mouse.move(700, 400); await page.mouse.wheel(0, -200); }],
  ['zoomed with the button', (page) => page.locator('.maplibregl-ctrl-zoom-in').click()],
]) {
  test(`the map can be ${how} while the picture is up, and the picture gets out of the way`, async ({ page }) => {
    const release = await hold(page);
    await page.goto(`${PREVIEW}/demo/`);
    await expect(page.locator('.maplibregl-canvas')).toHaveCount(1);
    await expect(picture(page)).toHaveCount(1);
    await page.mouse.move(650, 380); // moving the mouse over it is not moving the map
    await expect(picture(page)).toHaveCount(1);
    await act(page);
    await expect(picture(page)).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => location.hash)).not.toBe('');
    release();
    await idle(page);
  });
}

for (const address of ['/demo/#13/34.05/-118.25', '/demo/#13//-118', '/demo/?center=-118.25,34.05', '/demo/?zoom=12', '/demo/?theme=nope', '/demo/?sample=1']) {
  test(`no picture of the wrong view: ${address}`, async ({ page }) => {
    const release = await hold(page);
    await page.goto(PREVIEW + address);
    await expect(page.locator('#map')).toHaveCount(1);
    await expect(picture(page)).toHaveCount(0);
    release();
    await idle(page);
  });
}

for (const theme of ['day', 'grayscale', 'planning', 'newspaper', 'topo', 'streets']) {
  test(`the picture is what the live map draws: ${theme} (if not: npm run opening)`, async ({ page }) => {
    await page.addInitScript(() => { let o; Object.defineProperty(window, '__opening', { get: () => o && { done() {} }, set: (v) => { o = v; window.__real = v; } }); });
    await page.goto(`${PREVIEW}/demo/?theme=${theme}`);
    await idle(page);
    await page.addStyleTag({ content: '#map>:not(.maplibregl-canvas-container){visibility:hidden!important}' });
    await page.evaluate(() => { const m = window.__map; for (const l of m.getStyle().layers) if (l.source && !['basemap', 'terrain', 'contours'].includes(l.source)) m.setLayoutProperty(l.id, 'visibility', 'none'); });
    await page.waitForTimeout(1500);
    await expect(picture(page)).toHaveCount(1);
    const before = await page.screenshot();
    await page.evaluate(() => window.__real.done(true));
    await expect(picture(page)).toHaveCount(0);
    const after = await page.screenshot();
    const [a, b] = await Promise.all([before, after].map((s) => sharp(s).removeAlpha().raw().toBuffer()));
    let off = 0;
    for (let i = 0; i < a.length; i += 3) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 90) off++;
    expect(off / (a.length / 3)).toBeLessThan(0.01);
  });
}

test('the pieces of the opening view are all asked for before the map can ask', async ({ page }) => {
  const asked = [];
  page.on('request', (r) => { if (/california\.pmtiles/.test(r.url())) asked.push(r.headers().range); });
  const release = await hold(page);
  await page.goto(`${PREVIEW}/demo/`);
  await expect.poll(() => asked.length, { timeout: 15_000 }).toBeGreaterThanOrEqual(8); // 2 for the index, at least 6 pieces
  const early = [...asked];
  release();
  await idle(page);
  expect(asked).toEqual(early); // and they were the right ones: the map needed no others
});

test.describe('the next visit', () => {
  /** The local map files, marked the way the hosted ones are. */
  const hosted = async (context, asked) => {
    await context.route(/\.pmtiles/, async (route) => {
      asked.push(route.request().headers().range);
      const r = await route.fetch();
      await route.fulfill({ response: r, headers: { ...r.headers(), 'cache-control': 'public, max-age=31536000, immutable' } });
    });
  };
  const visit = async (context, address) => { const page = await context.newPage(); await page.goto(PREVIEW + address); await idle(page); await page.waitForTimeout(1500); return page; };

  test('downloads no map piece again, for the opening view or a place seen before', async ({ context }) => {
    const asked = [];
    await hosted(context, asked);
    for (const address of ['/demo/', '/demo/#13/34.05/-118.25']) {
      await (await visit(context, address)).close();
      expect(asked.length).toBeGreaterThan(0);
      asked.length = 0;
      const page = await visit(context, address);
      expect(asked, address).toEqual([]);
      expect(await page.evaluate(() => window.__map.queryRenderedFeatures().length)).toBeGreaterThan(50);
      await page.close();
    }
  });

  test('a kept piece that went bad is fetched again instead of leaving a hole', async ({ context }) => {
    const asked = [];
    await hosted(context, asked);
    const page = await visit(context, '/demo/#13/34.05/-118.25');
    const spoiled = await page.evaluate(async () => {
      const s = await caches.open('aitt-map-pieces');
      const names = await s.keys();
      for (const n of names) { const r = await s.match(n); await s.put(n, new Response(new Uint8Array(200).fill(7), { headers: r.headers })); }
      return names.length;
    });
    expect(spoiled).toBeGreaterThan(5);
    await page.close();
    const again = await visit(context, '/demo/#13/34.05/-118.25');
    await expect(again.locator('.aitt-map-offline')).toHaveCount(0);
    expect(await again.evaluate(() => window.__map.queryRenderedFeatures().length)).toBeGreaterThan(50);
  });
});

test('when the map data cannot be reached, the message shows and no picture hides it', async ({ page }) => {
  await page.route(/\.pmtiles/, (r) => r.abort());
  await page.goto(`${PREVIEW}/demo/`);
  await expect(page.locator('.aitt-map-offline')).toHaveText('Map data is offline', { timeout: 15_000 });
  await expect(picture(page)).toHaveCount(0, { timeout: 3000 });
});
