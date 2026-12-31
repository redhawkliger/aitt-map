import { describe, it, expect } from 'vitest';
import { LIMITS, middle, slowest, overHardLimit, slowPhase, slowPhaseOfBatch, verdict, frameHasPicture, readFrames,
  viewInAddress, dragsThatWorked, tileDataStart, rangeStart, readNetwork, drawsInSoftware, summaryTable } from '../../scripts/load-check-math.mjs';

const run = (pictureMs, movableMs, more = {}) => ({ pictureMs, movableMs, ...more });

describe('load check: middle and slowest value', () => {
  it('the middle of an odd count is the one in the middle, whatever the order', () => {
    expect(middle([900, 100, 300])).toBe(300);
    expect(middle([5])).toBe(5);
  });
  it('the middle of an even count is halfway between the two in the middle', () => {
    expect(middle([100, 200, 300, 1000])).toBe(250);
    expect(middle([1, 2])).toBe(2); // 1.5, rounded to whole milliseconds
  });
  it('one very slow run does not move the middle, but it is the slowest', () => {
    const fifteen = [...Array(14).fill(250), 22000];
    expect(middle(fifteen)).toBe(250);
    expect(slowest(fifteen)).toBe(22000);
  });
  it('values that were not measured are left out; nothing measured gives null', () => {
    expect(middle([null, 400, undefined, 200, NaN])).toBe(300);
    expect(slowest([null, 400, undefined, 200])).toBe(400);
    expect(middle([])).toBeNull();
    expect(slowest([null])).toBeNull();
  });
  it('does not change the list it is given', () => {
    const list = [3, 1, 2];
    middle(list);
    expect(list).toEqual([3, 1, 2]);
  });
});

describe('load check: the 3 second rule', () => {
  it('a run at 3000 passes, one millisecond more does not', () => {
    expect(overHardLimit(run(200, 3000))).toBe(false);
    expect(overHardLimit(run(200, 3001))).toBe(true);
    expect(overHardLimit(run(3001, 400))).toBe(true);
  });
  it('a slow phase breaks the rule too', () => {
    expect(overHardLimit(run(200, 400, { firstRenderMs: 3500 }))).toBe(true);
    expect(overHardLimit(run(200, 400, { firstRenderMs: 900, firstTileMs: null }))).toBe(false);
  });
  it('a picture that never came, or a map that never moved, breaks it', () => {
    expect(overHardLimit(run(null, 400))).toBe(true);
    expect(overHardLimit(run(200, null))).toBe(true);
  });
});

