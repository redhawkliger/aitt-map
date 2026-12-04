/**
 * Skins: a skin is one JSON file that holds every colour of the map and a few effects. A new look is a new file,
 * not new code. Format:
 *   { "id": "day", "name": "Day", "about": "...", "dark": false,
 *     "effects": { "threeD": true, "noPois": true, "glow": [["roads_highway", 0.3, 1]] },   (all optional)
 *     "colors": { "bg": "#ECEEF0", "water": "#A9CDEE", ... one for every name in MAP_SLOTS } }
 * The same checks run on a skin made by hand, by the editor, or by an agent.
 */
import { buildStyle, MAP_SLOTS, FONTS } from './build.js';
import day from '../skins/day.json' with { type: 'json' };
import night from '../skins/night.json' with { type: 'json' };
import planner from '../skins/planner.json' with { type: 'json' };
import newspaper from '../skins/newspaper.json' with { type: 'json' };
import retro from '../skins/retro.json' with { type: 'json' };

/** The default skins, in the order a picker shows them. Day is the fallback. */
export const SKINS = [day, night, planner, newspaper, retro];
export const MIN_CONTRAST = 4.5; // label text against its halo (the WCAG AA figure for normal text)
export const MAX_FONT_FAMILIES = 3;
/** Label colours and the halo they are read against. */
const LABEL_SLOTS = ['label-road', 'label-road-major', 'label-place', 'label-place-major', 'label-water', 'water-label', 'poi', 'poi-green', 'poi-blue', 'tc-label'];

const WATER_LABELS = ['label-water', 'water-label'];

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
const lum = (hex) => { const [r, g, b] = rgb(hex).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
/** Contrast ratio of two #rrggbb colours, 1 (same) to 21 (black on white). */
export function contrast(a, b) {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Everything wrong with a skin, in plain words; an empty list means it is good. */
export function checkSkin(skin) {
  const problems = [];
  if (!skin || typeof skin !== 'object' || Array.isArray(skin)) return ['The skin is not a JSON object'];
  if (typeof skin.id !== 'string' || !/^[a-z0-9-]+$/.test(skin.id)) problems.push('"id" must be lower-case letters, digits or dashes');
  if (typeof skin.name !== 'string' || !skin.name) problems.push('"name" is missing');
  const colors = skin.colors && typeof skin.colors === 'object' ? skin.colors : {};
  for (const slot of MAP_SLOTS) {
    if (!(slot in colors)) problems.push(`colour "${slot}" is missing`);
    else if (!/^#[0-9a-f]{6}$/i.test(colors[slot])) problems.push(`colour "${slot}" must look like #1A2B3C, not ${JSON.stringify(colors[slot])}`);
  }
  for (const slot of Object.keys(colors)) if (!MAP_SLOTS.includes(slot)) problems.push(`"${slot}" is not a map colour`);
  if (problems.length) return problems;
  for (const slot of LABEL_SLOTS) {
    const behind = WATER_LABELS.includes(slot) ? 'water' : 'label-halo'; // water names are haloed in the water colour
    const c = contrast(colors[slot], colors[behind]);
    if (c < MIN_CONTRAST) problems.push(`"${slot}" on "${behind}" has contrast ${c.toFixed(2)}; it needs ${MIN_CONTRAST}`);
  }
  const fx = skin.effects ?? {};
  for (const g of fx.glow ?? []) {
    if (!Array.isArray(g) || typeof g[0] !== 'string' || typeof g[1] !== 'number' || typeof g[2] !== 'number' || (g[3] && !MAP_SLOTS.includes(g[3]))) problems.push(`glow ${JSON.stringify(g)} is not [layer, opacity, width, colour name]`);
  }
  if (new Set(Object.values(skin.fonts ?? FONTS).map((f) => f.split(' ')[0])).size > MAX_FONT_FAMILIES) problems.push(`more than ${MAX_FONT_FAMILIES} font families`);
  return problems;
}

/** The skin to draw with: the one given when it is good, Day when it is broken (the map never breaks over a skin). */
export function useSkin(skin, onProblem = (list) => console.warn('Skin not used, showing Day instead:', list.join('; '))) {
  const byId = typeof skin === 'string' ? SKINS.find((s) => s.id === skin) : skin;
  const problems = typeof skin === 'string' && !byId ? [`There is no skin called "${skin}"`] : checkSkin(byId);
  if (!problems.length) return byId;
  onProblem(problems);
  return day;
}

/** Read a skin file from an address. A file that is missing, is not JSON, or fails the checks gives Day. */
export async function loadSkin(url, onProblem, get = (...a) => fetch(...a)) {
  let skin = null;
  try {
    const r = await get(url);
    skin = r.ok ? await r.json() : { problem: `HTTP ${r.status}` };
  } catch (err) { skin = { problem: String(err?.message ?? err) }; }
  return useSkin(skin, onProblem);
}

/** The MapLibre style for a skin (a skin object, or the id of a default skin). */
export const skinStyle = (skin, opts) => buildStyle({}, useSkin(skin), opts);

/** Label rules, checked on a finished style. An empty list means it passes. */
export function lintStyle(style) {
  const problems = [];
  const families = new Set();
  const literal = (v) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : null);
  const shaded = style.layers.some((l) => l.type === 'hillshade');
  const haloWidth = (w) => (typeof w === 'number' ? w : Array.isArray(w) ? Math.min(...w.flat(4).filter((v, i, all) => typeof v === 'number' && typeof all[i - 1] === 'number')) : 0);
  for (const l of style.layers) {
    if (l.type !== 'symbol') continue;
    for (const p of ['text-allow-overlap', 'icon-allow-overlap', 'text-ignore-placement', 'icon-ignore-placement']) {
      if (l.layout?.[p] !== undefined && l.layout[p] !== false) problems.push(`${l.id}: ${p} lets labels overlap`);
    }
    if (l.layout?.['text-overlap'] && l.layout['text-overlap'] !== 'never') problems.push(`${l.id}: text-overlap lets labels overlap`);
    JSON.stringify(l.layout?.['text-font'] ?? []).replace(/"([A-Z][A-Za-z]+) [A-Za-z ]+?(?: v\d+)?"/g, (_, fam) => { families.add(fam); return ''; });
    const text = literal(l.paint?.['text-color']); const halo = literal(l.paint?.['text-halo-color']);
    // Over hill shading the halo is what keeps text readable: it must be there and wide enough to see.
    if (shaded && l.layout?.['text-field'] && halo && !(haloWidth(l.paint?.['text-halo-width']) >= 1)) problems.push(`${l.id}: halo under 1 px over hill shading`);
    if (l.layout?.['text-field'] && text && halo && contrast(text, halo) < MIN_CONTRAST) problems.push(`${l.id}: text ${text} on halo ${halo} has contrast ${contrast(text, halo).toFixed(2)}`);
    // A road shield's number sits on its own sign (the icon), so it needs no halo.
    if (l.layout?.['text-field'] && text && !halo && !l.layout['icon-image']) problems.push(`${l.id}: text has no halo colour`);
  }
  return { problems, families: [...families] };
}
