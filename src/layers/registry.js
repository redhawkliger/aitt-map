/**
 * Data layers on top of the basemap: crashes, counts, aerial photos, a tool's results.
 * Each has an id, a name, a group, one or more sources and MapLibre layers, and can be switched on/off and made
 * see-through. Photo layers can also be faded: lightened and softened, for report backgrounds.
 */
import { GUARD_IMAGE, SHIELD_LAYER, SPARE_LAYER, guardImage, guardLayers, isGuard, spareShieldLayer, arrangeGuards } from './guard.js';

export class LayerExistsError extends Error {
  constructor(id) { super(`A map layer with id "${id}" already exists`); this.name = 'LayerExistsError'; }
}

const GROUPS = ['basemap', 'imagery', 'data'];
const OPACITY_PROPS = {
  raster: ['raster-opacity'], fill: ['fill-opacity'], line: ['line-opacity'], circle: ['circle-opacity', 'circle-stroke-opacity'],
  symbol: ['icon-opacity', 'text-opacity'], 'fill-extrusion': ['fill-extrusion-opacity'], heatmap: ['heatmap-opacity'],
};

const state = new WeakMap(); // map -> { entries: Map<id, entry>, styleFor?: (variant) => style }
function reg(map) {
  if (!state.has(map)) state.set(map, { entries: new Map() });
  return state.get(map);
}

/** Tell the registry how to build the basemap style for a variant, so setBasemapVariant can swap it. */
export function useBasemap(map, styleFor, variant = 'night') { Object.assign(reg(map), { styleFor, variant }); }

/** The current basemap variant, or undefined when useBasemap was never called. */
export function basemapVariant(map) { return reg(map).styleFor ? reg(map).variant : undefined; }

const changed = (map) => map.fire?.('aitt:layers');

/** The id of the first basemap label layer: aerial photos go under it so names stay readable on top. */
function firstLabelId(map) {
  const data = new Set([...reg(map).entries.values()].filter((e) => e.added).flatMap((e) => e.layers.map((l) => l.id)));
  return map.getStyle().layers.find((l) => l.type === 'symbol' && !data.has(l.id))?.id;
}

/**
 * A basemap's first road surface: the lowest line of its "roads" that is not an edge (casing), a tunnel, a rail line,
 * a runway or a pier. A layer that asks for metadata: { under: 'roads' } goes just below it: on the land and over the
 * street edges, with every road surface drawn on top of it.
 */
export const firstRoad = (layers) => layers.find((l) => l.type === 'line' && l['source-layer'] === 'roads' && !/casing|tunnel|rail|runway|taxiway|pier/.test(l.id))?.id;
const under = (map, l, before) => (l.metadata?.under === 'roads' ? firstRoad(map.getStyle().layers) ?? firstLabelId(map)
  : l.metadata?.under === 'labels' ? firstLabelId(map) : before);

const clamp = (v, dflt = 1) => Math.min(1, Math.max(0, Number.isFinite(v) ? v : dflt));
const isPhoto = (entry) => entry.layers.some((l) => l.type === 'raster');
// Fade 0..1: lift the darks, drain the colour and flatten the contrast, so a photo reads as a quiet backdrop.
const fadePaint = (fade) => ({ 'raster-brightness-min': 0.55 * fade, 'raster-saturation': -0.75 * fade || 0, 'raster-contrast': -0.3 * fade || 0 });

function applyOpacity(map, entry) {
  for (const l of entry.layers) {
    if (isGuard(l)) continue; // invisible already; it must stay placed while the layer shows at all
    for (const p of OPACITY_PROPS[l.type] ?? []) {
      const base = typeof l.paint?.[p] === 'number' ? l.paint[p] : 1;
      map.setPaintProperty(l.id, p, base * entry.opacity);
    }
  }
}
function applyFade(map, entry) {
  for (const l of entry.layers) {
    if (l.type !== 'raster') continue;
    for (const [p, v] of Object.entries(fadePaint(entry.fade))) map.setPaintProperty(l.id, p, v);
  }
}
function applyVisible(map, entry) {
  for (const l of entry.layers) if (map.getLayer(l.id)) map.setLayoutProperty(l.id, 'visibility', entry.visible ? 'visible' : 'none');
}

