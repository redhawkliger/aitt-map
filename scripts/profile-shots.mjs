// Pictures of the crash profile sample (demo/profile.html) over Crenshaw Blvd, Hawthorne: before and after, flat and
// tilted, and a close crop of each. Needs the dev server:  npm run dev -- --port 5199   then
//   node scripts/profile-shots.mjs [http://localhost:5199] [folder]     (default folder: docs/screens/profile)
// --gpu draws with the computer's graphics card instead of the software renderer the tests use.
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import sharp from 'sharp';
import { join } from 'node:path';

const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const base = args[0] ?? 'http://localhost:5199';
const out = args[1] ?? 'docs/screens/profile';
const gpu = process.argv.includes('--gpu');
const only = process.argv.find((a) => a.startsWith('--only='))?.slice(7);
mkdirSync(out, { recursive: true });

const SHOTS = [
  ['before-flat', 'look=before&view=flat'], ['after-flat', 'view=flat'],
  ['before-tilt', 'look=before&view=tilt'], ['after-tilt', 'view=tilt'],
  ['before-tilt-rosecrans', 'look=before&view=tilt&pick=rosecrans'], ['after-tilt-rosecrans', 'view=tilt&pick=rosecrans'],
  ['after-flat-rosecrans', 'view=flat&pick=rosecrans'], ['after-flat-day', 'view=flat&base=day'],
];
const browser = await chromium.launch({ args: gpu ? ['--ignore-gpu-blocklist', '--enable-gpu'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
for (const [name, query] of SHOTS) {
  if (only && !name.includes(only)) continue;
  // One screen pixel is one picture pixel here, the hardest case: a sharp phone or laptop screen only looks better.
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${base}/demo/profile.html?bare=1&${query}`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__map?.loaded() && window.__map.areTilesLoaded() && !window.__map.isMoving(), null, { timeout: 90_000 });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: join(out, `${name}.png`) });
  // The middle of the view at three times its size, pixel for pixel, so jagged edges can be seen and compared.
  const crop = await page.screenshot({ clip: { x: 520, y: 250, width: 320, height: 200 } });
  await sharp(crop).resize({ width: 960, kernel: 'nearest' }).png().toFile(join(out, `${name}-close.png`));
  const info = await page.evaluate(() => ({ zoom: +window.__map.getZoom().toFixed(2), pitch: window.__map.getPitch(), bearing: window.__map.getBearing(),
    smooth: window.__map.getCanvas().getContext('webgl2').getContextAttributes().antialias, mode: window.__view?.mode ?? null }));
  console.log(name, JSON.stringify(info), errors.length ? `ERRORS: ${errors.join(' | ')}` : '');
  await page.close();
}
await browser.close();
