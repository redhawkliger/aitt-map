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
const buildings = (page, v) => page.evaluate((v) => { for (const l of ['buildings-3d', 'buildings-3d-roof', 'buildings-3d-see']) window.__map.setLayoutProperty(l, 'visibility', v); }, v);
// the same count, taking in the data colour seen through a faint building
const dataPixels = (page) => page.evaluate(() => new Promise((res) => { const m = window.__map;
  m.once('render', () => { const gl = m.getCanvas().getContext('webgl2'); const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight; const px = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px); let n = 0; for (let i = 0; i < px.length; i += 4) if (px[i + 2] - px[i] > 35 && px[i + 2] - px[i + 1] > 15 && px[i + 2] > 120) n += 1; res(n); });
  m.triggerRepaint(); }));
const seeStats = (page) => page.evaluate(() => ({ ...window.__3d.seeThrough(window.__map).stats }));
// MapLibre's own answer: at the middle of each dot, each road name or shield, and along each line, is a solid building drawn there?
const solidOver = (page, lineLayers = [], dotLayers = []) => page.evaluate(([lineLayers, dotLayers]) => { const m = window.__map; const W = m.getCanvas().clientWidth, H = m.getCanvas().clientHeight;
  const tally = (pts) => { const v = pts.filter((p) => p.x > 0 && p.y > 0 && p.x < W && p.y < H); return { n: v.length, covered: v.filter((p) => m.queryRenderedFeatures([p.x, p.y], { layers: ['buildings-3d'] }).length > 0).length }; };
  const dots = dotLayers.length ? m.queryRenderedFeatures({ layers: dotLayers }).map((f) => m.project(f.geometry.coordinates)) : [];
  const line = []; if (lineLayers.length) for (const f of m.queryRenderedFeatures({ layers: lineLayers })) for (const l of f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.coordinates)
    for (let i = 1; i < l.length; i += 1) for (let k = 0; k <= 40; k += 1) line.push(m.project([l[i - 1][0] + ((l[i][0] - l[i - 1][0]) * k) / 40, l[i - 1][1] + ((l[i][1] - l[i - 1][1]) * k) / 40]));
  const g = m.style.placement.collisionIndex.grid; const pad = (g.width - W) / 2; const q = m.style.placement.retainedQueryData; const labels = [];
  const road = (key) => { const r = q[key.bucketInstanceId]; return !!r && r.featureIndex.bucketLayerIDs[r.bucketIndex].some((id) => /^roads_(labels|shields)/.test(id)); };
  for (let i = 0; i < g.boxKeys.length; i += 1) if (road(g.boxKeys[i])) labels.push({ x: (g.bboxes[i * 4] + g.bboxes[i * 4 + 2]) / 2 - pad, y: (g.bboxes[i * 4 + 1] + g.bboxes[i * 4 + 3]) / 2 - pad });
  for (let i = 0; i < g.circleKeys.length; i += 1) if (road(g.circleKeys[i])) labels.push({ x: g.circles[i * 3] - pad, y: g.circles[i * 3 + 1] - pad });
  return { dots: tally(dots), line: tally(line), labels: tally(labels) }; }, [lineLayers, dotLayers]);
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

test('at 60 degrees and turned, crash dots stay on the ground and in view (no solid building in front of one), and the compass resets north-up and flat', async ({ page }) => {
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
  const over = await solidOver(page, [], ['crashes-points']);
  expect(over.dots.n).toBeGreaterThan(40);
  expect(over.dots.covered, 'no solid building is drawn over a dot').toBe(0);
  const st = await seeStats(page);
  expect(st.seeThrough, 'buildings in front of dots are see-through').toBeGreaterThan(50);
  expect(st.seeThrough, 'the other buildings stay solid').toBeLessThan(st.buildings * 0.6);
  await page.locator('.maplibregl-ctrl-compass').click();
  await page.waitForFunction(() => Math.abs(window.__map.getBearing()) < 0.01 && window.__map.getPitch() < 0.01, null, { timeout: 10_000 });
});

const LINE = `(() => { const c = window.__map.getCenter(); window.__data.line({ id: 'route', name: 'Route', width: 5, data: { type: 'Feature', properties: {}, geometry: { type: 'LineString',
  coordinates: [[c.lng - 0.006, c.lat - 0.004], [c.lng - 0.002, c.lat - 0.001], [c.lng + 0.002, c.lat + 0.0005], [c.lng + 0.006, c.lat + 0.004]] } } }); })()`;
const DOTS = `(() => { const c = window.__map.getCenter(); let seed = 3; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  window.__data.add({ id: 'crashes', name: 'Crashes', shieldsAvoid: false, radius: 8, data: { type: 'FeatureCollection', features: Array.from({ length: 70 }, () => ({ type: 'Feature', properties: {},
    geometry: { type: 'Point', coordinates: [c.lng + (rnd() - 0.5) * 0.012, c.lat + (rnd() - 0.5) * 0.009] } })) } }); })()`;
// Share of the data-coloured pixels in view: with the buildings as the rule draws them, and with the see-through
// ones drawn solid (what the view would be without the rule), against no buildings at all. `base`: the same counts
// before the data was added (water and a few signs are blue too), taken off.
const seeSolid = (page, on) => page.evaluate((on) => { const m = window.__map; window.__seeOpacity ??= m.getPaintProperty('buildings-3d-see', 'fill-extrusion-opacity');
  m.setPaintProperty('buildings-3d-see', 'fill-extrusion-opacity', on ? 0.92 : window.__seeOpacity); }, on);
