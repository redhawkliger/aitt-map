// Pictures of themes side by side, same place and same zoom: six views, one column per theme, and a page that shows
// them (index.html, opens from disk). Needs the dev server:  npm run dev -- --port 5199   then
//   node scripts/theme-shots.mjs [http://localhost:5199] [folder] [--themes=day,calm-day,calm-night]
//        [--traffic=/data/traffic.pmtiles] [--only=<part of a view's name>] [--gpu] [--quiet-columns]
// The default folder is data/show/themes (data/ is not in git). The crash columns of the last view are made up here.
// --quiet-columns draws the column view on the quiet base (as a crash page would ask for it).
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const flag = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const base = args[0] ?? 'http://localhost:5199';
const out = args[1] ?? 'data/show/themes';
const themes = (flag('themes') ?? 'day,calm-day,calm-night').split(',');
const traffic = flag('traffic');
const only = flag('only');
const gpu = process.argv.includes('--gpu');
const quietColumns = process.argv.includes('--quiet-columns');
mkdirSync(out, { recursive: true });

// [file name, title, zoom/lat/lon, what to look for]
const VIEWS = [
  ['1-bay-area', 'Bay Area, zoomed out', '9.3/37.72/-122.2', 'Land, water and shoreline, hill shading under the water, freeways and their shields.'],
  ['2-interchange', 'Freeway interchange: I-880 and CA-92, Hayward', '14.6/37.6445/-122.0936', 'Freeway colour and edge, ramps, bridge shadows, route shields.'],
  ['3-main-street', 'Main streets with signals: Decoto Rd and Alvarado-Niles Rd, Union City', '16.3/37.5855/-122.0215', 'One signal per intersection, main roads against side streets, names.'],
  ['4-intersection', 'Close up on one intersection: Decoto Rd at Alvarado-Niles Rd', '18/37.58726/-122.02157', 'Lane lines (only where the data has a lane count), crosswalks, stop lines, the signal.'],
  ['5-hills', 'Hills, parks and water: Lake Chabot', '12.6/37.725/-122.105', 'Hill shading, parks and woods, the lake and its shoreline.'],
  ['6-columns', 'Crash columns on a tilted map (made-up data)', '15.5/37.586/-122.0215', 'Red, amber and teal columns with a rim; the base map behind them.'],
];
// Made-up crash counts at seven corners of Union City: [lon, lat, property damage, injury, fatal].
const PLACES = [[-122.0175, 37.58608, 14, 6, 0], [-122.02414, 37.58795, 9, 3, 1], [-122.02157, 37.58726, 22, 11, 2], [-122.02383, 37.58077, 6, 2, 0],
  [-122.02283, 37.58357, 12, 7, 1], [-122.0199, 37.5842, 4, 1, 0], [-122.0262, 37.5852, 7, 4, 0]];
const COLOURS = ['#0D9488', '#EA8A12', '#DC2626']; // property damage, injury, fatal

const page1 = (theme, hash, quiet) => `${base}/demo/?photon=off${theme === 'day' ? '' : `&theme=${theme}`}${traffic ? `&traffic=${encodeURIComponent(traffic)}` : ''}${quiet ? '&quiet=1' : ''}#${hash}`;
const browser = await chromium.launch({ args: gpu ? ['--ignore-gpu-blocklist', '--enable-gpu'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ready = (page) => page.waitForFunction(() => window.__mapIdle === true && window.__map.loaded() && window.__map.areTilesLoaded() && !window.__map.isMoving(), null, { timeout: 120_000 });
for (const [name, , hash] of VIEWS) {
  if (only && !name.includes(only)) continue;
  for (const theme of themes) {
    const page = await browser.newPage({ viewport: { width: 1100, height: 700 }, deviceScaleFactor: 2 });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const columns = name === '6-columns';
    await page.goto(page1(theme, hash, columns && quietColumns), { waitUntil: 'load' });
    // The map only: no buttons, panel or search box (the credit line stays).
    await page.addStyleTag({ content: '#map > :not(.maplibregl-canvas-container):not(.maplibregl-control-container){display:none!important}'
      + '.maplibregl-ctrl-top-right,.maplibregl-ctrl-top-left,.maplibregl-ctrl-bottom-left{display:none!important}' });
    await ready(page);
    if (columns) {
      await page.evaluate(async ({ PLACES, COLOURS }) => {
        const kit = await import('/src/index.js');
        const map = window.__map;
        const dark = kit.useTheme(window.__theme, () => {}).dark;
        const cols = PLACES.map(([lon, lat, ...n]) => ({ lon, lat, radius: 16, slabs: n.map((k, i) => ({ height: k * 7, color: COLOURS[i], count: k })) }));
        kit.addDataLayer(map, kit.columnsLayer({ id: 'columns', name: 'Crashes by place (made up)', columns: cols, outline: { color: dark ? '#FFFFFF' : '#1F2933' } }));
        window.__mapIdle = false;
        kit.dataView(map, { padding: { top: 90, right: 80, bottom: 70, left: 80 } }).tilted(kit.columnTops(cols), { bearing: -32, animate: false });
      }, { PLACES, COLOURS });
      await page.waitForTimeout(300);
      await ready(page);
    }
    await page.waitForTimeout(1500);
    await page.screenshot({ path: join(out, `${name}-${theme}.png`) });
    const info = await page.evaluate(() => ({ style: window.__map.getStyle().name, zoom: +window.__map.getZoom().toFixed(2), pitch: window.__map.getPitch() }));
    console.log(name, theme, JSON.stringify(info), errors.length ? `ERRORS: ${errors.join(' | ')}` : '');
    await page.close();
  }
}
await browser.close();

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
writeFileSync(join(out, 'index.html'), `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Themes side by side</title>
<style>
body{margin:0;padding:20px 24px 60px;font:15px/1.45 system-ui,sans-serif;background:#F3F4F6;color:#1F2933}
h1{font-size:22px;margin:0 0 4px}h2{font-size:17px;margin:34px 0 2px}p{margin:0 0 10px;color:#4B5563}
.row{display:grid;grid-template-columns:repeat(${themes.length},1fr);gap:10px}
figure{margin:0}figcaption{font-weight:600;margin:0 0 4px}
img{width:100%;height:auto;display:block;border:1px solid #CBD2D9;border-radius:6px;background:#fff}
</style></head><body>
<h1>Themes side by side</h1>
<p>Same place and same zoom in each row. Click a picture to open it at full size (2200 x 1400). The crash columns are made-up data.</p>
${VIEWS.map(([name, title, , note]) => `<h2>${esc(title)}</h2><p>${esc(note)}</p><div class="row">${themes.map((t) =>
    `<figure><figcaption>${esc(t)}</figcaption><a href="${name}-${t}.png"><img src="${name}-${t}.png" alt="${esc(title)}, ${esc(t)}" loading="lazy"></a></figure>`).join('')}</div>`).join('\n')}
</body></html>
`);
console.log(`Page: ${join(out, 'index.html')}`);
