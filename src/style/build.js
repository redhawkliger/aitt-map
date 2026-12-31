import { layers, namedFlavor } from '@protomaps/basemaps';

export const VARIANTS = ['night', 'day', 'plan', 'neon', 'matrix', 'ember', 'cyber', 'report'];

// What each style adds on top of its colours. Neon (the website's look) glows harder and lights the main roads too.
const EFFECTS = {
  night: { dark: true, threeD: true, glow: [['roads_highway', 0.28, 1]] },
  day: { dark: false },
  plan: { dark: false },
  neon: { dark: true, threeD: true, glow: [['roads_highway', 0.55, 1.15], ['roads_major', 0.32, 0.6]] },
  matrix: { dark: true, threeD: true, glow: [['roads_highway', 0.6, 1.2], ['roads_major', 0.38, 0.7]] },
  ember: { dark: true, threeD: true, glow: [['roads_highway', 0.55, 1.15], ['roads_major', 0.3, 0.6]] },
  // Cyberpunk: every road glows in its own traffic-light colour (a fourth entry names the colour slot).
  cyber: { dark: true, threeD: true, glow: [['roads_highway', 0.6, 1.2, 'road-highway'], ['roads_major', 0.4, 0.7, 'road-major'],
    ['roads_minor', 0.28, 0.35, 'road-minor']] },
  // Report: a quiet, flat base for study figures; no shop icons.
  report: { dark: false, noPois: true },
};
import { shieldLayer } from './shields.js';
export const FONTS = { regular: 'Overpass Regular', semibold: 'Overpass SemiBold', bold: 'Overpass Bold', italic: 'Overpass Italic' };
export const MAP_SLOTS = [
  'bg', 'earth', 'water', 'water-label', 'park', 'wood', 'scrub', 'sand', 'school', 'hospital', 'industrial',
  'pedestrian', 'aerodrome', 'runway', 'pier', 'building', 'building-3d', 'casing', 'tunnel', 'road-other',
  'road-minor', 'road-link', 'road-major', 'road-highway', 'rail', 'boundary', 'label-road', 'label-road-major',
  'label-place', 'label-place-major', 'label-halo', 'label-water', 'poi', 'poi-green', 'poi-blue',
  'building-3d-top', 'glow', 'sky', 'haze', 'light',
  // road details layer (src/layers/traffic.js)
  'tc-signal', 'tc-lamp-red', 'tc-lamp-amber', 'tc-lamp-green', 'tc-stop', 'tc-white', 'tc-crossing', 'tc-bike',
  'tc-bus', 'tc-label',
  // app overlays (src/layers/overlays.js): 6-step value ramp, best/lowest to worst/highest (LOS A-F, KABCO)
  'ramp-1', 'ramp-2', 'ramp-3', 'ramp-4', 'ramp-5', 'ramp-6',
  // measure tool line
  'measure',
  // building edges
  'building-line',
];

// Protomaps flavor key → our slot. First match wins. An unknown key throws, so a basemaps upgrade that adds a
// colour is noticed instead of silently keeping a non-token colour.
const RULES = [
  [/_halo$/, 'label-halo'], [/casing/, 'casing'], [/^tunnel_/, 'tunnel'],
  [/^background$/, 'bg'], [/^(earth|glacier)$/, 'earth'], [/^water$/, 'water'],
  [/^(park_a|park_b|zoo)$/, 'park'], [/^wood_/, 'wood'], [/^scrub_/, 'scrub'], [/^(sand|beach)$/, 'sand'],
  [/^school$/, 'school'], [/^hospital$/, 'hospital'], [/^(industrial|military)$/, 'industrial'],
  [/^pedestrian$/, 'pedestrian'], [/^aerodrome$/, 'aerodrome'], [/^runway$/, 'runway'], [/^pier$/, 'pier'],
  [/^buildings$/, 'building'], [/^railway$/, 'rail'], [/^boundaries$/, 'boundary'],
  [/^(bridges_)?(other|minor_service|minor_b)$/, 'road-other'], [/^(bridges_)?minor(_a)?$/, 'road-minor'],
  [/^(bridges_)?link$/, 'road-link'], [/^(bridges_)?major$/, 'road-major'], [/^(bridges_)?highway$/, 'road-highway'],
  [/^roads_label_major$/, 'label-road-major'], [/^(roads_label_minor|address_label)$/, 'label-road'],
  [/^ocean_label$/, 'label-water'], [/^city_label$/, 'label-place-major'],
  [/^(subplace_label|state_label|country_label)$/, 'label-place'],
];
const POI = { green: 'poi-green', blue: 'poi-blue', lapis: 'poi-blue', turquoise: 'poi-blue' };
const LANDCOVER = { grassland: 'park', forest: 'wood', farmland: 'scrub', scrub: 'scrub', barren: 'sand',
  glacier: 'earth', urban_area: 'earth' };

