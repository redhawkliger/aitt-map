import { test, expect } from '@playwright/test';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

// Stage 5 of the US map: layer import. Needs the US pieces (npm run basemap:us) and the test layers in
// data/layers/ (see README, "Your own layers"); skips without them.
const T = 'data/layers/test';
const HAVE = existsSync('data/us/pieces.json') && existsSync(`${T}/roads.zip`) && existsSync('data/layers/zip-code-areas.json');
const OUT = 'data/us/shots';
test.skip(!HAVE, 'the US pieces or the test layers are not on this computer');
test.beforeAll(() => mkdirSync(OUT, { recursive: true }));

const url = (at, zoom, extra = '') => `/demo/?basemap=/data/us/pieces.json&center=${at.join(',')}&zoom=${zoom}${extra}`;
const idle = (page) => page.waitForFunction(() => window.__mapIdle === true, null, { timeout: 60_000 });
const go = (page, lon, lat, zoom) => page.evaluate(([lng, la, z]) => new Promise((done) => {
  const map = window.__map;
  const settle = () => { if (map.loaded() && map.areTilesLoaded() && !map.isMoving()) done(); else map.once('idle', settle); };
  map.once('idle', settle);
  map.jumpTo({ center: [lng, la], zoom: z });
  map.triggerRepaint();
}), [lon, lat, zoom]);
const drawn = (page, layer) => page.evaluate((l) => (window.__map.getLayer(l) ? window.__map.queryRenderedFeatures({ layers: [l] }).length : 0), layer);
const pick = (page, file) => page.locator('input[aria-label="Layer file"]').setInputFiles(file);
const results = {};
test.afterAll(() => {
  const file = `${OUT}/import.json`;
  const before = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  writeFileSync(file, JSON.stringify({ ...before, ...results }, null, 1));
});

// Every 100th road of Alameda County, in longitude/latitude straight from GDAL: the source the map must match.
const truth = HAVE ? JSON.parse(readFileSync(`${T}/truth-roads.geojson`, 'utf8')).features : [];
const samples = truth.filter((_, i) => i % 5 === 0).map((f) => ({ id: f.properties.LINEARID, at: f.geometry.coordinates[Math.floor(f.geometry.coordinates.length / 2)] }));

/** For each sample: go there at `zoom`, find that road as drawn, and measure how far the true point is from it. */
async function offsets(page, layer, zoom, list = samples) {
  const out = [];
  for (const s of list) {
    await go(page, s.at[0], s.at[1], zoom);
    out.push(await page.evaluate(({ s, layer }) => {
      const map = window.__map;
      const c = map.project(s.at);
      const feats = map.queryRenderedFeatures([[c.x - 40, c.y - 40], [c.x + 40, c.y + 40]], { layers: [layer] }).filter((f) => f.properties.LINEARID === s.id);
      if (!feats.length) return { id: s.id, m: null };
      const k = Math.cos(s.at[1] * Math.PI / 180) * 111319.49; const ky = 110574; // metres per degree here
      const toXY = (p) => [(p[0] - s.at[0]) * k, (p[1] - s.at[1]) * ky];
      let best = Infinity;
      const lines = feats.flatMap((f) => (f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.coordinates));
      for (const line of lines) for (let i = 0; i + 1 < line.length; i++) {
        const [ax, ay] = toXY(line[i]); const [bx, by] = toXY(line[i + 1]);
        const dx = bx - ax, dy = by - ay; const len = dx * dx + dy * dy;
        const t = len ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len)) : 0;
        best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
      }
      const mPerPx = 40075016.686 * Math.cos(s.at[1] * Math.PI / 180) / (512 * 2 ** map.getZoom());
      return { id: s.id, m: best, px: best / mPerPx };
    }, { s, layer }));
  }
  return out;
}
const worst = (rows, key) => Math.max(...rows.map((r) => r[key]));

