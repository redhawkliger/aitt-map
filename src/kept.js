import { FetchSource } from 'pmtiles';

/**
 * Where the bytes of a hosted map file come from, quickest first:
 *  1. asked for by the page itself, before the map code arrived (window.__aittEarly: name -> a function that gives the reply, see demo/open.js);
 *  2. kept in this browser from an earlier visit;
 *  3. the network.
 * Bytes are kept only when the server marks the file "immutable" (upload-r2.mjs does: a new map has a new address),
 * so an old map can never be shown under a new address. The PMTiles reader on its own keeps nothing in Chrome on Windows.
 */
export const KEPT_STORE = 'aitt-map-pieces';
export const KEPT_MAX_BYTES = 60 * 1024 * 1024;
const TRIM_EVERY = 100; // pieces kept between two looks at the total

/** The name one byte range is kept under (the browser's store only takes web addresses). */
export const keptName = (url, offset, length) => `${url}?kept=${offset}-${length}`;
const nameLength = (address) => Number(/\?kept=\d+-(\d+)$/.exec(address)?.[1] ?? 0);

// Opening the store costs a phone up to 0.1 s, so nobody opens it before something was kept: a mark says so.
const marked = () => { try { return globalThis.localStorage?.getItem(KEPT_STORE) === '1'; } catch { return false; } };
const mark = () => { try { globalThis.localStorage?.setItem(KEPT_STORE, '1'); } catch { /* storage is off: nothing is looked up later */ } };

let store = null;
// No store (an insecure page, a private window, storage switched off) means every read goes to the network, as before.
const openStore = () => (store ??= Promise.resolve().then(() => globalThis.caches.open(KEPT_STORE)).catch(() => null));

/** The oldest names to drop so the rest fits in `max` bytes. `names` are oldest first. */
export function toDrop(names, max = KEPT_MAX_BYTES) {
  let over = names.reduce((sum, n) => sum + nameLength(n), 0) - max;
  const out = [];
  for (const n of names) { if (over <= 0) break; out.push(n); over -= nameLength(n); }
  return out;
}

let sinceTrim = TRIM_EVERY - 1; // the first piece kept on a page also looks at what earlier visits left
async function keep(name, r) {
  const s = await openStore();
  if (!s) return;
  try {
    await s.put(name, new Response(r.data, { headers: { etag: r.etag ?? '', 'cache-control': r.cacheControl } }));
    mark();
    if (++sinceTrim < TRIM_EVERY) return;
    sinceTrim = 0;
    for (const n of toDrop((await s.keys()).map((k) => k.url))) await s.delete(n);
  } catch { /* the disk is full or storage was switched off: the map works without */ }
}

async function fromResponse(res) {
  return { data: await res.arrayBuffer(), etag: res.headers.get('etag') || undefined, cacheControl: res.headers.get('cache-control') || undefined };
}

export class KeptSource {
  /** @param {string} url  @param {{fresh?: boolean}} [o]  fresh: read from the network only (what was kept turned out bad) */
  constructor(url, { fresh = false } = {}) {
    this.url = url;
    this.fresh = fresh;
    this.net = new FetchSource(url);
  }

  getKey() { return this.url; }

  async getBytes(offset, length, signal, etag) {
    const name = keptName(this.url, offset, length);
    const usable = (r) => r && r.data.byteLength > 0 && !(etag && r.etag && r.etag !== etag);
    if (!this.fresh) {
      const early = globalThis.__aittEarly?.get(name);
      if (early) {
        globalThis.__aittEarly.delete(name); // handed over once
        const got = await early().then(async (e) => e && { ...(await fromResponse(e.res)), kept: e.kept }).catch(() => null);
        signal?.throwIfAborted();
        if (usable(got)) { if (!got.kept) this.#keep(name, got); return got; }
      }
      const hit = marked() && await openStore().then((s) => s?.match(name)).then((r) => r && fromResponse(r)).catch(() => null);
      signal?.throwIfAborted();
      if (usable(hit)) return hit;
    }
    let r;
    try {
      r = await this.net.getBytes(offset, length, signal, etag);
    } catch (err) {
      // The file changed under the same address: nothing kept from it can be trusted.
      if (this.net.mustReload) this.fresh = true;
      else if (err && typeof err === 'object') { try { err.fromNetwork = true; } catch { /* a frozen error */ } }
      throw err;
    }
    this.#keep(name, r);
    return r;
  }

  #keep(name, r) {
    if (!/\bimmutable\b/.test(r.cacheControl ?? '')) return;
    const copy = { ...r, data: r.data.slice(0) }; // the map hands its own copy over to its worker
    // Written when the page has nothing better to do: the first view comes first.
    (globalThis.requestIdleCallback ?? setTimeout)(() => { keep(name, copy); });
  }
}
