import { test, expect } from '@playwright/test';

// The map behind a crash profile page (demo/profile.html): a flat map first, 3D only for the severity columns, and
// there the view is locked. Made-up crashes on Crenshaw Blvd, Hawthorne.
const ready = (page) => page.waitForFunction(() => window.__map?.loaded() && window.__view?.mode && !window.__map.isMoving(), null, { timeout: 60_000 });
const camera = (page) => page.evaluate(() => { const m = window.__map; const c = m.getCenter();
  return { lon: c.lng, lat: c.lat, zoom: m.getZoom(), pitch: m.getPitch(), bearing: m.getBearing() }; });
const settle = (page) => page.waitForFunction(() => !window.__map.isMoving() && !window.__map.isZooming());
// Every crash dot and column that is drawn, as screen points.
const drawn = (page) => page.evaluate(() => { const m = window.__map;
  return m.getStyle().sources.crashes.data.features.map((f) => { const p = m.project(f.geometry.coordinates); return [p.x, p.y]; }); });

test('the map is smooth (antialiased), so column edges are not jagged', async ({ page }) => {
  await page.goto('/demo/profile.html?view=tilt');
  await ready(page);
  expect(await page.evaluate(() => window.__map.getCanvas().getContext('webgl2').getContextAttributes().antialias)).toBe(true);
  // 64-sided, solid columns
  const col = await page.evaluate(() => { const m = window.__map; const f = m.querySourceFeatures('columns').find((x) => x.properties.part === 'slab');
    return { sides: m.getStyle().sources.columns.data.features.find((x) => x.properties.part === 'slab').geometry.coordinates[0].length - 1,
      opacity: m.getPaintProperty('columns', 'fill-extrusion-opacity'), found: !!f }; });
  expect(col).toEqual({ sides: 64, opacity: 1, found: true });
});

test('flat first: every crash in view, north up, no tilt; a drag pans, a right-drag cannot turn or tilt it', async ({ page }) => {
  await page.goto('/demo/profile.html');
  await ready(page);
  const start = await camera(page);
  expect(start.pitch).toBe(0); expect(start.bearing).toBe(0);
  expect(await page.evaluate(() => window.__view.mode)).toBe('flat');
  const { width, height } = page.viewportSize();
  for (const [x, y] of await drawn(page)) { expect(x).toBeGreaterThan(40); expect(x).toBeLessThan(width - 40); expect(y).toBeGreaterThan(40); expect(y).toBeLessThan(height - 40); }
  await page.mouse.move(300, 300); await page.mouse.down({ button: 'right' }); await page.mouse.move(520, 180, { steps: 8 }); await page.mouse.up({ button: 'right' });
  await settle(page);
  let now = await camera(page);
  expect(now.pitch).toBe(0); expect(now.bearing).toBe(0);
  await page.mouse.move(300, 300); await page.mouse.down(); await page.mouse.move(420, 360, { steps: 8 }); await page.mouse.up();
  await settle(page);
  now = await camera(page);
  expect(Math.abs(now.lon - start.lon)).toBeGreaterThan(0.001); // it panned
});

test('severity columns: tilted and locked. Dragging does nothing; the wheel zooms about the middle, within limits', async ({ page }) => {
  await page.goto('/demo/profile.html?view=tilt');
  await ready(page);
  const start = await camera(page);
  expect(start.pitch).toBeCloseTo(55, 3); expect(start.bearing).toBeCloseTo(-45, 3);
  const { width, height } = page.viewportSize();
  for (const [x, y] of await drawn(page)) { expect(x).toBeGreaterThan(20); expect(x).toBeLessThan(width - 20); expect(y).toBeGreaterThan(20); expect(y).toBeLessThan(height - 20); }
  const same = (a, b) => { expect(a.lon).toBeCloseTo(b.lon, 6); expect(a.lat).toBeCloseTo(b.lat, 6); expect(a.pitch).toBeCloseTo(b.pitch, 3); expect(a.bearing).toBeCloseTo(b.bearing, 3); };
  for (const button of ['left', 'right']) {
    await page.mouse.move(300, 300); await page.mouse.down({ button }); await page.mouse.move(520, 180, { steps: 8 }); await page.mouse.up({ button });
  }
  await page.mouse.dblclick(900, 250);
  await page.locator('#map canvas').focus();
  for (const key of ['ArrowLeft', 'ArrowUp', 'Shift+ArrowRight']) await page.keyboard.press(key);
  await page.waitForTimeout(400); await settle(page);
  const after = await camera(page);
  same(after, start); expect(after.zoom).toBeCloseTo(start.zoom, 6);

  // The wheel, far from the middle: the zoom changes, the place looked at does not.
  await page.mouse.move(1100, 150); await page.mouse.wheel(0, -300);
  await page.waitForTimeout(500); await settle(page);
  const zoomed = await camera(page);
  expect(zoomed.zoom).toBeGreaterThan(start.zoom + 0.3); same(zoomed, start);
  // Zooming far out stops a little past the framed view: the data never becomes a speck.
  for (let i = 0; i < 12; i++) { await page.mouse.wheel(0, 600); await page.waitForTimeout(60); }
  await page.waitForTimeout(500); await settle(page);
  const out = await camera(page);
  expect(out.zoom).toBeGreaterThan(start.zoom - 1.3); expect(out.zoom).toBeLessThan(start.zoom); same(out, start);
  // + and - on the keyboard zoom too
  await page.keyboard.press('+'); await page.waitForTimeout(450); await settle(page);
  expect((await camera(page)).zoom).toBeGreaterThan(out.zoom + 0.5);
});

test('the view follows what is picked, and going back to flat frees the map again', async ({ page }) => {
  await page.goto('/demo/profile.html?view=tilt');
  await ready(page);
  const whole = await camera(page);
  await page.getByRole('button', { name: 'Rosecrans Ave' }).click();
  await page.waitForTimeout(900); await settle(page);
  const picked = await camera(page);
  expect(picked.zoom).toBeGreaterThan(whole.zoom + 1);
  expect(picked.lat).toBeGreaterThan(33.899); expect(picked.lat).toBeLessThan(33.905);
  expect(picked.pitch).toBeCloseTo(55, 3);
  const { width, height } = page.viewportSize();
  for (const [x, y] of await drawn(page)) { expect(x).toBeGreaterThan(0); expect(x).toBeLessThan(width); expect(y).toBeGreaterThan(0); expect(y).toBeLessThan(height); }
  // columns only in the tilted view
  await page.getByRole('button', { name: 'Flat' }).click();
  await page.waitForTimeout(900); await settle(page);
  const flat = await camera(page);
  expect(flat.pitch).toBe(0); expect(flat.bearing).toBeCloseTo(0, 6);
  expect(await page.evaluate(() => window.__map.getLayoutProperty('columns', 'visibility'))).toBe('none');
  await page.mouse.move(300, 300); await page.mouse.down(); await page.mouse.move(420, 360, { steps: 8 }); await page.mouse.up();
  await settle(page);
  expect(Math.abs((await camera(page)).lon - flat.lon)).toBeGreaterThan(0.0001);
});

test('a map box that changes size is framed again', async ({ page }) => {
  await page.goto('/demo/profile.html?view=tilt');
  await ready(page);
  await page.setViewportSize({ width: 700, height: 900 });
  await page.waitForTimeout(600); await settle(page);
  for (const [x, y] of await drawn(page)) { expect(x).toBeGreaterThan(20); expect(x).toBeLessThan(680); expect(y).toBeGreaterThan(20); expect(y).toBeLessThan(880); }
});
