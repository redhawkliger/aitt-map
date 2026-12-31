// Traffic controls the way a traffic engineer reads a map, worked out from OpenStreetMap:
//   signals     one mark per intersection, at its middle. OpenStreetMap often has one signal point per approach, or
//               one per carriageway of a divided road; those are all the same intersection.
//   stop, yield only on the leg that has to stop, where OpenStreetMap put the sign (the stop line), and beside the
//               street as a real sign is: on the right of the traffic it stops (STOP_SIDE). The signs of one
//               intersection then stand apart instead of on each other. An all-way stop gets a sign on every leg. Where the data does not say which leg stops, no sign is drawn and the place
//               goes on a list: nothing is guessed. An all-way stop also gets one sign for its middle (mid: 1), which
//               the map shows in place of the leg signs while they are too close together to tell apart.
//   crossbucks  one per rail crossing: OpenStreetMap has a point per track and per carriageway.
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
export const STOP_SIDE = 7; // metres from a street's middle line to its sign, on the right of the traffic that stops: the kerb of a side street, and a little
export const MID_REACH = 12; // metres: the one sign for the middle of an all-way stop is never further than this from a leg's sign
export const SAME_CROSSING = 30; // metres: rail crossing points this close are one crossing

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

/** The place `side` metres to the right of someone at `at` heading for `toward` ([lon, lat] each). */
export function beside(at, toward, side = STOP_SIDE) {
  const kx = K * Math.cos((at[1] * Math.PI) / 180);
  const u = [(toward[0] - at[0]) * kx, (toward[1] - at[1]) * K]; const len = Math.hypot(u[0], u[1]);
  if (!len) return at;
  return [at[0] + ((u[1] / len) * side) / kx, at[1] - ((u[0] / len) * side) / K];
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
      let next; // the first point on the way there: which way the traffic it is for is heading
      const hit = walk(g, id, way, pos, dir, reach, (n) => { next ??= n; return crossing(g, n); });
      if (hit) found.push({ ...hit, next });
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
 *   out, not mapped), allway (1: at an all-way stop), mid (1: the one sign for the middle of an all-way stop, to
 *   show in place of its leg signs) }.  unknown: places where a stop or yield is mapped on the junction itself with
 *   nothing to say which leg it is for; not drawn.
 */
