/**
 * Search: typed words → places on the map. No paid service.
 *  1. Coordinates ("38.58, -121.49") are read directly.
 *  2. Intersections ("Mission Blvd and Decoto Rd, Union City CA") come from our own search files.
 *  3. Everything else goes to Photon (our own geocoder, when it is running) and, when Photon is off or finds
 *     nothing, to our own search files (places, landmarks, and streets inside a named city).
 * The search files are made by scripts/build-search.mjs.
 */
import { norm, match, metres, stateCode, STATES } from './text.js';

const ZOOM = { house: 18, street: 16, intersection: 17, locality: 14, district: 13, city: 12, county: 9, state: 6,
  country: 4, town: 13, village: 14, hamlet: 15, suburb: 14, neighbourhood: 15, quarter: 15, other: 16, coordinates: 16 };

/** "38.58, -121.49" or "(-121.49 38.58)" → {lon, lat}; anything else → null. */
export function readCoordinates(text) {
  const m = /^\s*\(?\s*(-?\d{1,3}(?:\.\d+)?)\s*°?\s*[, ]\s*(-?\d{1,3}(?:\.\d+)?)\s*°?\s*\)?\s*$/.exec(text);
  if (!m) return null;
  let [lat, lon] = [Number(m[1]), Number(m[2])];
  if (Math.abs(lat) > 90 && Math.abs(lon) <= 90) [lat, lon] = [lon, lat]; // typed lon first
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { lon, lat } : null;
}

/** "A and B, city ST" → {a, b, rest}; not an intersection → null. */
export function readIntersection(text) {
  const [head, ...tail] = text.split(',');
  const parts = head.split(/\s+(?:and|at)\s+|\s*[&@/]\s*/i).map((s) => s.trim()).filter(Boolean);
  return parts.length === 2 ? { a: parts[0], b: parts[1], rest: tail.join(',').trim() } : null;
}

/** "Union City CA", "Union City, California" → {city: 'Union City', state: 'CA'}. */
export function readCity(text) {
  const words = text.replace(/,/g, ' ').trim().split(/\s+/).filter(Boolean);
  for (const take of [2, 1]) { // "new york" before "york"
    const st = words.length >= take ? stateCode(words.slice(-take).join(' ')) : null;
    if (st) return { city: words.slice(0, -take).join(' '), state: st };
  }
  return { city: words.join(' '), state: null };
}

/**
 * @param {{base?: string, photon?: string|null, fetch?: typeof fetch}} opts
 *        base: where the search files are (data/us/search). photon: Photon's address, or null for files only.
 */
