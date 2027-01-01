import { describe, it, expect, vi, afterEach } from 'vitest';
import { lastViewKey, lastViewFromHash, showLastView, toForget, baseMapOnly, encodeLastView, storeLastView,
  LAST_VIEW_STORE, LAST_VIEW_MAX, LAST_VIEW_BYTES } from '../../src/last-view.js';

const VIEW = { center: [-118.3265, 33.9095], zoom: 15, width: 1440, height: 900, ratio: 1,
  file: 'https://tiles.example.com/basemap/v20261114.pmtiles', theme: 'day@1a2b3c4d' };

afterEach(() => { vi.unstubAllGlobals(); });

describe('the name a picture of the last view is kept under', () => {
  it('holds the position, the window, the screen sharpness, the map file and the look', () => {
    expect(lastViewKey(VIEW)).toBe('/aitt-last-view?at=15/33.9095/-118.3265/0/0&size=1440x900@1'
      + '&file=https%3A%2F%2Ftiles.example.com%2Fbasemap%2Fv20261114.pmtiles&theme=day%401a2b3c4d');
  });
  it('changes when any one of them changes', () => {
    const others = [{ center: [-118.3265, 33.9096] }, { center: [-118.3264, 33.9095] }, { zoom: 15.01 }, { bearing: 10 }, { pitch: 45 },
      { width: 1441 }, { height: 901 }, { ratio: 2 }, { ratio: 1.25 }, { file: 'https://tiles.example.com/basemap/v20270101.pmtiles' },
      { theme: 'day@99999999' }, { theme: 'night@1a2b3c4d' }];
    const names = new Set([lastViewKey(VIEW), ...others.map((o) => lastViewKey({ ...VIEW, ...o }))]);
    expect(names.size).toBe(others.length + 1);
  });
  it('is the same for the view a link names and the view the map then reports', () => {
    const link = lastViewFromHash('#15/33.9095/-118.3265');
    const map = { center: [-118.32650000000001, 33.909499999999994], zoom: 15.000000000000002, bearing: -0, pitch: 0 };
    expect(lastViewKey({ ...VIEW, ...link })).toBe(lastViewKey({ ...VIEW, ...map }));
    expect(lastViewKey({ ...VIEW, ratio: 1799 / 1440 })).toBe(lastViewKey({ ...VIEW, ratio: 1.25 })); // a canvas is whole pixels
  });
  it('is as fine as the map writes its view into the address: closer in, more places', () => {
    const at = (zoom, lat) => /at=[^/]+\/([^/]+)\//.exec(lastViewKey({ ...VIEW, zoom, center: [-118.3265, lat] }))[1];
    expect(at(3, 33.90951234)).toBe('33.91');
    expect(at(15, 33.90951234)).toBe('33.90951');
    expect(at(20, 33.90951234)).toBe('33.9095123');
  });
});

describe('the view a link opens at, for the picture', () => {
  it('reads #zoom/lat/lon, with or without bearing and pitch', () => {
    expect(lastViewFromHash('#13/34.05/-118.25')).toEqual({ zoom: 13, center: [-118.25, 34.05], bearing: 0, pitch: 0 });
    expect(lastViewFromHash('#13.5/34.05/-118.25/20/45')).toEqual({ zoom: 13.5, center: [-118.25, 34.05], bearing: 20, pitch: 45 });
  });
  it('is null when the address has no view', () => {
    for (const h of ['', '#', undefined, '#about', '#13/34.05', '#13//-118', '#13/x/-118', '#13/134/-118', '#1/2/3/4/5/6']) expect(lastViewFromHash(h), String(h)).toBeNull();
  });
});

describe('how many pictures are kept', () => {
  it('forgets the oldest beyond the limit', () => {
    const names = Array.from({ length: LAST_VIEW_MAX + 3 }, (_, i) => `p${i}`);
    expect(toForget(names)).toEqual(['p0', 'p1', 'p2']);
    expect(toForget(names.slice(0, LAST_VIEW_MAX))).toEqual([]);
    expect(toForget(['a', 'b', 'c'], 1)).toEqual(['a', 'b']);
    expect(toForget([], 4)).toEqual([]);
  });
  it('keeps a picture, marks the store, and drops the oldest', async () => {
    const kept = new Map(Array.from({ length: 3 }, (_, i) => [`https://app.example/old${i}`, 'old']));
    const cache = { delete: async (k) => kept.delete(k), put: async (k, r) => { kept.set(k, r); }, keys: async () => [...kept.keys()].map((url) => ({ url })) };
    const marks = new Map();
    const env = { caches: { open: async (name) => { expect(name).toBe(LAST_VIEW_STORE); return cache; } }, localStorage: { setItem: (k, v) => marks.set(k, v) } };
    const blob = new Blob(['picture'], { type: 'image/webp' });
    expect(await storeLastView('https://app.example/new', blob, { max: 3, env })).toBe(true);
    expect([...kept.keys()]).toEqual(['https://app.example/old1', 'https://app.example/old2', 'https://app.example/new']);
    expect(kept.get('https://app.example/new').headers.get('content-type')).toBe('image/webp');
    expect(marks.get(LAST_VIEW_STORE)).toBe('1');
  });
});