describe('load check: pass or fail', () => {
  const batch = (n, pictureMs, movableMs) => Array.from({ length: n }, () => run(pictureMs, movableMs));
  it('the limits are the ones agreed', () => {
    expect(LIMITS).toEqual({ first: { picture: 500, movable: 1000 }, repeat: { picture: 150, movable: 500 }, hard: 3000 });
  });
  it('a first visit passes at the limits exactly', () => {
    const v = verdict(batch(15, 500, 1000), 'first');
    expect(v.pass).toBe(true);
    expect(v.picture).toEqual({ middle: 500, slowest: 500, limit: 500, pass: true });
    expect(v.movable).toEqual({ middle: 1000, slowest: 1000, limit: 1000, pass: true });
  });
  it('a first visit fails when the middle picture time is over 500, or the middle movable time over 1000', () => {
    expect(verdict(batch(15, 501, 600), 'first').pass).toBe(false);
    expect(verdict(batch(15, 300, 1001), 'first').pass).toBe(false);
  });
  it('a repeat visit has its own, tighter limits', () => {
    expect(verdict(batch(15, 150, 500), 'repeat').pass).toBe(true);
    expect(verdict(batch(15, 151, 500), 'repeat').picture.pass).toBe(false);
    expect(verdict(batch(15, 150, 501), 'repeat').movable.pass).toBe(false);
    expect(verdict(batch(15, 300, 600), 'first').pass).toBe(true); // the same times pass as a first visit
    expect(verdict(batch(15, 300, 600), 'repeat').pass).toBe(false);
  });
  it('one run over 3 seconds fails the batch even when the middle is fine', () => {
    const v = verdict([...batch(14, 250, 410), run(250, 22000)], 'first');
    expect(v.picture.pass).toBe(true);
    expect(v.movable).toMatchObject({ middle: 410, slowest: 22000, pass: true });
    expect(v.over).toBe(1);
    expect(v.pass).toBe(false);
  });
  it('a slowest run under 3 seconds but over the limit does not fail: the limit is for the middle', () => {
    const v = verdict([...batch(14, 250, 410), run(900, 2900)], 'first');
    expect(v.over).toBe(0);
    expect(v.pass).toBe(true);
  });
  it('no runs at all is a fail, not a pass', () => {
    expect(verdict([], 'first').pass).toBe(false);
  });
  it('gives the middle and slowest of each phase', () => {
    const v = verdict([run(1, 2, { jsBootMs: 100, firstTileMs: null }), run(1, 2, { jsBootMs: 300, firstTileMs: 700 })], 'first');
    expect(v.phases.jsBootMs).toEqual({ middle: 200, slowest: 300 });
    expect(v.phases.firstTileMs).toEqual({ middle: 700, slowest: 700 });
    expect(v.phases.firstRenderMs).toEqual({ middle: null, slowest: null });
  });
  it('the summary table prints the limit next to the result', () => {
    const table = summaryTable([{ label: 'A', verdict: verdict(batch(15, 250, 410), 'first') }, { label: 'A', verdict: verdict(batch(15, 250, 3410), 'repeat') }]);
    expect(table).toContain('| A | first | 250 / 250 (500) | 410 / 410 (1000) | 0 of 15 | pass |');
    expect(table).toContain('| A | repeat | 250 / 250 (150) | 3410 / 3410 (500) | 15 of 15 | FAIL |');
  });
});

describe('load check: which phase was slow', () => {
  it('names the phase with the longest time of its own, not the last one', () => {
    expect(slowPhase({ jsBootMs: 200, pmtilesHeaderMs: 21500, firstTileMs: 21700, firstRenderMs: 22000 })).toEqual({ phase: 'pmtilesHeaderMs', tookMs: 21300 });
    expect(slowPhase({ jsBootMs: 2500, pmtilesHeaderMs: 2600, firstTileMs: 2700, firstRenderMs: 3100 })).toEqual({ phase: 'jsBootMs', tookMs: 2500 });
  });
  it('takes the phases in the order they happened, and leaves out one that was not seen', () => {
    // the page asked for the map file before its code started
    expect(slowPhase({ jsBootMs: 400, pmtilesHeaderMs: 150, firstTileMs: null, firstRenderMs: 1500 })).toEqual({ phase: 'firstRenderMs', tookMs: 1100 });
    expect(slowPhase({})).toBeNull();
  });
  it('a wait for the page itself is named as such, not blamed on the map code', () => {
    expect(slowPhase({ pageAnswerMs: 19079, jsBootMs: 19257, pmtilesHeaderMs: 19411, firstTileMs: 19363, firstRenderMs: 20037 })).toEqual({ phase: 'pageAnswerMs', tookMs: 19079 });
    expect(overHardLimit(run(200, 400, { pageAnswerMs: 3200 }))).toBe(true);
  });
  it('over a batch it uses the middle of each phase', () => {
    const runs = [{ jsBootMs: 100, firstRenderMs: 500 }, { jsBootMs: 120, firstRenderMs: 700 }, { jsBootMs: 9000, firstRenderMs: 9300 }];
    expect(slowPhaseOfBatch(runs)).toEqual({ phase: 'firstRenderMs', tookMs: 580 });
  });
});

