// What OpenStreetMap says about control at each intersection: which are signalized, which legs stop, and where it doesn't say.
// Input: Overpass JSON (ways with node lists, nodes with places, tagged nodes). No AI, same answer every time.
//
// Signals  highway=traffic_signals, on the crossing itself or on the approaches. An approach signal belongs to the next crossing
//          the traffic it faces reaches (traffic_signals:direction, or the one-way direction, or else the nearest).
//          Crossings of the same roads within JOIN metres are one intersection, so a divided road counts once.
// Stops    highway=stop on a leg: that leg stops, for traffic in direction=forward or backward (no direction: the nearest
//          crossing). stop=all: every leg stops. highway=stop on the crossing itself without stop=all: it doesn't say which leg.
// Not said a crossing with no signal and no stop sign in the data, or a second leg of a stopping street with no sign of its own.
export const REACH = 60, JOIN = 45, BACK = 8, MATCH = 15;   // metres
const ALL = new Set(['all', '4way', 'all_way']), TURN = /^\((primary|secondary|tertiary)_link\)$/;   // a turning lane is part of its street, not a street
export const plain = (name) => name.replace(/^(north|south|east|west|[nsew])\.? /i, '').toLowerCase();

const metres = (lat0) => { const kx = 111320 * Math.cos((lat0 * Math.PI) / 180), ky = 110540; return { kx, ky, dist: (a, b) => Math.hypot((a.lon - b.lon) * kx, (a.lat - b.lat) * ky) }; };

