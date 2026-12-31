// The arithmetic of the load check (scripts/load-check.mjs), kept apart so it can be tested without a browser.
// All times are milliseconds from the start of the page load.

/** Pass limits. The middle value of a batch must be within picture and movable; no single run may pass `hard`. */
export const LIMITS = {
  first: { picture: 500, movable: 1000 },
  repeat: { picture: 150, movable: 500 },
  hard: 3000,
};
/** The four phases, in the order a map opens. */
export const PHASES = ['jsBootMs', 'pmtilesHeaderMs', 'firstTileMs', 'firstRenderMs'];
/** What comes before them: the first byte of the page itself. A stall there is not the map's. */
export const STEPS = ['pageAnswerMs', ...PHASES];
const MEASURES = ['pictureMs', 'movableMs', ...STEPS];

const numbers = (values) => values.filter((v) => typeof v === 'number' && Number.isFinite(v));

/** The middle value: half the runs were faster, half slower. Values that were not measured are left out. */
export function middle(values) {
  const v = numbers(values).sort((a, b) => a - b);
  if (!v.length) return null;
  const half = v.length >> 1;
  return Math.round(v.length % 2 ? v[half] : (v[half - 1] + v[half]) / 2);
}

/** The slowest value. */
export function slowest(values) {
  const v = numbers(values);
  return v.length ? Math.round(Math.max(...v)) : null;
}

/** A run breaks the 3 second rule when anything measured took longer, or the picture or a working drag never came. */
export function overHardLimit(run, hard = LIMITS.hard) {
  if (run.pictureMs == null || run.movableMs == null) return true;
  return MEASURES.some((m) => typeof run[m] === 'number' && run[m] > hard);
}

/**
 * Which step took the longest in one run: the time from the step before it (or from the start) to its own end.
 * The steps are the page's first byte and the four phases, taken in the order they really happened; one that was
 * not seen is left out.
 */
export function slowPhase(run) {
  const seen = STEPS.filter((p) => typeof run[p] === 'number').sort((a, b) => run[a] - run[b]);
  let worst = null;
  let before = 0;
  for (const p of seen) {
    const took = run[p] - before;
    if (!worst || took > worst.tookMs) worst = { phase: p, tookMs: Math.round(took) };
    before = run[p];
  }
  return worst;
}

/** Middle, slowest and pass or fail for one batch of runs of one kind ('first' or 'repeat'). */
export function verdict(runs, kind, limits = LIMITS) {
  const row = (measure, limit) => {
    const values = runs.map((r) => r[measure]);
    const mid = middle(values);
    return { middle: mid, slowest: slowest(values), limit, pass: mid != null && mid <= limit };
  };
  const picture = row('pictureMs', limits[kind].picture);
  const movable = row('movableMs', limits[kind].movable);
  const over = runs.filter((r) => overHardLimit(r, limits.hard)).length;
  const phases = Object.fromEntries(STEPS.map((p) => [p, { middle: middle(runs.map((r) => r[p])), slowest: slowest(runs.map((r) => r[p])) }]));
  return { kind, runs: runs.length, picture, movable, phases, over, pass: runs.length > 0 && picture.pass && movable.pass && over === 0 };
}

/** The phase with the largest middle time of its own, over a batch. */
export function slowPhaseOfBatch(runs) {
  const mid = Object.fromEntries(STEPS.map((p) => [p, middle(runs.map((r) => r[p]))]));
  return slowPhase(mid);
}

/**
 * Is there a picture in this frame, or one flat colour? Looks at the middle of the frame (buttons and panels sit
 * at the edges) and counts the pixels that are not the commonest colour. A pale map has colours close together, so
 * a pixel counts as soon as one of its three values is more than `apart` from that colour.
 * @param {Uint8Array} rgb three bytes a pixel, row by row
 */
export function frameHasPicture(rgb, width, height, { share = 0.03, apart = 10 } = {}) {
  const x0 = Math.floor(width * 0.2), x1 = Math.ceil(width * 0.8);
  const y0 = Math.floor(height * 0.2), y1 = Math.ceil(height * 0.8);
  // the commonest shade, coarsely, then the average colour of the pixels in it
  const shades = new Map();
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (y * width + x) * 3;
      const key = ((rgb[i] >> 4) << 8) | ((rgb[i + 1] >> 4) << 4) | (rgb[i + 2] >> 4);
      const s = shades.get(key) ?? shades.set(key, [0, 0, 0, 0]).get(key);
      s[0]++; s[1] += rgb[i]; s[2] += rgb[i + 1]; s[3] += rgb[i + 2];
    }
  }
  let top = null;
  for (const s of shades.values()) if (!top || s[0] > top[0]) top = s;
  if (!top) return false;
  const [r, g, b] = [top[1] / top[0], top[2] / top[0], top[3] / top[0]];
  let total = 0, other = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (y * width + x) * 3;
      total++;
      if (Math.abs(rgb[i] - r) > apart || Math.abs(rgb[i + 1] - g) > apart || Math.abs(rgb[i + 2] - b) > apart) other++;
    }
  }
  return other / total >= share;
}

/**
 * From the frames of one run: when something was first on screen, and when the live map was first drawn.
 * A ready-made picture and the live map look alike, so the live map counts from the first frame with a picture after
 * the screen went flat again (the picture was taken away). If it never went flat, the first picture is the map,
 * unless it was there before the page's code started: then it was ready-made, and the map behind it was not seen.
 * @param {{ms: number, picture: boolean}[]} frames in time order, ms from the start of the page load
 * @param {number|null} [codeStartedMs] when the page's code began to run, if known
 */