describe('when saving or showing fails, the map opens as usual', () => {
  it('a store that cannot be opened or written keeps nothing and does not throw', async () => {
    const blob = new Blob(['x'], { type: 'image/webp' });
    expect(await storeLastView('k', blob, { env: {} })).toBe(false);
    expect(await storeLastView('k', blob, { env: { caches: { open: async () => { throw new Error('storage is off'); } } } })).toBe(false);
    const full = { delete: async () => false, put: async () => { throw new Error('the disk is full'); }, keys: async () => [] };
    expect(await storeLastView('k', blob, { env: { caches: { open: async () => full }, localStorage: { setItem() {} } } })).toBe(false);
  });
  it('showing does nothing where there is no page, no storage, or no mark that something was kept', async () => {
    expect(showLastView({ key: 'k', store: LAST_VIEW_STORE })).toMatchObject({ key: 'k', gone: true, shown: false });
    const open = vi.fn();
    vi.stubGlobal('localStorage', { getItem: () => null });
    vi.stubGlobal('caches', { open });
    expect(showLastView({ key: 'k', store: LAST_VIEW_STORE }).gone).toBe(true);
    expect(open).not.toHaveBeenCalled(); // the store is not even opened
  });
  it('showing gives up quietly when the store fails or has no picture of this view', async () => {
    vi.stubGlobal('localStorage', { getItem: () => '1' });
    for (const open of [async () => { throw new Error('storage is off'); }, async () => ({ match: async () => undefined })]) {
      vi.stubGlobal('caches', { open });
      const handle = showLastView({ key: 'k', store: LAST_VIEW_STORE });
      await new Promise((r) => setTimeout(r, 5));
      expect(handle).toMatchObject({ gone: true, shown: false });
      expect(() => handle.done()).not.toThrow();
    }
  });
});

describe('only the base map is ever in a picture', () => {
  const map = (layers) => ({ getLayersOrder: () => Object.keys(layers), getLayoutProperty: (id) => layers[id] });
  const base = new Set(['earth', 'roads', 'labels']);
  it('a map with only its own layers, or with an app\'s layers hidden, can be pictured', () => {
    expect(baseMapOnly(map({ earth: undefined, roads: 'visible', labels: undefined }), base)).toBe(true);
    expect(baseMapOnly(map({ earth: undefined, crashes: 'none', roads: undefined }), base)).toBe(true);
  });
  it('a map showing anything an app added cannot', () => {
    expect(baseMapOnly(map({ earth: undefined, crashes: 'visible' }), base)).toBe(false);
    expect(baseMapOnly(map({ earth: undefined, crashes: undefined }), base)).toBe(false);
  });
});

describe('the picture as a file of about 100 KB', () => {
  const canvas = { width: 1440, height: 900 };
  const sized = (sizes) => { const asked = []; return { asked, toBlob: async (c, type, quality) => { asked.push([type, quality]); return { type, size: sizes[asked.length - 1] }; } }; };
  it('takes the first that is small enough, and goes coarser when it is not', async () => {
    const fine = sized([90_000]);
    expect((await encodeLastView(canvas, fine.toBlob)).size).toBe(90_000);
    expect(fine.asked).toEqual([['image/webp', 0.75]]);
    const busy = sized([400_000, 220_000, 140_000]);
    expect((await encodeLastView(canvas, busy.toBlob)).size).toBe(140_000);
    expect(busy.asked.map((a) => a[1])).toEqual([0.75, 0.5, 0.3]);
    expect(1.5 * LAST_VIEW_BYTES).toBeGreaterThan(140_000);
  });
  it('starts coarser on a sharp screen, and keeps nothing that stays far too big', async () => {
    const sharp = sized([120_000]);
    await encodeLastView({ width: 2880, height: 1800 }, sharp.toBlob);
    expect(sharp.asked).toEqual([['image/webp', 0.5]]);
    expect(await encodeLastView(canvas, sized([900_000, 700_000, 500_000]).toBlob)).toBeNull();
    expect(await encodeLastView(canvas, async () => null)).toBeNull();
  });
  it('writes JPEG where the browser writes no WebP', async () => {
    const asked = [];
    const blob = await encodeLastView(canvas, async (c, type, quality) => { asked.push([type, quality]); return { type: type === 'image/webp' ? 'image/png' : type, size: 130_000 }; });
    expect(blob.type).toBe('image/jpeg');
    expect(asked).toEqual([['image/webp', 0.75], ['image/jpeg', 0.6]]);
  });
});
