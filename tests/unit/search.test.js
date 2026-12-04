import { describe, it, expect } from 'vitest';
import { norm, match, edits, stateCode, metres, slug } from '../../src/search/text.js';
import { readCoordinates, readIntersection, readCity, createSearch } from '../../src/search/index.js';
import { meet, readRoads } from '../../scripts/build-search.mjs';

describe('search text', () => {
  it('shortens street words and drops accents and punctuation', () => {
    expect(norm('North Main Street')).toBe('n main st');
    expect(norm('Mission Blvd.')).toBe(norm('mission boulevard'));
    expect(norm('San José')).toBe('san jose');
    expect(slug('Union City')).toBe('union-city');
  });
  it('counts edits, with a swapped pair as one', () => {
    expect(edits('sacramento', 'sacremento')).toBe(1);
    expect(edits('chicago', 'chiacgo')).toBe(1);
    expect(edits('boston', 'denver', 2)).toBe(3);
  });
  it('scores exact above unfinished above misspelled above unrelated', () => {
    expect(match('Sacramento', 'Sacramento')).toBe(1);
    expect(match('sacram', 'Sacramento')).toBeGreaterThan(match('sacremento', 'Sacramento'));
    expect(match('sacremento', 'Sacramento')).toBeGreaterThan(0.6);
    expect(match('mission', 'Mission Boulevard')).toBeGreaterThan(0.85);
    expect(match('Decoto Rd', 'Decoto Road')).toBe(1);
    expect(match('Denver', 'Sacramento')).toBe(0);
  });
  it('knows the states and measures distance', () => {
    expect(stateCode('ca')).toBe('CA'); expect(stateCode('New York')).toBe('NY'); expect(stateCode('Union')).toBeNull();
    expect(metres([-122, 37], [-122, 37.001])).toBeCloseTo(111.2, 0);
  });
});

describe('reading what was typed', () => {
  it('reads coordinates, either order', () => {
    expect(readCoordinates('38.58, -121.49')).toEqual({ lon: -121.49, lat: 38.58 });
    expect(readCoordinates('(-121.49 38.58)')).toEqual({ lon: -121.49, lat: 38.58 });
    expect(readCoordinates('1600 Pennsylvania Ave')).toBeNull();
    expect(readCoordinates('95, 200')).toBeNull();
  });
  it('reads intersections and the city after them', () => {
    expect(readIntersection('Mission Blvd and Decoto Rd, Union City CA')).toEqual({ a: 'Mission Blvd', b: 'Decoto Rd', rest: 'Union City CA' });
    expect(readIntersection('5th Ave & 42nd St, New York')).toMatchObject({ a: '5th Ave', b: '42nd St' });
    expect(readIntersection('Portland, Oregon')).toBeNull();
    expect(readCity('Union City CA')).toEqual({ city: 'Union City', state: 'CA' });
    expect(readCity('Albany, New York')).toEqual({ city: 'Albany', state: 'NY' });
    expect(readCity('Springfield')).toEqual({ city: 'Springfield', state: null });
  });
});

describe('search from files only', () => {
  const data = {
    'cities.json': [['Union City', 'CA', -122.04, 37.59, 74000, 'union-city'], ['Fremont', 'CA', -121.99, 37.55, 230000, 'fremont'], ['Union City', 'NJ', -74.03, 40.77, 68000, 'union-city']],
    'city/CA/union-city.json': { streets: [['Decoto Road', -122.03, 37.59], ['Mission Boulevard', -122.02, 37.59], ['Whipple Road', -122.05, 37.6]] },
    'city/CA/union-city.x.json': { x: [[0, 1, -122.0195, 37.5906], [0, 2, -122.06, 37.6]] },
    'city/CA/fremont.json': { streets: [['Mission Boulevard', -121.95, 37.53]] }, 'city/CA/fremont.x.json': { x: [] },
    'city/NJ/union-city.json': { streets: [['Bergenline Avenue', -74.03, 40.77]] }, 'city/NJ/union-city.x.json': { x: [] },
    'places/s.json': [['Sacramento', 'CA', -121.49, 38.58, 525000, 'city'], ['Sacramento', 'KY', -87.27, 37.42, 450, 'town']],
  };
  const fetch = async (url) => { const k = url.replace('/s/', ''); return { ok: k in data, json: async () => data[k] }; };
  const { search } = createSearch({ base: '/s', photon: null, fetch });
  it('finds an intersection, with street words spelled differently or wrongly', async () => {
    for (const q of ['Mission Blvd and Decoto Rd, Union City CA', 'decoto road & mission boulevard, union city, california', 'Mision Blvd at Dekoto Rd, Union City CA']) {
      const [r] = await search(q);
      expect(r, q).toMatchObject({ detail: 'Union City, CA', lon: -122.0195, lat: 37.5906, kind: 'intersection' });
      expect(r.name).toContain('Decoto Road'); expect(r.name).toContain('Mission Boulevard');
    }
  });
  it('finds a street in a city, a misspelled city, and coordinates', async () => {
    expect((await search('Whipple Rd, Union City CA'))[0]).toMatchObject({ name: 'Whipple Road', kind: 'street' });
    expect((await search('Sacremento'))[0]).toMatchObject({ name: 'Sacramento', detail: 'California' });
    expect((await search('Sacramento, KY'))[0]).toMatchObject({ detail: 'Kentucky' });
    expect((await search('38.58, -121.49'))[0]).toMatchObject({ lon: -121.49, lat: 38.58, zoom: 16 });
    expect(await search('zzzzqq')).toEqual([]);
  });
});

describe('finding intersections in a tile', () => {
  it('finds where two segments cross or touch', () => {
    expect(meet(0, 0, 10, 10, 0, 10, 10, 0)).toEqual([5, 5]);
    expect(meet(0, 0, 100, 0, 50, 2, 50, 80)).toEqual([50, 0]); // a side street ending 2 units short of the main road
    expect(meet(0, 0, 100, 0, 50, 20, 50, 80)).toBeNull();
    expect(meet(0, 0, 100, 0, 0, 5, 100, 5)).toBeNull(); // side by side
  });
  it('lists streets and crossings, and leaves out bridges', () => {
    const r = readRoads([
      { name: 'Main St', grade: 0, lines: [[[100, 500], [3000, 500]]] },
      { name: 'Oak Ave', grade: 0, lines: [[[1000, 100], [1000, 500]]] }, // ends on Main St, which has no corner point there
      { name: 'Skyway', grade: 1, lines: [[[2000, 100], [2000, 900]]] }, // a bridge over Main St
    ]);
    expect(r.streets.map((s) => s[0]).sort()).toEqual(['Main St', 'Oak Ave', 'Skyway']);
    expect(r.crossings).toEqual([['Main St', 'Oak Ave', 1000, 500]]);
  });
});
