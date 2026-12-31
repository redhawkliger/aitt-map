#!/usr/bin/env node
// Proves the tools work before anyone trusts a score:  node map-review/selftest.mjs
// 1. A made-up map drawn right and wrong: the measuring must tell them apart.
// 2. A made-up street file: which crossings are signalized and which legs stop must come out right.
// 3. Made-up scores: the loop must keep a better round, undo a worse one, stop on a pass and stop when stalled.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { load, jagged, deltaE } from './lib/pixels.mjs';
import { readControl, compareControl } from './lib/control.mjs';

const here = path.dirname(fileURLToPath(import.meta.url)), read = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
let failed = 0; const check = (name, ok, got) => { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : `: got ${JSON.stringify(got)}`}`); };

// --- 1. the made-up map
const lib = path.dirname(createRequire(import.meta.url).resolve('maplibre-gl/dist/maplibre-gl.css')), types = { '.html': 'text/html', '.mjs': 'text/javascript', '.css': 'text/css' };
const server = http.createServer((q, s) => { const u = q.url.split('?')[0], f = u.startsWith('/maplibre/') ? path.join(lib, path.basename(u)) : path.join(here, 'selftest', 'index.html');
  fs.readFile(f, (e, b) => { s.writeHead(e ? 404 : 200, { 'content-type': types[path.extname(f)] ?? 'text/plain' }); s.end(b); }); });
await new Promise((r) => server.listen(8799, '127.0.0.1', r));
const code = await new Promise((r) => spawn(process.execPath, [path.join(here, 'capture.mjs'), 'selftest', '0'], { stdio: 'inherit' }).on('exit', r));
if (code) { console.error('FAILED: no pictures could be taken, so nothing was tested.'); process.exit(1); }
server.close();
const dir = path.join(here, 'rounds', 'selftest', '0'), f = read(path.join(dir, 'facts.json'));
const good = jagged(await load(path.join(dir, 'good.png'))), bad = jagged(await load(path.join(dir, 'bad.png')));
check('smooth map has no jagged squares', good.jagged === 0, good);
check('jagged map is caught', bad.jagged >= 5, bad);
check('the map itself says smoothing is on, then off', f.good.smoothing === true && f.bad.smoothing === false, [f.good.smoothing, f.bad.smoothing]);
check('a locked view is seen as locked', f.good.can.zoom && !f.good.can.pan && !f.good.can.turn, f.good.can);
check('a loose view is seen as loose', f.bad.can.pan && f.bad.can.turn, f.bad.can);
check('a crash outside the view is caught', f.good.marks.inView === 3 && f.bad.marks.inView === 2, [f.good.marks, f.bad.marks]);
check('color difference: black to white is 100, a color to itself 0', Math.abs(deltaE([0, 0, 0], [0, 0, 0])) < 0.001 && Math.abs(deltaE([255, 255, 255], [0, 0, 0]) - 100) < 0.1, deltaE([255, 255, 255], [0, 0, 0]));

// --- 2. a made-up street file, in metres around the test map's middle: Main is divided (two one-way halves 20 m apart) and
// signalized at Side, with a signal on each approach; Side stops at Park; First and Second are an all-way stop; Oak says nothing.
const osm = { elements: [] }, ids = new Map(); let next = 1;
const node = (key, e, n, tags) => { ids.set(key, next); osm.elements.push({ type: 'node', id: next++, lon: -118.3265 + e / 92400, lat: 33.9091 + n / 110540, ...(tags ? { tags } : {}) }); };
const way = (name, keys, tags = {}) => osm.elements.push({ type: 'way', id: next++, nodes: keys.map((k) => ids.get(k)), tags: { highway: 'residential', name, ...tags } });
const sig = (dir) => ({ highway: 'traffic_signals', ...(dir ? { 'traffic_signals:direction': dir } : {}) }), stop = (t) => ({ highway: 'stop', ...t });
node('n0', 10, -200); node('n1', 10, -16, sig()); node('nx', 10, 0); node('n2', 10, 200); node('s0', -10, 200); node('s1', -10, 16, sig()); node('sx', -10, 0); node('s2', -10, -200);
node('w0', -200, 0); node('w1', -26, 0, sig('forward')); node('e1', 26, 0, sig('backward')); node('eS', 88, 0, stop({ direction: 'forward' })); node('px', 100, 0); node('p0', 100, 100); node('p1', 100, -100); node('far', 101, 100);
node('a0', 300, 50); node('ax', 300, 0, stop({ stop: 'all' })); node('a1', 300, -50); node('b0', 250, 0); node('b1', 350, 0); node('o0', 500, 50); node('ox', 500, 0); node('o1', 500, -50); node('q0', 450, 0);
way('North Main Street', ['n0', 'n1', 'nx', 'n2'], { oneway: 'yes' }); way('North Main Street', ['s0', 's1', 'sx', 's2'], { oneway: 'yes' });
way('Side Street', ['w0', 'w1', 'sx', 'nx', 'e1', 'eS', 'px']); way('Park Avenue', ['p0', 'px', 'p1']);
way('First Street', ['a0', 'ax', 'a1']); way('Second Street', ['b0', 'ax', 'b1']); way('Oak Street', ['o0', 'ox', 'o1']); way('Elm Street', ['q0', 'ox']);
const { places } = readControl(osm), find = (w) => places.filter((p) => p.name.includes(w)), box = [-118.33, 33.907, -118.32, 33.911];
check('a divided road with four signals is one signalized intersection', find('Main').length === 1 && find('Main')[0].control === 'signal', find('Main'));
check('only the leg with the stop sign stops', find('Park')[0].stops.length === 1 && find('Park')[0].stops[0].name === 'Side Street', find('Park'));
check('an all-way stop has a sign on all four legs', find('First')[0].stops.length === 4, find('First')[0].stops.length);
check('a crossing with nothing in the data is counted as not said', find('Oak')[0].control === 'not said', find('Oak'));
const g = compareControl(places, f.good.control, box), b = compareControl(places, f.bad.control, box);
check('one signal and a right stop sign on the map pass', g.one === 1 && !g.many.length && !g.strays && g.wrong === 0 && g.matched === 1, g);
check('a signal on every approach and a stop sign on the wrong leg are caught', b.many.length === 1 && b.wrong === 1, b);

// --- 3. the loop's decisions, with invented reader answers in a temporary folder
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'map-review-')), eyes = read(path.join(here, 'scorecard.json')).checks.filter((c) => c.how === 'eyes').map((c) => c.id);
const round = (n, scores, free) => { const d = path.join(tmp, 'crashiq-drawings', String(n)); fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, 'read-all-a.json'), JSON.stringify({ reader: 'all', read: 'a', checks: Object.fromEntries(eyes.map((id) => [id, { score: scores[id] ?? scores.all, why: 'invented', faults: (scores[id] ?? scores.all) < 2 ? [{ free: free ?? 'yes' }] : [] }])) }));
  spawnSync(process.execPath, [path.join(here, 'score.mjs'), 'crashiq-drawings', String(n)], { env: { ...process.env, MAP_REVIEW_ROUNDS: tmp } }); return read(path.join(d, 'score.json')); };
const r0 = round(0, { all: 1 }), r1 = round(1, { all: 1, C4: 2 }), r2 = round(2, { all: 2, Q5: 0 });
check('the first round starts the count', r0.verdict === 'START' && r0.score === 50, r0);
check('a better round is kept', r1.verdict === 'KEEP' && r1.next === 'GO ON', [r1.verdict, r1.next]);
check('a round that breaks one thing is undone, even with a higher score', r2.verdict === 'UNDO' && r2.fell.includes('Q5') && r2.score > r1.score, [r2.verdict, r2.fell]);
const r3 = round(3, { all: 1, C4: 2 }); check('two rounds with no gain stop the loop', r3.next.includes('no gain'), r3.next);
fs.rmSync(path.join(tmp, 'crashiq-drawings'), { recursive: true });
const up = eyes.slice(0, 8), many = []; for (let n = 0; n <= 7; n++) many.push(round(n, { all: 1, ...Object.fromEntries(up.slice(0, n).map((id) => [id, 2])) }));
check('the loop goes on past five rounds while the score rises', many[6].verdict === 'KEEP' && many[6].next === 'GO ON', many.map((m) => [m.score, m.verdict, m.next]));
fs.rmSync(path.join(tmp, 'crashiq-drawings'), { recursive: true });
const d0 = round(0, { all: 2, C6: 1 }, 'no'); check("it stops when what is left needs data that isn't free", d0.next.includes("isn't free") || d0.passed, d0.next);
fs.rmSync(path.join(tmp, 'crashiq-drawings'), { recursive: true });
const e0 = round(0, { all: 2, C6: 1, Q4: 1 }); check('94 or less is not a pass', !e0.passed && e0.score < 95, e0.score);
fs.rmSync(tmp, { recursive: true });
console.log(failed ? `${failed} FAILED` : 'All passed.'); process.exit(failed ? 1 : 0);