const counts = async (page) => {
  await buildings(page, 'none'); await settle(page);
  const none = await dataPixels(page);
  await buildings(page, 'visible'); await seeSolid(page, true); await settle(page);
  const solid = await dataPixels(page);
  await seeSolid(page, false); await settle(page);
  return { none, solid, rule: await dataPixels(page) };
};
const shares = async (page, base) => { const c = await counts(page); const px = c.none - base.none; return { px, rule: (c.rule - base.rule) / px, solid: (c.solid - base.solid) / px }; };

test('route lines stay on the ground in 3D: at 60 degrees and turned, every building in front of a line, dot or road name is see-through', async ({ page }) => {
  test.slow();
  for (const [name, hash] of [['downtown', `${SF}/135/60`], ['hillside', '#16.2/37.8010/-122.4180/40/60']]) {
    await page.goto('about:blank');
    await page.goto(`${Q}&3d=1${hash}`);
    await ready(page); await settle(page);
    expect(await page.evaluate(() => !!window.__map.getTerrain()), 'the hills are on').toBe(true);
    const base = await counts(page);
    const before = await seeStats(page);
    await page.evaluate(LINE); await settle(page); await settle(page);
    const order = await page.evaluate(() => window.__map.getLayersOrder());
    expect(order.filter((id) => id.startsWith('route')), `${name}: one plain line layer, nothing lifted`).toEqual(['route-lines']);
    expect(await page.evaluate(() => window.__map.getStyle().layers.filter((l) => l.type === 'custom').length)).toBe(0);
    expect(order.indexOf('buildings-3d-see'), 'the faint buildings are drawn after the line').toBeGreaterThan(order.indexOf('route-lines'));
    const line = await shares(page, base);
    expect(line.px, `${name}: the line is drawn`).toBeGreaterThan(1500);
    expect(line.solid, `${name}: without the rule most of the line is hidden`).toBeLessThan(0.5);
    expect(line.rule, `${name}: with the rule the line is in view`).toBeGreaterThan(0.9);
    test.info().annotations.push({ type: `route line in view, ${name}`, description: `${Math.round(1000 * line.rule) / 10}% (without the rule ${Math.round(1000 * line.solid) / 10}%)` });
    const after = await seeStats(page);
    expect(after.seeThrough, 'the line makes more buildings see-through').toBeGreaterThan(before.seeThrough);
    await page.evaluate(DOTS); await settle(page); await settle(page);
    const over = await solidOver(page, ['route-lines'], ['crashes-points']);
    expect(over.line.n).toBeGreaterThan(200); expect(over.dots.n).toBeGreaterThan(30); expect(over.labels.n).toBeGreaterThan(20);
    expect([over.line.covered, over.dots.covered, over.labels.covered], `${name}: no solid building over a line, a dot or a road name`).toEqual([0, 0, 0]);
    const both = await shares(page, base);
    expect(both.rule, `${name}: line and dots together`).toBeGreaterThan(0.93);
    const st = await seeStats(page);
    expect(st.seeThrough).toBeLessThan(st.buildings * 0.6); // the rest stay solid
    // the panel: with the line and dots switched off, their buildings turn solid again
    await page.evaluate(() => { window.__data.show('route', false); window.__data.show('crashes', false); }); await settle(page); await settle(page);
    expect((await seeStats(page)).seeThrough, 'data off: fewer see-through buildings').toBeLessThan(st.seeThrough);
    await page.evaluate(() => window.__data.show('route', true)); await settle(page); await settle(page);
    expect((await solidOver(page, ['route-lines'])).line.covered).toBe(0);
  }
});

test('see-through buildings belong to 3D: flat ground works the same way, and the button off leaves nothing behind', async ({ page }) => {
  test.slow();
  await page.goto(`${Q}&3d=1&ground=0${SF}/135/60`);
  await ready(page); await settle(page);
  const base = await counts(page);
  await page.evaluate(LINE); await settle(page); await settle(page);
  expect((await shares(page, base)).rule).toBeGreaterThan(0.9);
  expect((await solidOver(page, ['route-lines'])).line.covered).toBe(0);
  // 3D ground on, then the button off
  await page.goto('about:blank');
  await page.goto(`${Q}&3d=1${SF}/135/60`);
  await ready(page);
  await page.evaluate(LINE); await settle(page);
  await press3D(page);
  const flat = await page.evaluate(() => { const m = window.__map; return { see: m.getLayersOrder().filter((id) => /buildings-3d|raised/.test(id)), blur: m.getPaintProperty('route-lines', 'line-blur') ?? 0, pitch: m.getPitch(), src: !!m.getSource('buildings-3d') }; });
  expect(flat).toEqual({ see: [], blur: 0, pitch: 0, src: false });
  expect(await bluePixels(page), 'the line is drawn on the flat map').toBeGreaterThan(1500);
  // and on again: the rule starts again
  await press3D(page); await settle(page);
  expect((await seeStats(page)).seeThrough).toBeGreaterThan(50);
  expect((await solidOver(page, ['route-lines'])).line.covered).toBe(0);
});

test('buildings stand on the hillside: the ground under them is high, and they are raised from it', async ({ page }) => {
  await page.goto(`${Q}&3d=1#16.2/37.8010/-122.4180/40/60`);
  await ready(page); await settle(page);
  const r = await page.evaluate(() => { const m = window.__map; return { hill: m.queryTerrainElevation([-122.4180, 37.8010]), shore: m.queryTerrainElevation([-122.4180, 37.8075]), raised: m.queryRenderedFeatures({ layers: ['buildings-3d'] }).length }; });
  expect(r.raised).toBeGreaterThan(100);
  expect(r.hill - (r.shore ?? 0), 'Russian Hill stands above the shore').toBeGreaterThan(40);
});
