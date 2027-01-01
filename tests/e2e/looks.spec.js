import { test, expect } from '@playwright/test';

// Every style compared with a saved picture of the look the owner approved, at fixed California places, from the map
// files on this computer. A road, label or shield that goes missing or moves shows up here.
// A change on purpose: npx playwright test tests/e2e/looks.spec.js --update-snapshots, then LOOK at the new pictures.
const PLACES = [
  ['bay-area-z9', -122.15, 37.65, 9, 'cities, freeways and their shields'],
  ['union-city-z12', -122.05, 37.56, 12, 'I-880, CA 84, the bay'],
  ['los-angeles-z13', -118.25, 34.05, 13, 'the downtown freeway ring'],
  ['yosemite-z12', -119.57, 37.74, 12, 'mountains: shading and contours in Topo'],
  ['alvarado-niles-z17', -122.0436, 37.5934, 17, 'buildings, signals, lane counts'],
];
test.use({ viewport: { width: 800, height: 600 } });

for (const theme of ['day', 'grayscale', 'planning', 'newspaper', 'topo']) {
  for (const [name, lon, lat, zoom, shows] of PLACES) {
    test(`${theme} looks as approved: ${name} (${shows})`, async ({ page }) => {
      await page.goto(`/demo/?theme=${theme}&center=${lon},${lat}&zoom=${zoom}`);
      await page.waitForFunction(() => window.__mapIdle === true, null, { timeout: 60_000 });
      await page.addStyleTag({ content: '#map>:not(.maplibregl-canvas-container){visibility:hidden!important}' });
      await page.waitForFunction(() => window.__map.loaded() && window.__map.areTilesLoaded());
      await page.waitForTimeout(600); // labels finish fading in
      // 100 pixels: less than one shield or a short street name
      await expect(page).toHaveScreenshot(`${theme}-${name}.png`, { maxDiffPixels: 100, threshold: 0.2, timeout: 20_000 });
    });
  }
}