export function readControl(osm) {
  const nodes = new Map(), ways = [];
  for (const e of osm.elements) {
    if (e.type === 'node') nodes.set(e.id, { ...(nodes.get(e.id) ?? {}), ...e });
    else if (e.type === 'way' && e.nodes) ways.push(e);
  }
  const { kx, ky, dist } = metres([...nodes.values()].find((n) => n.lat)?.lat ?? 0), at = (id) => nodes.get(id);
  // every street piece as a link between two neighbouring nodes; `ahead` is true in the way's own direction
  const links = new Map(), add = (a, l) => links.set(a, [...(links.get(a) ?? []), l]);
  for (const w of ways) for (let i = 1; i < w.nodes.length; i++) {
    const [a, b] = [w.nodes[i - 1], w.nodes[i]]; if (!at(a) || !at(b)) continue;
    const one = w.tags.oneway === 'yes' || w.tags.junction === 'roundabout' ? 1 : w.tags.oneway === '-1' ? -1 : 0, name = w.tags.name ?? `(${w.tags.highway})`;
    add(a, { to: b, ahead: true, name, one, way: w.id }); add(b, { to: a, ahead: false, name, one, way: w.id });
  }
  const crossing = (id) => { const l = links.get(id) ?? []; return l.length > 2 && new Set(l.map((x) => plain(x.name)).filter((n) => !TURN.test(n))).size > 1; };
  // follow the street from a node until it meets a crossing; `leg` is the last node before it
  const walk = (id, link) => { let far = 0, prev = id, cur = link; for (;;) { far += dist(at(prev), at(cur.to)); if (far > REACH) return null;
    if (crossing(cur.to)) return { node: cur.to, leg: prev, name: link.name, far }; let next = (links.get(cur.to) ?? []).filter((l) => l.to !== prev); if (next.length > 1) next = next.filter((l) => plain(l.name) === plain(cur.name)); if (next.length !== 1) return null; prev = cur.to; cur = next[0]; } };
  const facing = (n, dir) => { const l = links.get(n.id) ?? [];
    const found = l.filter((x) => (dir === 'forward' ? x.ahead : dir === 'backward' ? !x.ahead : x.one ? (x.one === 1) === x.ahead : true)).map((x) => walk(n.id, x)).filter(Boolean).sort((a, b) => a.far - b.far);
    return { hit: found[0] ?? null, unsure: !dir && found.length > 1 && found[1].far - found[0].far < 10 }; };

  const tagged = [...nodes.values()].filter((n) => n.tags?.highway && links.has(n.id)), crossings = [...links.keys()].filter(crossing);
  // group crossings of the same roads that lie close together
  const up = new Map(crossings.map((c) => [c, c])), root = (c) => { while (up.get(c) !== c) c = up.get(c); return c; }, names = (c) => new Set(links.get(c).map((l) => plain(l.name)).filter((n) => !TURN.test(n)));
  const alike = (a, b) => { const x = names(a), y = names(b), both = [...x].filter((n) => y.has(n)).length; return both >= 2; };
  for (const a of crossings) for (const b of crossings) if (a < b && dist(at(a), at(b)) <= JOIN && alike(a, b)) up.set(root(a), root(b));

  const places = new Map(); for (const c of crossings) { const r = root(c); if (!places.has(r)) places.set(r, { nodes: [], signals: [], stops: [], all: false, vague: 0 }); places.get(r).nodes.push(c); }
  const lone = [], loose = [];
  for (const n of tagged.filter((x) => x.tags.highway === 'traffic_signals')) {
    const c = crossing(n.id) ? n.id : facing(n, { forward: 'forward', backward: 'backward' }[n.tags['traffic_signals:direction']]).hit?.node;
    if (c) places.get(root(c)).signals.push(n.id); else lone.push(n);
  }
  // A signal with no crossing ahead: the far half of a divided road beside a signalized crossing, or a signal of its own (a crosswalk,
  // a fire station), which on a divided road is also two nodes for one signal.
  const roads = (n) => links.get(n.id).map((l) => plain(l.name)), alone = [];
  for (const n of lone) {
    const p = [...places.values()].filter((x) => x.signals.length && x.nodes.some((c) => dist(at(c), n) <= JOIN && roads(n).some((r) => names(c).has(r))))[0]; if (p) { p.signals.push(n.id); continue; }
    const a = alone.find((x) => x.some((m) => dist(m, n) <= JOIN && roads(m).some((r) => roads(n).includes(r)))); if (a) a.push(n); else alone.push([n]);
  }
  for (const n of tagged.filter((x) => x.tags.highway === 'stop')) {
    const dir = { forward: 'forward', backward: 'backward' }[n.tags.direction], all = ALL.has(n.tags.stop);
    if (crossing(n.id)) { const p = places.get(root(n.id)); if (all) p.all = true; else p.vague++; continue; }
    const { hit, unsure } = facing(n, dir); if (!hit) { loose.push(n); continue; }
    const p = places.get(root(hit.node)); if (all) p.all = true;
    if (unsure) p.vague++; else p.stops.push({ node: hit.node, leg: hit.leg, name: hit.name, lon: n.lon, lat: n.lat });
  }
  const mean = (l, k) => l.reduce((n, x) => n + at(x)[k], 0) / l.length;
  const out = [];
  for (const p of places.values()) {
    const place = { name: [...new Map(p.nodes.flatMap((c) => links.get(c)).map((l) => [plain(l.name), l.name])).values()].filter((n) => !n.startsWith('(')).join(' at ') || 'unnamed', lon: mean(p.nodes, 'lon'), lat: mean(p.nodes, 'lat'),
      spread: Math.max(0, ...p.nodes.map((c) => dist(at(c), { lon: mean(p.nodes, 'lon'), lat: mean(p.nodes, 'lat') }))), marks: p.signals.length };
    // the legs traffic comes in on, leaving out the short pieces between two halves of the same intersection
    const legs = p.nodes.flatMap((c) => links.get(c).filter((l) => !p.nodes.includes(l.to) && !(l.one && (l.one === 1) === l.ahead)).filter((l) => { const w = walk(c, l); return !(w && p.nodes.includes(w.node)); }).map((l) => {
      const a = at(c), b = at(l.to), d = dist(a, b), k = Math.min(1, BACK / d); return { node: c, first: l.to, name: l.name, lon: a.lon + (b.lon - a.lon) * k, lat: a.lat + (b.lat - a.lat) * k }; }));
    const has = (leg) => p.stops.some((s) => s.node === leg.node && (s.leg === leg.first || plain(s.name) === plain(leg.name) && dist(s, at(leg.first)) < dist(s, at(leg.node)) + REACH && same(s, leg)));
    const same = (s, leg) => { const c = at(leg.node), a = [(s.lon - c.lon) * kx, (s.lat - c.lat) * ky], b = [(leg.lon - c.lon) * kx, (leg.lat - c.lat) * ky]; return a[0] * b[0] + a[1] * b[1] > 0; };
    if (p.signals.length) { out.push({ ...place, control: 'signal', stops: p.stops }); continue; }
    if (p.all) { out.push({ ...place, control: 'stop', all: true, stops: [...p.stops, ...legs.filter((l) => !has(l))], unsaid: [] }); continue; }
    if (p.stops.length) { const streets = new Set(p.stops.map((s) => plain(s.name))); out.push({ ...place, control: 'stop', all: false, stops: p.stops, unsaid: legs.filter((l) => streets.has(plain(l.name)) && !has(l)) }); continue; }
    out.push({ ...place, control: 'not said', stops: [], unsaid: legs, vague: p.vague });
  }
  for (const a of alone) { const lon = a.reduce((n, x) => n + x.lon, 0) / a.length, lat = a.reduce((n, x) => n + x.lat, 0) / a.length;
    out.push({ name: `signal on ${links.get(a[0].id)[0].name}, away from a crossing`, lon, lat, spread: Math.max(...a.map((x) => dist(x, { lon, lat }))), marks: a.length, control: 'signal', alone: true, stops: [] }); }
  return { places: out, loose };
}

