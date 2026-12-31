// Traffic controls the way a traffic engineer reads a map, worked out from OpenStreetMap:
//   signals     one mark per intersection, at its middle. OpenStreetMap often has one signal point per approach, or
//               one per carriageway of a divided road; those are all the same intersection.
//   stop, yield only on the leg that has to stop, where OpenStreetMap put the sign (the stop line). An all-way stop
//               gets a sign on every leg. Where the data does not say which leg stops, no sign is drawn and the place
//               goes on a list: nothing is guessed.
// Pure sums on a road graph (no files), so they can be tested on a hand-made intersection. scripts/build-controls.mjs
// feeds them California.
//
// The graph: { waysAt(id) -> [{way, pos}], way(i) -> {refs, oneway (1, -1 or 0), minor (a driveway, alley or
// parking aisle), name}, coord(id) -> [lon, lat] }. `refs` is the way's node ids in order.

export const SIGNAL_REACH = 70; // metres from an approach's signal point to its intersection, at most
export const SAME_INTERSECTION = 45; // metres: signal points this close are one intersection
export const STOP_REACH = 60; // metres from a stop sign to the intersection it is for, at most
export const UNSURE = 10; // metres: a sign with no direction, this close to half way between two intersections, is for neither
const ALL = new Set(['all', '4way', 'all_way']);
export const STOP_LINE = 8; // metres back from the middle of an all-way stop, for a leg whose sign is not in the data

const K = 111320;
export const metres = (a, b) => Math.hypot((a[0] - b[0]) * K * Math.cos((a[1] * Math.PI) / 180), (a[1] - b[1]) * K);

/** How many road pieces meet at a node: 2 along a road, 3 or more at a junction, 1 at a dead end. */
export function degree(g, id) {
  let d = 0;
  for (const { way, pos } of g.waysAt(id)) { const n = g.way(way).refs.length; d += pos === 0 || pos === n - 1 ? 1 : 2; }
  return d;
}

/** A street name without its compass word, lower case: "West 135th Street" and "135th Street" are one street. */
export const plain = (name) => String(name ?? '').replace(/^(north|south|east|west|[nsew])\.? /i, '').toLowerCase();
const TURN = /^\((\w+)_link\)$/; // an unnamed turning lane is part of its street, not a street of its own
const streets = (g, id) => new Set(g.waysAt(id).map((o) => plain(g.way(o.way).name)).filter((n) => !TURN.test(n)));

/** A street intersection: three or more road pieces meet, of at least two different streets. */
export function crossing(g, id) { return degree(g, id) >= 3 && streets(g, id).size > 1; }

// Two crossings close together that share two streets are the two halves of one intersection (a divided road).
const sameIntersection = (g, a, b) => { const x = streets(g, a); let both = 0; for (const n of streets(g, b)) if (x.has(n)) both++; return both >= 2 && metres(g.coord(a), g.coord(b)) <= SAME_INTERSECTION; };

/**
 * Walk from a node along a way in one direction, onto the next way where the road just carries on. Calls
 * visit(id, metres so far, {way, dir}) at each node; visit returns true to stop there.
 * @returns {{id: number, dist: number}|null}  where visit stopped, or null when `reach` metres or the road ran out
 */
export function walk(g, id, way, pos, dir, reach, visit) {
  let dist = 0; let at = g.coord(id);
  for (let guard = 0; guard < 400; guard++) {
    const refs = g.way(way).refs;
    let p = pos + dir;
    if (p < 0 || p >= refs.length) {
      // The end of this way. Carry on only where exactly one other piece continues (a road cut in two for a name or
      // lane change); a real junction would have stopped the walk already.
      const here = refs[pos];
      const others = g.waysAt(here).filter((o) => !(o.way === way && o.pos === pos));
      if (others.length !== 1) return null;
      const o = others[0]; const n = g.way(o.way).refs.length;
      if (o.pos !== 0 && o.pos !== n - 1) return null;
      way = o.way; pos = o.pos; dir = o.pos === 0 ? 1 : -1;
      if (n < 2) return null;
      continue;
    }
    const next = refs[p]; const c = g.coord(next);
    if (!c || !at) return null;
    dist += metres(at, c);
    if (dist > reach) return null;
    if (visit(next, dist, { way, dir })) return { id: next, dist };
    at = c; pos = p;
  }
  return null;
}

