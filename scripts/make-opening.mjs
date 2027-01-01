// Prepares the opening view (npm run opening): demo/opening.json and public/opening/*.avif.
//   1. where the pieces of the opening view are inside the basemap and road-details files, so the page can ask for
//      them all at once instead of finding its way through the file's index first;
//   2. a picture of the opening view in every style, shown until the live map has drawn.
// Run it again after a new basemap, a new road-details file, or a change to a style. tests/unit/opening.test.js
// fails when the positions no longer fit the map files on this computer.
import { open } from 'node:fs/promises';
import { readFileSync, writeFileSync, rmSync, mkdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { PMTiles } from 'pmtiles';

const CENTER = [-122.0436, 37.5934]; const ZOOM = 15; // DEFAULT_CENTER and DEFAULT_ZOOM in src/map.js (the test compares)
const WIDEST = [2560, 1440];
const FILES = { basemap: 'data/california.pmtiles', roadDetails: 'data/traffic.pmtiles' };

/** Records every range the PMTiles reader asks for while it finds the opening view's pieces. */
async function positions(file) {
  const fh = await open(file);
  const asked = [];
  const source = { getKey: () => file, getBytes: async (offset, length) => {
    asked.push([offset, length]);
    const data = Buffer.alloc(length);
    const { bytesRead } = await fh.read(data, 0, length, offset);
    return { data: data.buffer.slice(data.byteOffset, data.byteOffset + bytesRead) };
  } };
  const p = new PMTiles(source);
  const header = await p.getHeader();
  const z = Math.min(ZOOM, header.maxZoom);
  const n = 2 ** z; const r = (CENTER[1] * Math.PI) / 180;
  const x = ((CENTER[0] + 180) / 360) * n; const y = ((1 - Math.asinh(Math.tan(r)) / Math.PI) / 2) * n;
  const size = 512 * 2 ** (ZOOM - z);
  const tiles = {}; const index = asked.splice(0);
  for (let tx = Math.floor(x - WIDEST[0] / 2 / size); tx <= Math.floor(x + WIDEST[0] / 2 / size); tx++) {
    for (let ty = Math.floor(y - WIDEST[1] / 2 / size); ty <= Math.floor(y + WIDEST[1] / 2 / size); ty++) {
      const got = await p.getZxy(z, tx, ty);
      const now = asked.splice(0);
      if (got) tiles[`${tx}/${ty}`] = now.pop(); // the last read is the piece; any before it are the file's index
      index.push(...now);
    }
  }
  await fh.close();
  return { bytes: statSync(file).size, z, x: +x.toFixed(5), y: +y.toFixed(5), index, tiles };
}

export async function makePositions() {
  return { zoom: ZOOM, center: CENTER, basemap: await positions(FILES.basemap), roadDetails: await positions(FILES.roadDetails) };
}

/** Pictures of the opening view, taken from the site running at `base`: the base map alone, no buttons. */
async function pictures(base) {
  const { chromium } = await import('@playwright/test');
  const { default: sharp } = await import('sharp');
  const { THEMES } = await import('../src/style/theme.js');
  const ids = THEMES.map((t) => t.id);
  rmSync('public/opening', { recursive: true, force: true });
  mkdirSync('public/opening', { recursive: true });
  const browser = await chromium.launch({ channel: 'chromium', args: ['--ignore-gpu-blocklist'] });
  const out = {};
  for (const id of ids) {
    out[id] = [];
    for (const [w, h, dpr, sizes] of [[...WIDEST, 1, [[1440, 900], [1920, 1080], WIDEST]], [1920, 1200, 2, [[480, 960], [1440, 900], [1920, 1200]]]]) {
      const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: dpr });
      await page.goto(`${base}/demo/?theme=${id}&layers=`);
      await page.waitForFunction(() => window.__mapIdle === true, null, { timeout: 60_000 });
      await page.addStyleTag({ content: '#opening,#map>:not(.maplibregl-canvas-container){display:none!important}' });
      await page.evaluate(() => { const m = window.__map; for (const l of m.getStyle().layers) if (l.source && !['basemap', 'terrain', 'contours'].includes(l.source)) m.setLayoutProperty(l.id, 'visibility', 'none'); });
      await page.waitForTimeout(1500);
      const png = await page.screenshot();
      for (const [cw, ch] of sizes) {
        const [pw, ph] = [cw * dpr, ch * dpr];
        const bytes = await sharp(png).extract({ left: ((w - cw) / 2) * dpr, top: ((h - ch) / 2) * dpr, width: pw, height: ph })
          .avif({ quality: cw < 1000 ? 30 : 42 /* a phone's line is slower, and its screen finer */, effort: 7, chromaSubsampling: '4:4:4' }).toBuffer();
        // The name changes with the picture, so browsers may keep each one for good.
        const src = `/opening/${id}-${cw}${dpr > 1 ? '@' + dpr : ''}-${createHash('sha256').update(bytes).digest('hex').slice(0, 8)}.avif`.replace('@', 'x');
        writeFileSync('public' + src, bytes);
        out[id].push({ src, w: cw, h: ch, x: dpr });
        console.log(src, Math.round(bytes.length / 1024) + ' KB');
      }
      await page.close();
    }
  }
  await browser.close();
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const base = process.argv[2];
  const before = (() => { try { return JSON.parse(readFileSync('demo/opening.json', 'utf8')); } catch { return {}; } })();
  const opening = { ...(await makePositions()), pictures: base ? await pictures(base) : before.pictures ?? {} };
  writeFileSync('demo/opening.json', JSON.stringify(opening) + '\n');
  console.log('demo/opening.json', Object.keys(opening.basemap.tiles).length, 'basemap pieces,', Object.keys(opening.roadDetails.tiles).length, 'road-detail pieces');
  if (!base) console.log('Pictures left as they were. For new ones: npm run opening -- http://localhost:5199 (with npm run dev running)');
}
