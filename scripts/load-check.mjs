// How fast does a map page open? Measured from the outside, in real Google Chrome with the graphics card on:
// the page is not changed and gets no test code, so the live site is measured as it is.
//
//   node scripts/load-check.mjs https://map.aitransportationtools.com/demo/
//   node scripts/load-check.mjs A=https://…/demo/ "B=https://…/demo/#15/33.9095/-118.3265" --summary docs/load-check-baseline.md
//   node scripts/load-check.mjs http://localhost:5198/demo/ --runs 3 --dry-run     (tries the script; numbers are worthless)
//
// For each address: 15 first visits (a new browser with an empty profile each time) and 15 repeat visits (that browser
// closed and opened again with the same profile). All times are milliseconds from the start of the page load.
//   First picture     the first frame the browser showed with a picture in it (the opening picture, or the live map)
//   Map can be moved  the press of the first short drag that moved the map. Drags are tried one after another from
//                     the start; a moved map is seen in the web address, where the map writes its view (a page
//                     that does not do that gives "not seen")
//   Code started      the page's main code file began to run                   (jsBootMs)
//   Header read       the first bytes of the map file had arrived              (pmtilesHeaderMs)
//   First piece in    the first map piece had arrived                          (firstTileMs)
//   First drawing     the first frame showing the live map                     (firstRenderMs)
// Before those four comes "Page answered": the first byte of the page itself (pageAnswerMs). A stall there is the
// line or the server, not the map. How each is read is in scripts/load-check-math.mjs. Raw runs go to data/load-check/ (not in git).
//
// The film rule: nothing is measured while a film is rendering on this computer. The script looks before each batch,
// between rounds and after the batch; a batch with a render in it is thrown away. It never stops another program.
import { chromium } from '@playwright/test';
import sharp from 'sharp';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LIMITS, verdict, overHardLimit, slowPhase, slowPhaseOfBatch, frameHasPicture, readFrames, viewInAddress,
  dragsThatWorked, tileDataStart, readNetwork, drawsInSoftware, summaryTable, phaseTable } from './load-check-math.mjs';

const WINDOW = { width: 1440, height: 900 };
const FILM = { width: 480, height: 300 }; // the frames are looked at small; that is enough to tell a picture from none
const DRAG_PX = 8;
const GIVE_UP_MS = 30_000; // a run that stalls is still recorded
const AFTER_MOVABLE_MS = 2500; // time for the live map to draw, and for the browser to keep what it downloaded
const RENDER_PROGRAMS = /^(blender|ffmpeg|fframes|aerender|afterfx|resolve|handbrake|handbrakecli|adobe premiere pro|adobe media encoder|unrealeditor|houdini|houdinifx|maya|3dsmax|cinema 4d|kdenlive|shotcut|melt)(\.exe)?$/i;
const GPU_BUSY_PERCENT = 30;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------------------------------------------- the film rule

