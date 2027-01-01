import { test, expect } from '@playwright/test';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { skinProblems } from '../../scripts/check-skin.mjs';

// Stage 7 of the US map: the skin editor. Needs the US pieces (npm run basemap:us); skips without them.
const HAVE = existsSync('data/us/pieces.json');
const OUT = 'data/us/shots';
test.skip(!HAVE, 'the US pieces are not built on this computer');
test.beforeAll(() => mkdirSync(OUT, { recursive: true }));

const EDITOR = '/demo/editor.html?basemap=/data/us/pieces.json&center=-121.4936,38.5766&zoom=12';
const idle = (page) => page.waitForFunction(() => window.__mapIdle === true, null, { timeout: 60_000 });
const status = (page) => page.getByRole('status', { name: 'Skin checks' });
const paint = (page, layer, prop) => page.evaluate(([l, p]) => window.__map.getPaintProperty(l, p), [layer, prop]);

async function saveFile(page) {
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save skin file' }).click()]);
  return { name: download.suggestedFilename(), text: readFileSync(await download.path(), 'utf8') };
}

test('a skin made in the editor saves as one file that passes the same checks as the default', async ({ page }) => {
  test.slow(); // runs beside the heavy import tests; the pages load slowly then
  await page.goto(EDITOR);
  await idle(page);
  await expect(status(page)).toHaveText('Passes every check. Ready to save.');
  await page.getByRole('textbox', { name: 'Skin name' }).fill('Harbor Blue');
  await page.getByLabel('water', { exact: true }).fill('#bbd9f2');
  await page.getByLabel('park', { exact: true }).fill('#d6ecd2');
  await page.getByLabel('road-highway', { exact: true }).fill('#f2c14e');
  await page.getByRole('slider', { name: 'Cooler to warmer' }).fill('0.2');
  await page.waitForFunction(() => window.__mapIdle === true && window.__map.getStyle().name === 'aitt-harbor-blue', null, { timeout: 30_000 });
  await expect(status(page)).toHaveText('Passes every check. Ready to save.');
  const shown = await paint(page, 'water', 'fill-color');
  const file = await saveFile(page);
  await page.screenshot({ path: `${OUT}/skin-editor.png` });
  const skin = JSON.parse(file.text);
  expect(file.name).toBe('harbor-blue.json');
  expect(skin).toMatchObject({ id: 'harbor-blue', name: 'Harbor Blue', dark: false });
  expect(skin.colors.water).not.toBe('#A9CDEE'); // not Day's water any more
  expect(String(shown).toUpperCase()).toBe(skin.colors.water); // what was on screen is what was saved
  expect(skinProblems(file.text)).toEqual([]); // the checker the default skins and hand-made skins go through
  writeFileSync(`${OUT}/skin-editor-saved.json`, file.text);

  // The saved file is a skin like any other: the map takes it.
  await page.route('**/harbor-blue.json', (r) => r.fulfill({ contentType: 'application/json', body: file.text }));
  await page.goto('/demo/?skin=/harbor-blue.json&basemap=/data/us/pieces.json&center=-121.4936,38.5766&zoom=12');
  await idle(page);
  expect(await page.evaluate(() => [window.__skin, window.__map.getStyle().name])).toEqual(['harbor-blue', 'aitt-harbor-blue']);
});

test('a colour that makes names unreadable cannot be saved, and the map keeps the last good skin', async ({ page }) => {
  await page.goto(EDITOR);
  await idle(page);
  const before = await paint(page, 'water', 'fill-color');
  await page.getByLabel('label-road', { exact: true }).fill('#f4f4f4');
  await expect(status(page)).toContainText('to fix before this skin can be saved');
  await expect(status(page)).toContainText('"label-road" on "label-halo" has contrast');
  await expect(page.getByRole('button', { name: 'Save skin file' })).toBeDisabled();
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => window.__map.getStyle().name)).toBe('aitt-day');
  expect(await paint(page, 'water', 'fill-color')).toBe(before);
  await page.getByRole('button', { name: 'Start again from Day' }).click();
  await expect(status(page)).toHaveText('Passes every check. Ready to save.');
  await expect(page.getByRole('button', { name: 'Save skin file' })).toBeEnabled();
});

test('a skin file made by hand opens in the editor; a file that is not a skin is refused', async ({ page }) => {
  await page.goto(EDITOR);
  await idle(page);
  const day = JSON.parse(readFileSync('src/skins/day.json', 'utf8'));
  const mine = { ...day, id: 'by-hand', name: 'By hand', colors: { ...day.colors, water: '#B9D8F3', 'road-highway': '#F2C14E' } };
  expect(skinProblems(mine)).toEqual([]);
  await page.locator('input[aria-label="Skin file"]').setInputFiles({ name: 'by-hand.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(mine)) });
  await page.waitForFunction(() => window.__mapIdle === true && window.__map.getStyle().name === 'aitt-by-hand', null, { timeout: 30_000 });
  await expect(page.getByRole('textbox', { name: 'Skin name' })).toHaveValue('By hand');
  expect(String(await paint(page, 'water', 'fill-color')).toUpperCase()).toBe('#B9D8F3');
  const again = await saveFile(page);
  expect(skinProblems(again.text)).toEqual([]);
  expect(JSON.parse(again.text).colors.water).toBe('#B9D8F3');

  await page.locator('input[aria-label="Skin file"]').setInputFiles({ name: 'notes.json', mimeType: 'application/json', buffer: Buffer.from('{"hello": 1}') });
  await expect(status(page)).toContainText('"notes.json" is not a skin file');
  expect(await page.evaluate(() => window.__map.getStyle().name)).toBe('aitt-by-hand'); // kept
});