test('a 10 MB shapefile dropped in shows in under 3 s, and nothing is uploaded', { tag: '@alone' }, async ({ page }) => {
  await page.goto(url([-121.9, 37.68], 10));
  await idle(page);
  const sent = [];
  page.on('request', (r) => sent.push({ method: r.method(), url: r.url(), body: r.postData()?.length ?? 0 }));
  const t0 = Date.now();
  await pick(page, `${T}/roads.zip`);
  await page.waitForFunction(() => window.__imported?.length === 1 && window.__map.getLayer('import-1-line')
    && window.__map.isSourceLoaded('import-1') && window.__map.queryRenderedFeatures({ layers: ['import-1-line'] }).length > 0, null, { timeout: 30_000, polling: 'raf' });
  const ms = Date.now() - t0;
  const info = await page.evaluate(() => window.__imported[0]);
  await page.screenshot({ path: `${OUT}/import-roads-browser.png` });
  results.browser10MB = { file: 'tl_2024_06001_roads (9.1 MB .shp + 3.4 MB .dbf)', shapes: info.count, readMs: Math.round(info.ms), shownMs: ms,
    requests: sent.length, uploads: sent.filter((r) => r.method !== 'GET' || r.body).length };
  expect(info).toMatchObject({ name: 'tl_2024_06001_roads', kind: 'lines', count: 26480 });
  expect(ms).toBeLessThan(3000);
  // Nothing but plain GETs for map tiles and fonts from this site: the file never leaves the browser.
  expect(sent.filter((r) => r.method !== 'GET' || r.body)).toEqual([]);
  expect(sent.filter((r) => !r.url.startsWith(new URL(page.url()).origin))).toEqual([]);
  await expect(page.getByRole('status', { name: 'Layer import' })).toHaveText('tl_2024_06001_roads: 26,480 lines added.');
  await expect(page.getByRole('switch', { name: 'tl_2024_06001_roads' })).toBeChecked();
});

test('a shapefile read in the browser matches the source within 1 m at zoom 18', async ({ page }) => {
  test.setTimeout(5 * 60_000);
  await page.goto(url([-121.9, 37.68], 10));
  await idle(page);
  await pick(page, `${T}/roads.zip`);
  await page.waitForFunction(() => window.__imported?.length === 1);
  const rows = await offsets(page, 'import-1-line', 18);
  results.browserAccuracy = { samples: rows.length, found: rows.filter((r) => r.m !== null).length, worstMetres: +worst(rows, 'm').toFixed(3) };
  expect(rows.filter((r) => r.m === null)).toEqual([]);
  expect(worst(rows, 'm')).toBeLessThan(1);
});

test('a State Plane shapefile (California zone 3, feet) lands in the right place', async ({ page }) => {
  test.setTimeout(5 * 60_000);
  await page.goto(url([-121.9, 37.68], 10));
  await idle(page);
  await pick(page, `${T}/roads-2227.zip`);
  await page.waitForFunction(() => window.__imported?.length === 1);
  const rows = await offsets(page, 'import-1-line', 18);
  results.statePlane = { file: 'the same roads in EPSG:2227, with its .prj', samples: rows.length, worstMetres: +worst(rows, 'm').toFixed(3) };
  expect(rows.filter((r) => r.m === null)).toEqual([]);
  expect(worst(rows, 'm')).toBeLessThan(1);
});

test('a shapefile with no projection file asks which projection, then lands in the right place', async ({ page }) => {
  test.setTimeout(3 * 60_000);
  await page.goto(url([-121.9, 37.68], 10));
  await idle(page);
  await pick(page, `${T}/roads-2227-noprj.zip`);
  await expect(page.getByRole('status', { name: 'Layer import' })).toContainText('has no projection file');
  expect(await page.evaluate(() => window.__imported?.length ?? 0)).toBe(0); // nothing drawn in the wrong place
  const select = page.getByRole('combobox', { name: 'Projection' });
  await expect(select).toBeVisible();
  await select.selectOption({ label: 'NAD83 / California zone 3 (ftUS) (EPSG:2227)' });
  await page.getByRole('button', { name: 'Use this projection' }).click();
  await page.waitForFunction(() => window.__imported?.length === 1);
  const rows = await offsets(page, 'import-1-line', 18, samples.slice(0, 12));
  results.noProjectionFile = { asked: true, chosen: 'EPSG:2227', samples: rows.length, worstMetres: +worst(rows, 'm').toFixed(3) };
  expect(rows.filter((r) => r.m === null)).toEqual([]);
  expect(worst(rows, 'm')).toBeLessThan(1);
});

test('a layer of over 500 MB converted on the workstation shows its first view in under 2 s', { tag: '@alone' }, async ({ page }) => {
  const info = JSON.parse(readFileSync('data/layers/zip-code-areas.json', 'utf8'));
  const views = [];
  for (const [name, at, zoom] of [['whole US', [-98.5, 39.8], 4], ['Sacramento', [-121.4936, 38.5766], 11], ['a street', [-122.0436, 37.5934], 16]]) {
    for (const visit of ['first', 'repeat']) {
      await page.goto('about:blank');
      await page.goto(url(at, zoom, '&layer=/data/layers/zip-code-areas.json'));
      await page.waitForFunction(() => window.__mapIdle === true && window.__map.getLayer('zip-code-areas-fill')
        && window.__map.queryRenderedFeatures({ layers: ['zip-code-areas-fill'] }).length > 0, null, { timeout: 30_000, polling: 'raf' });
      views.push({ view: name, zoom, visit, ms: Math.round(await page.evaluate(() => performance.now())) });
    }
    await page.screenshot({ path: `${OUT}/import-zip-areas-z${zoom}.png` });
  }
  results.converted500MB = { source: `${info.source.file}, 822 MB of shapes`, tilesMB: +(info.bytes / 1e6).toFixed(1), shapes: info.count, views };
  for (const v of views) expect(v.ms, `${v.view} (${v.visit})`).toBeLessThan(2000);
});

