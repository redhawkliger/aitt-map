import { describe, it, expect } from 'vitest';
import { controls, graphOf, metres, degree, railCrossings, MID_REACH } from '../../scripts/controls.mjs';

// A hand-made street grid. One degree of latitude is 111,320 m; near the equator so is one of longitude.
const m = (x, y) => [x / 111320, y / 111320];
const at = (f) => [Math.round(f.geometry.coordinates[0] * 111320), Math.round(f.geometry.coordinates[1] * 111320)];
// The signs themselves; the one extra sign for the middle of an all-way stop (mid: 1) has tests of its own below.
const kinds = (r, k) => r.features.filter((f) => f.properties.kind === k && !f.properties.mid);
const middles = (r) => r.features.filter((f) => f.properties.mid);

// A plain four-leg intersection at (0,0): node 1 in the middle, legs 100 m long with a point 12 m out on each.
const cross = () => {
  const coords = { 1: m(0, 0), 10: m(-100, 0), 11: m(-12, 0), 20: m(100, 0), 21: m(12, 0), 30: m(0, -100), 31: m(0, -12), 40: m(0, 100), 41: m(0, 12) };
  const ways = [{ refs: [10, 11, 1, 21, 20], name: 'Main St' }, { refs: [30, 31, 1, 41, 40], name: 'Side St' }];
  return { coords, ways };
};

describe('signals: one mark per intersection', () => {
  it('a signal point on each of four approaches is one signal, in the middle', () => {
    const { coords, ways } = cross();
    const r = controls(graphOf(ways, coords), [11, 21, 31, 41].map((id) => ({ id, kind: 'traffic_signals', tags: {} })));
    expect(kinds(r, 'traffic_signals')).toHaveLength(1);
    expect(at(r.features[0])).toEqual([0, 0]);
    expect(r.features[0].properties.n).toBe(4);
    expect(r.counts).toMatchObject({ signalPoints: 4, signalIntersections: 1 });
  });
  it('a divided road crossing a divided road (four junction points, 25 m apart) is one signal, in the middle', () => {
    const coords = { 1: m(0, 0), 2: m(25, 0), 3: m(0, 25), 4: m(25, 25),
      10: m(-200, 0), 11: m(200, 0), 12: m(-200, 25), 13: m(200, 25), 20: m(0, -200), 21: m(0, 200), 22: m(25, -200), 23: m(25, 200) };
    const ways = [{ refs: [10, 1, 2, 11], oneway: 1 }, { refs: [13, 4, 3, 12], oneway: 1 }, { refs: [21, 3, 1, 20], oneway: 1 }, { refs: [22, 2, 4, 23], oneway: 1 }];
    const r = controls(graphOf(ways, coords), [1, 2, 3, 4].map((id) => ({ id, kind: 'traffic_signals', tags: {} })));
    expect(kinds(r, 'traffic_signals')).toHaveLength(1);
    expect(at(r.features[0])).toEqual([13, 13]);
  });
  it('two intersections a block apart stay two', () => {
    const coords = { 1: m(0, 0), 2: m(120, 0), 10: m(-100, 0), 11: m(220, 0), 20: m(0, -100), 21: m(0, 100), 30: m(120, -100), 31: m(120, 100) };
    const ways = [{ refs: [10, 1, 2, 11] }, { refs: [20, 1, 21] }, { refs: [30, 2, 31] }];
    expect(kinds(controls(graphOf(ways, coords), [1, 2].map((id) => ({ id, kind: 'traffic_signals', tags: {} }))), 'traffic_signals')).toHaveLength(2);
  });
  it('a signal point belongs to the intersection its traffic is heading for, not a driveway behind it', () => {
    const { coords, ways } = cross();
    coords[50] = m(-30, 0); coords[51] = m(-30, 40);
    ways[0] = { refs: [10, 50, 11, 1, 21, 20], name: 'Main St' }; ways.push({ refs: [50, 51], minor: true });
    // the point is at -22: 8 m from the driveway, 22 m from the intersection, and faces traffic heading east
    coords[52] = m(-22, 0); ways[0].refs = [10, 50, 52, 11, 1, 21, 20];
    const r = controls(graphOf(ways, coords), [{ id: 52, kind: 'traffic_signals', tags: { 'traffic_signals:direction': 'forward' } }]);
    expect(at(r.features[0])).toEqual([0, 0]);
  });
  it('a signal with no intersection near it (a mid-block crossing) stays where it is', () => {
    const coords = { 1: m(0, 0), 2: m(300, 0), 3: m(600, 0) };
    const r = controls(graphOf([{ refs: [1, 2, 3] }], coords), [{ id: 2, kind: 'traffic_signals', tags: {} }]);
    expect(at(r.features[0])).toEqual([300, 0]);
  });
});

