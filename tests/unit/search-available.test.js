import { describe, it, expect } from 'vitest';
import { createSearch } from '../../src/search/index.js';

const answer = (status, body) => ({ ok: status === 200, status, json: async () => { if (body === undefined) throw new SyntaxError('not JSON'); return body; } });

describe('is there anything to search in?', () => {
  it('no, when the search files are not there', async () => {
    const e = createSearch({ base: '/s', photon: null, fetch: async () => answer(404) });
    expect(await e.available()).toBe(false);
    expect(await e.search('Sacramento')).toEqual([]);
  });
  it('no, when the server sends a web page in place of the file', async () => {
    expect(await createSearch({ base: '/s', photon: null, fetch: async () => answer(200) }).available()).toBe(false);
  });
  it('yes, with the search files', async () => {
    expect(await createSearch({ base: '/s', photon: null, fetch: async () => answer(200, []) }).available()).toBe(true);
  });
  it('yes, with Photon alone', async () => {
    const e = createSearch({ base: '/s', photon: 'http://p', fetch: async (u) => (u.startsWith('http://p') ? answer(200, { features: [] }) : answer(404)) });
    await e.search('Sacramento');
    expect(await e.available()).toBe(true);
  });
  it('a server error is asked again; a missing file is not', async () => {
    let status = 503; let asked = 0;
    const e = createSearch({ base: '/s', photon: null, fetch: async () => { asked++; return answer(status, []); } });
    expect(await e.available()).toBe(false);
    status = 200;
    expect(await e.available()).toBe(true);
    status = 404; asked = 0;
    const gone = createSearch({ base: '/s', photon: null, fetch: async () => { asked++; return answer(404); } });
    await gone.available(); await gone.available();
    expect(asked).toBe(1);
  });
});
