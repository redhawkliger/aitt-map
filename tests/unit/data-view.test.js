import { describe, it, expect } from 'vitest';
import { fitView } from '../../src/view/data-view.js';

// Crenshaw Blvd, Hawthorne: the road the crash profile sample uses.
const ROAD = [[-118.32655, 33.8946], [-118.32655, 33.9135]];
const BOX = { width: 1280, height: 800 };

// Where a point lands on screen, worked out a second way: a tiny pinhole camera, the way MapLibre draws.
function onScreen([lon, lat, h = 0], cam, { width, height, pitch = 0, bearing = 0 }) {
  const rad = (d) => (d * Math.PI) / 180;
  const X = (v) => ((v + 180) / 360) * 512; const Y = (v) => (0.5 - Math.log(Math.tan(Math.PI / 4 + rad(v) / 2)) / (2 * Math.PI)) * 512;
  const s = 2 ** cam.zoom;
  const e = (X(lon) - X(cam.center[0])) * s; const n = (Y(cam.center[1]) - Y(lat)) * s;
  const x = e * Math.cos(rad(bearing)) - n * Math.sin(rad(bearing)); const y = e * Math.sin(rad(bearing)) + n * Math.cos(rad(bearing));
  const z = (h / ((40075016.686 * Math.cos(rad(lat))) / 512)) * s;
  const d = height / 2 / Math.tan(rad(36.87) / 2);
  const depth = y * Math.sin(rad(pitch)) - z * Math.cos(rad(pitch)) + d;
  return [width / 2 + (x * d) / depth, height / 2 - ((y * Math.cos(rad(pitch)) + z * Math.sin(rad(pitch))) * d) / depth];
}

describe('fitView: the camera that shows every picked point', () => {
  it('flat: the road fills the free height, centred, north up', () => {
    const cam = fitView(ROAD, { ...BOX, padding: 60 });
    const [a, b] = ROAD.map((p) => onScreen(p, cam, BOX));
    expect(a[1]).toBeCloseTo(740, 0); expect(b[1]).toBeCloseTo(60, 0);
    expect(a[0]).toBeCloseTo(640, 0);
    expect(cam.center[1]).toBeCloseTo((33.8946 + 33.9135) / 2, 3);
  });
  it('tilted and turned: every point, and the top of every column, is inside the padding', () => {
    const view = { ...BOX, pitch: 55, bearing: -45 };
    const pts = [[-118.32655, 33.8946, 180], [-118.32655, 33.9019, 420], [-118.32655, 33.9135, 150]];
    const pad = { top: 70, right: 90, bottom: 110, left: 50 };
    const cam = fitView(pts, { ...view, padding: pad });
    const all = pts.flatMap((p) => [onScreen([p[0], p[1]], cam, view), onScreen(p, cam, view)]);
    for (const [x, y] of all) {
      expect(x).toBeGreaterThanOrEqual(pad.left - 1); expect(x).toBeLessThanOrEqual(1280 - pad.right + 1);
      expect(y).toBeGreaterThanOrEqual(pad.top - 1); expect(y).toBeLessThanOrEqual(800 - pad.bottom + 1);
    }
    // and it is a tight fit: the data touches the padding on at least one pair of sides
    const xs = all.map((p) => p[0]); const ys = all.map((p) => p[1]);
    const slackX = Math.min(...xs) - pad.left + (1280 - pad.right - Math.max(...xs));
    const slackY = Math.min(...ys) - pad.top + (800 - pad.bottom - Math.max(...ys));
    expect(Math.min(slackX, slackY)).toBeLessThan(3);
  });
  it('a tall column pushes the camera back', () => {
    const low = fitView([[-118.32655, 33.9019, 10], [-118.32655, 33.904]], { ...BOX, pitch: 55 });
    const tall = fitView([[-118.32655, 33.9019, 900], [-118.32655, 33.904]], { ...BOX, pitch: 55 });
    expect(tall.zoom).toBeLessThan(low.zoom);
  });
  it('one crash is shown at the closest allowed zoom, not from 3 feet away', () => {
    const cam = fitView([[-118.32655, 33.9019]], { ...BOX, maxZoom: 17 });
    expect(cam.zoom).toBeCloseTo(17, 5);
    expect(cam.center[0]).toBeCloseTo(-118.32655, 5);
  });
  it('gives nothing when there is nothing to frame: no points, or a box with no size (a hidden tab)', () => {
    expect(fitView([], BOX)).toBeNull();
    expect(fitView([[NaN, 1]], BOX)).toBeNull();
    expect(fitView(ROAD, { width: 0, height: 0 })).toBeNull();
    expect(fitView(ROAD, { ...BOX, padding: 700 })).toBeNull();
  });
});
