import { test, expect } from '@playwright/test';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { SEARCHES, MISSPELLED, WITHIN } from './search-places.js';
import { CAPITALS } from './us-places.js';

// Stage 2 of the US map: search and jump. Needs the US pieces and the search files (npm run basemap:us, npm run
// search:build); the Photon tests also need Photon running on this computer (port 2322) and skip without it.
const HAVE = existsSync('data/us/pieces.json') && existsSync('data/us/search/cities.json');
const OUT = 'data/us/shots';
const PHOTON = 'http://localhost:2322';
test.skip(!HAVE, 'the US pieces or search files are not built on this computer');
test.beforeAll(() => mkdirSync(OUT, { recursive: true }));

const photonUp = async (request) => { try { return (await request.get(`${PHOTON}/api?q=Sacramento&limit=1`, { timeout: 5000 })).ok(); } catch { return false; } };
const open = async (page, extra = '') => {
  await page.goto(`/demo/?variant=day&basemap=/data/us/pieces.json&center=-98.5,39.8&zoom=4${extra}`);
  await page.waitForFunction(() => window.__mapIdle === true && !!window.__search, null, { timeout: 60_000 });
};
/** Type in the box, take the results, pick one, and report where the map landed and how long it took. */
const searchAndGo = (page, text, pick = 0) => page.evaluate(async ([q, i]) => {
  const { box } = window.__search;
  box.input.value = q;
  const t0 = performance.now();
  const results = await box.search(q);
  const answerMs = performance.now() - t0;
  const t1 = performance.now();
  const went = results.length > i ? await box.pick(i) : null;
  const slow = went?.ms > 1500 ? performance.getEntriesByType('resource').filter((e) => e.responseEnd > t1 && e.duration > 1000).map((e) => `${e.name.slice(-46)} ${Math.round(e.startTime - t1)}+${Math.round(e.duration)}`).slice(0, 6) : undefined;
  const c = window.__map.getCenter();
  return { results: results.map((r) => ({ name: r.name, detail: r.detail, lon: r.lon, lat: r.lat, kind: r.kind, source: r.source })),
    answerMs, jumpMs: went?.ms ?? null, slow, center: [c.lng, c.lat], zoom: window.__map.getZoom() };
}, [text, pick]);
const metres = (a, b) => { const R = 6371008.8, k = Math.PI / 180; const h = Math.sin((b[1] - a[1]) * k / 2) ** 2 + Math.cos(a[1] * k) * Math.cos(b[1] * k) * Math.sin((b[0] - a[0]) * k / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); };
const label = (r) => (r ? [r.name, r.detail].filter(Boolean).join(', ') : '(nothing found)');

async function runList(page, rows) {
  const out = [];
  for (const [typed, kind, lon, lat, must] of rows) {
    const first = await searchAndGo(page, typed);
    const top = first.results[0];
    const off = top ? Math.round(metres(first.center, [lon, lat])) : null;
    out.push({ typed, kind, result: label(top), source: top?.source ?? '', metresOff: off, allowed: WITHIN[kind], firstVisitMs: Math.round(first.jumpMs ?? -1), slowFirst: first.slow,
      correct: !!top && label(top).toLowerCase().includes(must.toLowerCase()) && off <= WITHIN[kind] });
  }
  // Second visit to each place: the browser already holds that part of the map.
  for (const row of out) {
    const again = await searchAndGo(page, row.typed);
    row.repeatVisitMs = Math.round(again.jumpMs ?? -1);
    if (again.slow) row.slowRepeat = again.slow;
  }
  return out;
}
const summary = (rows) => ({ searches: rows.length, correct: rows.filter((r) => r.correct).length,
  slowFirst: rows.filter((r) => !(r.firstVisitMs >= 0 && r.firstVisitMs < 3000)).map((r) => r.typed),
  slowRepeat: rows.filter((r) => !(r.repeatVisitMs >= 0 && r.repeatVisitMs < 1500)).map((r) => r.typed) });

test('known places: first result is right, the map lands on it, and the jump is quick', async ({ page, request }) => {
  test.setTimeout(20 * 60_000);
  test.skip(!(await photonUp(request)), 'Photon is not running');
  await open(page);
  const rows = await runList(page, SEARCHES);
  writeFileSync(`${OUT}/search-results.json`, JSON.stringify({ summary: summary(rows), rows }, null, 1));
  expect(rows.filter((r) => !r.correct).map((r) => `${r.typed} → ${r.result} (${r.metresOff} m off)`)).toEqual([]);
  expect(summary(rows).slowFirst, 'first visit over 3 s').toEqual([]);
  expect(summary(rows).slowRepeat, 'repeat visit over 1.5 s').toEqual([]);
  expect(rows.length).toBeGreaterThanOrEqual(25);
});

test('misspelled searches are found in the first three results', async ({ page, request }) => {
  test.setTimeout(10 * 60_000);
  test.skip(!(await photonUp(request)), 'Photon is not running');
  page.on('console', (m) => { if (m.type() === 'warning' && m.text().includes('Search failed')) console.log('SEARCHFAIL', m.text().slice(0, 400)); });
  await open(page);
  const rows = [];
  for (const [typed, lon, lat, must] of MISSPELLED) {
    const r = await searchAndGo(page, typed, 99); // look, do not go
    const at = r.results.slice(0, 3).findIndex((x) => label(x).toLowerCase().includes(must.toLowerCase()) && metres([x.lon, x.lat], [lon, lat]) < 3000);
    rows.push({ typed, wanted: must, firstThree: r.results.slice(0, 3).map(label), foundAt: at + 1, source: r.results[0]?.source ?? '' });
  }
  writeFileSync(`${OUT}/search-misspelled.json`, JSON.stringify(rows, null, 1));
  expect(rows.filter((r) => !r.foundAt).map((r) => `${r.typed} → ${r.firstThree.join(' | ')}`)).toEqual([]);
});