export function createSearch({ base = '/data/us/search', photon = 'http://localhost:2322', fetch: get = (...a) => fetch(...a) } = {}) {
  const files = new Map();
  const file = (path) => {
    if (!files.has(path)) {
      files.set(path, get(`${base}/${path}`).then((r) => {
        if (r.ok) return r.json();
        if (r.status === 404) return null; // no such file: remember that
        throw new Error(`HTTP ${r.status}`); // the server is having trouble: ask again next time
      }).catch(() => { files.delete(path); return null; }));
    }
    return files.get(path);
  };
  let photonDownUntil = 0;
  let photonAnswered = false;

  /** Cities that fit typed words, best first; with no words, the cities nearest `near`. */
  async function findCities(text, near, limit = 3) {
    const cities = (await file('cities.json')) ?? [];
    const { city, state } = readCity(text ?? '');
    const far = (c) => (near ? metres(near, [c[2], c[3]]) / 1000 : 0);
    if (!city) {
      if (!near) return [];
      const box = cities.filter((c) => Math.abs(c[2] - near[0]) < 1 && Math.abs(c[3] - near[1]) < 1 && (!state || c[1] === state));
      return box.sort((a, b) => far(a) - far(b)).slice(0, limit);
    }
    const scored = [];
    for (const c of cities) {
      if (state && c[1] !== state) continue;
      const s = match(city, c[0]);
      if (s >= 0.55) scored.push([s + Math.min(0.05, c[4] / 2e7) - Math.min(0.04, far(c) / 50000), c]);
    }
    return scored.sort((a, b) => b[0] - a[0]).slice(0, limit).map((x) => x[1]);
  }

  const cityFiles = async (c) => ({ c, s: await file(`city/${c[1]}/${c[5]}.json`) });
  const best = (typed, streets, keep = 8) => streets.map((s, i) => [match(typed, s[0]), i]).filter((x) => x[0] >= 0.55)
    .sort((a, b) => b[0] - a[0]).slice(0, keep);

  async function intersections({ a, b, rest }, near) {
    const named = await findCities(rest, near, 2);
    // The crossing may be filed under the town next door: look there too.
    const around = named.length ? await findCities('', [named[0][2], named[0][3]], 5) : [];
    const out = [];
    for (const c of [...new Set([...named, ...around])]) {
      const { s } = await cityFiles(c);
      if (!s) continue;
      const as = best(a, s.streets); const bs = best(b, s.streets);
      if (!as.length || !bs.length) continue;
      const x = (await file(`city/${c[1]}/${c[5]}.x.json`))?.x ?? [];
      for (const [i, j, lon, lat] of x) {
        const sa = as.find((q) => q[1] === i) ?? as.find((q) => q[1] === j);
        const sb = bs.find((q) => q[1] === (sa?.[1] === i ? j : i));
        if (!sa || !sb || sa[1] === sb[1]) continue;
        const inNamed = named.includes(c) ? 0.1 : 0;
        out.push({ score: sa[0] * sb[0] + inNamed - Math.min(0.05, metres([lon, lat], [c[2], c[3]]) / 1e6),
          name: `${s.streets[sa[1]][0]} & ${s.streets[sb[1]][0]}`, detail: `${c[0]}, ${c[1]}`, lon, lat, kind: 'intersection', source: 'files' });
      }
    }
    return out.sort((p, q) => q.score - p.score);
  }

  async function fromFiles(text, near) {
    const out = [];
    const [head, ...tail] = text.split(',');
    const { city: tailCity, state } = readCity(tail.join(','));
    // A street in a city: "main st, sacramento".
    if (tail.length && tailCity) {
      for (const c of await findCities(tail.join(','), near, 2)) {
        const { s } = await cityFiles(c);
        for (const [score, i] of s ? best(head, s.streets, 3) : []) {
          out.push({ score: score + 0.2, m: score, pop: 0, name: s.streets[i][0], detail: `${c[0]}, ${c[1]}`, lon: s.streets[i][1], lat: s.streets[i][2], kind: 'street', source: 'files' });
        }
      }
    }
    // A place or landmark: by the first letter of what was typed.
    const first = norm(head)[0];
    const words = readCity(text);
    for (const [typed, st] of [[head, state], [words.state ? words.city : null, words.state]]) {
      if (!typed || !first) continue;
      for (const p of (await file(`places/${/[a-z]/.test(first) ? first : '_'}.json`)) ?? []) {
        if (st && p[1] !== st) continue;
        const s = match(typed, p[0]);
        if (s < 0.5) continue;
        const kind = ZOOM[p[5]] ? p[5] : 'other';
        out.push({ score: s + Math.min(0.09, Math.log10(1 + p[4]) / 80) + (ZOOM[p[5]] ? 0.01 : 0), m: s, pop: p[4], name: p[0],
          detail: `${STATES[p[1]] ?? p[1]}`, lon: p[2], lat: p[3], kind, place: p[5], source: 'files' });
      }
    }
    return out.sort((p, q) => q.score - p.score);
  }

  /** Ask Photon. No pull towards where the map is: a typed name should find the best-known place of that name. */
  async function askPhoton(text, limit, signal) {
    if (!photon || Date.now() < photonDownUntil) return null;
    try {
      const timeout = AbortSignal.timeout(4000);
      const r = await get(`${photon}/api?q=${encodeURIComponent(text)}&limit=${limit}&lang=en`,
        { signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
      if (!r.ok) throw new Error(`Photon HTTP ${r.status}`);
      const { features } = await r.json();
      photonAnswered = true;
      return features;
    } catch (err) {
      if (signal?.aborted) throw err;
      photonDownUntil = Date.now() + 30_000; // do not wait on a stopped Photon at every keystroke
      return null;
    }
  }

  /**
   * Photon's answers, put in our order. Photon ranks by its own idea of importance, which often puts a street or a
   * shop that merely contains the typed word first ("Hoover Road" for "Hoover Dam"). We prefer: the name that
   * matches what was typed, the typed house number, the typed state, and towns over streets when no number was typed.
   */
  async function fromPhoton(text, limit, signal) {
    const [head, ...tail] = text.split(',');
    const number = /^\s*(\d+[a-z]?)\s+\S/i.exec(head)?.[1]?.toLowerCase();
    const what = number ? head.replace(/^\s*\S+\s+/, '') : head;
    const state = tail.length ? readCity(tail.join(',')).state : readCity(text).state;
    let found = await askPhoton(text, Math.max(8, limit + 3), signal);
    if (!found) return null;
    // A misspelled last word ("Statue of Libery") finds only places that share the misspelling: ask again with the
    // word cut short, which Photon completes ("Statue of Libe…").
    const words = head.trim().split(/\s+/);
    if (!number && found.length < 3 && words.length > 1 && words.at(-1).length >= 5 && head.trim().length >= 10) {
      const again = await askPhoton([...words.slice(0, -1), words.at(-1).slice(0, -2)].join(' ') + (tail.length ? ',' + tail.join(',') : ''), 10, signal);
      found = [...found, ...(again ?? [])];
    }
    const places = new Set(['city', 'town', 'village', 'county', 'state']);
    return found.map((f, i) => {
      const p = f.properties; const [lon, lat] = f.geometry.coordinates;
      const street = [p.housenumber, p.street].filter(Boolean).join(' ');
      const name = p.name ?? street;
      const detail = [p.name && street ? street : null, p.city ?? p.county, p.state].filter((v) => v && v !== name).join(', ');
      const names = String(p.name ?? '').split(';'); // OpenStreetMap lists other names after a semicolon
      const fit = number ? match(what, p.street ?? p.name ?? '') : Math.max(...names.map((n) => match(what, n)), state && !tail.length ? match(readCity(text).city, names[0]) : 0);
      const score = 0.6 - 0.015 * i + 0.3 * fit
        + (number ? (String(p.housenumber ?? '').toLowerCase() === number ? 0.3 : -0.1) : 0)
        + (state ? (stateCode(p.state ?? '') === state ? 0.05 : -0.4) : 0)
        + (!number && places.has(p.type) ? 0.08 : 0) + (!number && p.type === 'street' ? -0.05 : 0);
      return { score, name, detail, lon, lat, kind: ZOOM[p.type] ? p.type : 'other', extent: p.extent, source: 'photon' };
    }).sort((x, y) => y.score - x.score);
  }

  /**
   * @param {string} text
   * @param {{near?: [number, number], limit?: number, signal?: AbortSignal}} [opts]  near: the map's centre (lon, lat)
   * @returns {Promise<{name: string, detail: string, lon: number, lat: number, zoom: number, kind: string, source: string}[]>}
   */
  async function search(text, { near, limit = 5, signal } = {}) {
    const q = text.trim();
    if (!q) return [];
    const done = (list) => list.slice(0, limit).map((r) => ({ ...r, zoom: ZOOM[r.kind] ?? 15 }));
    const at = readCoordinates(q);
    if (at) return done([{ name: `${at.lat.toFixed(5)}, ${at.lon.toFixed(5)}`, detail: 'Coordinates', ...at, kind: 'coordinates', source: 'typed' }]);
    const cross = readIntersection(q);
    if (cross) {
      const found = await intersections(cross, near);
      if (found.length) return done(found);
    }
    // One or two letters say too little to ask Photon about: our own files answer those at once.
    const [fromP, fromF] = await Promise.all([q.length < 3 ? null : fromPhoton(q, limit, signal), fromFiles(q, near)]);
    if (!fromP?.length) return done(fromF);
    // With Photon up, our own files still help with misspelled town names ("Sacremento"): a well-known town that
    // nearly matches beats an obscure place that happens to share the misspelling. Not for house addresses.
    if (/^\s*\d+[a-z]?\s+\S/i.test(q)) return done(fromP);
    const ours = fromF.filter((r) => r.kind !== 'street').map((r) => ({ ...r, score: 0.5 + 0.3 * Math.min(1, r.m) + Math.min(0.2, Math.log10(1 + r.pop) / 30) }));
    const same = (x, y) => norm(x.name) === norm(y.name) && metres([x.lon, x.lat], [y.lon, y.lat]) < 20000;
    // The same town from both: keep Photon's (it names the county and state) with the better of the two scores.
    for (const o of ours) for (const x of fromP) if (same(x, o)) x.score = Math.max(x.score, o.score);
    const merged = [...fromP, ...ours.filter((o) => !fromP.some((x) => same(x, o)))].sort((x, y) => y.score - x.score);
    return done(merged);
  }

  /** Is there anything to search in? False when neither Photon nor the search files can be reached. */
  const available = async () => (photonAnswered && Date.now() >= photonDownUntil) || (await file('cities.json')) !== null;

  return { search, available, photonIsUp: () => !!photon && Date.now() >= photonDownUntil };
}
