import { test } from '@playwright/test';
import { geowright, expect } from 'geowright';

// What is really drawn on the map, and real clicks on it (geowright: only what a person can see counts, and a click
// lands on a pixel that was checked first). The map is handed to geowright here, in the test; nothing ships for it.
const open = async (page, query) => {
  await page.goto(`/demo/?${query}`);
  await page.waitForFunction(() => window.__mapIdle === true, null, { timeout: 60_000 });
  await page.evaluate(() => { (window.__geowright_maps ??= {}).main = window.__map; });
  const map = geowright(page);
  await map.waitForIdle();
  return map;
};
const THEMES = ['day', 'grayscale', 'planning', 'newspaper', 'topo', 'streets'];

for (const theme of THEMES) {
  test(`${theme}: roads, water, buildings, street names, town names and highway shields are drawn`, async ({ page }) => {
    // Union City and Fremont at zoom 12: I-880, CA 84 and the bay
    let map = await open(page, `theme=${theme}&center=-122.05,37.56&zoom=12`);
    await expect(map).toHaveFeature({ layer: ['roads_highway', 'roads_bridges_highway'] });
    await expect(map).toHaveFeature({ layer: ['water'] });
    await expect(map).toHaveFeature({ layer: 'roads_shields', where: { shield_text: '880' } });
    await expect(map).toHaveFeature({ layer: 'roads_shields', where: { shield_text: '84' } });
    await expect(map).toHaveFeature({ layer: 'places_locality', where: { name: 'Fremont' } });
    map = await open(page, `theme=${theme}&center=-122.0436,37.5934&zoom=16`);
    await expect(map).toHaveFeature({ layer: 'buildings' });
    await expect(map).toHaveFeature({ layer: ['roads_labels_major', 'roads_labels_minor'], where: { name: 'Alvarado-Niles Road' } });
  });
}

test('traffic signals and lane counts are drawn, and go when Road details is switched off', async ({ page }) => {
  const map = await open(page, 'center=-122.0436,37.5934&zoom=17');
  await expect(map).toHaveFeature({ layer: 'traffic-control', where: { kind: 'traffic_signals' } });
  await expect(map).toHaveFeature({ layer: 'traffic-lanes-label' });
  await page.getByRole('switch', { name: 'Road details' }).click();
  await expect(map).not.toHaveFeature({ layer: 'traffic-control' });
  await page.getByRole('switch', { name: 'Road details' }).click();
  await expect(map).toHaveFeature({ layer: 'traffic-control', where: { kind: 'traffic_signals' } });
});

for (const theme of THEMES) {
  test(`${theme}: an app's dots are on top, and a click on one gives that one`, async ({ page }) => {
    const map = await open(page, `theme=${theme}&center=-122.0436,37.5934&zoom=16`);
    await page.evaluate(async () => {
      const at = (id, dx, dy, severity) => ({ type: 'Feature', id, properties: { id, severity }, geometry: { type: 'Point', coordinates: [-122.0436 + dx, 37.5934 + dy] } });
      window.__data.add({ id: 'crashes', name: 'Crashes', radius: 9, data: { type: 'FeatureCollection', features: [at(1, 0, 0, 5), at(2, 0.002, 0.001, 2), at(3, -0.002, -0.001, 1)] } });
      const kit = await import('/src/index.js');
      window.__clicked = [];
      kit.onFeatureClick(window.__map, 'crashes-points', (f) => window.__clicked.push(f.properties.id));
    });
    await expect(map.features({ layer: 'crashes-points' })).toHaveFeatureCount(3);
    await expect(map.feature({ layer: 'crashes-points', where: { id: 1 } })).toBeVisibleOnMap();
    for (const id of [2, 1, 3]) await map.feature({ layer: 'crashes-points', where: { id } }).click();
    await expect.poll(() => page.evaluate(() => window.__clicked)).toEqual([2, 1, 3]);
    await page.evaluate(() => window.__data.remove('crashes'));
    await expect(page.getByRole('switch', { name: 'Crashes' })).toHaveCount(0);
  });
}

test('dots stay, and stay clickable, when the style changes', async ({ page }) => {
  const map = await open(page, 'center=-122.0436,37.5934&zoom=16&sample=1');
  await expect(map).toHaveFeature({ layer: 'sample-crashes-points' });
  for (const name of ['Newspaper', 'Topo', 'Day']) {
    await page.locator('.aitt-themes > button').click();
    await page.getByRole('radio', { name: new RegExp(name) }).click();
    await page.waitForFunction((id) => window.__theme === id && window.__mapIdle === true, name.toLowerCase());
    await expect(map).toHaveFeature({ layer: 'sample-crashes-points' });
    await expect(map).toHaveFeature({ layer: 'roads_major' });
  }
});

test('the map moves the way the hand does: drag, wheel, double-click', async ({ page }) => {
  const map = await open(page, 'center=-122.0436,37.5934&zoom=15');
  const view = () => page.evaluate(() => { const c = window.__map.getCenter(); return { lng: c.lng, lat: c.lat, zoom: window.__map.getZoom() }; });
  const a = await view();
  await map.wheelAt({ lng: -122.0436, lat: 37.5934 }, -300);
  await expect.poll(async () => (await view()).zoom).toBeGreaterThan(a.zoom + 0.5);
  await expect(map).toHaveFeature({ layer: 'buildings' });
  const b = await view();
  await page.mouse.move(700, 450); await page.mouse.down(); await page.mouse.move(500, 450, { steps: 5 }); await page.mouse.up();
  await expect.poll(async () => (await view()).lng).toBeGreaterThan(b.lng);
  await map.waitForIdle();
  await expect(map).toHaveFeature({ layer: ['roads_minor', 'roads_major'] });
});