function programsRunning() {
  try {
    if (process.platform === 'win32') {
      return execFileSync('tasklist', ['/fo', 'csv', '/nh'], { encoding: 'utf8' }).split('\n').map((l) => l.split('","')[0].replace(/^"/, '').trim()).filter(Boolean);
    }
    return execFileSync('ps', ['-A', '-o', 'comm='], { encoding: 'utf8' }).split('\n').map((l) => l.trim().split('/').pop()).filter(Boolean);
  } catch { return []; }
}
function gpuPercent() {
  try {
    const out = execFileSync('nvidia-smi', ['--query-gpu=utilization.gpu', '--format=csv,noheader,nounits'], { encoding: 'utf8' });
    return Math.max(...out.split('\n').map((l) => Number(l.trim())).filter(Number.isFinite));
  } catch { return null; } // no NVIDIA tool here: only the list of programs is checked
}
/** Is a film rendering? The graphics card is read three times and the quietest reading counts. */
async function renderRunning() {
  const programs = [...new Set(programsRunning().filter((p) => RENDER_PROGRAMS.test(p)))];
  const readings = [];
  for (let i = 0; i < 3; i++) { readings.push(gpuPercent()); if (i < 2) await sleep(400); }
  const gpu = readings.every((r) => r == null) ? null : Math.min(...readings.filter((r) => r != null));
  const why = [];
  if (programs.length) why.push(`${programs.join(', ')} is running`);
  if (gpu != null && gpu >= GPU_BUSY_PERCENT) why.push(`the graphics card is ${gpu}% busy`);
  return { busy: why.length > 0, why: why.join(' and '), gpu };
}

// ------------------------------------------------------------------------------------------------------- one visit

const tileStarts = new Map(); // map file address -> where its pieces begin
async function learnTileStart(url) {
  if (tileStarts.has(url)) return;
  tileStarts.set(url, null);
  try {
    const r = await fetch(url, { headers: { range: 'bytes=0-126' } });
    if (r.ok) tileStarts.set(url, tileDataStart(new Uint8Array(await r.arrayBuffer())));
  } catch { /* stays unknown: anything after the first bytes then counts as a piece */ }
}

const openBrowser = (profile, dryRun) => chromium.launchPersistentContext(profile, {
  channel: 'chrome', headless: dryRun, viewport: WINDOW,
  args: dryRun ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] : [],
});
const addressOf = async (cdp) => { const h = await cdp.send('Page.getNavigationHistory'); return h.entries[h.currentIndex].url; };
async function drag(page) {
  const x = WINDOW.width / 2, y = WINDOW.height / 2;
  await page.mouse.move(x, y);
  const sent = Date.now();
  await page.mouse.down();
  await page.mouse.move(x + DRAG_PX, y);
  await page.mouse.up();
  return sent;
}

/**
 * One visit that is not timed, before a batch: what the address looks like once the map has settled without being
 * touched (some maps write their view into it by themselves), and whether five drags are then counted as five.
 */
async function learnAddress(address, { dryRun }) {
  const profile = mkdtempSync(join(tmpdir(), 'load-check-'));
  const context = await openBrowser(profile, dryRun);
  try {
    const page = context.pages()[0] ?? await context.newPage();
    const cdp = await context.newCDPSession(page);
    await page.goto(address, { waitUntil: 'load', timeout: GIVE_UP_MS });
    await sleep(dryRun ? 6000 : 4000);
    const settled = await addressOf(cdp);
    for (let i = 0; i < 5; i++) { await drag(page); await sleep(60); }
    await sleep(600);
    const after = await addressOf(cdp);
    const counted = dragsThatWorked(settled, after, DRAG_PX);
    return { settled, counted, writesView: !!viewInAddress(after) };
  } finally {
    await context.close().catch(() => {});
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}

/** Opens the address once in a browser on this profile folder and returns what was measured. */
async function visit(address, profile, { dryRun }, settledAddress) {
  const context = await openBrowser(profile, dryRun);
  try {
    const page = context.pages()[0] ?? await context.newPage();
    const gpuName = await page.evaluate(() => {
      const gl = document.createElement('canvas').getContext('webgl');
      const info = gl?.getExtension('WEBGL_debug_renderer_info');
      return gl ? String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)) : '';
    });
    if (drawsInSoftware(gpuName) && !dryRun) throw Object.assign(new Error(`The browser draws in software ("${gpuName || 'no graphics'}"). Those numbers are worthless: stopped.`), { stop: true });

    const cdp = await context.newCDPSession(page);
    const here = address.split('#')[0];

    // The network, as the browser reports it. Requests made by the page's own code are marked (Code started).
    const requests = new Map();
    const byScript = [];
    await cdp.send('Network.enable');
    cdp.on('Network.requestWillBeSent', (e) => {
      let stack = e.initiator?.stack, from = '';
      while (stack && !from) { from = stack.callFrames?.find((f) => f.url)?.url ?? ''; stack = stack.parent; }
      if (e.initiator?.type === 'script' && from && from.split('#')[0] !== here) byScript.push({ url: e.request.url, at: e.wallTime * 1000 });
    });
    const settled = [];
    const note = (request, failed) => settled.push((async () => {
      const t = request.timing();
      const gap = (a, b) => (t[a] >= 0 && t[b] >= 0 ? Math.round(t[b] - t[a]) : undefined);
      const response = failed ? null : await request.response().catch(() => null);
      const sizes = failed ? null : await request.sizes().catch(() => null);
      requests.set(request, {
        url: request.url(), type: request.resourceType(), range: request.headers().range,
        start: t.startTime > 0 ? t.startTime : null, end: t.startTime > 0 && t.responseEnd >= 0 ? t.startTime + t.responseEnd : null,
        // where the time went: finding the server, connecting (of which the secure part), waiting for the first byte
        nameMs: gap('domainLookupStart', 'domainLookupEnd'), connectMs: gap('connectStart', 'connectEnd'), secureMs: gap('secureConnectionStart', 'connectEnd'),
        waitMs: gap('requestStart', 'responseStart'), firstByteMs: t.responseStart >= 0 ? Math.round(t.responseStart) : undefined,
        status: response?.status() ?? null, ok: !failed && !!response && response.status() < 400,
        bytes: sizes ? sizes.responseBodySize : null, kept: response?.fromServiceWorker() || undefined,
        failed: failed ? request.failure()?.errorText : undefined,
      });
    })());
    const asked = new Map(); // requests that were never answered stay in the log, marked
    page.on('request', (r) => asked.set(r, Date.now()));
    page.on('requestfinished', (r) => note(r, false));
    page.on('requestfailed', (r) => note(r, true));

    // The frames the browser shows, small, each with the time it was shown.
    const frames = [];
    const decoding = [];
    cdp.on('Page.screencastFrame', (f) => {
      cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
      decoding.push(sharp(Buffer.from(f.data, 'base64')).removeAlpha().raw().toBuffer({ resolveWithObject: true }).then(({ data, info }) => {
        frames.push({ at: f.metadata.timestamp * 1000, picture: frameHasPicture(data, info.width, info.height) });
      }).catch(() => {}));
    });
    await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 80, maxWidth: FILM.width, maxHeight: FILM.height, everyNthFrame: 1 });

    const startedAt = Date.now();
    await page.goto(address, { waitUntil: 'commit', timeout: GIVE_UP_MS }).catch(() => {}); // a page that never answers is a slow run, not a crash
    const giveUpAt = startedAt + GIVE_UP_MS;

    // Short drags, one after another from the start, until one moves the map. A drag on a page that is not ready
    // does nothing, so the first one that works marks the moment.
    // "Moved" is: the view in the address is no longer the one the untouched map settles at (learnAddress).
    const before = settledAddress ?? address;
    const downs = [];
    let seenAfter = -1, after = before;
    while (Date.now() < giveUpAt) {
      downs.push(await drag(page));
      after = await addressOf(cdp);
      const a = viewInAddress(before), b = viewInAddress(after);
      if (b && (!a || a.lon !== b.lon || a.lat !== b.lat)) { seenAfter = downs.length - 1; break; }
      await sleep(Date.now() - startedAt > 3000 ? 40 : 8); // a stalled page is not hammered
    }
    await sleep(450); // the map writes its address at most every 0.3 s: let the last drag arrive
    after = await addressOf(cdp);
    // The distance moved says how many drags worked, so which was the first: the address can lag behind the map.
    const worked = dragsThatWorked(before, after, DRAG_PX);
    const firstWorking = seenAfter < 0 ? -1 : (worked != null && worked >= 1 && worked <= downs.length ? downs.length - worked : seenAfter);

    await sleep(Math.max(0, Math.min(AFTER_MOVABLE_MS - 450, giveUpAt - Date.now())));
    while (Date.now() < giveUpAt && !frames.some((f) => f.picture && f.at >= startedAt)) await sleep(100); // nothing on screen yet
    await cdp.send('Page.stopScreencast').catch(() => {});
    await Promise.all(decoding);
    await Promise.all(settled);

    // What the browser itself recorded about the load: read only, after the fact.
    const own = await page.evaluate(() => new Promise((done) => {
      const nav = performance.getEntriesByType('navigation')[0];
      const paint = Object.fromEntries(performance.getEntriesByType('paint').map((p) => [p.name, Math.round(p.startTime)]));
      const out = { codeRan: null, timeOrigin: performance.timeOrigin, responseStart: nav && Math.round(nav.responseStart), domContentLoaded: nav && Math.round(nav.domContentLoadedEventEnd), load: nav && Math.round(nav.loadEventEnd), ...paint, largestPaint: null, largestPaintOf: null };
      try { // the browser notes every piece of code that kept the page busy: when the page's own files began to run
        new PerformanceObserver((list) => {
          const ran = list.getEntries().flatMap((f) => f.scripts ?? []).filter((s) => /^(classic|module)-script$/.test(s.invokerType) && s.sourceURL && s.sourceURL.split('#')[0] !== location.href.split('#')[0]);
          ran.sort((a, b) => b.duration - a.duration);
          if (ran[0]) out.codeRan = { at: Math.round(ran[0].executionStart || ran[0].startTime), tookMs: Math.round(ran[0].duration), file: ran[0].sourceURL.split('/').pop() };
        }).observe({ type: 'long-animation-frame', buffered: true });
      } catch { /* an older browser: the first request made by the code is used */ }
      try {
        new PerformanceObserver((list) => {
          const first = list.getEntries()[0];
          if (first) { out.largestPaint = Math.round(first.startTime); out.largestPaintOf = first.element?.tagName ?? null; }
          done(out);
        }).observe({ type: 'largest-contentful-paint', buffered: true });
      } catch { done(out); }
      setTimeout(() => done(out), 300);
    })).catch(() => null);
    const origin = own?.timeOrigin ?? startedAt;

    for (const [r, at] of asked) if (!requests.has(r)) requests.set(r, { url: r.url(), type: r.resourceType(), range: r.headers().range, start: at, end: null, status: null, ok: false, neverAnswered: true });
    const list = [...requests.values()].map((r) => ({ ...r, startMs: r.start == null ? null : Math.round(r.start - origin), endMs: r.end == null ? null : Math.round(r.end - origin) }))
      .map(({ start, end, ...r }) => r).sort((a, b) => a.startMs - b.startMs);
    for (const url of new Set(list.filter((r) => /\.pmtiles(\?|$)/.test(r.url)).map((r) => r.url.split('?')[0]))) await learnTileStart(url);
    const firstByScript = byScript.length ? Math.min(...byScript.map((s) => s.at)) - origin : null;
    const net = readNetwork(list, (url) => tileStarts.get(url) ?? null);
    // Code started: the browser's own note of when the page's main file began to run; without one, the first request
    // the code made (a little late: the code runs for a moment before it asks for anything).
    net.jsBootMs = own?.codeRan ? own.codeRan.at : (firstByScript != null ? Math.round(firstByScript) : null);
    const jsBootHow = own?.codeRan ? 'main file began to run' : (firstByScript != null ? 'first request made by the code' : 'not seen');
    const film = readFrames(frames.sort((a, b) => a.at - b.at).map((f) => ({ ms: Math.round(f.at - origin), picture: f.picture })), net.jsBootMs);

    const run = {
      pictureMs: film.pictureMs,
      movableMs: firstWorking < 0 ? null : Math.round(downs[firstWorking] - origin),
      pageAnswerMs: own?.responseStart ?? null, ...net, firstRenderMs: film.firstRenderMs,
      hadReadyPicture: film.hadReadyPicture, jsBootHow, firstRequestByCodeMs: firstByScript == null ? null : Math.round(firstByScript),
      firstDragMs: downs.length ? Math.round(downs[0] - origin) : null, drags: downs.length, dragsWorked: worked,
      movableHow: firstWorking < 0 ? 'no drag moved the map' : (firstWorking === seenAfter && worked == null ? 'first drag after which the address changed' : 'counted back from the distance moved'),
      frames: frames.length, requests: list.length, bytes: list.reduce((n, r) => n + Math.max(0, r.bytes ?? 0), 0), browser: own, gpuName,
    };
    const slow = overHardLimit(run);
    return { run, network: slow ? list : null, screenshot: slow ? await page.screenshot().catch(() => null) : null };
  } finally {
    await context.close().catch(() => {});
  }
}

