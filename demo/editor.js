// Stage 7 of the US map: the skin editor. Colour pickers and two sliders change the map as you go; the same checks
// as the default skins run on every change; "Save skin file" writes one JSON file. No account, no server, no AI.
import 'maplibre-gl/dist/maplibre-gl.css';
import '../src/theme/map-tokens.css';
import '../src/theme/controls.css';
import { dataUrl } from './urls.js';
import { createMap, buildStyle, SKINS, checkSkin, lintStyle, MAP_SLOTS, ATTRIBUTION } from '../src/index.js';

const q = new URLSearchParams(location.search);
const env = { dev: import.meta.env.DEV, origin: location.origin };
const BASEMAP = dataUrl(q.get('basemap'), import.meta.env.VITE_BASEMAP_URL ?? '/data/california.pmtiles', env);
const center = q.get('center')?.split(',').map(Number);
const abs = (u) => new URL(u, location.href).href;
const day = SKINS[0];

// What the colour names mean, in the order a person thinks about a map.
const GROUPS = [
  ['Land and water', ['bg', 'earth', 'water', 'park', 'wood', 'scrub', 'sand', 'school', 'hospital', 'industrial', 'pedestrian', 'aerodrome', 'runway', 'pier']],
  ['Roads and rail', ['road-highway', 'road-major', 'road-link', 'road-minor', 'road-other', 'casing', 'tunnel', 'rail', 'boundary']],
  ['Buildings', ['building', 'building-line', 'building-3d', 'building-3d-top']],
  ['Names', ['label-halo', 'label-place-major', 'label-place', 'label-road-major', 'label-road', 'label-water', 'water-label', 'poi', 'poi-green', 'poi-blue']],
  ['Road details', ['tc-signal', 'tc-lamp-red', 'tc-lamp-amber', 'tc-lamp-green', 'tc-stop', 'tc-white', 'tc-crossing', 'tc-bike', 'tc-bus', 'tc-label']],
  ['Your data', ['ramp-1', 'ramp-2', 'ramp-3', 'ramp-4', 'ramp-5', 'ramp-6', 'measure']],
];
GROUPS.push(['Sky and light', MAP_SLOTS.filter((s) => !GROUPS.some((g) => g[1].includes(s)))]);

// The skin being edited: `base` is what was opened; the two sliders shift it; `skin` is what the map shows and saves.
let base = structuredClone(day);
let skin = structuredClone(day);
const shift = { warmth: 0, light: 0 };

