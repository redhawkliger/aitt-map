#!/usr/bin/env node
// Step 1 of a round: take the pictures and ask the map itself for facts a picture can't show. No AI, no tokens.
//   node map-review/capture.mjs <target> <round>     target and its views: map-review/views.json
//   node map-review/capture.mjs google-maps 0        the comparison pictures, once (kept on this computer, never committed)
// Writes map-review/rounds/<target>/<round>/<view>.png and facts.json.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const [target, round] = process.argv.slice(2);
const all = JSON.parse(fs.readFileSync(path.join(here, 'views.json'), 'utf8'));
const t = all.targets[target];
if (!t || !round) { console.error(`Use: node map-review/capture.mjs <${Object.keys(all.targets).join('|')}> <round number>`); process.exit(2); }

const pw = await import('@playwright/test').catch(() => import('playwright-core'));
const software = process.env.MAP_REVIEW_SOFTWARE === '1';   // a machine with no graphics card
const browser = await (pw.chromium ?? pw.default.chromium).launch({ headless: true, executablePath: process.env.MAP_REVIEW_CHROME || undefined,
  args: software ? ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] : ['--ignore-gpu-blocklist', '--enable-gpu'] });

const out = path.join(here, 'rounds', target, String(round));
fs.mkdirSync(out, { recursive: true });

// Runs inside the page. Finds the map (window.__map, or the element that carries .ciqMap as in CrashIQ) and asks it.
const ask = async (cfg) => {
  const map = window.__map ?? [...document.querySelectorAll('*')].find((e) => e.ciqMap)?.ciqMap;
  if (!map) return { found: false };
  const canvas = map.getCanvas(), gl = canvas.getContext('webgl2') || canvas.getContext('webgl'), box = map.getContainer().getBoundingClientRect();
  const on = (h) => Boolean(map[h]?.isEnabled?.());
  const data = window.__mapReview?.data ?? cfg.data;
  let marks = null;
  if (data && map.getSource(data.source)) {
    const raw = map.getSource(data.source).serialize().data, feats = (typeof raw === 'object' && raw?.features) || [];
    const pts = feats.filter((f) => f.geometry?.type === 'Point').map((f) => map.project(f.geometry.coordinates));
    marks = { shown: pts.length, inView: pts.filter((p) => p.x >= 0 && p.y >= 0 && p.x <= box.width && p.y <= box.height).length,
      span: pts.length ? Math.max((Math.max(...pts.map((p) => p.x)) - Math.min(...pts.map((p) => p.x))) / box.width, (Math.max(...pts.map((p) => p.y)) - Math.min(...pts.map((p) => p.y))) / box.height) : 0 };
  }
  const sizes = {};
  for (const f of map.queryRenderedFeatures()) if (f.layer.type === 'symbol' && f.layer.layout?.['text-field']) {
    const s = f.layer.layout['text-size']; if (typeof s === 'number') sizes[f.layer.id] = Math.min(sizes[f.layer.id] ?? 99, Math.round(s * 10) / 10);
  }
  // which signal and stop icons are on the picture, and where on the ground: by the feature's `kind`, or else by the icon's own name
  const control = [], b = map.getBounds();
  for (const f of map.queryRenderedFeatures()) { if (f.layer.type !== 'symbol' || f.geometry.type !== 'Point' || !f.layer.layout?.['icon-image']) continue;
    const img = String(f.layer.layout['icon-image'].name ?? f.layer.layout['icon-image']), k = f.properties.kind;
    const kind = k === 'traffic_signals' || k === 'stop' ? k : /traffic[-_]signal/.test(img) ? 'traffic_signals' : /(^|-)stop(-|$)/.test(img) ? 'stop' : null, [lon, lat] = f.geometry.coordinates;
    if (kind && !control.some((c) => c.kind === kind && Math.abs(c.lon - lon) < 1e-5 && Math.abs(c.lat - lat) < 1e-5)) control.push({ kind, lon, lat }); }
  // time between drawn frames while the map zooms in and out for two seconds
  const z = map.getZoom(), gaps = [];
  let last = performance.now(), going = true;
  const tick = (n) => { gaps.push(n - last); last = n; if (going) requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
  map.easeTo({ zoom: z + 0.8, duration: 1000 }); await new Promise((r) => setTimeout(r, 1050));
  map.easeTo({ zoom: z, duration: 900 }); await new Promise((r) => setTimeout(r, 950)); going = false;
  gaps.sort((a, b) => a - b);
  return { found: true, smoothing: gl ? gl.getContextAttributes().antialias : null, pixelRatio: canvas.width / canvas.clientWidth,
    camera: { zoom: z, pitch: map.getPitch(), bearing: map.getBearing() },
    can: { zoom: on('scrollZoom'), pan: on('dragPan'), turn: on('dragRotate') || on('touchPitch'), keys: on('keyboard') },
    marks, control, area: [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()], textSizes: sizes, tilesLoaded: map.areTilesLoaded(), frameMs95: Math.round(gaps[Math.floor(gaps.length * 0.95)] ?? 0) };
};

const facts = {};
for (const v of t.views) {
  const [w, h] = v.size ?? all.size;
  if (!v.url) { console.log(`${v.id}: no address in views.json, skipped`); continue; }
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  const errors = []; page.on('pageerror', (e) => errors.push(e.message)); page.on('requestfailed', (q) => errors.push(`not loaded: ${new URL(q.url()).pathname}`));
  try {
    await page.goto(v.url.replace('{base}', process.env.MAP_REVIEW_BASE || t.base || ''), { waitUntil: 'load', timeout: 60_000 });
    if (t.plain) await page.waitForTimeout(6000);   // someone else's map: just wait for it
    else {
      for (const step of v.steps ?? []) await page.locator(step).first().click();
      await page.waitForFunction(() => { const m = window.__map ?? [...document.querySelectorAll('*')].find((e) => e.ciqMap)?.ciqMap; return m?.loaded() && m.areTilesLoaded() && !m.isMoving(); }, null, { timeout: 60_000 });
      await page.waitForTimeout(700);   // names finish fading in
    }
    await (t.element ? page.locator(t.element).first() : page).screenshot({ path: path.join(out, `${v.id}.png`) });
    if (!t.plain) facts[v.id] = { ...(await page.evaluate(ask, { data: t.data })), errors };
    console.log(`${v.id}: picture taken${errors.length ? `, ${errors.length} page errors` : ''}`);
  } catch (e) { facts[v.id] = { found: false, errors: [...errors, e.message.split('\n')[0]] }; console.log(`${v.id}: FAILED, ${e.message.split('\n')[0]}`); }
  await page.close();
}
if (!t.plain) fs.writeFileSync(path.join(out, 'facts.json'), JSON.stringify(facts, null, 1));
await browser.close();
