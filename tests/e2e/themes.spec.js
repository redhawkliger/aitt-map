import { test, expect } from '@playwright/test';

// Map themes (docs/themes-prd.md, test 7): the picker lists six themes with their tags, and each one draws.
const PAGE = '/demo/?basemap=/data/us/pieces.json&photon=off#12.5/37.7936/-122.4012';
const ready = (page) => page.waitForFunction(() => window.__mapIdle === true, null, { timeout: 90_000 });
const ACCENT = { grayscale: '#d32f2f', planning: '#c62828', newspaper: '#c62828', topo: '#4a0f78', pop: '#4a1fd6' };
const TAGS = { Day: 'Everyday professional work', Grayscale: 'Crash and data analysis', Planning: 'Plans, reports, presentations',
  Newspaper: 'Print, posters, storytelling', Topo: 'Terrain, trails, the outdoors', Pop: 'Younger users, fun exploring' };

test('the picker lists six themes with a "best for" tag, and Day is the default', async ({ page }) => {
  await page.goto(PAGE);
  await ready(page);
  expect(await page.evaluate(() => window.__map.getStyle().name)).toBe('aitt-day');
  await page.getByRole('button', { name: /Theme: Day/ }).click();
  const items = page.getByRole('radiogroup', { name: 'Map theme' }).getByRole('radio');
  await expect(items).toHaveCount(6);
  for (const [name, tag] of Object.entries(TAGS)) await expect(items.filter({ hasText: name }).first()).toContainText(`Best for: ${tag}`);
  await expect(items.filter({ hasText: 'Day' }).first()).toHaveAttribute('aria-checked', 'true');
});

test('picking each theme draws it without errors, keeps the data layers, and Day comes back unchanged', async ({ page }) => {
  test.slow();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error' || /could not be loaded/i.test(m.text())) errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(PAGE.replace('#', '&sample=1#'));
  await ready(page);
  const dayLayers = await page.evaluate(() => JSON.stringify(window.__map.getStyle().layers.filter((l) => l.source === 'basemap')));
  for (const [id, sign] of [['grayscale', 'landuse_built'], ['planning', 'landuse_built'], ['newspaper', 'water_pattern'], ['topo', 'contours_index'], ['pop', 'landuse_built'], ['day', 'water']]) {
    await page.getByRole('button', { name: /^Theme:/ }).click();
    await page.locator(`[data-theme="${id}"]`).click();
    await page.waitForFunction((want) => window.__theme === want && window.__map.getStyle().name === `aitt-${want}`, id);
    await page.waitForFunction(() => window.__map.loaded() && window.__map.areTilesLoaded(), null, { timeout: 90_000 });
    const got = await page.evaluate((sign) => ({ sign: !!window.__map.getLayer(sign), sample: !!window.__map.getLayer('sample-crashes-points'),
      dot: window.__map.getPaintProperty('sample-crashes-points', 'circle-color'), drawn: window.__map.queryRenderedFeatures().length }), sign);
    expect(got.sign, `${id} has its own layer ${sign}`).toBe(true);
    expect(got.sample, `${id} keeps the sample crashes`).toBe(true);
    expect(got.drawn).toBeGreaterThan(100);
    if (ACCENT[id]) expect(got.dot.toLowerCase(), `${id} draws data in its own colour`).toBe(ACCENT[id]);
    await expect(page.getByRole('button', { name: /^Theme:/ })).toContainText(new RegExp(id, 'i'));
    expect(new URL(page.url()).searchParams.get('theme')).toBe(id === 'day' ? null : id);
  }
  expect(await page.evaluate(() => JSON.stringify(window.__map.getStyle().layers.filter((l) => l.source === 'basemap')))).toBe(dayLayers);
  expect(errors).toEqual([]);
});

test('?theme= opens a theme directly; an unknown name shows Day', async ({ page }) => {
  await page.goto(PAGE.replace('#', '&theme=newspaper#'));
  await ready(page);
  expect(await page.evaluate(() => window.__map.getStyle().name)).toBe('aitt-newspaper');
  expect(await page.evaluate(() => window.__map.hasImage('aitt-pat/hatch/1A1A1A'))).toBe(true);
  await page.goto(PAGE.replace('#', '&theme=nope#'));
  await ready(page);
  expect(await page.evaluate(() => window.__map.getStyle().name)).toBe('aitt-day');
});
