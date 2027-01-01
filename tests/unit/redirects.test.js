import { it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';

it('the bare address map.aitransportationtools.com/ goes to the map, and the map page is there', () => {
  const rules = readFileSync('public/_redirects', 'utf8').split('\n').filter((l) => l.trim() && !l.startsWith('#')).map((l) => l.trim().split(/\s+/));
  expect(rules).toContainEqual(['/', '/demo/', '302']);
  expect(existsSync('demo/index.html')).toBe(true);
});
