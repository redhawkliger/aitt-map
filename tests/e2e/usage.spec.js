import { test, expect } from '@playwright/test';

// Things a person does with the map, found by using it by hand (2026-12-26). Each of these went wrong once.
const US = '/demo/?basemap=/data/us/pieces.json&photon=off';
const open = async (page, address = US) => {
  await page.goto(address);
  await page.waitForFunction(() => window.__mapIdle === true && window.__search, null, { timeout: 60_000 });
};
const box = (page) => page.getByRole('combobox', { name: 'Search the map' });
const centre = (page) => page.evaluate(() => window.__map.getCenter().toArray());
const themeButton = (page) => page.getByRole('button', { name: /^Theme:/ });
const themeList = (page) => page.getByRole('radiogroup', { name: 'Map theme' });

test('typing on and pressing Enter at once goes to what was typed, not to an earlier result', async ({ page }) => {
  await open(page);
  await box(page).pressSequentially('Sac', { delay: 30 });
  await expect(page.locator('.aitt-search li').first()).toBeVisible();
  await box(page).fill('San Diego');
  await box(page).press('Enter');
  await expect(box(page)).toHaveValue(/^San Diego, California/);
  await expect.poll(async () => (await centre(page))[0]).toBeCloseTo(-117.16, 0);
  // and the list does not come back by itself
  await page.waitForTimeout(500);
  await expect(page.locator('.aitt-search li')).toHaveCount(0);
});

test('emptying the search box takes the pin off the map', async ({ page }) => {
  await open(page);
  await box(page).fill('37.7749, -122.4194');
  await box(page).press('Enter');
  await expect(page.locator('.aitt-search-pin')).toHaveCount(1);
  await box(page).fill('');
  await expect(page.locator('.aitt-search-pin')).toHaveCount(0);
});

test('"Nothing found" goes away when the person moves on', async ({ page }) => {
  await open(page);
  await box(page).fill('zzzzqqq');
  await expect(page.getByText('Nothing found.')).toBeVisible();
  await page.mouse.click(640, 450);
  await expect(page.getByText('Nothing found.')).toBeHidden();
});

test('with no search data the box says so, instead of "Nothing found"', async ({ page }) => {
  await page.route('**/data/us/search/**', (r) => r.fulfill({ status: 404 }));
  await open(page);
  await box(page).fill('Sacramento');
  await expect(page.locator('.aitt-search p')).toContainText("Place search isn't available here");
  await box(page).fill('37.7749, -122.4194'); // coordinates need no data
  await expect(page.locator('.aitt-search li')).toHaveCount(1);
});

test('the published page never asks the visitor\'s own computer for addresses', async ({ page }) => {
  // The page's own security policy stops such a call before the browser sends it, so watch what the page asks for.
  await page.addInitScript(() => { window.__asked = []; const f = window.fetch; window.fetch = (...a) => { window.__asked.push(String(a[0]?.url ?? a[0])); return f(...a); }; });
  await open(page, (process.env.PREVIEW_URL ?? 'http://localhost:5198') + '/demo/');
  await box(page).fill('Sacramento');
  await page.waitForTimeout(800);
  const asked = await page.evaluate(() => window.__asked);
  expect(asked.length).toBeGreaterThan(0);
  expect(asked.filter((u) => u.includes('localhost:2322'))).toEqual([]);
});

test('changing your mind while a style is still loading: the last one picked is drawn', async ({ page }) => {
  let release; const held = new Promise((done) => { release = done; });
  await page.route(/maplibre-contour/, async (r) => { await held; await r.continue(); });
  await open(page);
  await themeButton(page).click(); await themeList(page).getByRole('radio', { name: /Topo/ }).click();
  await themeButton(page).click(); await themeList(page).getByRole('radio', { name: /Day/ }).click();
  release();
  await page.waitForTimeout(2500);
  await expect(themeButton(page)).toHaveText('Theme: Day');
  expect(await page.evaluate(() => [window.__theme, window.__map.getStyle().name, new URL(location.href).searchParams.get('theme')])).toEqual(['day', 'aitt-day', null]);
});

