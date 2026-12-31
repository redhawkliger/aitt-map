#!/usr/bin/env node
// Before and after pictures of the traffic controls: node scripts/controls-shots.mjs <base url> <folder> <old road-details file address>
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const [base = 'http://localhost:5207', out = 'docs/screens/controls', old = '/data/traffic-v20261116.pmtiles'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });

const PLACES = [
  { name: 'signal-crenshaw-rosecrans', center: '-118.32655,33.90188', zoom: 17.6 },
  { name: 'signals-crenshaw-corridor', center: '-118.32655,33.9040', zoom: 15.6 },
  { name: 'stop-all-way', center: '-118.34169,33.90555', zoom: 18.6 },
  { name: 'stop-side-street-only', center: '-118.33926,33.89454', zoom: 18.4 },
];

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1100, height: 760 }, deviceScaleFactor: 2 });
for (const p of PLACES) {
  for (const [when, extra] of [['before', `&traffic=${encodeURIComponent(old)}`], ['after', '']]) {
    await page.goto(`${base}/demo/index.html?center=${p.center}&zoom=${p.zoom}${extra}`);
    await page.waitForFunction(() => window.__map?.loaded?.() && window.__map.areTilesLoaded(), null, { timeout: 60000 }).catch(() => {});
    await page.waitForTimeout(2500);
    await page.screenshot({ path: join(out, `${p.name}-${when}.png`) });
    console.log(p.name, when);
  }
}
await browser.close();
