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
  let waiting = 0;
  await page.route(/maplibre-contour/, async (r) => { waiting++; await held; await r.continue(); });
  await open(page);
  await themeButton(page).click(); await themeList(page).getByRole('radio', { name: /Topo/ }).click();
  await expect.poll(() => waiting).toBeGreaterThan(0); // Topo really is still loading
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

const point = (name, at) => ({ name: `${name}.geojson`, mimeType: 'application/json',
  buffer: Buffer.from(JSON.stringify({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: at } }] })) });

test('a long file name and many layers stay inside the panel, and the panel inside the window', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 600 });
  await open(page);
  await page.locator('input[type=file]').setInputFiles([point('A_very_long_shapefile_name_from_the_county_2026_final_v3_revised', [-122.04, 37.59]),
    ...Array.from({ length: 9 }, (_, i) => point(`layer ${i}`, [-122.04 + i / 1000, 37.59]))]);
  await expect(page.locator('.aitt-layer-remove')).toHaveCount(10);
  const got = await page.evaluate(() => {
    const body = document.querySelector('.aitt-layer-body');
    const panel = document.querySelector('.aitt-layer-panel').getBoundingClientRect();
    const scale = document.querySelector('.maplibregl-ctrl-bottom-left .maplibregl-ctrl-scale').getBoundingClientRect();
    return { tooWide: body.scrollWidth - body.clientWidth, right: Math.max(...[...body.querySelectorAll('*')].map((e) => e.getBoundingClientRect().right)) <= panel.right, clearOfScale: panel.bottom <= scale.top };
  });
  expect(got).toEqual({ tooWide: 0, right: true, clearOfScale: true });
  // "Add a layer" is under the ten rows: it can be scrolled to and pressed.
  const add = page.getByRole('button', { name: 'Add a layer' });
  await add.scrollIntoViewIfNeeded();
  await expect(add).toBeInViewport();
  const chooser = page.waitForEvent('filechooser');
  await add.click();
  await chooser;
});

for (const bad of ['center=foo&zoom=bar&pitch=x', 'center=-122', 'center=10,95', 'layers=nope,road-details']) {
  test(`a link with a mistake in it still opens the map: ?${bad}`, async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await open(page, `${US}&${bad}`);
    expect(errors).toEqual([]);
    const c = await centre(page);
    expect(c[0]).toBeCloseTo(-122.0436, 3);
    expect(c[1]).toBeCloseTo(37.5934, 3);
  });
}

test('the results come back on returning to the search box, but not after going to one', async ({ page }) => {
  await open(page);
  const items = page.locator('.aitt-search li');
  await box(page).fill('fresno');
  await expect(items.first()).toBeVisible();
  await page.mouse.click(720, 600);
  await expect(items).toHaveCount(0);
  await box(page).click();
  await expect(items.first()).toBeVisible();
  await page.mouse.click(720, 600);
  await page.keyboard.press('Escape');
  await box(page).click();
  await expect(items.first()).toBeVisible();
  await box(page).press('ArrowDown');
  await box(page).press('Enter');
  await expect(box(page)).toHaveValue('Fresno, California');
  await page.locator('.maplibregl-canvas').focus();
  await box(page).click();
  await page.waitForTimeout(500);
  await expect(items).toHaveCount(0);
  await box(page).press('ArrowDown'); // asking for the list opens it
  await expect(items.first()).toBeVisible();
});

test('the map shows when the keyboard is on it', async ({ page }) => {
  await open(page);
  await box(page).focus();
  for (let i = 0; i < 6 && !(await page.evaluate(() => document.activeElement.matches('.maplibregl-canvas'))); i++) await page.keyboard.press('Tab');
  const ring = await page.evaluate(() => { const s = getComputedStyle(document.activeElement); return [document.activeElement.className, s.outlineStyle, parseFloat(s.outlineWidth), parseFloat(s.outlineOffset)]; });
  expect(ring[0]).toContain('maplibregl-canvas');
  expect(ring[1]).toBe('solid');
  expect(ring[2]).toBeGreaterThanOrEqual(2);
  expect(ring[3]).toBeLessThanOrEqual(-ring[2]); // drawn inside: outside it, the edge of the window cuts it off
});

test('holding Enter on a remove button removes one layer, not all of them', async ({ page }) => {
  await open(page);
  await page.locator('input[type=file]').setInputFiles(['a', 'b', 'c'].map((n, i) => point(n, [-122.04 + i / 1000, 37.59])));
  await expect(page.locator('.aitt-layer-remove')).toHaveCount(3);
  await page.getByRole('button', { name: 'Remove b' }).focus();
  for (let i = 0; i < 4; i++) await page.keyboard.down('Enter'); // a held key repeats
  await page.keyboard.up('Enter');
  await expect(page.locator('.aitt-layer-remove')).toHaveCount(2);
});

test('search box details: up goes to the last result, coordinates can be sent again, a slow empty answer leaves nothing behind', async ({ page }) => {
  await open(page);
  await box(page).fill('sacramento');
  const items = page.locator('.aitt-search li');
  await expect(items.first()).toBeVisible();
  await box(page).press('ArrowUp');
  await expect(items.last()).toHaveAttribute('aria-selected', 'true');
  await box(page).fill('38.58, -121.49');
  await box(page).press('Enter');
  await expect(box(page)).toHaveValue('38.58000, -121.49000');
  await box(page).press('Enter');
  await page.waitForTimeout(500);
  await expect(page.locator('.aitt-search p')).toBeEmpty();
  // Enter, then off to the map before the answer is in.
  await page.evaluate(() => { const e = window.__search.engine; const real = e.search; e.search = async (...a) => { await new Promise((d) => { setTimeout(d, 700); }); return real(...a); }; });
  await box(page).fill('zzzzqqq');
  await box(page).press('Enter');
  await page.mouse.click(640, 450);
  await page.waitForTimeout(1500);
  await expect(page.locator('.aitt-search p')).toBeEmpty();
  // Cleared by the page while a search is running: the list stays shut.
  await page.evaluate(() => { const b = window.__search.box; b.search('sacramento'); b.clear(); });
  await page.waitForTimeout(1500);
  await expect(items).toHaveCount(0);
});

test('on a narrow window the search box leaves the zoom buttons free', async ({ page }) => {
  await page.setViewportSize({ width: 400, height: 800 });
  await open(page);
  const [s, z] = await page.evaluate(() => ['.aitt-search', '.maplibregl-ctrl-top-right .maplibregl-ctrl-group'].map((q) => document.querySelector(q).getBoundingClientRect().toJSON()));
  expect(s.right).toBeLessThanOrEqual(z.left);
});
