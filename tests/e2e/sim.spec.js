import { test, expect } from '@playwright/test';

// The traffic playback page (demo/sim.html): made-up vehicles over the map.
test('traffic playback: vehicles drive, pause, and survive a style change; its card is readable and uncovered', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/demo/sim.html');
  await page.waitForFunction(() => window.__sim?.cars() > 0 && window.__themes, null, { timeout: 60_000 });
  const drawn = () => page.evaluate(() => (window.__map.getLayer('sim-dots') ? window.__map.queryRenderedFeatures({ layers: ['sim-dots'] }).length : 0));
  await expect.poll(drawn).toBeGreaterThan(20);
  const over = await page.evaluate(() => {
    const p = document.querySelector('.aitt-sim').getBoundingClientRect();
    return ['.aitt-themes', '.aitt-measure-bar', '.maplibregl-ctrl-bottom-right'].filter((s) => { const q = document.querySelector(s).getBoundingClientRect(); return Math.min(p.right, q.right) > Math.max(p.left, q.left) && Math.min(p.bottom, q.bottom) > Math.max(p.top, q.top); });
  });
  expect(over).toEqual([]);
  const contrast = await page.evaluate(() => {
    const s = getComputedStyle(document.querySelector('[data-play]'));
    const lum = (c) => { const [r, g, b] = c.match(/[\d.]+/g).map((v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    const [a, b] = [lum(s.color), lum(s.backgroundColor)].sort((x, y) => y - x);
    return (a + 0.05) / (b + 0.05);
  });
  expect(contrast).toBeGreaterThan(4.5);
  // Moved while they drive: vehicles appear in the new place too.
  await page.evaluate(() => window.__map.jumpTo({ center: [-118.25, 34.05], zoom: 14 }));
  await expect.poll(drawn, { timeout: 20_000 }).toBeGreaterThan(20);
  await page.locator('[data-play]').click();
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  // Paused, then moved: the vehicles of the new place are drawn, standing still.
  await page.evaluate(() => window.__map.jumpTo({ center: [-121.49, 38.58], zoom: 14 }));
  await expect.poll(drawn, { timeout: 20_000 }).toBeGreaterThan(20);
  await page.getByRole('button', { name: /^Theme:/ }).click();
  await page.locator('[data-theme="grayscale"]').click();
  await expect.poll(() => page.evaluate(() => window.__map.getStyle().name)).toBe('aitt-grayscale');
  await expect.poll(drawn, { timeout: 20_000 }).toBeGreaterThan(20);
  await expect(page.getByRole('main')).toBeVisible();
  expect(errors).toEqual([]);
});