// The junction a sign or signal point on an approach is for: ahead of the traffic it faces when the data says which
// way that is (a direction tag, a one-way street), else the nearer one.
function junctionFor(g, id, tags, reach) {
  const found = [];
  for (const { way, pos } of g.waysAt(id)) {
    const w = g.way(way);
    const said = tags['traffic_signals:direction'] ?? tags.direction;
    const only = said === 'forward' ? 1 : said === 'backward' ? -1 : w.oneway || 0;
    for (const dir of [1, -1]) {
      if (only && dir !== only) continue;
      const hit = walk(g, id, way, pos, dir, reach, (n) => crossing(g, n));
      if (hit) found.push(hit);
    }
  }
  found.sort((a, b) => a.dist - b.dist);
  if (!found.length) return null;
  const said = tags['traffic_signals:direction'] ?? tags.direction;
  return { ...found[0], unsure: !said && found.length > 1 && found[1].id !== found[0].id && found[1].dist - found[0].dist < UNSURE };
}

/**
 * @param g  the road graph (see the top of this file)
 * @param {{id: number, kind: 'traffic_signals'|'stop'|'give_way', tags: object}[]} points  from OpenStreetMap
 * @returns {{features: object[], unknown: object[], counts: object}}
 *   features: GeoJSON points { kind, n (signal points merged), est (1: an all-way leg whose sign place is worked
 *   out, not mapped), allway (1) }.  unknown: places where a stop or yield is mapped on the junction itself with
 *   nothing to say which leg it is for; not drawn.
 */