// --------------------------------------------------------------------------------------------------------- batches

function readArguments(argv) {
  const o = { addresses: [], runs: 15, out: 'data/load-check', summary: null, dryRun: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--runs') o.runs = Number(argv[++i]);
    else if (a === '--out') o.out = argv[++i];
    else if (a === '--summary') o.summary = argv[++i];
    else if (a === '--dry-run') o.dryRun = true;
    else if (/^[A-Za-z0-9_-]+=https?:/.test(a)) o.addresses.push({ label: a.slice(0, a.indexOf('=')), url: a.slice(a.indexOf('=') + 1) });
    else if (/^https?:/.test(a)) o.addresses.push({ label: String.fromCharCode(65 + o.addresses.length), url: a });
    else throw new Error(`Not understood: ${a}`);
  }
  if (!o.addresses.length || !(o.runs >= 1)) throw new Error('Usage: node scripts/load-check.mjs <address> [more addresses] [--runs 15] [--summary file.md] [--dry-run]');
  return o;
}

async function main() {
  const o = readArguments(process.argv.slice(2));
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
  const folder = join(o.out, stamp + (o.dryRun ? '-dry-run' : ''));
  mkdirSync(folder, { recursive: true });
  const kept = [];
  const waiting = [];
  let gpuName = null;

  for (const { label, url } of o.addresses) {
    const start = await renderRunning();
    if (start.busy && !o.dryRun) { console.log(`${label}: not measured, ${start.why}.`); waiting.push(label); continue; }
    console.log(`${label}: ${url}\n   ${o.runs} first visits and ${o.runs} repeat visits${start.gpu == null ? '' : `, graphics card ${start.gpu}% busy before`}`);
    const learnt = await learnAddress(url, o);
    if (!learnt.writesView) console.log('   This page does not write the map\'s view into its address: "map can be moved" cannot be seen from outside.');
    else if (learnt.counted !== 5) console.log(`   Careful: 5 test drags were counted as ${learnt.counted}; "map can be moved" may be off by a drag or two.`);
    const runs = { first: [], repeat: [] };
    let spoiled = null;
    for (let n = 1; n <= o.runs && !spoiled; n++) {
      const profile = mkdtempSync(join(tmpdir(), 'load-check-'));
      try {
        for (const kind of ['first', 'repeat']) {
          const { run, network, screenshot } = await visit(url, profile, o, learnt.settled);
          gpuName ??= run.gpuName;
          run.n = n;
          if (network) {
            run.slowPhase = slowPhase(run);
            const name = `${label}-${kind}-${String(n).padStart(2, '0')}`;
            writeFileSync(join(folder, `${name}-network.json`), JSON.stringify({ url, kind, run, network }, null, 1));
            if (screenshot) writeFileSync(join(folder, `${name}.png`), screenshot);
          }
          runs[kind].push(run);
          console.log(`   ${String(n).padStart(2)} ${kind.padEnd(6)} picture ${run.pictureMs ?? 'not seen'}  movable ${run.movableMs ?? 'not seen'}  page ${run.pageAnswerMs ?? '-'}  code ${run.jsBootMs ?? '-'}  header ${run.pmtilesHeaderMs ?? '-'}  piece ${run.firstTileMs ?? '-'}  drawing ${run.firstRenderMs ?? '-'}${network ? `   OVER 3 s, slow phase: ${run.slowPhase ? `${run.slowPhase.phase} (${run.slowPhase.tookMs} ms)` : 'not seen'}` : ''}`);
        }
      } finally {
        rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      }
      const now = await renderRunning();
      if (now.busy && !o.dryRun) spoiled = now.why;
    }
    writeFileSync(join(folder, `${label}-runs.json`), JSON.stringify({ label, url, date: new Date().toISOString(), gpuName, dryRun: o.dryRun, thrownAway: spoiled, learnt, runs }, null, 1));
    if (spoiled) { console.log(`${label}: batch thrown away, ${spoiled}.`); waiting.push(label); continue; }
    for (const kind of ['first', 'repeat']) kept.push({ label, url, verdict: verdict(runs[kind], kind), slow: slowPhaseOfBatch(runs[kind]) });
  }

  const date = new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10); // the date here, not in Greenwich
  const text = [
    `# Load check, ${date}`, '',
    'Real Google Chrome, visible window 1440 by 900, graphics card on. Milliseconds from the start of the page load.',
    `Limits are for the middle value: first visit picture ${LIMITS.first.picture}, movable ${LIMITS.first.movable}; repeat visit picture ${LIMITS.repeat.picture}, movable ${LIMITS.repeat.movable}. Any run over ${LIMITS.hard} fails.`, '',
    ...o.addresses.map((a) => `- ${a.label}: ${a.url}`), '',
    summaryTable(kept), '', 'The page\'s first byte and the four phases, middle / slowest ("not seen": nothing on the network, the browser had it kept):', '', phaseTable(kept), '',
    ...(waiting.length ? [`Not measured (a film was rendering): ${waiting.join(', ')}.`, ''] : []),
  ].join('\n');
  console.log(`\nGraphics card: ${gpuName ?? 'not read'}\n\n${text}`);
  writeFileSync(join(folder, 'summary.md'), `${text}\nGraphics card: ${gpuName ?? 'not read'}\n`);
  if (o.dryRun) { console.log('Dry run: software drawing, the numbers mean nothing and no summary was written.'); return; }
  if (o.summary && kept.length) writeFileSync(o.summary, text);
  console.log(`Raw runs: ${folder}`);
  if (waiting.length) process.exitCode = 2;
  else if (kept.some((b) => !b.verdict.pass)) process.exitCode = 1;
}

main().catch((e) => { console.error(e.stop ? e.message : e); process.exit(3); });
