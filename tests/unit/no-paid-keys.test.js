import { describe, it, expect } from 'vitest';
import { scan, keysIn } from '../../scripts/check-no-paid-keys.mjs';

describe('no paid API key anywhere in the map', () => {
  it('this repo holds no key', () => {
    const r = scan(new URL('../..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
    expect(r.files).toBeGreaterThan(50);
    expect(r.keys).toEqual([]);
  });
  it('the check does find keys when they are there (made-up ones)', () => {
    const fake = ['const a = "sk-ant-' + 'api03-' + 'x'.repeat(40) + '";', 'KEY=AIza' + 'B'.repeat(35), 'token: pk.eyJ' + 'a'.repeat(30) + '.' + 'b'.repeat(20), 'nothing here'].join('\n');
    expect(keysIn(fake).map((k) => [k.what, k.line])).toEqual([['an Anthropic API key', 1], ['a Google API key', 2], ['a Mapbox token', 3]]);
    expect(keysIn('ANTHROPIC_API_KEY=\nconst sk = "sk-short";')).toEqual([]);
  });
});