export function controls(g, points) {
  const features = []; const unknown = [];
  const counts = { signalPoints: 0, signalIntersections: 0, stopSigns: 0, stopSignsWorkedOut: 0, allWayStops: 0, allWayMiddles: 0, yieldSigns: 0,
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
  const signed = new Map(); // sign point id -> { kind, junction, feature }, for signs that are on a leg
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
    served.add(j.id);
    // The sign stands beside its street, on the right of the traffic heading for the junction.
    point(beside(g.coord(s.id), g.coord(j.next)), { kind: s.kind, ...(ALL.has(s.tags.stop) ? { allway: 1 } : {}) });
    signed.set(s.id, { kind: s.kind, junction: j.id, feature: features.at(-1), line: g.coord(s.id) });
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
  const part = new Map(); // junction id -> its intersection: { nodes: junction ids, signs: where its leg signs are }
  const join = (a, b) => { // the junctions a and b are one intersection
    const x = part.get(a); const y = part.get(b);
    if (!y) { x.nodes.push(b); part.set(b, x); } else if (x !== y) { for (const n of y.nodes) { x.nodes.push(n); part.set(n, x); } x.signs.push(...y.signs); }
  };
  for (const j of allWay) {
    if (!done.has(j)) counts.allWayStops++;
    done.add(j);
    if (!part.has(j)) part.set(j, { nodes: [j], signs: [] });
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
        if (signed.get(n)?.kind === 'stop') { has = true; return true; }
        if (crossing(g, n)) { length = dist; inside = sameIntersection(g, j, n); if (inside) { join(j, n); if (!done.has(n)) { done.add(n); allWay.add(n); } } return true; }
        return false;
      });
      legs.push({ has, inside, length, line });
    }
    for (const leg of legs) {
      if (leg.has || leg.inside) continue;
      // along the leg, STOP_LINE metres out. On a very short leg half way, but no nearer than STOP_SIDE (or the leg's
      // end): the sign of the next leg round stands STOP_SIDE out from the middle too, and nearer they would touch.
      let left = Math.min(STOP_LINE, Math.max(leg.length / 2, Math.min(STOP_SIDE, leg.length))); let spot = leg.line[1]; let toward = leg.line[0];
      for (let i = 1; i < leg.line.length; i++) {
        const d = metres(leg.line[i - 1], leg.line[i]); toward = leg.line[i - 1];
        if (d >= left) { const k = d ? left / d : 0; spot = [0, 1].map((q) => leg.line[i - 1][q] + (leg.line[i][q] - leg.line[i - 1][q]) * k); left = 0; break; }
        left -= d; spot = leg.line[i];
      }
      // The street forks or changes before the stop line's distance (its pieces are followed no further), yet no
      // crossing is that near: the sign stands as far out as on any leg, straight on from the last piece.
      if (left > 0 && leg.length === Infinity) {
        const n = leg.line.length; const d = metres(leg.line[n - 2], leg.line[n - 1]);
        if (d) { toward = leg.line[n - 1]; spot = [0, 1].map((q) => leg.line[n - 1][q] + ((leg.line[n - 1][q] - leg.line[n - 2][q]) * left) / d); }
      }
      point(beside(spot, toward), { kind: 'stop', allway: 1, est: 1 }); // beside the stop line, on the right of the traffic arriving
      part.get(j).signs.push(spot);
      counts.stopSigns++; counts.stopSignsWorkedOut++;
    }
  }
  // Every sign of an all-way stop says so, and the intersection gets one more sign for its middle. The map shows that
  // one while the leg signs, a few metres apart, would pile up, and the leg signs once there is room. It stands at the
  // middle when a leg's sign is within MID_REACH of it; else (a wide intersection, signs set far back) where the
  // nearest leg's stop line is, so it is never drawn where no leg stops. (Measured on the street's middle line.)
  for (const s of signed.values()) {
    if (s.kind !== 'stop' || !part.has(s.junction)) continue;
    s.feature.properties.allway = 1;
    part.get(s.junction).signs.push(s.line);
  }
  for (const p of new Set(part.values())) {
    if (!p.signs.length) continue;
    const mid = [0, 1].map((k) => p.nodes.reduce((s, n) => s + g.coord(n)[k], 0) / p.nodes.length);
    const near = p.signs.reduce((a, b) => (metres(mid, b) < metres(mid, a) ? b : a));
    point(metres(mid, near) <= MID_REACH ? mid : near, { kind: 'stop', allway: 1, mid: 1 });
    counts.allWayMiddles++;
  }
  return { features, unknown, counts };
}

/**
 * Rail crossings: points within `reach` metres of each other are one crossing (a point per track, or per carriageway
 * of a divided road, in OpenStreetMap), drawn once, at their middle.
 * @param {[number, number][]} places  [lon, lat] of every railway=level_crossing point
 * @returns {object[]}  GeoJSON points { kind: 'level_crossing', n (points merged) }
 */
export function railCrossings(places, reach = SAME_CROSSING) {
  const group = places.map((_, i) => i);
  const top = (i) => { while (group[i] !== i) { group[i] = group[group[i]]; i = group[i]; } return i; };
  const cell = (c) => [Math.floor((c[1] * K) / reach), Math.floor((c[0] * K * Math.cos((c[1] * Math.PI) / 180)) / reach)];
  const grid = new Map();
  places.forEach((c, i) => { const k = cell(c).join(); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(i); });
  places.forEach((c, i) => {
    const [y, x] = cell(c);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) for (const j of grid.get(`${y + dy},${x + dx}`) ?? []) {
      if (j > i && metres(c, places[j]) <= reach) group[top(i)] = top(j);
    }
  });
  const sets = new Map();
  places.forEach((_, i) => { const t = top(i); if (!sets.has(t)) sets.set(t, []); sets.get(t).push(i); });
  return [...sets.values()].map((members) => ({ type: 'Feature', properties: { kind: 'level_crossing', n: members.length },
    geometry: { type: 'Point', coordinates: [0, 1].map((k) => +(members.reduce((s, i) => s + places[i][k], 0) / members.length).toFixed(7)) } }));
}