test('the style list closes on a click elsewhere and on Escape, and works with the arrow keys', async ({ page }) => {
  await open(page);
  await themeButton(page).click();
  await page.mouse.click(640, 450);
  await expect(themeList(page)).toBeHidden();
  await themeButton(page).click();
  await page.locator('.maplibregl-canvas').focus();
  await page.keyboard.press('Escape');
  await expect(themeList(page)).toBeHidden();
  await themeButton(page).focus();
  await page.keyboard.press('Enter');
  await expect(themeList(page).getByRole('radio', { name: /Day/ })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(themeList(page).getByRole('radio', { name: /Grayscale/ })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(themeButton(page)).toHaveText('Theme: Grayscale');
  await expect(themeButton(page)).toBeFocused();
});

test('ending a measurement with a double-click adds one point, not two', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Distance' }).click();
  await page.mouse.click(400, 350); await page.waitForTimeout(400);
  await page.mouse.click(600, 350); await page.waitForTimeout(400);
  await page.mouse.dblclick(700, 450);
  await expect(page.getByRole('button', { name: 'Clear' })).toBeVisible();
  expect(await page.evaluate(() => window.__measure.points().length)).toBe(3);
});

test('a measurement takes the colour of the style it is on', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Distance' }).click();
  await page.mouse.click(400, 350); await page.waitForTimeout(400);
  await page.mouse.click(600, 350);
  await page.getByRole('button', { name: 'Done' }).click();
  const colour = () => page.evaluate(() => window.__map.getLayer('aitt-measure-line') && window.__map.getPaintProperty('aitt-measure-line', 'line-color'));
  const day = await colour();
  await themeButton(page).click(); await themeList(page).getByRole('radio', { name: /Newspaper/ }).click();
  await expect.poll(colour).toBe('#c62828');
  expect(day).not.toBe('#c62828');
});

test('Done with nothing measured just puts the tool away', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Distance' }).click();
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByRole('status', { name: 'Measurement' })).toBeHidden();
  await expect(page.getByRole('button', { name: 'Distance' })).toHaveAttribute('aria-pressed', 'false');
});

test('removing an added layer clears its message and keeps the keyboard in the panel', async ({ page }) => {
  await open(page);
  const one = { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [-122.4, 37.79] } }] };
  await page.locator('input[type=file]').setInputFiles({ name: 'my sites.geojson', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(one)) });
  const said = page.getByRole('status', { name: 'Layer import' });
  await expect(said).toHaveText('my sites: 1 point added.');
  await page.getByRole('button', { name: 'Remove my sites' }).focus();
  await page.keyboard.press('Enter');
  await expect(said).toBeEmpty();
  expect(await page.evaluate(() => !!document.activeElement.closest('.aitt-layer-panel'))).toBe(true);
});

test('nothing on the page covers anything else, from a small window to a large one', async ({ page }) => {
  await open(page);
  for (const [width, height] of [[641, 700], [720, 450], [800, 600], [900, 600], [1024, 768], [1920, 1080]]) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(150);
    const over = await page.evaluate(() => {
      const parts = ['.aitt-layer-panel', '.aitt-search', '.aitt-goto', '.maplibregl-ctrl-top-right', '.aitt-themes', '.aitt-measure-bar', '.maplibregl-ctrl-bottom-left', '.maplibregl-ctrl-bottom-right']
        .map((s) => [s, document.querySelector(s).getBoundingClientRect()]);
      return parts.flatMap(([a, p], i) => parts.slice(i + 1).filter(([, q]) => Math.min(p.right, q.right) > Math.max(p.left, q.left) && Math.min(p.bottom, q.bottom) > Math.max(p.top, q.top)).map(([b]) => `${a} / ${b}`));
    });
    expect(over, `${width} wide`).toEqual([]);
  }
});

test('the page has a real name and a main region', async ({ page }) => {
  await open(page);
  await expect(page).toHaveTitle('AI Transportation Tools map');
  await expect(page.getByRole('main')).toBeVisible();
});
