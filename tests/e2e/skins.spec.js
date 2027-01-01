import { test, expect } from '@playwright/test';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { CAPITALS } from './us-places.js';

// Stage 3 of the US map: skins and labels. Needs the US pieces (npm run basemap:us); skips without them.
const HAVE = existsSync('data/us/pieces.json');
const OUT = 'data/us/shots';
const SKINS = ['day']; // Day is the only skin (owner, 2026-12-06)
test.skip(!HAVE, 'the US pieces are not built on this computer');
test.beforeAll(() => mkdirSync(OUT, { recursive: true }));

const url = (skin, at, zoom) => `/demo/?skin=${skin}&basemap=/data/us/pieces.json&center=${at.join(',')}&zoom=${zoom}`;
const idle = (page) => page.waitForFunction(() => window.__mapIdle === true, null, { timeout: 60_000 });
const go = (page, lon, lat, zoom) => page.evaluate(([lng, la, z]) => new Promise((done) => {
  const map = window.__map;
  const settle = () => { if (map.loaded() && map.areTilesLoaded() && !map.isMoving()) done(); else map.once('idle', settle); };
  map.once('idle', settle);
  map.jumpTo({ center: [lng, la], zoom: z });
  map.triggerRepaint();
}), [lon, lat, zoom]);
const names = (page) => page.evaluate(() => {
  const map = window.__map;
  const ids = map.getStyle().layers.filter((l) => l.type === 'symbol' && (l.source === 'basemap' || l.source === 'state-names') && l.layout?.['text-field']).map((l) => l.id);
  return [...new Set(map.queryRenderedFeatures({ layers: ids }).map((f) => f.properties.name).filter(Boolean))];
});

test("every state's own name shows at zoom 4", async ({ page }) => {
  test.setTimeout(10 * 60_000);
  await page.goto(url('day', [-98.5, 39.8], 4));
  await idle(page);
  const rows = [];
  for (const [state, city, lon, lat] of CAPITALS) {
    await go(page, lon, lat, 4);
    const seen = await names(page);
    rows.push({ state, capital: city, named: seen.includes(state), statesNamed: seen.length });
  }
  writeFileSync(`${OUT}/state-names-z4.json`, JSON.stringify({ states: rows.length, named: rows.filter((r) => r.named).length, hidden: rows.filter((r) => !r.named).map((r) => r.state), rows }, null, 1));
  expect(rows.filter((r) => !r.named).map((r) => r.state)).toEqual([]);
});

test('the whole country at zoom 4 names the lower 48 states in every skin', async ({ page }) => {
  test.setTimeout(5 * 60_000);
  const out = {};
  for (const skin of SKINS) {
    await page.goto(url(skin, [-96.5, 38.5], 4));
    await idle(page);
    const seen = await names(page);
    await page.screenshot({ path: `${OUT}/state-names-z4-${skin}.png` });
    const b = await page.evaluate(() => window.__map.getBounds().toArray().flat());
    const due = CAPITALS.filter(([, , lon, lat]) => lon > b[0] + 2 && lon < b[2] - 2 && lat > b[1] + 2 && lat < b[3] - 1).map((c) => c[0]);
    out[skin] = { due: due.length, missing: due.filter((s) => !seen.includes(s)) };
  }
  writeFileSync(`${OUT}/state-names-skins.json`, JSON.stringify(out, null, 1));
  for (const skin of SKINS) expect(out[skin].missing, skin).toEqual([]);
});

// Pictures of each skin at three zooms. The first run saves them (tests/e2e/skins.spec.js-snapshots/); later runs
// must match within 1% of the pixels. Run with --update-snapshots after a skin is changed on purpose.
for (const skin of SKINS) {
  for (const zoom of [12, 15, 18]) {
    test(`${skin} at zoom ${zoom} matches its saved picture`, async ({ page }) => {
      await page.setViewportSize({ width: 900, height: 600 });
      await page.goto(url(skin, [-121.4936, 38.5766], zoom) + '&pitch=0');
      await idle(page);
      await go(page, -121.4936, 38.5766, zoom);
      await page.waitForTimeout(400); // label fade-in
      expect(await page.evaluate(() => window.__skin)).toBe(skin);
      await expect(page).toHaveScreenshot(`${skin}-z${zoom}.png`, { maxDiffPixelRatio: 0.01, animations: 'disabled' });
    });
  }
}

test('the demo shows Day with no skin named, and for a skin that was removed', async ({ page }) => {
  for (const q of ['', 'skin=night&', 'skin=retro&']) {
    await page.goto(`/demo/?${q}basemap=/data/us/pieces.json&center=-121.4936,38.5766&zoom=12`);
    await idle(page);
    expect(await page.evaluate(() => [window.__skin, window.__map.getStyle().name]), q).toEqual(['day', 'aitt-day']);
    await expect(page.getByRole('radiogroup', { name: 'Map style' })).toHaveCount(0);
  }
});

test('a broken skin file falls back to Day', async ({ page }) => {
  await page.route('**/broken-skin.json', (r) => r.fulfill({ contentType: 'application/json', body: '{"id":"mine","name":"Mine","colors":{"bg":"red"}}' }));
  await page.route('**/not-json-skin.json', (r) => r.fulfill({ contentType: 'application/json', body: '{{{ not json' }));
  for (const file of ['/broken-skin.json', '/not-json-skin.json', '/no-such-skin.json']) {
    await page.goto(url(file, [-121.4936, 38.5766], 12));
    await idle(page);
    expect(await page.evaluate(() => [window.__skin, window.__map.getStyle().name]), file).toEqual(['day', 'aitt-day']);
  }
});
