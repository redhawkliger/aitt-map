/** Text helpers shared by the search box (browser) and the search file builder (Node). */

const ABBR = {
  avenue: 'ave', av: 'ave', boulevard: 'blvd', circle: 'cir', court: 'ct', drive: 'dr', expressway: 'expy',
  freeway: 'fwy', highway: 'hwy', lane: 'ln', parkway: 'pkwy', place: 'pl', road: 'rd', square: 'sq', street: 'st',
  terrace: 'ter', trail: 'trl', way: 'way', north: 'n', south: 's', east: 'e', west: 'w', northeast: 'ne',
  northwest: 'nw', southeast: 'se', southwest: 'sw', saint: 'st', mount: 'mt', fort: 'ft',
  first: '1st', second: '2nd', third: '3rd', fourth: '4th', fifth: '5th', sixth: '6th', seventh: '7th',
  eighth: '8th', ninth: '9th', tenth: '10th',
};

/** Lower case, no accents or punctuation, usual street words shortened: "North Main Street" → "n main st". */
export function norm(text) {
  return String(text ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean).map((w) => ABBR[w] ?? w).join(' ');
}

/** A file-safe name for a city: "Union City" → "union-city". */
export const slug = (text) => norm(text).replace(/ /g, '-') || '_';

/** How many single-letter edits turn a into b (stops counting past `max`). */
export function edits(a, b, max = 3) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], prev[j - 1]); // swapped pair
      best = Math.min(best, row[j]);
    }
    if (best > max) return max + 1;
    prev = row;
  }
  return prev[b.length];
}

/**
 * How well typed text matches a name, 0 (no) to 1 (exact). Forgives a missing street word ("mission" for
 * "mission blvd"), unfinished typing ("sacram") and a couple of wrong letters ("sacremento").
 */
export function match(typed, name) {
  const q = norm(typed); const n = norm(name);
  if (!q || !n) return 0;
  if (q === n) return 1;
  const core = (s) => s.split(' ').filter((w) => !STREET_WORDS.has(w)).join(' ') || s;
  if (core(q) === core(n)) {
    // "peachtree st" is "Peachtree Street Northeast" before it is "Peachtree Road".
    const words = new Set(n.split(' '));
    return q.split(' ').every((w) => words.has(w)) ? 0.96 - 0.01 * Math.max(0, words.size - q.split(' ').length) : 0.85;
  }
  if (n.startsWith(q)) return 0.9 - 0.2 * (1 - q.length / n.length);
  const allowed = q.length < 5 ? 1 : q.length < 9 ? 2 : 3;
  const d = Math.min(edits(q, n, allowed), edits(core(q), core(n), allowed));
  if (d <= allowed) return 0.8 - 0.1 * d;
  const head = n.slice(0, q.length);
  const dh = edits(q, head, allowed);
  return dh <= allowed && q.length >= 4 ? 0.6 - 0.1 * dh : 0;
}
const STREET_WORDS = new Set([...Object.values(ABBR)].filter((w) => !/^\d|^(st|mt|ft)$/.test(w)).concat(['st']));

export const STATES = {
  AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut',
  DE: 'Delaware', DC: 'District of Columbia', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois',
  IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland',
  MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana',
  NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York',
  NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania',
  RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah',
  VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming',
  PR: 'Puerto Rico', VI: 'United States Virgin Islands',
};
const STATE_BY_NAME = Object.fromEntries(Object.entries(STATES).map(([k, v]) => [norm(v), k]));

/** "CA", "ca" or "California" → "CA"; anything else → null. */
export function stateCode(text) {
  const t = String(text ?? '').trim();
  if (STATES[t.toUpperCase()] && t.length === 2) return t.toUpperCase();
  return STATE_BY_NAME[norm(t)] ?? null;
}

/** Metres between two lon/lat points. */
export function metres(a, b) {
  const R = 6371008.8; const rad = Math.PI / 180;
  const dLat = (b[1] - a[1]) * rad; const dLon = (b[0] - a[0]) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