test('a converted layer matches the source within 1 m at zoom 18, and stays put between zooms', async ({ page }) => {
  test.setTimeout(8 * 60_000);
  await page.goto(url([-121.9, 37.68], 10, '&layer=/data/layers/alameda-roads.json'));
  await idle(page);
  expect((await page.evaluate(() => window.__layers))[0]).toMatchObject({ id: 'alameda-roads', kind: 'lines', count: 26480 });
  const close = await offsets(page, 'alameda-roads-line', 18);
  expect(close.filter((r) => r.m === null)).toEqual([]);
  expect(worst(close, 'm')).toBeLessThan(1);
  // Further out the tiles are simplified, but never by as much as a screen pixel: nothing jumps or bends on zooming.
  const few = samples.slice(0, 15); const byZoom = {};
  for (const zoom of [12, 14, 16]) {
    const rows = (await offsets(page, 'alameda-roads-line', zoom, few)).filter((r) => r.m !== null);
    byZoom[zoom] = { found: rows.length, worstPixels: +worst(rows, 'px').toFixed(3) };
    expect(rows.length, `zoom ${zoom}`).toBeGreaterThanOrEqual(few.length * 0.6); // streets shorter than a pixel are left out far out
    expect(worst(rows, 'px'), `zoom ${zoom}`).toBeLessThan(1);
  }
  results.convertedAccuracy = { samples: close.length, worstMetresAtZoom18: +worst(close, 'm').toFixed(3), byZoom };
});

test('an imported line is the same width on screen at zoom 6, 12 and 18', async ({ page }) => {
  await page.goto(url([-122, 37.6], 6));
  await idle(page);
  // A straight east-west line across the Bay Area, read through the same import code as a dropped file.
  await page.evaluate(async () => {
    const line = { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[-124, 37.6], [-120, 37.6]] } };
    await window.__import.addFiles([{ name: 'line.geojson', bytes: new TextEncoder().encode(JSON.stringify(line)) }]);
  });
  const widths = {};
  for (const zoom of [6, 12, 18]) {
    await go(page, -122, 37.6, zoom);
    widths[zoom] = await page.evaluate(() => new Promise((done) => {
      const map = window.__map; const canvas = map.getCanvas();
      map.once('render', () => {
        const g = document.createElement('canvas'); g.width = 1; g.height = 60;
        const ctx = g.getContext('2d');
        ctx.drawImage(canvas, Math.floor(canvas.width / 2), Math.floor(canvas.height / 2) - 30, 1, 60, 0, 0, 1, 60);
        const px = ctx.getImageData(0, 0, 1, 60).data; let n = 0;
        // The line is #C2185B; count the pixels of the centre column that are mostly that colour.
        for (let i = 0; i < 60; i++) { const [r, gr, b] = [px[i * 4], px[i * 4 + 1], px[i * 4 + 2]]; if (r > 150 && gr < 110 && b > 40 && b < 150 && r - gr > 70) n++; }
        done(n);
      });
      map.triggerRepaint();
    }));
  }
  results.lineWidth = { paint: await page.evaluate(() => window.__map.getPaintProperty('import-1-line', 'line-width')), pixelsByZoom: widths };
  expect(widths[6]).toBeGreaterThanOrEqual(2);
  expect(widths[12]).toBe(widths[6]);
  expect(widths[18]).toBe(widths[6]);
});

