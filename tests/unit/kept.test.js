import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const URL1 = 'https://tiles.example/basemap/v1.pmtiles';
const FOREVER = 'public, max-age=31536000, immutable';
let kept; let asked; let reply; let disk;

/** A stand-in for the browser's store. */
const fakeCaches = () => ({ open: async () => ({
  match: async (n) => disk.get(n)?.clone(),
  put: async (n, r) => { disk.delete(n); disk.set(n, r); },
  keys: async () => [...disk.keys()].map((url) => ({ url })),
  delete: async (n) => disk.delete(n),
}) });
const settle = () => new Promise((r) => { setTimeout(r, 30); });

beforeEach(async () => {
  vi.resetModules();
  disk = new Map(); asked = [];
  reply = () => ({ bytes: [1, 2, 3], etag: '"a"', cache: FOREVER });
  vi.stubGlobal('caches', fakeCaches());
  const marks = new Map();
  vi.stubGlobal('localStorage', { getItem: (k) => marks.get(k) ?? null, setItem: (k, v) => marks.set(k, v) });
  vi.stubGlobal('fetch', async (url, { headers }) => {
    asked.push(headers.get('range'));
    const r = reply();
    if (!r) throw new TypeError('Failed to fetch');
    return new Response(new Uint8Array(r.bytes), { status: 206, headers: { etag: r.etag, 'cache-control': r.cache } });
  });
  kept = await import('../../src/kept.js');
});
afterEach(() => { vi.unstubAllGlobals(); delete globalThis.__aittEarly; });

describe('map pieces kept in the browser', () => {
  it('a hosted piece is asked for once, then comes from the browser, on later visits too', async () => {
    const first = await new kept.KeptSource(URL1).getBytes(10, 3);
    await settle();
    const again = await new kept.KeptSource(URL1).getBytes(10, 3, undefined, '"a"');
    expect(asked).toEqual(['bytes=10-12']);
    expect(new Uint8Array(again.data)).toEqual(new Uint8Array(first.data));
    expect(again.etag).toBe('"a"');
  });
  it('a file the server does not call immutable is never kept', async () => {
    reply = () => ({ bytes: [1], etag: '"a"', cache: 'no-cache' });
    await new kept.KeptSource(URL1).getBytes(0, 1); await settle();
    await new kept.KeptSource(URL1).getBytes(0, 1);
    expect(asked).toHaveLength(2);
    expect(disk.size).toBe(0);
  });
  it('a new version of the map has a new address, so nothing of the old one is used', async () => {
    await new kept.KeptSource(URL1).getBytes(0, 3); await settle();
    await new kept.KeptSource(URL1.replace('v1', 'v2')).getBytes(0, 3);
    expect(asked).toHaveLength(2);
  });
  it('a kept piece from another version under the same address is not used', async () => {
    await new kept.KeptSource(URL1).getBytes(0, 3); await settle();
    reply = () => ({ bytes: [9], etag: '"b"', cache: FOREVER });
    expect(new Uint8Array((await new kept.KeptSource(URL1).getBytes(0, 3, undefined, '"b"')).data)[0]).toBe(9);
  });
  it('without a store (private window, insecure page) the map still reads from the network', async () => {
    vi.stubGlobal('caches', { open: async () => { throw new Error('SecurityError'); } });
    expect((await new kept.KeptSource(URL1).getBytes(0, 3)).data.byteLength).toBe(3);
    await settle();
    vi.stubGlobal('caches', undefined);
    expect((await new kept.KeptSource(URL1).getBytes(0, 3)).data.byteLength).toBe(3);
  });
  it('a first visit does not even open the store before it has something to keep', async () => {
    let opened = 0;
    vi.stubGlobal('caches', { open: async () => { opened++; return fakeCaches().open(); } });
    await new kept.KeptSource(URL1).getBytes(0, 3);
    expect(opened).toBe(0);
    await settle();
    expect(opened).toBe(1);
  });
  it('"fresh" reads past what was kept', async () => {
    await new kept.KeptSource(URL1).getBytes(0, 3); await settle();
    await new kept.KeptSource(URL1, { fresh: true }).getBytes(0, 3);
    expect(asked).toHaveLength(2);
  });
  it('a failed request says it was the network, so good kept pieces are not thrown away over it', async () => {
    reply = () => null;
    await expect(new kept.KeptSource(URL1).getBytes(0, 3)).rejects.toMatchObject({ fromNetwork: true });
  });
  it('drops the oldest pieces when there are too many, and never more than needed', () => {
    const n = (i, size) => kept.keptName(URL1, i, size);
    expect(kept.toDrop([n(1, 40), n(2, 40), n(3, 40)], 100)).toEqual([n(1, 40)]);
    expect(kept.toDrop([n(1, 40), n(2, 40)], 100)).toEqual([]);
    expect(kept.toDrop([n(1, 400)], 100)).toEqual([n(1, 400)]);
  });
});

describe('pieces the page asked for before the map code arrived', () => {
  const early = (res, isKept = false) => { globalThis.__aittEarly = new Map([[kept.keptName(URL1, 0, 3), async () => res && { res, kept: isKept }]]); };
  it('are handed to the map once, and kept', async () => {
    early(new Response(new Uint8Array([7, 7, 7]), { headers: { etag: '"a"', 'cache-control': FOREVER } }));
    expect(new Uint8Array((await new kept.KeptSource(URL1).getBytes(0, 3)).data)[0]).toBe(7);
    expect(globalThis.__aittEarly.size).toBe(0);
    await settle();
    expect(disk.size).toBe(1);
    expect(asked).toEqual([]);
  });
  it('that failed are asked for again by the map', async () => {
    early(null);
    expect((await new kept.KeptSource(URL1).getBytes(0, 3)).data.byteLength).toBe(3);
    expect(asked).toHaveLength(1);
  });
});