describe('stop signs: only the leg that stops', () => {
  it('a two-way stop: signs on the side street only, at its stop lines; none on the main street', () => {
    const { coords, ways } = cross();
    const r = controls(graphOf(ways, coords), [31, 41].map((id) => ({ id, kind: 'stop', tags: {} })));
    expect(kinds(r, 'stop').map(at).sort()).toEqual([[0, -12], [0, 12]]);
    expect(r.unknown).toEqual([]);
    expect(r.counts.stopSigns).toBe(2);
  });
  it('a stop mapped on the junction itself does not say which leg: no sign, and it is listed', () => {
    const { coords, ways } = cross();
    const r = controls(graphOf(ways, coords), [{ id: 1, kind: 'stop', tags: {} }, { id: 1, kind: 'give_way', tags: {} }]);
    expect(r.features).toEqual([]);
    expect(r.unknown.map((u) => [u.kind, u.streets])).toEqual([['stop', 'Main St / Side St'], ['give_way', 'Main St / Side St']]);
    expect(r.counts).toMatchObject({ stopUnknownLeg: 1, yieldUnknownLeg: 1, stopSigns: 0 });
  });
  it('"minor road stops" on the junction is still not drawn: which street is minor is a judgement', () => {
    const { coords, ways } = cross();
    const r = controls(graphOf(ways, coords), [{ id: 1, kind: 'stop', tags: { stop: 'minor' } }]);
    expect(r.features).toEqual([]);
    expect(r.unknown[0].says).toBe('minor');
  });
  it('a stop on the junction is not listed when its legs carry their own signs', () => {
    const { coords, ways } = cross();
    const r = controls(graphOf(ways, coords), [{ id: 1, kind: 'stop', tags: {} }, { id: 31, kind: 'stop', tags: {} }]);
    expect(kinds(r, 'stop').map(at)).toEqual([[0, -12]]);
    expect(r.unknown).toEqual([]);
  });
  it('an all-way stop mapped on the junction: a sign on every leg, a stop-line back', () => {
    const { coords, ways } = cross();
    const r = controls(graphOf(ways, coords), [{ id: 1, kind: 'stop', tags: { stop: 'all' } }]);
    expect(kinds(r, 'stop').map(at).sort()).toEqual([[-8, 0], [0, -8], [0, 8], [8, 0]]);
    expect(kinds(r, 'stop').every((f) => f.properties.est === 1 && f.properties.allway === 1)).toBe(true);
    expect(r.counts).toMatchObject({ allWayStops: 1, stopSigns: 4, stopSignsWorkedOut: 4 });
  });
  it('an all-way stop with two legs mapped: those keep their place, the other two are added', () => {
    const { coords, ways } = cross();
    const r = controls(graphOf(ways, coords), [{ id: 31, kind: 'stop', tags: { stop: 'all' } }, { id: 41, kind: 'stop', tags: { stop: 'all' } }]);
    expect(kinds(r, 'stop').map(at).sort()).toEqual([[-8, 0], [0, -12], [0, 12], [8, 0]]);
    expect(kinds(r, 'stop').filter((f) => f.properties.est)).toHaveLength(2);
  });
  it('an all-way stop: no sign on a one-way street that only leaves', () => {
    const { coords, ways } = cross();
    ways[1] = { refs: [1, 41, 40], oneway: 1, name: 'Side St' }; // leaves northward; nothing arrives from the south
    const r = controls(graphOf(ways, coords), [{ id: 1, kind: 'stop', tags: { stop: 'all' } }]);
    expect(kinds(r, 'stop').map(at).sort()).toEqual([[-8, 0], [8, 0]]);
  });
  it('a stop sign that is not for a street intersection is not drawn: a car park exit, or far from any crossing', () => {
    const { coords, ways } = cross();
    coords[60] = m(-90, 0); ways[0].refs = [10, 60, 11, 1, 21, 20]; // 90 m from the crossing
    const r = controls(graphOf(ways, coords), [{ id: 60, kind: 'stop', tags: {} }]);
    expect(kinds(r, 'stop')).toEqual([]);
    expect(r.counts.notAtAnIntersection).toBe(1);
  });
  it('a sign with no direction half way between two crossings is for neither: listed, not drawn', () => {
    const coords = { 1: m(0, 0), 2: m(60, 0), 5: m(31, 0), 10: m(-100, 0), 11: m(160, 0), 20: m(0, -100), 21: m(0, 100), 30: m(60, -100), 31: m(60, 100) };
    const ways = [{ refs: [10, 1, 5, 2, 11], name: 'Main St' }, { refs: [20, 1, 21], name: 'A St' }, { refs: [30, 2, 31], name: 'B St' }];
    const r = controls(graphOf(ways, coords), [{ id: 5, kind: 'stop', tags: {} }]);
    expect(kinds(r, 'stop')).toEqual([]);
    expect(r.unknown).toHaveLength(1);
  });
  it('a road cut into two ways near the intersection is still one leg', () => {
    const { coords, ways } = cross();
    coords[32] = m(0, -40);
    ways[1] = { refs: [32, 31, 1, 41, 40], name: 'Side St' }; ways.push({ refs: [30, 32], name: 'Side St' });
    coords[33] = m(0, -60); ways[2].refs = [30, 33, 32];
    const r = controls(graphOf(ways, coords), [{ id: 33, kind: 'stop', tags: { stop: 'all' } }]);
    expect(r.counts.allWayStops).toBe(1); // the sign 60 m back, on the next way, found its intersection
    expect(kinds(r, 'stop')).toHaveLength(4);
  });
  it('helpers: distance in metres, and how many pieces meet at a node', () => {
    const { coords, ways } = cross();
    expect(metres(m(0, 0), m(30, 40))).toBeCloseTo(50, 3);
    const g = graphOf(ways, coords);
    expect([degree(g, 1), degree(g, 11), degree(g, 10)]).toEqual([4, 2, 1]);
  });
});

