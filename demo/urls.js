/**
 * Numbers from a link parameter ("-122.04,37.59"), or undefined unless there are exactly `count` of them, all usable:
 * a mistyped link opens the usual view instead of no map.
 */
export function numbers(param, count = 1) {
  const n = (param ?? '').split(',').map((v) => (v.trim() === '' ? NaN : Number(v)));
  return n.length === count && n.every(Number.isFinite) ? n : undefined;
}

/**
 * A data address from a demo link parameter (?basemap=, ?traffic=). The published demo only follows addresses on its
 * own site, so a crafted link can't show someone else's map data under our domain; local development allows any.
 * @param {string|null} param  the link parameter, if any
 * @param {string} fallback    the address to use otherwise
 * @param {{dev: boolean, origin: string}} env
 */
export function dataUrl(param, fallback, { dev, origin }) {
  if (!param) return fallback;
  if (dev) return param;
  try { return new URL(param, origin).origin === origin ? param : fallback; } catch { return fallback; }
}

/**
 * The other sites a page's map files come from (their "https://host" part), each once: the page opens a connection
 * to them while its code is still downloading. Files on the page's own site (a path) need none.
 * @param {(string|undefined)[]} urls
 */
export function otherSites(urls) {
  const out = [];
  for (const u of urls) {
    if (!/^https?:\/\/[^/]/i.test(u ?? '')) continue;
    try { const site = new URL(u).origin; if (!out.includes(site)) out.push(site); } catch { /* not an address */ }
  }
  return out;
}
