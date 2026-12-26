/** The search box: type, pick a result (click, or arrow keys and Enter), and the map goes there. */
import { Marker } from 'maplibre-gl';

/**
 * Move the map to a search result. Near places slide; far ones jump, so the wait is for one screen of map, not for
 * every screen along the way.
 * @returns {Promise<number>} milliseconds until the place was fully drawn
 */
export function goTo(map, result) {
  const started = performance.now();
  return new Promise((done) => {
    const target = { center: [result.lon, result.lat], zoom: result.zoom, pitch: map.getPitch(), bearing: map.getBearing() };
    const px = map.project(target.center); const { width, height } = map.getCanvas().getBoundingClientRect();
    const near = Math.abs(map.getZoom() - result.zoom) < 2 && px.x > -width && px.x < 2 * width && px.y > -height && px.y < 2 * height;
    const settle = () => {
      if (map.isMoving() || !map.areTilesLoaded()) { map.once('idle', settle); return; }
      done(performance.now() - started);
    };
    map.once('idle', settle);
    if (near) map.easeTo({ ...target, duration: 450 }); else map.jumpTo(target);
    map.triggerRepaint();
  });
}

/**
 * @param {import('maplibre-gl').Map} map
 * @param {HTMLElement} el
 * @param {{search: Function, available?: () => Promise<boolean>}} engine  from createSearch()
 * @param {{placeholder?: string, wait?: number}} [opts]  wait: ms of quiet typing before searching
 */
export function mountSearchBox(map, el, engine, { placeholder = 'Search a place, address or intersection', wait = 80 } = {}) {
  el.className = 'aitt-search';
  el.innerHTML = '<input type="search" autocomplete="off" spellcheck="false" role="combobox" aria-expanded="false" aria-controls="aitt-search-list" aria-autocomplete="list"><ul id="aitt-search-list" role="listbox" hidden></ul><p role="status"></p>';
  const input = el.querySelector('input'); const list = el.querySelector('ul'); const status = el.querySelector('p');
  input.placeholder = placeholder; input.setAttribute('aria-label', 'Search the map');
  let results = []; let active = -1; let timer; let running; let marker;
  let shownFor = null; // the typed words `results` belong to
  let went = null; // what the box says after going to a result
  let going = 0; // searches started with Enter that are still running
  const say = (text) => { status.textContent = text; };
  const show = () => {
    list.replaceChildren(...results.map((r, i) => {
      const li = document.createElement('li');
      li.setAttribute('role', 'option'); li.id = `aitt-search-${i}`; li.setAttribute('aria-selected', String(i === active));
      const b = document.createElement('b'); b.textContent = r.name;
      const s = document.createElement('span'); s.textContent = r.detail;
      li.append(b, s);
      li.addEventListener('mousedown', (e) => { e.preventDefault(); pick(i); });
      return li;
    }));
    list.hidden = !results.length;
    input.setAttribute('aria-expanded', String(results.length > 0));
    if (active >= 0) input.setAttribute('aria-activedescendant', `aitt-search-${active}`); else input.removeAttribute('aria-activedescendant');
  };
  const close = () => {
    clearTimeout(timer); running?.abort(); // a search still on its way must not open the list again
    results = []; active = -1; shownFor = null; show(); say('');
  };
  const unpin = () => { marker?.remove(); marker = null; };
  async function run(text) {
    running?.abort();
    running = new AbortController();
    const mine = running;
    const c = map.getCenter();
    try {
      const found = await engine.search(text, { near: [c.lng, c.lat], signal: mine.signal });
      if (mine.signal.aborted) return found;
      let message = '';
      if (text.trim() && !found.length) {
        const canSearch = (await engine.available?.()) ?? true;
        if (mine.signal.aborted) return found;
        message = canSearch ? 'Nothing found. The map stays where it is.' : "Place search isn't available here. Coordinates such as 38.58, -121.49 work.";
      }
      results = found; active = -1; shownFor = text;
      say(message);
      show();
      el.dispatchEvent(new CustomEvent('aitt:results', { detail: { text, results: found } }));
      return found;
    } catch (err) {
      if (!mine.signal.aborted) console.warn('Search failed:', err); // a newer search taking over is not a failure
      return [];
    }
  }
  async function pick(i) {
    const r = results[i];
    if (!r) return null;
    input.value = went = [r.name, r.kind === 'coordinates' ? '' : r.detail].filter(Boolean).join(', ');
    close();
    marker?.remove();
    const pin = document.createElement('div'); pin.className = 'aitt-search-pin';
    marker = new Marker({ element: pin });
    marker.setLngLat([r.lon, r.lat]).addTo(map);
    const ms = await goTo(map, r);
    el.dispatchEvent(new CustomEvent('aitt:went', { detail: { result: r, ms } }));
    return { result: r, ms };
  }
  input.addEventListener('input', () => {
    if (!input.value.trim()) unpin(); // an emptied box means the search is over
    clearTimeout(timer); timer = setTimeout(() => run(input.value), wait);
  });
  input.addEventListener('keydown', async (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!results.length && input.value.trim()) { clearTimeout(timer); await run(input.value); }
      if (results.length) { active = e.key === 'ArrowDown' ? (active + 1) % results.length : (active <= 0 ? results.length : active) - 1; show(); }
    } else if (e.key === 'Enter') {
      e.preventDefault(); clearTimeout(timer);
      // The list may still show the answers to the first few letters: go only to an answer to what is typed now.
      const typed = input.value;
      if (shownFor !== typed) {
        going++;
        await run(typed);
        going--;
        if (shownFor !== typed || input.value !== typed) return;
        if (!results.length && document.activeElement !== input) { close(); return; } // gone elsewhere meanwhile
      }
      pick(Math.max(0, active));
    } else if (e.key === 'Escape') { e.stopPropagation(); close(); } // this Escape is for the box, not for a measurement
  });
  // Back in the box after looking elsewhere: the answers to what is still typed there.
  input.addEventListener('focus', () => { if (input.value.trim() && input.value !== went) run(input.value); });
  input.addEventListener('blur', () => {
    if (!going) close();
  });
  return { search: run, pick, input, clear: () => { unpin(); input.value = ''; close(); } };
}
