import { test, expect } from '@playwright/test';

// The 3D button (docs/3d-prd.md): 3D is a view of the Day map, not a theme. Buildings: the Bay Area file from scripts/3d/build-tiles.py.
const Q = '/demo/?basemap=/data/us/pieces.json&photon=off&buildings=/data/buildings-3d-bayarea.pmtiles';
const SF = '#15.8/37.7900/-122.4010';
const ready = (page) => page.waitForFunction(() => window.__mapIdle === true, null, { timeout: 120_000 });
const settle = (page) => page.evaluate(() => new Promise((res) => { const m = window.__map; m.once('idle', () => setTimeout(res, 800)); m.triggerRepaint(); }));
// pixels in the data colour (Day's blue) in the next drawn frame
const bluePixels = (page) => page.evaluate(() => new Promise((res) => { const m = window.__map;
  m.once('render', () => { const gl = m.getCanvas().getContext('webgl2'); const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight; const px = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px); let n = 0; for (let i = 0; i < px.length; i += 4) if (px[i] < 80 && px[i + 1] > 60 && px[i + 1] < 130 && px[i + 2] > 140) n += 1; res(n); });
  m.triggerRepaint(); }));
const buildings = (page, v) => page.evaluate((v) => { for (const l of ['buildings-3d', 'buildings-3d-roof']) window.__map.setLayoutProperty(l, 'visibility', v); }, v);
const press3D = async (page) => { await page.locator('.aitt-3d-toggle').click(); await ready(page); await settle(page); };

test('nothing of 3D loads before the button is pressed; pressing it raises the buildings and tilts to 55; pressing again puts the flat map back', async ({ page }) => {
  test.slow();
  const seen = [];
  page.on('request', (r) => seen.push(new URL(r.url()).pathname)); // the path only: the page's own address names the buildings file
  const CODE = /three-d\/index\.js|assets\/(three-d|index)-/;
  for (const id of ['day', 'grayscale', 'planning', 'newspaper', 'topo']) {
    await page.goto('about:blank');
    await page.goto(`${Q}&theme=${id}${SF}`);
    await ready(page);
    expect(seen.filter((u) => /buildings-3d/.test(u) || CODE.test(u)), `${id}: no 3D code or buildings`).toEqual([]);
    if (id !== 'topo') expect(seen.filter((u) => u.includes('/data/us/terrain/')), `${id}: no terrain data`).toEqual([]);
    expect(await page.evaluate(() => window.__map.getStyle().layers.some((l) => l.type === 'fill-extrusion'))).toBe(false);
    if (id !== 'day') await expect(page.locator('.aitt-3d-toggle'), `${id}: no 3D button yet`).toBeHidden();
    seen.length = 0;
  }
  await page.goto('about:blank');
  await page.goto(Q + SF);
  await ready(page);
  const dayIds = await page.evaluate(() => window.__map.getStyle().layers.map((l) => l.id));
  seen.length = 0;
  await expect(page.locator('.aitt-3d-toggle')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('[data-theme="3d"]')).toHaveCount(0);
  await press3D(page);
  await expect(page.locator('.aitt-3d-toggle')).toHaveAttribute('aria-pressed', 'true');
  expect(seen.some((u) => CODE.test(u)), '3D code is fetched on the pick').toBe(true);
  expect(seen.some((u) => /buildings-3d/.test(u)), 'buildings are fetched on the pick').toBe(true);
  const in3D = await page.evaluate(() => { const m = window.__map; return { pitch: m.getPitch(), max: m.getMaxPitch(), terrain: !!m.getTerrain(), raised: m.queryRenderedFeatures({ layers: ['buildings-3d'] }).length, name: m.getStyle().name }; });
  expect(Math.round(in3D.pitch)).toBe(55);
  expect(in3D).toMatchObject({ max: 60, terrain: true, name: 'aitt-3d' });
  expect(in3D.raised).toBeGreaterThan(100);
  await press3D(page);
  await expect(page.locator('.aitt-3d-toggle')).toHaveAttribute('aria-pressed', 'false');
  const back = await page.evaluate(() => { const m = window.__map; return { pitch: m.getPitch(), bearing: m.getBearing(), terrain: !!m.getTerrain(), ids: m.getStyle().layers.map((l) => l.id), sky: !!m.getStyle().sky, src: !!m.getSource('buildings-3d') }; });
  expect(back).toMatchObject({ pitch: 0, bearing: 0, terrain: false, sky: false, src: false });
  expect(back.ids).toEqual(dayIds);
});