describe('all-way stops: one sign for the middle, to show while the leg signs would pile up', () => {
  it('four legs worked out 8 m back: one middle sign, at the middle, marked stop / allway / mid', () => {
    const { coords, ways } = cross();
    const r = controls(graphOf(ways, coords), [{ id: 1, kind: 'stop', tags: { stop: 'all' } }]);
    expect(middles(r).map(at)).toEqual([[0, 0]]);
    expect(middles(r)[0].properties).toEqual({ kind: 'stop', allway: 1, mid: 1 });
    expect(r.counts).toMatchObject({ allWayStops: 1, allWayMiddles: 1, stopSigns: 4 }); // the middle sign is not a fifth stop sign
  });
  it('every leg sign of an all-way stop is marked allway, also a mapped one whose own tags do not say so', () => {
    const { coords, ways } = cross();
    const r = controls(graphOf(ways, coords), [{ id: 1, kind: 'stop', tags: { stop: 'all' } }, { id: 31, kind: 'stop', tags: {} }]);
    expect(kinds(r, 'stop')).toHaveLength(4);
    expect(kinds(r, 'stop').every((f) => f.properties.allway === 1)).toBe(true);
    expect(middles(r)).toHaveLength(1);
  });
  it('the middle sign is never further than 15 m from a leg sign: with every sign mapped far back it stands at the nearest one', () => {
    const { coords, ways } = cross();
    for (const [id, x, y] of [[11, -30, 0], [21, 25, 0], [31, 0, -40], [41, 0, 35]]) coords[id] = m(x, y);
    const r = controls(graphOf(ways, coords), [11, 21, 31, 41].map((id) => ({ id, kind: 'stop', tags: { stop: 'all' } })));
    expect(kinds(r, 'stop')).toHaveLength(4);
    expect(middles(r).map(at)).toEqual([[25, 0]]);
    expect(MID_REACH).toBeLessThan(15);
  });
  it('a two-way stop has no middle sign, and its signs are not marked allway', () => {
    const { coords, ways } = cross();
    const r = controls(graphOf(ways, coords), [31, 41].map((id) => ({ id, kind: 'stop', tags: {} })));
    expect(middles(r)).toEqual([]);
    expect(kinds(r, 'stop').some((f) => f.properties.allway)).toBe(false);
  });
  it('a divided all-way stop (two halves 20 m apart) is one intersection: one middle sign', () => {
    const coords = { 1: m(0, 0), 2: m(0, 20), 10: m(-100, 0), 11: m(100, 0), 12: m(-100, 20), 13: m(100, 20), 20: m(0, -100), 21: m(0, 120) };
    const ways = [{ refs: [10, 1, 11], oneway: 1, name: 'Main St' }, { refs: [13, 2, 12], oneway: 1, name: 'Main St' }, { refs: [20, 1, 2, 21], name: 'Side St' }];
    const r = controls(graphOf(ways, coords), [{ id: 1, kind: 'stop', tags: { stop: 'all' } }]);
    expect(r.counts.allWayStops).toBe(1);
    expect(middles(r)).toHaveLength(1);
    const signs = kinds(r, 'stop').map((f) => f.geometry.coordinates);
    expect(Math.min(...signs.map((c) => metres(c, middles(r)[0].geometry.coordinates)))).toBeLessThanOrEqual(MID_REACH);
  });
});

describe('rail crossings: one crossbuck per crossing', () => {
  it('a point per track, 5 m apart, and a point per carriageway, 20 m apart, are one crossing at their middle', () => {
    const r = railCrossings([m(0, 0), m(5, 0), m(0, 20), m(5, 20)]);
    expect(r).toHaveLength(1);
    expect(r[0].properties).toEqual({ kind: 'level_crossing', n: 4 });
    expect(at(r[0])).toEqual([3, 10]);
  });
  it('crossings a block apart stay apart; a lone point stays where it is', () => {
    const r = railCrossings([m(0, 0), m(120, 0), m(124, 0)]);
    expect(r.map(at).sort((a, b) => a[0] - b[0])).toEqual([[0, 0], [122, 0]]);
    expect(railCrossings([])).toEqual([]);
  });
});