test('typed coordinates jump straight there', async ({ page }) => {
  await open(page, '&photon=off');
  const r = await searchAndGo(page, '38.58, -121.49');
  expect(r.results[0]).toMatchObject({ lon: -121.49, lat: 38.58, kind: 'coordinates' });
  expect(metres(r.center, [-121.49, 38.58])).toBeLessThan(5);
});

test('each keystroke is answered in under 150 ms (95 of 100)', async ({ page, request }) => {
  test.setTimeout(5 * 60_000);
  const up = await photonUp(request);
  await open(page, up ? '' : '&photon=off');
  const words = ['Sacramento', 'Union City', 'Golden Gat', 'Denver Colo', '1600 Penn', 'Fenway Par', 'Honolulu H', 'Mission Bl', 'Albuquerqu', 'Boston Mas'];
  const times = await page.evaluate(async (list) => {
    const out = [];
    for (const w of list) for (let i = 1; i <= w.length; i++) {
      const t0 = performance.now();
      await window.__search.engine.search(w.slice(0, i), { near: [-98.5, 39.8] });
      out.push(performance.now() - t0);
    }
    return out;
  }, words);
  const sorted = [...times].sort((a, b) => a - b);
  const p95 = sorted[Math.floor(sorted.length * 0.95) - 1];
  writeFileSync(`${OUT}/search-keystrokes.json`, JSON.stringify({ photon: up, keystrokes: times.length, p95: Math.round(p95), slowest: Math.round(sorted.at(-1)), median: Math.round(sorted[sorted.length >> 1]) }));
  expect(times.length).toBe(100);
  expect(p95).toBeLessThan(150);
});

test('with Photon off, the search files still answer places, streets and intersections', async ({ page }) => {
  test.setTimeout(10 * 60_000);
  await open(page, '&photon=off');
  const rows = await runList(page, [
    ...SEARCHES.filter((s) => s[1] === 'city' || s[1] === 'intersection'),
    ['Decoto Rd, Union City CA', 'street', -122.03, 37.59, 'Decoto'], ['Bourbon St, New Orleans, LA', 'street', -90.066, 29.958, 'Bourbon'],
    ['Sacremento', 'city', -121.4944, 38.5816, 'Sacramento'], ['Yosemite National Park', 'park', -119.55, 37.85, 'Yosemite'],
  ].map((s) => s));
  for (const r of rows) if (r.kind === 'street' || r.kind === 'park') { r.allowed = r.kind === 'street' ? 3000 : 40000; r.correct = r.result.includes(r.typed.split(/[ ,]/)[0]) && r.metresOff <= r.allowed; }
  writeFileSync(`${OUT}/search-files-only.json`, JSON.stringify({ summary: summary(rows), rows }, null, 1));
  expect(rows.every((r) => r.source === 'files' || r.result === '(nothing found)')).toBe(true);
  expect(rows.filter((r) => !r.correct).map((r) => `${r.typed} → ${r.result} (${r.metresOff} m off)`)).toEqual([]);
});

test('Photon finds 100 house addresses in the first three results', async ({ request }) => {
  test.setTimeout(10 * 60_000);
  test.skip(!(await photonUp(request)), 'Photon is not running');
  // The addresses come from Photon's own data (the house nearest two spots in each state capital), so this checks
  // that a typed address finds its house again; it is not a check against an outside address list.
  const rows = [];
  for (const [state, city, lon, lat] of CAPITALS) {
    let taken = 0;
    for (const [dx, dy] of [[0.004, 0.003], [-0.006, -0.004], [0.008, -0.006], [-0.003, 0.007], [0.012, 0.002], [-0.011, 0.004], [0.002, -0.012], [0.015, 0.011], [-0.016, -0.009], [0.006, 0.016]]) {
      if (rows.length >= 100 || taken >= 2) break;
      const rev = await (await request.get(`${PHOTON}/reverse?lon=${lon + dx}&lat=${lat + dy}&limit=5&layer=house&radius=1`)).json();
      const hit = rev.features?.find((f) => f.properties.housenumber && f.properties.street);
      if (hit) rev.features = [hit];
      const p = rev.features?.[0]?.properties;
      if (!p?.housenumber || !p.street) continue;
      const at = rev.features[0].geometry.coordinates;
      const typed = `${p.housenumber} ${p.street}, ${p.city ?? city}, ${state}`;
      const got = await (await request.get(`${PHOTON}/api?q=${encodeURIComponent(typed)}&limit=3`)).json();
      const found = got.features.findIndex((f) => metres(f.geometry.coordinates, at) <= 100) + 1;
      rows.push({ typed, foundAt: found });
      taken++;
    }
  }
  const ok = rows.filter((r) => r.foundAt).length;
  writeFileSync(`${OUT}/search-addresses.json`, JSON.stringify({ addresses: rows.length, found: ok, rows }, null, 1));
  expect(rows.length).toBeGreaterThanOrEqual(90);
  expect(ok / rows.length).toBeGreaterThanOrEqual(0.95);
});