test('at 60 degrees and turned, crash dots stay visible above the buildings, and the compass resets north-up and flat', async ({ page }) => {
  test.slow();
  await page.goto(`${Q}&3d=1${SF}/135/60`);
  await ready(page);
  await page.evaluate(() => { const m = window.__map; const c = m.getCenter(); let seed = 3; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    window.__data.add({ id: 'crashes', name: 'Crashes', shieldsAvoid: false, radius: 8, data: { type: 'FeatureCollection', features: Array.from({ length: 70 }, () => ({ type: 'Feature', properties: {},
      geometry: { type: 'Point', coordinates: [c.lng + (rnd() - 0.5) * 0.012, c.lat + (rnd() - 0.5) * 0.009] } })) } }); });
  await settle(page);
  expect(await page.evaluate(() => ({ p: Math.round(window.__map.getPitch()), b: Math.round(window.__map.getBearing()) }))).toEqual({ p: 60, b: 135 });
  const withB = await bluePixels(page);
  await buildings(page, 'none'); await settle(page);
  const without = await bluePixels(page);
  await buildings(page, 'visible');
  expect(without).toBeGreaterThan(2000);
  expect(withB / without, 'no dot is hidden behind a building').toBeGreaterThan(0.97);
  await page.locator('.maplibregl-ctrl-compass').click();
  await page.waitForFunction(() => Math.abs(window.__map.getBearing()) < 0.01 && window.__map.getPitch() < 0.01, null, { timeout: 10_000 });
});

test('a route line shows above the buildings on flat ground (with 3D ground on, MapLibre hides it: see the report)', async ({ page }) => {
  test.slow();
  const share = async (ground) => {
    await page.goto('about:blank');
    await page.goto(`${Q}&3d=1&ground=${ground}${SF}/135/60`);
    await ready(page);
    await page.evaluate(() => { const c = window.__map.getCenter(); window.__data.line({ id: 'route', name: 'Route', width: 5, data: { type: 'Feature', properties: {}, geometry: { type: 'LineString',
      coordinates: [[c.lng - 0.006, c.lat - 0.004], [c.lng - 0.002, c.lat - 0.001], [c.lng + 0.002, c.lat + 0.0005], [c.lng + 0.006, c.lat + 0.004]] } } }); });
    await settle(page);
    const withB = await bluePixels(page);
    await buildings(page, 'none'); await settle(page);
    return withB / await bluePixels(page);
  };
  expect(await share('0')).toBeGreaterThan(0.95);
  test.info().annotations.push({ type: 'route line visible with 3D ground', description: `${Math.round(100 * await share('1'))}%` });
});

test('buildings stand on the hillside: the ground under them is high, and they are raised from it', async ({ page }) => {
  await page.goto(`${Q}&3d=1#16.2/37.8010/-122.4180/40/60`);
  await ready(page); await settle(page);
  const r = await page.evaluate(() => { const m = window.__map; return { hill: m.queryTerrainElevation([-122.4180, 37.8010]), shore: m.queryTerrainElevation([-122.4180, 37.8075]), raised: m.queryRenderedFeatures({ layers: ['buildings-3d'] }).length }; });
  expect(r.raised).toBeGreaterThan(100);
  expect(r.hill - (r.shore ?? 0), 'Russian Hill stands above the shore').toBeGreaterThan(40);
});