// Shields keep clear of data (guard.js). The hidden twins go just above the shield layer; the spare shield spots
// exist only while a marked layer is showing, so a map without one keeps its style unchanged.
function layerAbove(map, id) {
  const ls = map.getStyle().layers;
  return ls[ls.findIndex((l) => l.id === id) + 1]?.id;
}
function syncSpare(map) {
  if (!map.getLayer(SHIELD_LAYER)) return;
  const want = [...reg(map).entries.values()].some((e) => e.added && e.visible && e.layers.some((l) => isGuard(l) && map.getLayer(l.id)));
  if (want && !map.getLayer(SPARE_LAYER)) map.addLayer(spareShieldLayer(map.getStyle().layers.find((l) => l.id === SHIELD_LAYER)), SHIELD_LAYER);
  else if (!want && map.getLayer(SPARE_LAYER)) map.removeLayer(SPARE_LAYER);
}
function ensureGuardImage(map) {
  const img = guardImage(GUARD_IMAGE);
  if (!map.hasImage(GUARD_IMAGE)) map.addImage(GUARD_IMAGE, { width: img.width, height: img.height, data: img.data });
}

/**
 * @param {import('maplibre-gl').Map} map
 * @param {{id: string, name: string, group: 'basemap'|'data'|'imagery', source?: object,
 *          sources?: Record<string, object>, layers: object[], visible?: boolean, opacity?: number, fade?: number,
 *          restyle?: (variant: string) => object[], under?: 'labels', removable?: boolean,
 *          shieldsAvoid?: boolean|{size?: number}}} spec
 *        source: one source, added under the layer's id. sources: several, by their own ids, for one switch that
 *        draws from more than one place (e.g. statewide imagery with crisp local photos on top).
 *        restyle: rebuild the layers for another style variant (its colours), used by setBasemapVariant.
 *        under: 'labels' draws the layer under the map's own names (as photos are), so names stay readable and
 *        win the space over the layer's labels (one layer of the list can ask for the same with
 *        metadata: { under: 'labels' }, or with metadata: { under: 'roads' } lie under the map's road surfaces: a
 *        shape of the street's own ground, which no road may be cut by). removable: the panel shows a remove button (removeDataLayer).
 *        shieldsAvoid: route shields are never drawn on top of this layer's points; a blocked shield moves along
 *        its road to a clear spot. { size } gives the clear area in pixels for points that are not plain dots.
 */
export function addDataLayer(map, { id, name, group, source, sources, layers, visible = true, opacity = 1, fade = 0, restyle, under, removable = false, shieldsAvoid = false }) {
  const r = reg(map);
  if (shieldsAvoid) {
    const own = restyle;
    const guarded = (ls) => [...ls, ...guardLayers(ls, shieldsAvoid)];
    layers = guarded(layers);
    if (own) restyle = (v) => guarded(own(v));
  }
  const srcs = sources ?? { [id]: source };
  if (r.entries.has(id)) throw new LayerExistsError(id);
  if (!GROUPS.includes(group)) throw new Error(`Unknown layer group "${group}"`);
  // Check every source and map layer id against the live map and against registered layers not yet on it (hidden).
  const takenSrc = new Set([...r.entries.values()].flatMap((e) => Object.keys(e.sources)));
  for (const sid of Object.keys(srcs)) if (map.getSource(sid) || takenSrc.has(sid)) throw new LayerExistsError(sid);
  const taken = new Set([...r.entries.values()].flatMap((e) => e.layers.map((l) => l.id)));
  for (const l of layers) if (map.getLayer(l.id) || taken.has(l.id)) throw new LayerExistsError(l.id);
  const entry = { id, name, group, sources: srcs, layers, restyle, visible: !!visible, opacity: clamp(opacity),
    fade: clamp(fade, 0), added: false, under: under === 'labels' || group === 'imagery', removable: !!removable };
  // A hidden layer costs nothing (no file opened, nothing to wait for) until it is first switched on.
  if (entry.visible) mount(map, entry); // throws on a bad spec, before anything is registered
  r.entries.set(id, entry);
  syncSpare(map);
  changed(map);
}