test("imported labels never cover the map's own names", async ({ page }) => {
  await page.goto(url([-122.0436, 37.5934], 13));
  await idle(page);
  await page.waitForTimeout(600);
  const own = () => page.evaluate(() => {
    const map = window.__map;
    const ids = map.getStyle().layers.filter((l) => l.type === 'symbol' && (l.source === 'basemap' || l.source === 'state-names') && l.layout?.['text-field']).map((l) => l.id);
    const feats = map.queryRenderedFeatures({ layers: ids });
    return { names: [...new Set(feats.map((f) => `${f.layer.id}|${f.properties.name ?? f.properties.ref}`))].sort(),
      points: feats.filter((f) => f.geometry.type === 'Point').map((f) => f.geometry.coordinates) };
  });
  const before = await own();
  expect(before.names.length).toBeGreaterThan(10);
  // Put a labelled point right on top of every name the map shows, and a grid of them in between.
  const count = await page.evaluate(async (points) => {
    const b = window.__map.getBounds(); const feats = [];
    points.forEach((c, i) => feats.push({ type: 'Feature', properties: { name: `IMPORTED LABEL ${i}` }, geometry: { type: 'Point', coordinates: c } }));
    for (let i = 0; i < 12; i++) for (let j = 0; j < 8; j++) feats.push({ type: 'Feature', properties: { name: `GRID ${i}-${j}` },
      geometry: { type: 'Point', coordinates: [b.getWest() + (i + 0.5) * (b.getEast() - b.getWest()) / 12, b.getSouth() + (j + 0.5) * (b.getNorth() - b.getSouth()) / 8] } });
    window.__import = window.__import; // same import code as a dropped file, but keep the view where it is
    const { importedLayer, addDataLayer, describeLayer } = await import('/src/index.js');
    const data = { type: 'FeatureCollection', features: feats };
    addDataLayer(window.__map, importedLayer({ id: 'crowd', name: 'Crowd', data, kind: describeLayer(data).kind, label: 'name' }));
    return feats.length;
  }, before.points);
  await page.evaluate(() => new Promise((r) => { window.__map.once('idle', r); window.__map.triggerRepaint(); }));
  await page.waitForTimeout(800);
  const after = await own();
  const state = await page.evaluate(() => {
    const map = window.__map; const layers = map.getStyle().layers;
    return { label: layers.findIndex((l) => l.id === 'crowd-label'), firstOwn: layers.findIndex((l) => l.type === 'symbol' && l.source === 'basemap'),
      shown: map.queryRenderedFeatures({ layers: ['crowd-label'] }).length, points: map.queryRenderedFeatures({ layers: ['crowd-point'] }).length };
  });
  await page.screenshot({ path: `${OUT}/import-labels.png` });
  results.labels = { ownNamesBefore: before.names.length, ownNamesAfter: after.names.length, lost: before.names.filter((n) => !after.names.includes(n)),
    importedPoints: count, importedLabelsShown: state.shown };
  expect(before.names.filter((n) => !after.names.includes(n))).toEqual([]); // every one of the map's names is still there
  expect(state.label).toBeGreaterThan(0);
  expect(state.label).toBeLessThan(state.firstOwn); // under the map's names, so those win the space
  expect(state.shown).toBeGreaterThan(0); // imported labels do show where there is room
  expect(state.shown).toBeLessThan(count); // and give way where there is none
});

test('US counties (a 132 MB shapefile, converted) draw at zoom 6, 12 and 18', async ({ page }) => {
  await page.goto(url([-121.4936, 38.5766], 6, '&layer=/data/layers/us-counties.json'));
  await idle(page);
  const seen = {};
  for (const zoom of [6, 12, 18]) {
    await go(page, -121.4936, 38.5766, zoom);
    await page.waitForTimeout(400);
    seen[zoom] = await page.evaluate(() => {
      const map = window.__map; const c = map.project(map.getCenter());
      return [...new Set(map.queryRenderedFeatures([c.x, c.y], { layers: ['us-counties-fill'] }).map((f) => f.properties.NAME))];
    });
    await page.screenshot({ path: `${OUT}/import-counties-z${zoom}.png` });
    expect(seen[zoom], `zoom ${zoom}`).toEqual(['Sacramento']);
  }
  results.counties = { countyAtTheCapitol: seen };
});

test('a file can be dragged onto the map, switched off, and removed', async ({ page }) => {
  await page.goto(url([-122.0436, 37.5934], 12));
  await idle(page);
  await page.evaluate(async () => {
    const bytes = await (await fetch('/tests/fixtures/import/points.zip')).arrayBuffer();
    const dt = new DataTransfer();
    dt.items.add(new File([bytes], 'points.zip', { type: 'application/zip' }));
    const box = window.__map.getContainer();
    box.dispatchEvent(new DragEvent('dragenter', { dataTransfer: dt, bubbles: true }));
    box.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true }));
  });
  await expect(page.getByRole('status', { name: 'Layer import' })).toHaveText('points: 3 points added.');
  await expect.poll(() => drawn(page, 'import-1-point')).toBe(3);
  const sw = page.getByRole('switch', { name: 'points' });
  await sw.click();
  expect(await page.evaluate(() => window.__map.getLayoutProperty('import-1-point', 'visibility'))).toBe('none');
  await page.getByRole('button', { name: 'Remove points' }).click();
  await expect(sw).toHaveCount(0);
  expect(await page.evaluate(() => [!!window.__map.getLayer('import-1-point'), !!window.__map.getSource('import-1')])).toEqual([false, false]);
});

test('a file that is not a layer says so and leaves the map alone', async ({ page }) => {
  await page.goto(url([-122.0436, 37.5934], 12));
  await idle(page);
  await page.locator('input[aria-label="Layer file"]').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') });
  await expect(page.getByRole('status', { name: 'Layer import' })).toHaveText('No shapefile (.zip or .shp) or GeoJSON file was found');
  expect(await page.evaluate(() => window.__imported?.length ?? 0)).toBe(0);
});