const hex = (n) => Math.round(Math.max(0, Math.min(255, n))).toString(16).padStart(2, '0').toUpperCase();
/** Warmer or cooler (red up, blue down) and lighter or darker, each -1..1. */
export function shifted(color, { warmth, light }) {
  let [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
  r += 28 * warmth; b -= 28 * warmth;
  const to = light > 0 ? 255 : 0; const k = Math.abs(light) * 0.35;
  return '#' + [r, g, b].map((v) => hex(v + (to - v) * k)).join('');
}
function apply() {
  skin = { ...base, colors: Object.fromEntries(Object.entries(base.colors).map(([k, v]) => [k, /^#[0-9a-f]{6}$/i.test(v) ? shifted(v, shift) : v])) };
}

const styleOf = (s) => buildStyle({}, s, { basemapUrl: 'pmtiles://' + abs(BASEMAP), attribution: ATTRIBUTION });
/** The same checks as the default skins: the file's own, then the label rules on the finished style. */
function problems(s) {
  const list = checkSkin(s);
  if (list.length) return list;
  try { return lintStyle(styleOf(s)).problems; } catch (err) { return [String(err.message ?? err)]; }
}

const h = (tag, attrs = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) { if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else if (v !== undefined && v !== false) el.setAttribute(k, v === true ? '' : v); }
  el.append(...kids);
  return el;
};
const slug = (t) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'my-skin';

const map = await createMap({ container: document.getElementById('map'), basemapUrl: BASEMAP, style: () => styleOf(skin), hash: true,
  ...(center ? { center } : {}), ...(q.has('zoom') ? { zoom: Number(q.get('zoom')) } : {}) });
window.__map = map;
map?.on('idle', () => { window.__mapIdle = true; });
// The first 'idle' can come before this line runs (the map is handed over after it has loaded).
if (map?.loaded()) window.__mapIdle = true;

const panel = document.getElementById('editor');
const checks = h('div', { id: 'ed-checks', role: 'status', 'aria-label': 'Skin checks' });
const save = h('button', { type: 'button', class: 'is-primary', onclick: download }, 'Save skin file');
const name = h('input', { type: 'text', 'aria-label': 'Skin name', value: 'My skin', oninput: () => { base.name = name.value; base.id = slug(name.value); changed(false); } });
const pickers = new Map();

let timer;
function changed(redraw = true) {
  apply();
  const list = problems(skin);
  checks.dataset.ok = String(!list.length);
  checks.replaceChildren(list.length ? `${list.length} thing${list.length > 1 ? 's' : ''} to fix before this skin can be saved:` : 'Passes every check. Ready to save.',
    ...(list.length ? [h('ul', {}, ...list.slice(0, 8).map((p) => h('li', {}, p)))] : []));
  save.disabled = list.length > 0;
  window.__editor = { skin, problems: list };
  if (!redraw || !map) return;
  clearTimeout(timer);
  // A broken skin never reaches the map: it keeps showing the last good one.
  if (!list.length) timer = setTimeout(() => { window.__mapIdle = false; map.setStyle(styleOf(skin)); }, 120);
}

function load(next) {
  base = structuredClone(next);
  base.colors = { ...base.colors };
  shift.warmth = 0; shift.light = 0;
  for (const el of panel.querySelectorAll('input[type="range"]')) el.value = '0';
  name.value = base.name ?? 'My skin';
  for (const [slot, el] of pickers) el.value = /^#[0-9a-f]{6}$/i.test(base.colors[slot] ?? '') ? base.colors[slot] : '#000000';
  changed();
}

function download() {
  const file = JSON.stringify({ id: slug(name.value), name: name.value, about: base.about && base !== day ? base.about : 'Made in the skin editor.', dark: !!base.dark,
    effects: base.effects ?? {}, colors: skin.colors }, null, 1) + '\n';
  window.__saved = file;
  const a = h('a', { href: URL.createObjectURL(new Blob([file], { type: 'application/json' })), download: `${slug(name.value)}.json` });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

const open = h('input', { type: 'file', accept: '.json,application/json', hidden: true, 'aria-label': 'Skin file', onchange: async () => {
  const file = open.files[0]; open.value = '';
  if (!file) return;
  let next;
  try { next = JSON.parse(await file.text()); } catch { next = null; }
  const list = next ? checkSkin(next) : ['The file is not valid JSON'];
  // A file with colours missing still opens (so it can be fixed here) as long as it is a skin at all.
  if (!next || typeof next.colors !== 'object' || !next.colors) { checks.dataset.ok = 'false'; checks.replaceChildren(`"${file.name}" is not a skin file: ${list[0]}. The skin on screen was kept.`); return; }
  load({ ...next, colors: { ...day.colors, ...next.colors } });
} });

const slider = (label, key) => h('label', { class: 'ed-row' }, label,
  h('input', { type: 'range', min: '-1', max: '1', step: '0.05', value: '0', 'aria-label': label, oninput: (e) => { shift[key] = Number(e.target.value); changed(); } }));
const dark = h('input', { type: 'checkbox', 'aria-label': 'Dark skin', onchange: () => { base.dark = dark.checked; changed(); } });

panel.replaceChildren(
  h('h1', {}, 'Skin editor'),
  h('label', { class: 'ed-row' }, 'Name', name),
  h('div', { class: 'ed-buttons' }, save, h('button', { type: 'button', onclick: () => open.click() }, 'Open a skin file'), open,
    h('button', { type: 'button', onclick: () => load(day) }, 'Start again from Day')),
  checks,
  h('h2', {}, 'Whole map'),
  slider('Cooler to warmer', 'warmth'), slider('Darker to lighter', 'light'),
  h('label', { class: 'ed-row' }, 'Dark skin (light icons)', dark),
  ...GROUPS.flatMap(([title, slots]) => [h('h2', {}, title), h('div', { class: 'ed-colors' }, ...slots.map((slot) => {
    const input = h('input', { type: 'color', value: day.colors[slot], 'aria-label': slot, oninput: () => { base.colors[slot] = input.value.toUpperCase(); changed(); } });
    pickers.set(slot, input);
    return h('label', { class: 'ed-color' }, input, slot);
  }))]),
);
load(day);