export function readFrames(frames, codeStartedMs = null) {
  const shown = frames.filter((f) => f.ms >= 0);
  const first = shown.findIndex((f) => f.picture);
  if (first < 0) return { pictureMs: null, firstRenderMs: null, hadReadyPicture: false };
  const gap = shown.findIndex((f, i) => i > first && !f.picture);
  if (gap < 0) {
    const ready = codeStartedMs != null && shown[first].ms < codeStartedMs;
    return { pictureMs: shown[first].ms, firstRenderMs: ready ? null : shown[first].ms, hadReadyPicture: ready };
  }
  const again = shown.findIndex((f, i) => i > gap && f.picture);
  return { pictureMs: shown[first].ms, firstRenderMs: again < 0 ? null : shown[again].ms, hadReadyPicture: true };
}

/** The view in a web address written as #zoom/lat/lon, or null. */
export function viewInAddress(address) {
  const hash = String(address ?? '').split('#')[1];
  if (!hash) return null;
  const [zoom, lat, lon] = hash.split('&')[0].split('/').map(Number);
  return [zoom, lat, lon].every(Number.isFinite) ? { zoom, lat, lon } : null;
}

/**
 * How many sideways drags of `stepPx` moved the map between two addresses (the map writes its view into the address).
 * Dragging right moves the map's middle west. Null when either address has no view.
 */
export function dragsThatWorked(before, after, stepPx) {
  const a = viewInAddress(before), b = viewInAddress(after);
  if (!a || !b) return null;
  const pxPerDegree = (512 * 2 ** b.zoom) / 360;
  return Math.round(((a.lon - b.lon) * pxPerDegree) / stepPx);
}

/** Where the map pieces begin in a PMTiles file, read from its first bytes. Null if it is not one. */
export function tileDataStart(headerBytes) {
  const b = headerBytes instanceof Uint8Array ? headerBytes : new Uint8Array(headerBytes);
  if (b.length < 64 || String.fromCharCode(...b.subarray(0, 7)) !== 'PMTiles') return null;
  return Number(new DataView(b.buffer, b.byteOffset, b.byteLength).getBigUint64(56, true));
}

/** The first byte a request asked for ("bytes=100-199" gives 100), or null. */
export function rangeStart(range) {
  const m = /bytes=(\d+)-/.exec(range ?? '');
  return m ? Number(m[1]) : null;
}

/**
 * The network side of the phases, from the list of requests of one run.
 * @param {{url: string, range?: string, startMs: number, endMs?: number, ok?: boolean, byScript?: boolean}[]} requests
 * @param {(url: string) => number|null} tileStartOf where the pieces begin in a map file, if known
 */
export function readNetwork(requests, tileStartOf = () => null) {
  const done = requests.filter((r) => r.ok && typeof r.endMs === 'number').sort((a, b) => a.endMs - b.endMs);
  const mapFile = (r) => /\.pmtiles(\?|$)/.test(r.url);
  const piece = (r) => {
    if (/\/\d+\/\d+\/\d+\.(pbf|mvt|png|jpe?g|webp)(\?|$)/.test(r.url)) return true;
    if (!mapFile(r)) return false;
    const from = rangeStart(r.range);
    const start = tileStartOf(r.url.split('?')[0]);
    return from != null && (start != null ? from >= start : from > 0);
  };
  const byScript = requests.filter((r) => r.byScript).sort((a, b) => a.startMs - b.startMs)[0];
  const header = done.find((r) => mapFile(r) && rangeStart(r.range) === 0);
  const tile = done.find(piece);
  const ms = (r, at) => (r ? Math.round(r[at]) : null);
  return { jsBootMs: ms(byScript, 'startMs'), pmtilesHeaderMs: ms(header, 'endMs'), firstTileMs: ms(tile, 'endMs') };
}

/** Does the browser's graphics name say it draws in software? Those numbers are worthless. */
export function drawsInSoftware(gpuName) {
  return !gpuName || /swiftshader|software|llvmpipe|basic render|warp/i.test(gpuName);
}

const cell = (v) => (v == null ? 'not seen' : String(v));

/** The summary as a Markdown table: one row per address and kind of visit. */
export function summaryTable(batches) {
  const lines = [
    '| Address | Visit | First picture: middle / slowest (limit) | Map can be moved: middle / slowest (limit) | Over 3 s | Result |',
    '|---|---|---|---|---|---|',
  ];
  for (const { label, verdict: v } of batches) {
    lines.push(`| ${label} | ${v.kind} | ${cell(v.picture.middle)} / ${cell(v.picture.slowest)} (${v.picture.limit}) | ${cell(v.movable.middle)} / ${cell(v.movable.slowest)} (${v.movable.limit}) | ${v.over} of ${v.runs} | ${v.pass ? 'pass' : 'FAIL'} |`);
  }
  return lines.join('\n');
}

/** The page's first byte and the four phases as a Markdown table, middle / slowest. */
export function phaseTable(batches) {
  const lines = [
    '| Address | Visit | Page answered | Code started | Map file header read | First map piece in | First map drawing | Longest step |',
    '|---|---|---|---|---|---|---|---|',
  ];
  for (const { label, verdict: v, slow } of batches) {
    const p = STEPS.map((name) => `${cell(v.phases[name].middle)} / ${cell(v.phases[name].slowest)}`);
    lines.push(`| ${label} | ${v.kind} | ${p.join(' | ')} | ${slow ? `${slow.phase} (${slow.tookMs})` : 'not seen'} |`);
  }
  return lines.join('\n');
}
