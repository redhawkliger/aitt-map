import { addDataLayer, listLayers } from '../layers/registry.js';
import { readLayerFiles, listProjections, NeedsProjectionError } from './read.js';
import { importedLayer, labelZoom, IMPORT_COLORS } from './layer.js';

const h = (tag, attrs = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) { if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else if (v !== undefined && v !== false) el.setAttribute(k, v === true ? '' : v); }
  el.append(...kids);
  return el;
};
const KIND = { points: 'point', lines: 'line', polygons: 'area', mixed: 'shape' };

/**
 * "Add a layer": a button (and drag and drop onto the map) that opens a shapefile or GeoJSON file from the user's
 * computer and draws it. The file is read in the browser; nothing is uploaded. A shapefile with no projection file
 * brings up one question: which projection it is in.
 *
 * @param {import('maplibre-gl').Map} map
 * @param {HTMLElement} el  where the button goes (e.g. the footer of mountLayerPanel)
 * @param {{limit?: number, fit?: boolean, onAdded?: (layer: object) => void}} [opts]
 * @returns {{addFiles(files: ArrayLike<File>, opts?: {projection?: string|number}): Promise<object[]>}}
 */
export function mountImport(map, el, { limit, fit = true, onAdded } = {}) {
  el.classList.add('aitt-import');
  const input = h('input', { type: 'file', multiple: true, hidden: true, 'aria-label': 'Layer file',
    accept: '.zip,.shp,.dbf,.prj,.cpg,.shx,.geojson,.json',
    onchange: () => { const files = [...input.files]; input.value = ''; if (files.length) addFiles(files); } });
  const button = h('button', { type: 'button', class: 'aitt-import-btn', onclick: () => input.click() }, 'Add a layer');
  const hint = h('div', { class: 'aitt-import-hint' }, 'Shapefile (.zip) or GeoJSON. Stays on this computer.');
  const status = h('div', { class: 'aitt-import-status', role: 'status', 'aria-label': 'Layer import' });
  const ask = h('div', { class: 'aitt-import-ask', hidden: true });
  el.replaceChildren(button, input, hint, status, ask);
  const say = (msg, kind = 'ok') => { status.textContent = msg; status.dataset.kind = kind; };

  let n = 0;
  // "… added" stays only while a layer it speaks of is on the map.
  let spokenOf = [];
  map.on('aitt:layers', () => {
    if (!spokenOf.length || listLayers(map).some((l) => spokenOf.includes(l.id))) return;
    spokenOf = []; say('');
  });
  function add(layer) {
    const taken = new Set(listLayers(map).map((l) => l.id));
    let id; do { id = `import-${++n}`; } while (taken.has(id));
    const text = layer.fields.find((f) => /^(name|namelsad|fullname|label|title)$/i.test(f));
    addDataLayer(map, importedLayer({ id, name: layer.name, data: layer.data, kind: layer.kind,
      color: IMPORT_COLORS[(n - 1) % IMPORT_COLORS.length], label: text, labelMinzoom: labelZoom(layer.count, layer.bounds) }));
    return { id, ...layer };
  }

  async function addFiles(files, { projection } = {}) {
    ask.hidden = true;
    spokenOf = [];
    say('Reading…');
    const started = performance.now();
    let layers;
    try {
      layers = await readLayerFiles(files, { projection, limit });
    } catch (err) {
      if (err instanceof NeedsProjectionError) { say(err.message, 'error'); await askProjection(files); return []; }
      say(err?.message ?? String(err), 'error');
      return [];
    }
    const added = layers.map(add);
    const box = added.reduce((b, l) => [Math.min(b[0], l.bounds[0]), Math.min(b[1], l.bounds[1]), Math.max(b[2], l.bounds[2]), Math.max(b[3], l.bounds[3])], [180, 90, -180, -90]);
    if (fit) map.fitBounds([[box[0], box[1]], [box[2], box[3]]], { padding: 60, maxZoom: 17, duration: 0 });
    say(added.map((l) => `${l.name}: ${l.count.toLocaleString('en-US')} ${KIND[l.kind]}${l.count === 1 ? '' : 's'} added`).join('. ') + '.');
    spokenOf = added.map((l) => l.id);
    for (const l of added) { l.ms = performance.now() - started; onAdded?.(l); }
    return added;
  }

  async function askProjection(files) {
    const list = await listProjections();
    const select = h('select', { 'aria-label': 'Projection' }, ...list.map((p) => h('option', { value: String(p.code) }, `${p.name} (EPSG:${p.code})`)));
    ask.replaceChildren(select, h('div', { class: 'aitt-import-ask-row' },
      h('button', { type: 'button', class: 'is-primary', onclick: () => addFiles(files, { projection: Number(select.value) }) }, 'Use this projection'),
      h('button', { type: 'button', onclick: () => { ask.hidden = true; say(''); } }, 'Cancel')));
    ask.hidden = false;
    select.focus();
  }

  // Drag and drop anywhere on the map.
  const box = map.getContainer();
  const veil = h('div', { class: 'aitt-import-drop' }, 'Drop a shapefile (.zip) or GeoJSON file');
  box.appendChild(veil);
  const hasFiles = (e) => [...(e.dataTransfer?.types ?? [])].includes('Files');
  let depth = 0;
  box.addEventListener('dragenter', (e) => { if (!hasFiles(e)) return; e.preventDefault(); depth++; veil.classList.add('is-on'); });
  box.addEventListener('dragover', (e) => { if (hasFiles(e)) e.preventDefault(); });
  box.addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; veil.classList.remove('is-on'); } });
  box.addEventListener('drop', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault(); depth = 0; veil.classList.remove('is-on');
    addFiles([...e.dataTransfer.files]);
  });

  return { addFiles };
}
