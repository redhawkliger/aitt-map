import { test, expect } from '@playwright/test';

// Map themes (docs/themes-prd.md, test 7): the picker lists the five themes and Streets with their tags, and each one draws.
const PAGE = '/demo/?basemap=/data/us/pieces.json&photon=off#12.5/37.7936/-122.4012';
const ready = (page) => page.waitForFunction(() => window.__mapIdle === true, null, { timeout: 90_000 });
const ACCENT = { grayscale: '#d32f2f', planning: '#c62828', newspaper: '#c62828', topo: '#4a0f78' };
const TAGS = { Day: 'Everyday professional work', Grayscale: 'Crash and data analysis', Planning: 'Plans, reports, presentations',
  Newspaper: 'Print, posters, storytelling', Topo: 'Terrain, trails, the outdoors', Streets: 'Street-level work: corridors and intersections' };

test('the picker lists five themes and Streets (no Pop) with a "best for" tag, and Day is the default', async ({ page }) => {
  await page.goto(PAGE);
  await ready(page);
  expect(await page.evaluate(() => window.__map.getStyle().name)).toBe('aitt-day');
  await page.getByRole('button', { name: /Theme: Day/ }).click();
  const items = page.getByRole('radiogroup', { name: 'Map theme' }).getByRole('radio');
  await expect(items).toHaveCount(6);
  await expect(page.locator('[data-theme="pop"]')).toHaveCount(0);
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
  for (const [id, sign] of [['grayscale', 'landuse_built'], ['planning', 'landuse_built'], ['newspaper', 'water_pattern'], ['topo', 'contours_index'], ['streets', 'roads_major'], ['day', 'water']]) {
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
  expect(await page.evaluate(() => window.__map.hasImage('aitt-pat/hatch/B9B09E'))).toBe(true);
  await page.goto(PAGE.replace('#', '&theme=nope#'));
  await ready(page);
  expect(await page.evaluate(() => window.__map.getStyle().name)).toBe('aitt-day');
});

// Every style at the three places of the speed test: it draws, on its own style, with no errors.
test('all six styles draw at city, region and US zoom without errors', async ({ page }) => {
  test.setTimeout(480_000);
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error' || /could not be loaded|No contour lines/i.test(m.text())) errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  for (const id of ['day', 'grayscale', 'planning', 'newspaper', 'topo', 'streets']) {
    for (const [place, hash, least] of [['city', '15/37.7936/-122.4012', 300], ['region', '9/37.8/-122.2', 300], ['US', '4/39.5/-98.35', 30]]) {
      await page.goto('about:blank');
      await page.goto(`/demo/?basemap=/data/us/pieces.json&photon=off&theme=${id}#${hash}`);
      await ready(page);
      const got = await page.evaluate(() => { const map = window.__map; return { style: map.getStyle().name, drawn: map.queryRenderedFeatures().length,
        flat: !map.getTerrain() && !map.getStyle().layers.some((l) => l.type === 'fill-extrusion') && (map.getProjection()?.type ?? 'mercator') === 'mercator' }; });
      expect(got.style, `${id} at ${place}`).toBe(`aitt-${id}`);
      expect(got.drawn, `${id} at ${place} draws the map`).toBeGreaterThan(least);
      expect(got.flat, `${id} at ${place} is flat`).toBe(true);
    }
  }
  expect(errors).toEqual([]);
});

// Route shields (docs/themes-prd.md, revision 2): real shapes, one shared set, drawn in the browser.
const SAN_JOSE = '/demo/?basemap=/data/us/pieces.json&photon=off#11.3/37.325/-121.93';
test('route numbers sit on real shields, the same set on every theme', async ({ page }) => {
  test.slow();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error' || /could not be loaded/i.test(m.text())) errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  const seen = {};
  for (const id of ['day', 'grayscale', 'topo', 'newspaper']) {
    await page.goto('about:blank');
    await page.goto(SAN_JOSE.replace('#', `&theme=${id}#`));
    await ready(page);
    seen[id] = await page.evaluate(() => {
      const map = window.__map;
      const layer = map.getLayer('roads_shields');
      const drawn = map.queryRenderedFeatures({ layers: ['roads_shields'] });
      return { networks: [...new Set(drawn.map((f) => f.properties.network))].sort(),
        has: ['aitt-shield/i/b', 'aitt-shield/us/b', 'aitt-shield/ca/a', 'aitt-shield/county/a'].map((n) => map.hasImage(n)),
        old: ['generic_shield-2char', 'US:I-3char'].some((n) => JSON.stringify(layer.getLayoutProperty('icon-image')).includes(n)),
        font: layer.getLayoutProperty('text-font'), stats: { ...window.__shieldStats } };
    });
    expect(seen[id].networks, id).toEqual(['US:CA', 'US:CA:CR', 'US:I', 'US:US']);
    expect(seen[id].has, id).toEqual([true, true, true, true]);
    expect(seen[id].old, id).toBe(false);
    expect(seen[id].font, id).toEqual(['Overpass SemiBold']);
    expect(seen[id].stats.count, id).toBe(24); // all drawn up front
    expect(seen[id].stats.ms, `${id}: drawing the shields is quick`).toBeLessThan(100);
  }
  // the drawn Interstate shield really is red over blue, with a see-through corner
  const px = await page.evaluate(() => {
    const img = window.__map.style.getImage('aitt-shield/i/b').data;
    const at = (x, y) => [...img.data.slice((y * img.width + x) * 4, (y * img.width + x) * 4 + 4)];
    return { w: img.width, h: img.height, red: at(62, 20), blue: at(62, 60), corner: at(1, 94) };
  });
  expect([px.w, px.h]).toEqual([124, 96]); // 31 x 24 px, drawn at four times the size
  expect(px.red[0]).toBeGreaterThan(150); expect(px.red[2]).toBeLessThan(80);
  expect(px.blue[2]).toBeGreaterThan(110); expect(px.blue[0]).toBeLessThan(40);
  expect(px.corner[3]).toBe(0);
  expect(errors).toEqual([]);
});