// The Protomaps "dark" flavor is used only as the list of keys to fill; none of its colours survive.
const TEMPLATE = namedFlavor('dark');

function slotFor(key) {
  for (const [re, slot] of RULES) if (re.test(key)) return slot;
  throw new Error(`No map token for Protomaps colour "${key}"`);
}

function flavorFrom(t) {
  const f = {};
  for (const [k, v] of Object.entries(TEMPLATE)) {
    if (k === 'pois') f.pois = Object.fromEntries(Object.keys(v).map((c) => [c, t(POI[c] ?? 'poi')]));
    else if (k === 'landcover') f.landcover = Object.fromEntries(Object.keys(v).map((c) => [c, t(LANDCOVER[c] ?? 'earth')]));
    else if (typeof v === 'string' && /^(#|rgb)/.test(v)) f[k] = t(slotFor(k));
    else f[k] = v;
  }
  return f;
}

const FONT_MAP = { 'Noto Sans Regular': FONTS.regular, 'Noto Sans Medium': FONTS.semibold, 'Noto Sans Italic': FONTS.italic };
function swapFonts(v) {
  if (typeof v === 'string') return FONT_MAP[v] ?? v;
  if (Array.isArray(v)) return v.map(swapFonts);
  return v;
}

// Street names: the Protomaps default is a fixed 12 px with a 1 px halo, which disappears into the road when zoomed
// in. Ours grow with zoom, use a heavier weight for main roads, and carry a solid outline so they lift off the line.
const ROAD_LABEL = {
  roads_labels_minor: { size: ['interpolate', ['linear'], ['zoom'], 15, 13, 17, 15, 18, 16.5, 20, 19.5], font: FONTS.semibold },
  roads_labels_major: { size: ['interpolate', ['linear'], ['zoom'], 11, 12, 15, 14, 18, 17.5, 20, 21], font: FONTS.semibold },
};
function readableLabels(l) {
  const road = ROAD_LABEL[l.id];
  if (road) {
    return { ...l,
      layout: { ...l.layout, 'text-size': road.size, 'text-font': [road.font], 'text-letter-spacing': 0.03,
        'symbol-spacing': 320 },
      paint: { ...l.paint, 'text-halo-width': 2, 'text-halo-blur': 0.4 } };
  }
  if (l.type === 'symbol' && l.layout?.['text-field'] && l.paint?.['text-halo-width'] !== undefined) {
    return { ...l, paint: { ...l.paint, 'text-halo-width': 1.6, 'text-halo-blur': 0.4 } };
  }
  return l;
}

// State names: the stock style shows only the two-letter code below zoom 6 ("CA") and lets cities push it off the
// map. Ours spells the name out from zoom 4, wraps two-word names, and may sit beside its point when the spot on
// top of it is taken, so every state is named when the whole country is on screen.
/** Credit for the ground heights: Mapterhorn asks for a link to its attribution page, which lists every source. */
export const TERRAIN_ATTRIBUTION = '<a href="https://mapterhorn.com/attribution">© Mapterhorn</a> (USGS 3DEP, Copernicus DEM)';

/** [name, code, lon, lat, the zoom from which the tiles carry the name themselves (the District never is)]. */
// The Northeast is crowded when the whole country is on screen, so these sit just off the coast, as in an atlas.
export const EXTRA_STATE_NAMES = [['New Jersey', 'NJ', -73.5, 39.75, 5], ['Maryland', 'MD', -74.4, 38.2, 5],
  ['Rhode Island', 'RI', -70.9, 40.95, 6], ['District of Columbia', 'DC', -77.02, 38.89, 8]];
const stateNameSource = () => ({ type: 'geojson', data: { type: 'FeatureCollection', features: EXTRA_STATE_NAMES.map(([name, ref, lon, lat, until], i) => (
  { type: 'Feature', geometry: { type: 'Point', coordinates: [lon, lat] }, properties: { kind: 'region', name, 'name:en': name, ref, until, sort_key: i } })) } });

function stateNames(l) {
  const field = l.layout?.['text-field'];
  return { ...l, layout: { ...l.layout,
    'text-field': Array.isArray(field) && field[0] === 'step' && field[3] === 6 ? [...field.slice(0, 3), 4, ...field.slice(4)] : field,
    'text-size': ['interpolate', ['linear'], ['zoom'], 3, 10, 4, 10.5, 6, 13, 8, 16],
    'text-variable-anchor-offset': ['center', [0, 0], 'top', [0, 0.3], 'bottom', [0, -0.3], 'left', [0.3, 0], 'right', [-0.3, 0],
      'top-left', [0.3, 0.3], 'top-right', [-0.3, 0.3], 'bottom-left', [0.3, -0.3], 'bottom-right', [-0.3, -0.3],
      'top', [0, 1.2], 'bottom', [0, -1.2], 'left', [1.5, 0], 'right', [-1.5, 0]],
    'text-padding': 0, 'text-max-width': 5, 'text-line-height': 1.05 } };
}

// Roads: the stock Protomaps widths are drawn for a light, busy map; on ours they read as hairlines. Every road and
// casing width is scaled up, keeping the stock curve across zooms.
const ROAD_WIDTH = 1.45;
function scaleStops(expr, k) {
  if (typeof expr === 'number') return expr * k;
  if (Array.isArray(expr) && expr[0] === 'interpolate') {
    return [...expr.slice(0, 3), ...expr.slice(3).map((v, i) => (i % 2 === 1 && typeof v === 'number' ? v * k : v))];
  }
  return expr;
}
function widerRoads(l) {
  if (l.type !== 'line' || l['source-layer'] !== 'roads' || !l.paint) return l;
  const paint = { ...l.paint };
  for (const p of ['line-width', 'line-gap-width']) if (paint[p] !== undefined) paint[p] = scaleStops(paint[p], ROAD_WIDTH);
  return { ...l, paint };
}

// A quiet base for a page whose subject is its own data (crash dots, columns): the base map steps back so the data is
// the brightest thing on screen. Every base colour moves toward the land colour; label and data colours are not
// touched, so names stay as readable as before. The land itself goes a shade darker, so white roads show on it
// without an outline.
const mix = (a, b, k) => `#${[1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - k) + parseInt(b.slice(i, i + 2), 16) * k)
  .toString(16).padStart(2, '0')).join('')}`.toUpperCase();
const QUIET_TOWARD_LAND = { water: 0.5, park: 0.55, wood: 0.55, scrub: 0.55, sand: 0.6, school: 0.7, hospital: 0.7, industrial: 0.6,
  pedestrian: 0.6, aerodrome: 0.5, runway: 0.3, pier: 0.5, casing: 0.3, rail: 0.35, tunnel: 0.3 };
function quieter(t) {
  const land = mix(t('earth'), t('casing'), 0.16);
  return (slot) => {
    if (slot === 'bg' || slot === 'earth') return land;
    if (slot === 'building') return mix(land, t('casing'), 0.13);
    if (slot === 'building-line') return mix(land, t('casing'), 0.4);
    if (slot === 'road-highway') return mix(t(slot), t('road-major'), 0.5);
    return slot in QUIET_TOWARD_LAND ? mix(t(slot), land, QUIET_TOWARD_LAND[slot]) : t(slot);
  };
}
// Layers a quiet base drops (shop icons, one-way arrows) and the zoom from which it draws the small things: outlines
// of side streets and buildings. Below it a side street is a plain white line; thin outlines on thousands of them
// shimmer, most of all in a tilted view.
const QUIET_DROP = ['pois', 'roads_oneway'];
const QUIET_FROM = 15.5;
const QUIET_ALLEYS_FROM = 16.5; // alleys, driveways, parking aisles and footpaths
function quietLayers(ls) {
  return ls.filter((l) => !QUIET_DROP.includes(l.id)).map((l) => {
    // Alleys and the like: only once the view is close enough to tell them from streets.
    if (/^roads_(tunnels_|bridges_)?minor_casing$/.test(l.id)) return { ...l, minzoom: Math.max(QUIET_FROM, l.minzoom ?? 0) };
    if (/^roads_(tunnels_|bridges_)?(minor_service|other)(_casing)?$/.test(l.id)) return { ...l, minzoom: Math.max(QUIET_ALLEYS_FROM, l.minzoom ?? 0) };
    if (l.id === 'buildings_outline') return { ...l, minzoom: QUIET_FROM + 0.5 };
    if (l.id === 'buildings') return { ...l, paint: { ...l.paint, 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 14.5, 0, QUIET_FROM, 1] } };
    return l;
  });
}

/**
 * The MapLibre style for one variant; every colour comes from the tokens.
 * @param {Record<string,string>} tokens  from readTokens()
 * @param {'night'|'day'|'plan'|'neon'|'matrix'|'ember'|'cyber'|'report'} variant
 * @param {{basemapUrl: string, glyphs?: string, sprite?: string, attribution?: string, globe?: boolean, buildings3d?: boolean, quiet?: boolean,
 *          terrain?: {url: string, attribution?: string, hillshade?: boolean, threeD?: boolean, exaggeration?: number}}} opts
 *        basemapUrl is the full pmtiles:// URL; glyphs and sprite must be absolute URLs.
 *        terrain: ground heights (scripts/get-us-terrain.mjs). url is the full pmtiles:// URL of its pieces list;
 *        hillshade (default on) shades the hills; threeD lifts the ground so a tilted view shows real slopes.
 *        globe: the zoomed-out map is a globe. buildings3d: 3D buildings from zoom 15 in any skin.
 *        quiet: a subdued base for a page whose subject is its own data: paler water, parks and highways, faint
 *        buildings, no shop icons. Names keep their colours.
 */
export function buildStyle(tokens, variant, { basemapUrl, glyphs, sprite, attribution = '', terrain = null, globe = false, buildings3d = false, stateShields = true, quiet = false }) {
  // `variant` may also be a skin: one JSON file with every colour and the effects (src/skins/, src/style/skin.js).
  const skin = variant && typeof variant === 'object' ? variant : null;
  if (!skin && !VARIANTS.includes(variant)) throw new Error(`Unknown variant ${variant}`);
  const asGiven = (slot) => {
    const v = skin ? skin.colors?.[slot] : tokens[`--map-${variant}-${slot}`];
    if (!v) throw new Error(skin ? `Skin "${skin.id}" has no colour "${slot}"` : `Missing map token --map-${variant}-${slot}`);
    return v;
  };
  const t = quiet ? quieter(asGiven) : asGiven;
  const fx = skin ? { ...skin.effects, dark: !!skin.dark } : { ...EFFECTS[variant], noPois: variant === 'plan' || EFFECTS[variant].noPois };
  const origin = globalThis.location?.origin ?? 'http://localhost';
  let ls = layers('basemap', flavorFrom(t), { lang: 'en' }).map((l) =>
    l.layout?.['text-font'] ? { ...l, layout: { ...l.layout, 'text-font': swapFonts(l.layout['text-font']) } } : l);
  ls = ls.map(readableLabels).map(widerRoads);
  // State names go on top of every other label, so they are placed first and never lose their spot to a city.
  ls = [...ls.filter((l) => l.id !== 'places_region'), ...ls.filter((l) => l.id === 'places_region').map(stateNames)];
  // Four names the tiles do not carry when zoomed out: drawn from our own points until the tiles take over.
  const region = ls.find((l) => l.id === 'places_region');
  if (region) {
    for (const until of [...new Set(EXTRA_STATE_NAMES.map((s) => s[4]))]) {
      const { 'source-layer': _, ...rest } = region;
      ls.push({ ...rest, id: `places_region_extra_${until}`, source: 'state-names', minzoom: 3, maxzoom: until, filter: ['==', ['get', 'until'], until] });
    }
  }
  // Crisp building edges, like the big maps: a hairline around every footprint from z15.
  const bAt = ls.findIndex((l) => l.id === 'buildings');
  if (bAt > -1) {
    ls.splice(bAt + 1, 0, { id: 'buildings_outline', type: 'line', source: 'basemap', 'source-layer': 'buildings', minzoom: 15,
      paint: { 'line-color': t('building-line'), 'line-width': ['interpolate', ['linear'], ['zoom'], 15, 0.5, 18, 1.1] } });
  }
  // MapLibre places symbols from the top layer down, so moving street names above the POIs lets them win a collision.
  const streetNames = ls.filter((l) => ROAD_LABEL[l.id]);
  const poiAt = ls.findIndex((l) => l.id === 'pois');
  if (poiAt > -1) {
    ls = ls.filter((l) => !ROAD_LABEL[l.id]);
    ls.splice(ls.findIndex((l) => l.id === 'pois') + 1, 0, ...streetNames);
  }
  // POI icons arrive pre-coloured in the sprite, so tokens can't recolour them: none on the plan sheet, and only
  // from z17 elsewhere, so a city view isn't buried in shop icons.
  ls = fx.noPois ? ls.filter((l) => l.id !== 'pois')
    : ls.map((l) => (l.id === 'pois' ? { ...l, minzoom: Math.max(17, l.minzoom ?? 0) } : l));
  const height = ['coalesce', ['get', 'height'], 6];
  if (fx.threeD || buildings3d) {
    // 3D buildings from z15: flat footprints below, extruded blocks above.
    ls = ls.flatMap((l) => l.id !== 'buildings' ? [l] : [
      { ...l, maxzoom: 15 },
      { id: 'buildings_3d', type: 'fill-extrusion', source: 'basemap', 'source-layer': 'buildings', minzoom: 15,
        paint: {
          // Taller is lighter, so a skyline reads at a glance.
          'fill-extrusion-color': ['interpolate', ['linear'], ['coalesce', ['get', 'height'], 6],
            0, t('building-3d'), 120, t('building-3d-top')],
          'fill-extrusion-height': height,
          'fill-extrusion-base': ['coalesce', ['get', 'min_height'], 0],
          'fill-extrusion-opacity': 0.9,
        } },
    ]);
  }
  if (quiet) ls = quietLayers(ls);
  // A soft glow under the chosen roads, like light on wet asphalt (night) or neon tubes (neon).
  for (const [id, opacity, k, slot = 'glow'] of fx.glow ?? []) {
    const road = ls.find((l) => l.id === id);
    if (!road) continue;
    const glow = {
      id: `${id}_glow`, type: 'line', source: 'basemap', 'source-layer': road['source-layer'],
      filter: road.filter, ...(road.minzoom !== undefined ? { minzoom: road.minzoom } : {}),
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': t(slot),
        'line-width': ['interpolate', ['exponential', 1.6], ['zoom'], 6, 3 * k, 12, 12 * k, 16, 34 * k, 20, 80 * k],
        'line-blur': ['interpolate', ['exponential', 1.6], ['zoom'], 6, 2 * k, 12, 8 * k, 16, 24 * k, 20, 60 * k],
        'line-opacity': opacity,
      },
    };
    const at = ls.findIndex((l) => l.id === `${id}_casing_early` || l.id === `${id}_casing` || l.id === id);
    ls.splice(at, 0, glow);
  }
  // Route numbers sit on the shared shields: the real shape for each kind of route (src/style/shields.js).
  ls = ls.map((l) => (l.id === 'roads_shields' ? shieldLayer(l, { stateShields, font: FONTS.semibold }) : l));
  // Hill shading: drawn over the land colours and under water, roads and names, so nothing is harder to read.
  if (terrain && terrain.hillshade !== false) {
    const at = ls.findIndex((l) => l.id === 'water');
    ls.splice(at < 0 ? 1 : at, 0, { id: 'hillshade', type: 'hillshade', source: 'terrain',
      paint: { 'hillshade-exaggeration': fx.dark ? 0.3 : 0.4, 'hillshade-illumination-direction': 315,
        'hillshade-shadow-color': fx.dark ? '#000000' : '#4A4E55', 'hillshade-accent-color': fx.dark ? '#000000' : '#4A4E55',
        'hillshade-highlight-color': fx.dark ? '#8891A0' : '#FFFFFF' } });
  }
  const dem = (url) => ({ type: 'raster-dem', url, tileSize: 512, encoding: 'terrarium', attribution: terrain.attribution ?? TERRAIN_ATTRIBUTION });
  const night = fx.threeD || buildings3d || globe || !!terrain?.threeD; // sky, fog and light go with the tilted 3D views
  return {
    version: 8,
    name: `aitt-${skin?.id ?? variant}`,
    glyphs: glyphs ?? `${origin}/fonts/{fontstack}/{range}.pbf`,
    sprite: sprite ?? `${origin}/sprites/v4/${fx.dark ? 'dark' : 'light'}`,
    sources: { basemap: { type: 'vector', url: basemapUrl, attribution }, 'state-names': stateNameSource(),
      // MapLibre wants the 3D ground and the hill shading on two sources, or the shading shows seams.
      ...(terrain ? { terrain: dem(terrain.url) } : {}), ...(terrain?.threeD ? { 'terrain-3d': dem(terrain.url) } : {}) },
    layers: ls,
    ...(terrain?.threeD ? { terrain: { source: 'terrain-3d', exaggeration: terrain.exaggeration ?? 1 } } : {}),
    ...(globe ? { projection: { type: 'globe' } } : {}),
    // A tilted quiet map fades toward the far edge, so the distance is calm instead of a mesh of thin lines.
    ...(quiet && !night ? { sky: { 'sky-color': t('sky'), 'horizon-color': t('earth'), 'fog-color': t('earth'),
      'sky-horizon-blend': 0.6, 'horizon-fog-blend': 0.8, 'fog-ground-blend': 0.35 } } : {}),
    ...(night ? {
      sky: { 'sky-color': t('sky'), 'horizon-color': t('haze'), 'fog-color': t('haze'),
        'sky-horizon-blend': 0.6, 'horizon-fog-blend': 0.7, 'fog-ground-blend': 0.6 },
      light: { anchor: 'viewport', color: t('light'), intensity: 0.35, position: [1.15, 210, 30] },
    } : {}),
  };
}