describe('load check: reading the frames', () => {
  const flat = (w, h, [r, g, b]) => { const p = new Uint8Array(w * h * 3); for (let i = 0; i < p.length; i += 3) { p[i] = r; p[i + 1] = g; p[i + 2] = b; } return p; };
  it('one flat colour is not a picture, even with a little noise', () => {
    const p = flat(40, 30, [11, 13, 16]);
    for (let i = 0; i < p.length; i += 7) p[i] += 3;
    expect(frameHasPicture(p, 40, 30)).toBe(false);
    expect(frameHasPicture(flat(40, 30, [255, 255, 255]), 40, 30)).toBe(false);
  });
  it('a flat colour on the edge of two shades is still flat', () => {
    const p = flat(40, 30, [15, 15, 15]);
    for (let i = 0; i < p.length; i += 6) { p[i] = 16; p[i + 1] = 16; p[i + 2] = 16; }
    expect(frameHasPicture(p, 40, 30)).toBe(false);
  });
  it('roads across the middle are a picture', () => {
    const p = flat(40, 30, [240, 236, 228]);
    for (let x = 0; x < 40; x++) for (const y of [12, 13, 18]) { const i = (y * 40 + x) * 3; p[i] = 120; p[i + 1] = 120; p[i + 2] = 120; }
    expect(frameHasPicture(p, 40, 30)).toBe(true);
  });
  it('a pale map, its colours close together, is a picture', () => {
    const p = flat(40, 30, [0xe8, 0xe8, 0xe8]);
    for (let x = 0; x < 40; x++) for (const y of [12, 13, 18]) { const i = (y * 40 + x) * 3; p[i] = 255; p[i + 1] = 255; p[i + 2] = 255; }
    expect(frameHasPicture(p, 40, 30)).toBe(true);
  });
  it('buttons at the edge alone are not a picture', () => {
    const p = flat(40, 30, [11, 13, 16]);
    for (let y = 0; y < 5; y++) for (let x = 0; x < 6; x++) { const i = (y * 40 + x) * 3; p[i] = 255; p[i + 1] = 255; p[i + 2] = 255; }
    expect(frameHasPicture(p, 40, 30)).toBe(false);
  });
  const f = (ms, picture) => ({ ms, picture });
  it('with no ready-made picture, the first picture is the first map drawing', () => {
    expect(readFrames([f(-20, false), f(16, false), f(600, false), f(617, true), f(634, true)])).toEqual({ pictureMs: 617, firstRenderMs: 617, hadReadyPicture: false });
  });
  it('with a ready-made picture, the map drawing is the first picture after the screen went flat again', () => {
    expect(readFrames([f(16, false), f(250, true), f(270, true), f(290, false), f(600, false), f(900, true)])).toEqual({ pictureMs: 250, firstRenderMs: 900, hadReadyPicture: true });
    expect(readFrames([f(250, true), f(290, false)])).toEqual({ pictureMs: 250, firstRenderMs: null, hadReadyPicture: true });
  });
  it('a picture that was there before the code started is ready-made, even if it never went away', () => {
    expect(readFrames([f(16, false), f(150, true), f(400, true)], 156)).toEqual({ pictureMs: 150, firstRenderMs: null, hadReadyPicture: true });
    expect(readFrames([f(16, false), f(600, true), f(700, true)], 156)).toEqual({ pictureMs: 600, firstRenderMs: 600, hadReadyPicture: false });
  });
  it('frames from before the page load began do not count, and nothing shown gives null', () => {
    expect(readFrames([f(-300, true), f(16, false), f(100, true)]).pictureMs).toBe(100);
    expect(readFrames([f(16, false)])).toEqual({ pictureMs: null, firstRenderMs: null, hadReadyPicture: false });
  });
});