test('state shields can be switched off: California falls back to the generic state circle', async ({ page }) => {
  await page.goto(SAN_JOSE.replace('#', '&stateShields=0#'));
  await ready(page);
  // every shield is drawn up front, so the check is on the rule the map uses to choose one
  const rule = await page.evaluate(() => JSON.stringify(window.__map.getLayer('roads_shields').getLayoutProperty('icon-image')));
  expect(rule).toContain('"circle"');
  expect(rule).not.toContain('"ca"');
  expect(rule).not.toContain('"box"');
});

// Shields keep clear of data (docs/themes-prd.md, revision 3): no route shield on top of a crash dot, on any theme.
test('route shields keep clear of crash dots on every theme, and move to a clear spot', async ({ page }) => {
  test.slow();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const settle = () => page.evaluate(() => new Promise((res) => { const m = window.__map; m.once('idle', () => setTimeout(res, 1200)); m.triggerRepaint(); }));
  // dots under a shield, the shields on screen (counted on a 12 px grid), and the style's layer ids
  const look = () => page.evaluate(() => {
    const map = window.__map;
    const ls = ['roads_shields', 'roads_shields_spare'].filter((l) => map.getLayer(l));
    let under = 0;
    window.__dots.forEach((p, i) => { const q = map.project(p); const r = 4 + (i % 5) * 1.25 + 1.5; if (map.queryRenderedFeatures([[q.x - r, q.y - r], [q.x + r, q.y + r]], { layers: ls }).length) under += 1; });
    let cells = 0;
    for (let y = 0; y < 720; y += 12) for (let x = 0; x < 1280; x += 12) if (map.queryRenderedFeatures([[x + 3, y + 3], [x + 9, y + 9]], { layers: ls }).length) cells += 1;
    return { under, cells, ids: map.getStyle().layers.map((l) => l.id) };
  });
  const add = (shieldsAvoid) => page.evaluate((shieldsAvoid) => window.__data.add({ id: 't', name: 'Test crashes', shieldsAvoid, radius: { by: 'severity', range: [1, 5], px: [4, 9] },
    data: { type: 'FeatureCollection', features: window.__dots.map((p, i) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: p }, properties: { severity: 1 + (i % 5) } })) } }), shieldsAvoid);
  for (const id of ['day', 'grayscale', 'planning', 'newspaper', 'streets', 'topo']) {
    await page.goto('about:blank');
    await page.goto(SAN_JOSE.replace('#', `&theme=${id}#`));
    await ready(page);
    // made-up crashes where crashes happen: 220 points along the freeways and main roads in view
    await page.evaluate(() => {
      const map = window.__map;
      let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      const pts = [];
      for (const f of map.querySourceFeatures('basemap', { sourceLayer: 'roads', filter: ['in', ['get', 'kind'], ['literal', ['highway', 'major_road']]] })) {
        const lines = f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.type === 'MultiLineString' ? f.geometry.coordinates : [];
        for (const l of lines) for (let i = 0; i + 1 < l.length; i++) { const t = rnd(); pts.push([l[i][0] + t * (l[i + 1][0] - l[i][0]), l[i][1] + t * (l[i + 1][1] - l[i][1])]); }
      }
      const b = map.getBounds();
      window.__dots = pts.filter((p) => b.contains(p)).sort(() => rnd() - 0.5).slice(0, 220);
    });
    const plain = await look();
    await add(false); await settle();
    const unmarked = await look();
    expect(unmarked.under, `${id}: without the rule, shields do land on dots (the test bites)`).toBeGreaterThan(0);
    expect(unmarked.ids, `${id}: an unmarked layer adds nothing to the base style`).toEqual([...plain.ids, 't-points']);
    await page.evaluate(() => window.__data.remove('t'));
    await add(true); await settle();
    const marked = await look();
    expect(marked.under, `${id}: no shield on a dot`).toBe(0);
    expect(marked.ids).toContain('roads_shields_spare');
    expect(marked.ids[marked.ids.indexOf('roads_shields') + 1]).toBe('t-points-keep-clear');
    // spare spots: more shields than the rule alone would leave
    await page.evaluate(() => window.__map.setLayoutProperty('roads_shields_spare', 'visibility', 'none')); await settle();
    const noSpare = await look();
    expect(marked.cells, `${id}: blocked shields come back at clear spots`).toBeGreaterThan(noSpare.cells);
    await page.evaluate(() => window.__data.remove('t')); await settle();
    expect((await look()).ids, `${id}: taking the layer off puts the base style back`).toEqual(plain.ids);
  }
  // a theme swap keeps the rule
  await add(true);
  await page.getByRole('button', { name: /Theme: Topo/ }).click();
  await page.getByRole('radiogroup', { name: 'Map theme' }).getByRole('radio').filter({ hasText: 'Grayscale' }).first().click();
  await ready(page); await settle();
  const swapped = await look();
  expect(swapped.under).toBe(0);
  expect(swapped.ids).toContain('roads_shields_spare');
  expect(errors).toEqual([]);
});
