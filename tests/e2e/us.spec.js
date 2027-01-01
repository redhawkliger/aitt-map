import { test, expect } from '@playwright/test';
import { existsSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { indexPieces, pieceFor, tileAt, tileBounds } from '../../src/pieces.js';
import { CAPITALS, STATE_LINES, CITIES } from './us-places.js';

// Stage 1 of the US map: the browser tests. They need the built pieces (npm run basemap:us) and skip without them.
const LIST_FILE = 'data/us/pieces.json';
const HAVE = existsSync(LIST_FILE);
const list = HAVE ? JSON.parse(readFileSync(LIST_FILE, 'utf8')) : null;
const BASEMAP = '/data/us/pieces.json';
const ONE_FILE = list ? `/data/us/src/us-${list.build}.pmtiles` : '';
// Pictures and result lists go next to the pieces: Playwright empties test-results/ at the start of every run.
const SHOTS = 'data/us/shots';
test.skip(!HAVE, 'the US pieces are not built on this computer');
test.beforeAll(() => mkdirSync(SHOTS, { recursive: true }));

const demo = (basemap, at = [-98.5, 39.8], zoom = 4) => `/demo/?variant=day&basemap=${basemap}&center=${at.join(',')}&zoom=${zoom}`;

async function open(page, basemap, at, zoom) {
  await page.goto(demo(basemap, at, zoom));
  await page.waitForFunction(() => window.__mapIdle === true, null, { timeout: 60_000 });
  await page.evaluate(() => { window.__mapErrors = []; window.__map.on('error', (e) => window.__mapErrors.push(String(e.error?.message ?? e))); });
}

/** Move the map (a jump, or a slide when `slide` is set) and wait until everything on screen is drawn. */
async function go(page, lon, lat, zoom, slide = false) {
  await page.evaluate(([lng, la, z, s]) => new Promise((done) => {
    const map = window.__map;
    const settle = () => { if (map.loaded() && map.areTilesLoaded() && !map.isMoving()) done(); else map.once('idle', settle); };
    map.once('idle', settle);
    if (s) map.easeTo({ center: [lng, la], zoom: z, duration: 1500 }); else map.jumpTo({ center: [lng, la], zoom: z });
    map.triggerRepaint();
  }), [lon, lat, zoom, slide]);
}

/**
 * What is drawn right now: names on screen, drawn shapes per kind, and a 6 x 4 grid over the screen saying whether each
 * cell has any map in it (land or water). A cell with nothing is a hole in the map.
 */
const look = (page) => page.evaluate(() => {
  const map = window.__map;
  const layers = map.getStyle().layers.filter((l) => l.source === 'basemap');
  const labelIds = layers.filter((l) => l.type === 'symbol' && l.layout?.['text-field']).map((l) => l.id);
  const shapeIds = layers.filter((l) => l.type !== 'symbol').map((l) => l.id);
  const names = [...new Set(map.queryRenderedFeatures({ layers: labelIds }).map((f) => f.properties.name).filter(Boolean))];
  const shapes = {};
  for (const f of map.queryRenderedFeatures({ layers: shapeIds })) shapes[f.sourceLayer] = (shapes[f.sourceLayer] ?? 0) + 1;
  const { width, height } = map.getCanvas().getBoundingClientRect();
  const empty = [];
  for (let i = 0; i < 6; i++) for (let j = 0; j < 4; j++) {
    const box = [[(i * width) / 6 + 2, (j * height) / 4 + 2], [((i + 1) * width) / 6 - 2, ((j + 1) * height) / 4 - 2]];
    if (!map.queryRenderedFeatures(box, { layers: shapeIds }).length) empty.push(`${i},${j}`);
  }
  return { names, shapes, empty, errors: window.__mapErrors.splice(0) };
});

// Test 3, first half.
test('the local test server answers range requests for the pieces', async ({ request }) => {
  const head = await request.get(BASEMAP);
  expect(head.status()).toBe(200);
  const files = [list.overview, list.pieces[0], list.pieces[list.pieces.length >> 1], list.pieces.at(-1)];
  for (const f of files) {
    const first = await request.get(`/data/us/${f.file}`, { headers: { Range: 'bytes=0-126' } });
    expect(first.status(), f.file).toBe(206);
    expect((await first.body()).length).toBe(127);
    expect((await first.body()).subarray(0, 7).toString()).toBe('PMTiles');
    expect(first.headers()['content-range']).toBe(`bytes 0-126/${f.bytes}`);
    const mid = await request.get(`/data/us/${f.file}`, { headers: { Range: `bytes=${f.bytes - 1000}-${f.bytes - 1}` } });
    expect(mid.status(), f.file).toBe(206);
    expect((await mid.body()).length).toBe(1000);
    const past = await request.get(`/data/us/${f.file}`, { headers: { Range: `bytes=${f.bytes}-${f.bytes + 10}` } });
    expect(past.status(), f.file).toBe(416);
  }
});

// Test 3, second half.
test('the map moves across state lines with no gaps', async ({ page, browser }) => {
  test.setTimeout(20 * 60_000);
  await open(page, BASEMAP);
  // The uncut US file, when it is still on this computer, shows the same views. A zoomed-out view near the coast or
  // the border reaches past the US outline, where there is no detailed map by design; that is not a gap. A gap is a
  // part of the screen the pieces leave empty and the uncut map draws. The middle of the screen, where the state
  // line is, must be drawn in any case.
  const whole = existsSync(`data/us/src/us-${list.build}.pmtiles`) ? await browser.newPage({ viewport: page.viewportSize() }) : null;
  if (whole) await open(whole, ONE_FILE);
  const gaps = async (seen, lon, lat, zoom) => {
    if (!whole) return seen.empty;
    await go(whole, lon, lat, zoom);
    const uncut = (await look(whole)).empty;
    return seen.empty.filter((cell) => !uncut.includes(cell) || ['2', '3'].includes(cell[0]));
  };
  const report = [];
  for (const [name, lon, lat] of STATE_LINES) {
    for (const zoom of [8, 12, 15]) {
      const step = 360 / 2 ** zoom; // about one screen-third at this zoom
      // Arrive on the line, then slide across it one way and back the other way.
      for (const [dx, slide] of [[0, false], [step, true], [-step, true]]) {
        await go(page, lon + dx, lat, zoom, slide);
        const seen = await look(page);
        const holes = await gaps(seen, lon + dx, lat, zoom);
        report.push({ name, zoom, dx, gaps: holes, pastTheOutline: seen.empty.length, errors: seen.errors, names: seen.names.length });
        expect(holes, `${name} zoom ${zoom}: empty parts of the screen`).toEqual([]);
        expect(seen.errors, `${name} zoom ${zoom}`).toEqual([]);
      }
    }
    await page.screenshot({ path: `${SHOTS}/state-line-${name.split(',')[0].replace(/\W+/g, '-').toLowerCase()}-z15.png` });
  }
  // One long slide: Kansas City to St. Louis to Indianapolis (Kansas, Missouri, Illinois, Indiana) at zoom 9.
  await go(page, -94.607, 39.1, 9);
  for (const [lon, lat] of [[-92.3, 38.9], [-90.2, 38.63], [-88.2, 39.2], [-86.158, 39.768]]) {
    await go(page, lon, lat, 9, true);
    const seen = await look(page);
    expect(seen.empty, `slide to ${lon},${lat}`).toEqual([]);
    expect(seen.errors).toEqual([]);
  }
  await whole?.close();
  writeFileSync(`${SHOTS}/state-lines.json`, JSON.stringify(report, null, 1));
});

// Test 4.
test('places show names at zoom 4, 10 and 15 in every state', async ({ page }) => {
  test.setTimeout(30 * 60_000);
  await open(page, BASEMAP);
  const report = [];
  const failed = [];
  for (const [state, city, lon, lat] of CAPITALS) {
    const row = { state, city };
    for (const zoom of [4, 10, 15]) {
      await go(page, lon, lat, zoom);
      const seen = await look(page);
      row[`z${zoom}`] = seen.names.length;
      if (zoom === 4) row.stateNamed = seen.names.includes(state);
      if (zoom === 10) row.cityNamed = seen.names.includes(city);
      row[`z${zoom}empty`] = seen.empty.length; // may be over the border or open sea at zoom 10; reported, not failed
      if (!seen.names.length || seen.errors.length) failed.push(`${state} zoom ${zoom}: ${seen.names.length} names, errors ${seen.errors}`);
    }
    if (!row.cityNamed) failed.push(`${state}: "${city}" is not named at zoom 10`);
    report.push(row);
  }
  writeFileSync(`${SHOTS}/names.json`, JSON.stringify(report, null, 1));
  expect(failed).toEqual([]);
  expect(report.length).toBe(51);
});

/** The point on the nearest edge between two pieces to a place, and which edge it is. */
function nearestEdge(index, lon, lat) {
  const piece = list.pieces.find((p) => p.file === pieceFor(index, 15, ...tileAt(lon, lat, 15)));
  if (!piece) return null;
  const [w, s, e, n] = tileBounds(piece.z, piece.x, piece.y);
  const inLon = Math.min(e, Math.max(w, lon)); const inLat = Math.min(n, Math.max(s, lat));
  const d = 1e-4; // a few metres past the edge
  const sides = [
    { at: [w, inLat], across: [w - d, inLat], line: [[w, s], [w, n]] }, { at: [e, inLat], across: [e + d, inLat], line: [[e, s], [e, n]] },
    { at: [inLon, s], across: [inLon, s - d], line: [[w, s], [e, s]] }, { at: [inLon, n], across: [inLon, n + d], line: [[w, n], [e, n]] },
  ].filter((side) => { const f = pieceFor(index, 15, ...tileAt(...side.across, 15)); return f && f !== piece.file; });
  if (!sides.length) return null;
  const far = (side) => Math.hypot((side.at[0] - lon) * Math.cos((lat * Math.PI) / 180), side.at[1] - lat);
  const best = sides.sort((a, b) => far(a) - far(b))[0];
  return { ...best, piece, other: pieceFor(index, 15, ...tileAt(...best.across, 15)) };
}

/** Share of pixels that differ between two PNG screenshots (0..1). */
const pixelDiff = (page, a, b) => page.evaluate(async ([x, y]) => {
  const load = async (b64) => {
    const img = await createImageBitmap(await (await fetch('data:image/png;base64,' + b64)).blob());
    const c = new OffscreenCanvas(img.width, img.height); const g = c.getContext('2d'); g.drawImage(img, 0, 0);
    return g.getImageData(0, 0, img.width, img.height).data;
  };
  const [p, q] = [await load(x), await load(y)];
  if (p.length !== q.length) return 1;
  let off = 0;
  for (let i = 0; i < p.length; i += 4) if (Math.abs(p[i] - q[i]) > 24 || Math.abs(p[i + 1] - q[i + 1]) > 24 || Math.abs(p[i + 2] - q[i + 2]) > 24) off++;
  return off / (p.length / 4);
}, [a.toString('base64'), b.toString('base64')]);

// Test 5.
test('crossing a piece edge shows no gap and no doubled roads', async ({ page, browser }) => {
  test.setTimeout(30 * 60_000);
  const index = indexPieces(list);
  const edges = CITIES.map(([name, lon, lat]) => ({ name, edge: nearestEdge(index, lon, lat) })).filter((c) => c.edge);
  expect(edges.length).toBeGreaterThanOrEqual(8);
  const whole = existsSync(`data/us/src/us-${list.build}.pmtiles`) ? await browser.newPage({ viewport: page.viewportSize() }) : null;
  await open(page, BASEMAP);
  if (whole) await open(whole, ONE_FILE);
  // The road details layer is California only and loads on its own clock: keep it out of the comparison.
  for (const p of [page, whole]) await p?.addStyleTag({ content: '.maplibregl-ctrl-attrib, .aitt-goto { visibility: hidden }' });
  const report = [];
  for (const { name, edge } of edges) {
    const slug = name.replace(/\W+/g, '-').toLowerCase();
    for (const zoom of [11, 13, 15]) {
      await go(page, ...edge.at, zoom);
      const cut = await look(page);
      const row = { name, zoom, at: edge.at, pieces: [edge.piece.file, edge.other], empty: cut.empty, shapes: cut.shapes };
      expect(cut.errors).toEqual([]);
      const shot = await page.screenshot({ path: `${SHOTS}/edge-${slug}-z${zoom}.png` });
      // Without the uncut map to compare with, every part of the screen must have map in it.
      if (!whole) expect(cut.empty, `${name} zoom ${zoom}: empty parts of the screen at the piece edge`).toEqual([]);
      if (whole) {
        await go(whole, ...edge.at, zoom);
        const one = await look(whole);
        // A view may reach past the US outline (open ocean, Canada, Mexico), where the uncut map is empty too.
        // A gap is a part of the screen that is empty in the pieces but drawn in the uncut map.
        expect(cut.empty, `${name} zoom ${zoom}: empty parts of the screen at the piece edge`).toEqual(one.empty);
        row.emptyInUncutToo = one.empty.length;
        const shotOne = await whole.screenshot({ path: `${SHOTS}/edge-${slug}-z${zoom}-one-file.png` });
        row.pixelsDifferent = await pixelDiff(page, shot, shotOne);
        row.sameShapes = JSON.stringify(cut.shapes) === JSON.stringify(one.shapes);
        // Doubled roads would show as more road shapes than the uncut map draws; a gap as fewer.
        expect(cut.shapes, `${name} zoom ${zoom}: drawn shapes differ from the uncut map`).toEqual(one.shapes);
        expect(row.pixelsDifferent, `${name} zoom ${zoom}: picture differs from the uncut map`).toBeLessThan(0.01);
      }
      report.push(row);
    }
    // One more picture with the edge drawn on it, for a person to look at.
    await page.evaluate((line) => {
      const map = window.__map;
      map.addSource('edge', { type: 'geojson', data: { type: 'Feature', geometry: { type: 'LineString', coordinates: line }, properties: {} } });
      map.addLayer({ id: 'edge', type: 'line', source: 'edge', paint: { 'line-color': '#d4002a', 'line-width': 2, 'line-dasharray': [2, 3] } });
    }, edge.line);
    await go(page, ...edge.at, 15);
    await page.screenshot({ path: `${SHOTS}/edge-${slug}-z15-marked.png` });
    await page.evaluate(() => { window.__map.removeLayer('edge'); window.__map.removeSource('edge'); });
  }
  writeFileSync(`${SHOTS}/edges.json`, JSON.stringify(report, null, 1));
  await whole?.close();
});