function mount(map, entry) {
  const before = entry.under ? firstLabelId(map) : undefined;
  try {
    for (const [sid, src] of Object.entries(entry.sources)) map.addSource(sid, src);
    for (const l of entry.layers) {
      if (!isGuard(l)) map.addLayer(l, under(map, l, before));
      else if (map.getLayer(SHIELD_LAYER)) { ensureGuardImage(map); map.addLayer(l, layerAbove(map, SHIELD_LAYER)); }
    }
  } catch (err) {
    for (const l of entry.layers) if (map.getLayer(l.id)) map.removeLayer(l.id);
    for (const sid of Object.keys(entry.sources)) if (map.getSource(sid)) map.removeSource(sid);
    throw err;
  }
  entry.added = true;
  applyVisible(map, entry);
  applyOpacity(map, entry);
  if (isPhoto(entry)) applyFade(map, entry);
}

function entryOf(map, id) {
  const e = reg(map).entries.get(id);
  if (!e) throw new Error(`No map layer with id "${id}"`);
  return e;
}

/**
 * Replace the GeoJSON data of an overlay (e.g. new crash results). The new data also survives a style swap.
 */
export function setLayerData(map, id, data) {
  const e = entryOf(map, id);
  const sid = Object.keys(e.sources)[0];
  if (e.sources[sid].type !== 'geojson') throw new Error(`Layer "${id}" is not GeoJSON`);
  e.sources[sid] = { ...e.sources[sid], data };
  map.getSource(sid)?.setData(data);
}

/** Take a layer off the map and out of the panel. */
export function removeDataLayer(map, id) {
  const e = entryOf(map, id);
  if (e.added) {
    for (const l of e.layers) if (map.getLayer(l.id)) map.removeLayer(l.id);
    for (const sid of Object.keys(e.sources)) if (map.getSource(sid)) map.removeSource(sid);
  }
  reg(map).entries.delete(id);
  syncSpare(map);
  changed(map);
}

export function setLayerVisible(map, id, visible) {
  const e = entryOf(map, id);
  e.visible = !!visible;
  if (!e.added) { if (e.visible) mount(map, e); } else applyVisible(map, e);
  syncSpare(map);
  changed(map);
}

export function setLayerOpacity(map, id, opacity) {
  const e = entryOf(map, id);
  e.opacity = clamp(opacity);
  if (e.added) applyOpacity(map, e);
  changed(map);
}

/** Fade a photo layer 0..1 (0 = as shot, 1 = a light, quiet backdrop for reports). */
export function setLayerFade(map, id, fade) {
  const e = entryOf(map, id);
  e.fade = clamp(fade, 0);
  if (e.added) applyFade(map, e);
  changed(map);
}

/** @returns {{id: string, name: string, group: string, visible: boolean, opacity: number, fade?: number}[]}
 *  in the order added; fade only on photo layers. */
export function listLayers(map) {
  return [...reg(map).entries.values()].map((e) => ({ id: e.id, name: e.name, group: e.group, visible: e.visible,
    opacity: e.opacity, ...(isPhoto(e) ? { fade: e.fade } : {}), ...(e.removable ? { removable: true } : {}) }));
}

// A layer spec with the entry's visibility and opacity written in, for putting into a whole new style.
function withSettings(entry, l) {
  const out = { ...l, layout: { ...l.layout, visibility: entry.visible ? 'visible' : 'none' }, paint: { ...l.paint } };
  for (const p of OPACITY_PROPS[l.type] ?? []) out.paint[p] = (typeof l.paint?.[p] === 'number' ? l.paint[p] : 1) * entry.opacity;
  if (l.type === 'raster') Object.assign(out.paint, fadePaint(entry.fade));
  return out;
}

