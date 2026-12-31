#!/usr/bin/env node
// Proves the tools work before anyone trusts a score:  node map-review/selftest.mjs
// 1. A made-up map drawn right and wrong: the measuring must tell them apart.
// 2. Made-up scores: the loop must keep a better round, undo a worse one, stop on a pass and stop when stalled.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { load, jagged, deltaE } from './lib/pixels.mjs';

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

// --- 2. the loop's decisions, with invented reader answers in a temporary folder
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'map-review-')), eyes = read(path.join(here, 'scorecard.json')).checks.filter((c) => c.how === 'eyes').map((c) => c.id);
const round = (n, scores) => { const d = path.join(tmp, 'crashiq-drawings', String(n)); fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, 'read-all-a.json'), JSON.stringify({ reader: 'all', read: 'a', checks: Object.fromEntries(eyes.map((id) => [id, { score: scores[id] ?? scores.all, why: 'invented' }])) }));
  spawnSync(process.execPath, [path.join(here, 'score.mjs'), 'crashiq-drawings', String(n)], { env: { ...process.env, MAP_REVIEW_ROUNDS: tmp } }); return read(path.join(d, 'score.json')); };
const r0 = round(0, { all: 1 }), r1 = round(1, { all: 1, C4: 2 }), r2 = round(2, { all: 2, Q5: 0 });
check('the first round starts the count', r0.verdict === 'START' && r0.score === 50, r0);
check('a better round is kept', r1.verdict === 'KEEP' && r1.next === 'GO ON', [r1.verdict, r1.next]);
check('a round that breaks one thing is undone, even with a higher score', r2.verdict === 'UNDO' && r2.fell.includes('Q5') && r2.score > r1.score, [r2.verdict, r2.fell]);
const r3 = round(3, { all: 1, C4: 2 }); check('two rounds with no gain stop the loop', r3.next.includes('rounds gained under'), r3.next);
fs.rmSync(tmp, { recursive: true });
console.log(failed ? `${failed} FAILED` : 'All passed.'); process.exit(failed ? 1 : 0);