export function controls(g, points) {
  const features = []; const unknown = [];
  const counts = { signalPoints: 0, signalIntersections: 0, stopSigns: 0, stopSignsWorkedOut: 0, allWayStops: 0, yieldSigns: 0,
    stopUnknownLeg: 0, yieldUnknownLeg: 0, notAtAnIntersection: 0, offRoad: 0 };
  const point = (c, properties) => features.push({ type: 'Feature', properties, geometry: { type: 'Point', coordinates: [+c[0].toFixed(7), +c[1].toFixed(7)] } });

  // --- Signals: every signal point is filed under its intersection, then intersections close together are one. ---
  const anchors = new Map(); // junction (or lone signal point) id -> how many signal points it stands for
  for (const s of points) {
    if (s.kind !== 'traffic_signals') continue;
    if (!g.coord(s.id)) { counts.offRoad++; continue; }
    counts.signalPoints++;
    const at = crossing(g, s.id) ? s.id : junctionFor(g, s.id, s.tags, SIGNAL_REACH)?.id ?? s.id;
    anchors.set(at, (anchors.get(at) ?? 0) + 1);
  }
  const ids = [...anchors.keys()]; const at = ids.map((id) => g.coord(id));
  const group = ids.map((_, i) => i);
  const top = (i) => { while (group[i] !== i) { group[i] = group[group[i]]; i = group[i]; } return i; };
  const cell = (c) => `${Math.floor((c[1] * K) / SAME_INTERSECTION)},${Math.floor((c[0] * K * Math.cos((c[1] * Math.PI) / 180)) / SAME_INTERSECTION)}`;
  const grid = new Map();
  at.forEach((c, i) => { const k = cell(c); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(i); });
  at.forEach((c, i) => {
    const [y, x] = cell(c).split(',').map(Number);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) for (const j of grid.get(`${y + dy},${x + dx}`) ?? []) {
      if (j > i && metres(c, at[j]) <= SAME_INTERSECTION) group[top(i)] = top(j);
    }
  });
  const sets = new Map();
  ids.forEach((id, i) => { const t = top(i); if (!sets.has(t)) sets.set(t, []); sets.get(t).push(i); });
  for (const members of sets.values()) {
    const mid = [0, 1].map((k) => members.reduce((s, i) => s + at[i][k], 0) / members.length);
    point(mid, { kind: 'traffic_signals', n: members.reduce((s, i) => s + anchors.get(ids[i]), 0) });
    counts.signalIntersections++;
  }

  // --- Stop and yield signs: the leg they are on. ---
  const signed = new Map(); // sign point id -> its kind, for signs that are on a leg
  const allWay = new Set(); // junction ids where every leg stops
  const served = new Set(); // junctions that have at least one sign on a leg
  const atJunction = [];
  for (const s of points) {
    if (s.kind !== 'stop' && s.kind !== 'give_way') continue;
    if (!g.coord(s.id)) { counts.offRoad++; continue; }
    if (crossing(g, s.id)) { if (s.kind === 'stop' && ALL.has(s.tags.stop)) allWay.add(s.id); else atJunction.push(s); continue; }
    // A sign on a leg counts only when it is for a street intersection: one on a driveway, in a car park or far from
    // any crossing is not traffic control an engineer reads off a street map.
    const j = junctionFor(g, s.id, s.tags, STOP_REACH);
    if (!j) { counts.notAtAnIntersection++; continue; }
    if (s.kind === 'stop' && ALL.has(s.tags.stop)) allWay.add(j.id);
    if (j.unsure) { atJunction.push(s); continue; } // half way between two crossings, no direction: it doesn't say which
    served.add(j.id); signed.set(s.id, s.kind);
    point(g.coord(s.id), { kind: s.kind, ...(ALL.has(s.tags.stop) ? { allway: 1 } : {}) });
    counts[s.kind === 'stop' ? 'stopSigns' : 'yieldSigns']++;
  }
  // A sign mapped on the junction itself. If the legs there carry their own signs, those say it all. Otherwise the
  // data does not say which leg stops: no sign, and the place is listed.
  for (const s of atJunction) {
    if (served.has(s.id)) continue;
    const c = g.coord(s.id);
    unknown.push({ id: s.id, kind: s.kind, lon: c[0], lat: c[1], says: s.tags.stop ?? s.tags.give_way ?? '',
      streets: [...new Set(g.waysAt(s.id).map((o) => g.way(o.way).name).filter(Boolean))].join(' / ') });
    counts[s.kind === 'stop' ? 'stopUnknownLeg' : 'yieldUnknownLeg']++;
  }
  // All-way stops: a sign on every leg traffic arrives on. A leg that has its sign in the data keeps it; for the
  // others the place is worked out, a stop-line's distance back from the middle.
  const done = new Set(); // the halves of a divided all-way stop are one intersection
  for (const j of allWay) {
    if (!done.has(j)) counts.allWayStops++;
    done.add(j);
    const legs = [];
    for (const { way, pos } of g.waysAt(j)) for (const dir of [1, -1]) {
      const w = g.way(way);
      if (pos + dir < 0 || pos + dir >= w.refs.length) continue;
      if (w.oneway === dir) continue; // a one-way street that only leaves
      // The leg's first piece always counts, however long; after that the walk looks STOP_REACH metres out.
      const first = g.coord(w.refs[pos + dir]);
      if (!first) continue;
      let has = false; let inside = false; let drawn = metres(g.coord(j), first); const line = [g.coord(j), first];
      let length = Infinity; // to the next junction; a leg that runs on past STOP_REACH is simply long
      walk(g, j, way, pos, dir, STOP_REACH, (n, dist) => {
        if (dist > drawn) { drawn = dist; line.push(g.coord(n)); }
        if (signed.get(n) === 'stop') { has = true; return true; }
        if (crossing(g, n)) { length = dist; inside = sameIntersection(g, j, n); if (inside && !done.has(n)) { done.add(n); allWay.add(n); } return true; }
        return false;
      });
      legs.push({ has, inside, length, line });
    }
    for (const leg of legs) {
      if (leg.has || leg.inside) continue;
      // along the leg, STOP_LINE metres out (half way on a very short leg)
      let left = Math.min(STOP_LINE, leg.length / 2); let spot = leg.line[1];
      for (let i = 1; i < leg.line.length; i++) {
        const d = metres(leg.line[i - 1], leg.line[i]);
        if (d >= left) { const k = d ? left / d : 0; spot = [0, 1].map((q) => leg.line[i - 1][q] + (leg.line[i][q] - leg.line[i - 1][q]) * k); break; }
        left -= d; spot = leg.line[i];
      }
      point(spot, { kind: 'stop', allway: 1, est: 1 });
      counts.stopSigns++; counts.stopSignsWorkedOut++;
    }
  }
  return { features, unknown, counts };
}

/** A graph from plain ways, for tests and small areas: ways = [{refs, oneway, minor, name}], coords = {id: [lon, lat]}. */
export function graphOf(ways, coords) {
  const index = new Map();
  ways.forEach((w, way) => w.refs.forEach((id, pos) => { if (!index.has(id)) index.set(id, []); index.get(id).push({ way, pos }); }));
  return { waysAt: (id) => index.get(id) ?? [], way: (i) => ways[i], coord: (id) => (index.has(id) ? coords[id] : undefined) };
}