/** A graph from plain ways, for tests and small areas: ways = [{refs, oneway, minor, name}], coords = {id: [lon, lat]}. */
export function graphOf(ways, coords) {
  const index = new Map();
  ways.forEach((w, way) => w.refs.forEach((id, pos) => { if (!index.has(id)) index.set(id, []); index.get(id).push({ way, pos }); }));
  return { waysAt: (id) => index.get(id) ?? [], way: (i) => ways[i], coord: (id) => (index.has(id) ? coords[id] : undefined) };
}

// --- What a signalized intersection looks like on the ground: round corners, crosswalks, stop lines. ---
// Worked out flat, in "px16": the map's own pixels at zoom 16 (about a metre in California). A theme that draws its
// streets a fixed number of px wide at zoom 16 and doubles them each zoom draws them this many px16 wide everywhere,
// so a shape worked out in px16 sits on the drawn street's edge at any latitude.
const PX16 = 40075016.686 / (512 * 2 ** 16); // Web Mercator metres in one map pixel at zoom 16
const R = 6378137;
const toPx = (c) => [(R * c[0] * Math.PI) / 180 / PX16, (R * Math.log(Math.tan(Math.PI / 4 + (c[1] * Math.PI) / 360))) / PX16];
const toLonLat = (p) => [+(((p[0] * PX16) / R) * 180 / Math.PI).toFixed(7), +((2 * Math.atan(Math.exp((p[1] * PX16) / R)) - Math.PI / 2) * 180 / Math.PI).toFixed(7)];
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
const cross = (a, b) => a[0] * b[1] - a[1] * b[0];
const left = (u) => [-u[1], u[0]]; // a quarter turn anticlockwise: the side traffic arriving along -u keeps to
// radius: the kerb's radius, about 9 m between two main roads and 6 m at a side street (a px16 is half a metre here);
// a corner sharper or blunter than a right angle gets a smaller one, so that its curve ends within `reach` of the
// corner. back: how far round the curve the crosswalk starts (half-way along the straight it replaces), walk: how wide
// it is, bar: its bars and the gaps between them, stopGap: from the crosswalk to the stop line.
export const CORNER = { radius: { major: 18, minor: 12 }, reach: 22, walk: 3, bar: 1.5, back: 0.5, stopGap: 1.2, look: 20, minAngle: 50, maxAngle: 130, far: 45 };

/**
 * Corners, crosswalks and stop lines for every intersection that has a signal. Streets of a divided road are one arm:
 * one crosswalk across both carriageways, a stop line on the carriageway that arrives. A two-way street has its stop
 * line on the arriving (right-hand) half. Only intersections whose streets all have a known width are drawn, and only
 * corners between 50 and 130 degrees: anything else is left as the plain map.
 * @param g       the road graph; way(i).cls is the street's width class ('major', 'minor', 'link' or another)
 * @param points  the signal points, as for controls()
 * @param {{major: number, minor: number}} widths  how wide the map draws each class, in px at zoom 16
 * A crosswalk ends at the kerbs: where it lies in the curve of a corner the road is wider, and it is as long as a whole
 * number of bars and gaps that fits between the kerbs at its outer edge, in the middle. No bar is outside the road.
 * @returns {object[]}  GeoJSON: polygons { part: 'corner', on } (the road surface inside a rounded kerb), lines
 *   { part: 'curb', on } (the kerb's arc), { part: 'crosswalk', on } and { part: 'stop', on }. `on` is the class of
 *   the street the piece lies on (a corner is 'major' only between two main roads).
 */