/** Compare what the map draws ([{kind, lon, lat}]) with the data (`places` from readControl), inside `area` [west, south, east, north]. */
export function compareControl(places, drawn, area) {
  const inside = (p) => p.lon >= area[0] && p.lon <= area[2] && p.lat >= area[1] && p.lat <= area[3], { dist } = metres((area[1] + area[3]) / 2);
  const here = places.filter(inside), signals = here.filter((p) => p.control === 'signal'), left = new Set(drawn.filter((d) => d.kind === 'traffic_signals' && inside(d)));
  const each = new Map(signals.map((p) => [p, 0])); let strays = 0;
  for (const d of left) { const p = places.filter((x) => x.control === 'signal').map((x) => [dist(x, d) - x.spread, x]).sort((a, b) => a[0] - b[0])[0]; if (p && p[0] <= REACH) { if (each.has(p[1])) each.set(p[1], each.get(p[1]) + 1); } else strays++; }
  const want = places.flatMap((p) => p.stops.map((s) => ({ ...s, place: p.name }))).filter(inside), used = new Set(), wrong = [];
  for (const d of drawn.filter((x) => x.kind === 'stop' && inside(x))) {
    const m = want.map((s, i) => [dist(s, d), i]).filter(([far, i]) => far <= MATCH && !used.has(i)).sort((a, b) => a[0] - b[0])[0];
    if (m) used.add(m[1]); else wrong.push(d);
  }
  return { signals: signals.length, one: [...each.values()].filter((n) => n === 1).length, many: [...each].filter(([, n]) => n > 1).map(([p, n]) => `${p.name} (${n})`), none: [...each].filter(([, n]) => n === 0).map(([p]) => p.name), strays,
    stops: want.length, matched: used.size, missing: want.filter((_, i) => !used.has(i)).map((s) => s.place), wrong: wrong.length,
    notSaid: here.filter((p) => p.control === 'not said').map((p) => p.name), partly: here.filter((p) => p.unsaid?.length && p.control === 'stop').map((p) => p.name) };
}