/** Swap night/day/plan. Data layers, their order, visibility and opacity all carry over. */
export function setBasemapVariant(map, variant) {
  const r = reg(map);
  if (!r.styleFor) throw new Error('Call useBasemap(map, styleFor) before setBasemapVariant');
  for (const e of r.entries.values()) if (!e.added && e.restyle) e.layers = e.restyle(variant);
  const entries = [...r.entries.values()].filter((e) => e.added);
  const fresh = new Map(); // layer id -> rebuilt layer, for entries that restyle per variant
  for (const e of entries) {
    if (!e.restyle) continue;
    e.layers = e.restyle(variant);
    for (const l of e.layers) fresh.set(l.id, withSettings(e, l));
  }
  swapStyle(map, r.styleFor(variant), variant, entries, fresh);
}

/**
 * Swap the base map for another finished style (a theme), keeping every data layer. `variant` is the name the data
 * layers restyle to: their colours come from the tokens of that name (themeTokens). Unlike setBasemapVariant this
 * needs no useBasemap, so the panel shows no style switch of its own.
 */
export function setBasemapStyle(map, style, variant) {
  const r = reg(map);
  for (const e of r.entries.values()) if (!e.added && e.restyle) e.layers = e.restyle(variant);
  const entries = [...r.entries.values()].filter((e) => e.added);
  const fresh = new Map();
  for (const e of entries) {
    if (!e.restyle) continue;
    e.layers = e.restyle(variant);
    for (const l of e.layers) fresh.set(l.id, withSettings(e, l));
  }
  swapStyle(map, style, variant, entries, fresh);
}

function swapStyle(map, style, variant, entries, fresh) {
  const r = reg(map);
  const dataIds = new Set(entries.flatMap((e) => e.layers.map((l) => l.id)));
  // Named before the swap: "style.load" can fire inside setStyle, and what draws then (a measurement) asks for the name.
  r.variant = variant;
  const c = map.getContainer();
  if (c?.dataset) c.dataset.mapVariant = variant;
  map.setStyle(style, {
    transformStyle: (prev, next) => {
      const carried = prev.layers.filter((l) => dataIds.has(l.id)).map((l) => fresh.get(l.id) ?? l);
      // Hidden twins that were left out of the old style (it had no shields) come back with the new one.
      for (const e of entries) for (const l of e.layers) if (isGuard(l) && !prev.layers.some((p) => p.id === l.id)) carried.push(withSettings(e, l));
      const sources = { ...next.sources };
      for (const e of entries) for (const [sid, src] of Object.entries(e.sources)) sources[sid] = prev.sources[sid] ?? src;
      const ground = carried.filter((l) => l.metadata?.under === 'roads'); // under the new style's road surfaces
      const imagery = carried.filter((l) => !ground.includes(l) && (l.metadata?.under === 'labels' || entries.find((e) => e.under && e.layers.some((x) => x.id === l.id))));
      const rest = carried.filter((l) => !imagery.includes(l) && !ground.includes(l));
      const layers = [...next.layers];
      const road = layers.findIndex((l) => l.id === firstRoad(layers));
      if (road < 0) imagery.unshift(...ground); else layers.splice(road, 0, ...ground);
      const at = layers.findIndex((l) => l.type === 'symbol');
      layers.splice(at < 0 ? layers.length : at, 0, ...imagery);
      const shown = new Set(entries.filter((e) => e.visible).flatMap((e) => e.layers.map((l) => l.id)));
      const all = [...layers, ...rest];
      // Twins go just above the shields, spare shield spots just under them; hidden twins need no spare spots.
      return { ...next, sources, layers: arrangeGuards(all, { spare: all.some((l) => isGuard(l) && shown.has(l.id)) }) };
    },
  });
  if (entries.some((e) => e.layers.some(isGuard))) map.once('styledata', () => { try { ensureGuardImage(map); } catch { /* the image resolver adds it */ } });
  changed(map);
}