export function intersections(g, points, widths, o = CORNER) {
  const out = [];
  const seeds = new Set();
  for (const s of points) {
    if (s.kind !== 'traffic_signals' || !g.coord(s.id)) continue;
    const at = crossing(g, s.id) ? s.id : junctionFor(g, s.id, s.tags, SIGNAL_REACH)?.id;
    if (at !== undefined) seeds.add(at);
  }
  const outs = (j) => { const r = []; for (const { way, pos } of g.waysAt(j)) for (const dir of [1, -1]) { const w = g.way(way); if (pos + dir >= 0 && pos + dir < w.refs.length) r.push({ way, pos, dir, w }); } return r; };
  // The halves of a divided road's intersection are one intersection.
  const setOf = new Map();
  for (const j of seeds) {
    if (setOf.has(j)) continue;
    const nodes = [j]; setOf.set(j, nodes);
    for (let k = 0; k < nodes.length; k++) for (const e of outs(nodes[k])) {
      walk(g, nodes[k], e.way, e.pos, e.dir, SAME_INTERSECTION, (n) => {
        if (!crossing(g, n)) return false;
        if (!setOf.has(n) && sameIntersection(g, nodes[k], n)) { nodes.push(n); setOf.set(n, nodes); }
        return true;
      });
    }
  }
  const line = (a, b, properties) => out.push({ type: 'Feature', properties, geometry: { type: 'LineString', coordinates: [toLonLat(a), toLonLat(b)] } });
  each: for (const nodes of new Set(setOf.values())) {
    const inSet = new Set(nodes);
    const at = nodes.map((n) => toPx(g.coord(n)));
    const c = [0, 1].map((k) => at.reduce((s, p) => s + p[k], 0) / at.length);
    // The legs: every street piece that leaves the intersection.
    const legs = [];
    for (const j of nodes) for (const e of outs(j)) {
      const firstId = e.w.refs[e.pos + e.dir]; const first = g.coord(firstId);
      if (!first) continue each;
      const path = [toPx(g.coord(j)), toPx(first)]; let inside = inSet.has(firstId);
      if (!inside) walk(g, j, e.way, e.pos, e.dir, SAME_INTERSECTION, (n) => {
        if (n === firstId) return false;
        if (inSet.has(n)) { inside = true; return true; }
        path.push(toPx(g.coord(n))); return false;
      });
      if (inside) continue;
      const cls = e.w.cls;
      if (cls === 'link') continue; // a turning lane: part of the corner, not a leg
      if (!(widths[cls] > 0)) continue each;
      // Which way the leg runs: to the point o.look along it.
      let rest = o.look; let q = path[1];
      for (let i = 1; i < path.length; i++) {
        const d = Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]);
        if (d >= rest) { q = add(path[i - 1], add(path[i], path[i - 1], -1), d ? rest / d : 0); rest = 0; break; }
        rest -= d; q = path[i];
      }
      const v = add(q, path[0], -1); const len = Math.hypot(v[0], v[1]);
      if (len < 5) continue each; // a stub: no telling where it goes
      legs.push({ j, u: [v[0] / len, v[1] / len], mid: add(path[0], v, 0.5), cls, w: widths[cls],
        flow: (e.w.oneway || 0) * e.dir, name: plain(e.w.name) }); // flow 1: leaves, -1: arrives, 0: both
    }
    // The arms: the two carriageways of a divided road are one arm.
    const arms = [];
    for (const leg of legs) {
      const arm = arms.find((a) => a.legs.every((l) => l.flow && leg.flow && l.j !== leg.j && l.name === leg.name && dot(l.u, leg.u) > Math.cos((25 * Math.PI) / 180)));
      if (arm) arm.legs.push(leg); else arms.push({ legs: [leg] });
    }
    if (arms.length < 3) continue;
    for (const a of arms) {
      const s = a.legs.reduce((t, l) => add(t, l.u), [0, 0]); const len = Math.hypot(s[0], s[1]);
      a.u = [s[0] / len, s[1] / len]; a.n = left(a.u); a.angle = Math.atan2(a.u[1], a.u[0]);
      for (const l of a.legs) l.off = dot(add(l.mid, c, -1), a.n);
      a.lo = Math.min(...a.legs.map((l) => l.off - l.w / 2)); a.hi = Math.max(...a.legs.map((l) => l.off + l.w / 2));
      a.cls = a.legs.some((l) => l.cls === 'major') ? 'major' : 'minor';
      a.starts = [];
    }
    arms.sort((a, b) => a.angle - b.angle);
    // The corners: between each arm and the next one anticlockwise.
    const pieces = [];
    for (let i = 0; i < arms.length; i++) {
      const A = arms[i]; const B = arms[(i + 1) % arms.length];
      const turn = ((B.angle - A.angle + 2 * Math.PI) % (2 * Math.PI)) * 180 / Math.PI;
      if (turn < o.minAngle || turn > o.maxAngle) continue;
      const D = add(add(c, B.n, B.lo), add(c, A.n, A.hi), -1); const x = cross(A.u, B.u);
      const a = cross(D, B.u) / x; const b = cross(D, A.u) / x; // how far out along each arm the corner is
      if (!(a > 0 && a < o.far && b > 0 && b < o.far)) continue;
      const C = add(add(c, A.n, A.hi), A.u, a);
      const on = A.cls === 'major' && B.cls === 'major' ? 'major' : 'minor';
      const half = Math.tan((turn * Math.PI) / 360);
      const radius = Math.min(o.radius[on], o.reach * half); const d = radius / half; // d: from the corner to where the curve ends
      const TA = add(C, A.u, d); const O = add(TA, A.n, radius);
      // The kerb of each arm on this side: an arc about a point `x` out along the arm and `lat` to its side.
      A.kerbHi = { x: a + d, lat: A.hi + radius, r: radius }; B.kerbLo = { x: b + d, lat: B.lo - radius, r: radius };
      A.starts.push(a + o.back * d); B.starts.push(b + o.back * d);
      const from = Math.atan2(TA[1] - O[1], TA[0] - O[0]); const sweep = -(Math.PI - (turn * Math.PI) / 180);
      const arc = [];
      for (let k = 0; k <= 12; k++) { const t = from + (sweep * k) / 12; arc.push([O[0] + radius * Math.cos(t), O[1] + radius * Math.sin(t)]); }
      pieces.push({ type: 'Feature', properties: { part: 'corner', on }, geometry: { type: 'Polygon', coordinates: [[C, ...arc, C].map(toLonLat)] } });
      pieces.push({ type: 'Feature', properties: { part: 'curb', on }, geometry: { type: 'LineString', coordinates: arc.map(toLonLat) } });
    }
    if (!pieces.length) continue;
    out.push(...pieces);
    // A crosswalk across each arm in the curve of its corners, and a stop line before it where traffic arrives.
    const bulge = (k, x) => (k && x < k.x ? k.r - Math.sqrt(Math.max(0, k.r * k.r - (k.x - x) ** 2)) : 0); // how much wider the road is in the curve
    for (const A of arms) {
      if (!A.starts.length) continue;
      const s = Math.max(...A.starts);
      const across = add(c, A.u, s + o.walk / 2);
      const lo = A.lo - bulge(A.kerbLo, s + o.walk); const hi = A.hi + bulge(A.kerbHi, s + o.walk); // the kerbs at its outer edge
      const bars = Math.floor((hi - lo - o.bar) / (2 * o.bar)); // after the first bar: a gap and a bar, this many times
      if (bars < 1) continue;
      const first = (lo + hi) / 2 - ((2 * bars + 1) * o.bar) / 2;
      line(add(across, A.n, first), add(across, A.n, first + (2 * bars + 1) * o.bar), { part: 'crosswalk', on: A.cls });
      const stop = add(c, A.u, s + o.walk + o.stopGap);
      for (const l of A.legs) {
        if (l.flow === 1) continue;
        line(add(stop, A.n, l.flow ? l.off - l.w / 2 : l.off), add(stop, A.n, l.off + l.w / 2), { part: 'stop', on: l.cls });
      }
    }
  }
  return out;
}