describe('load check: did the drag move the map', () => {
  it('reads the view from the address', () => {
    expect(viewInAddress('https://x.test/demo/#15/33.9095/-118.3265')).toEqual({ zoom: 15, lat: 33.9095, lon: -118.3265 });
    expect(viewInAddress('https://x.test/demo/')).toBeNull();
    expect(viewInAddress('https://x.test/demo/#about')).toBeNull();
  });
  it('counts the drags that worked from how far the middle moved', () => {
    const pxPerDegree = (512 * 2 ** 15) / 360;
    const after = (px) => `https://x.test/#15/33.9095/${(-118.3265 - px / pxPerDegree).toFixed(5)}`;
    const before = 'https://x.test/#15/33.9095/-118.3265';
    expect(dragsThatWorked(before, before, 8)).toBe(0);
    expect(dragsThatWorked(before, after(8), 8)).toBe(1);
    expect(dragsThatWorked(before, after(24), 8)).toBe(3);
    expect(dragsThatWorked('https://x.test/', after(8), 8)).toBeNull();
  });
});

describe('load check: reading the network', () => {
  it('finds where the map pieces begin in a map file', () => {
    const bytes = new Uint8Array(127);
    bytes.set([...'PMTiles'].map((c) => c.charCodeAt(0)));
    new DataView(bytes.buffer).setBigUint64(56, 123456789n, true);
    expect(tileDataStart(bytes)).toBe(123456789);
    expect(tileDataStart(new Uint8Array(127))).toBeNull();
    expect(tileDataStart(new Uint8Array(10))).toBeNull();
  });
  it('reads the first byte asked for', () => {
    expect(rangeStart('bytes=0-16383')).toBe(0);
    expect(rangeStart('bytes=90192499-90195248')).toBe(90192499);
    expect(rangeStart(undefined)).toBeNull();
  });
  it('code started: the first request made by the page\'s own code, not by the page itself', () => {
    const got = readNetwork([
      { url: 'https://x.test/assets/src.js', startMs: 20, endMs: 180, ok: true },
      { url: 'https://x.test/assets/worker.mjs', startMs: 230, endMs: 260, ok: true, byScript: true },
      { url: 'https://x.test/style.json', startMs: 215, endMs: 240, ok: true, byScript: true },
    ]);
    expect(got.jsBootMs).toBe(215);
  });
  it('header read and first piece in: when each answer was complete', () => {
    const file = 'https://files.test/ca.pmtiles';
    const requests = [
      { url: file, range: 'bytes=0-16383', startMs: 30, endMs: 120, ok: true },
      { url: file, range: 'bytes=5000-6000', startMs: 125, endMs: 160, ok: true }, // an index, not a piece
      { url: file, range: 'bytes=900000-905000', startMs: 170, endMs: 400, ok: true },
      { url: file, range: 'bytes=800000-801000', startMs: 170, endMs: 310, ok: true },
      { url: file, range: 'bytes=700000-701000', startMs: 170, endMs: 200, ok: false }, // failed
    ];
    expect(readNetwork(requests, () => 500000)).toEqual({ jsBootMs: null, pmtilesHeaderMs: 120, firstTileMs: 310 });
    // where the pieces begin is not known: anything after the first bytes counts
    expect(readNetwork(requests).firstTileMs).toBe(160);
  });
  it('map pieces served one file each count too; nothing on the network gives null', () => {
    expect(readNetwork([{ url: 'https://t.test/14/2801/6540.pbf', startMs: 300, endMs: 380, ok: true }]).firstTileMs).toBe(380);
    expect(readNetwork([])).toEqual({ jsBootMs: null, pmtilesHeaderMs: null, firstTileMs: null });
  });
});

describe('load check: the graphics card', () => {
  it('refuses software drawing and an empty name', () => {
    for (const name of ['ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)', 'Microsoft Basic Render Driver', 'llvmpipe (LLVM 15)', 'Software only', '', null]) expect(drawsInSoftware(name), String(name)).toBe(true);
  });
  it('accepts a real card', () => {
    expect(drawsInSoftware('ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 (0x00002504) Direct3D11 vs_5_0 ps_5_0, D3D11)')).toBe(false);
    expect(drawsInSoftware('ANGLE (Intel, Intel(R) UHD Graphics 770 Direct3D11 vs_5_0 ps_5_0, D3D11)')).toBe(false);
  });
});
