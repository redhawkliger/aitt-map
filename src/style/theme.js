/**
 * Themes: whole base-map looks on the same tiles. A theme is one JSON file (src/themes/<id>.json): a skin (every
 * colour, the effects) plus what colours alone cannot do:
 *   "bestFor": "Crash and data analysis"                     the tag the picker shows
 *   "fonts":   { "regular", "semibold", "bold", "italic" }   label fonts (glyph folders in public/fonts)
 *   "look": {
 *     "built": "#F4F2ED",                                    colour of built-up areas (homes, shops)
 *     "builtZoom": [8, 13, 14],                              built-up areas from zoom 8, full to 13, gone by 14
 *     "buildingEdgeWidth": 0.5,                              width of the line around buildings
 *     "rivers": "#9DBCCB",                                   colour of river and stream lines
 *     "waterlines": { "color", "width", "offsets": [4, 8], "minzoom" }   lines inside the water, along the coast
 *     "buildingsFrom": 15,                                   buildings only from this zoom
 *     "buildingEdgeFrom": 16,                                the line around buildings only from this zoom: further out a
 *                                                            block of houses is a mesh of hairlines, and the fill is enough
 *     "boundariesUntil": 15,                                 state, county and city limits are not drawn from this zoom:
 *                                                            close up a city limit is a stray dashed line along a street
 *     "hillshade": true | { "strength": 0.15, "shadow", "highlight" }   shade the hills when ground heights are given
 *     "roads": { "edge": {class: colour}, "edgeWidth": {class: k}, "width": {class: k}, "edgeFrom": {class: zoom},
 *                "far": {class: {"color", "until"}},          class: highway | major | link | minor | other
 *                "widthAt": {class: [[16, 11], [17, 22]]},    from the first zoom listed, the road is this many px wide
 *                "round": true,                               round ends and corners
 *                "edgeBlur": 0.4,                             the street edge is this many px soft: a hard 1 px edge on a
 *                                                             slanted street is a staircase
 *                "alleysFrom": 16,                            alleys, driveways and parking aisles only from this zoom
 *                "paths": {"color", "width", "dash": [3, 3], "from": 16, "hide": ["sidewalk", "crossing"],
 *                          "late": {"kinds": ["footway"], "from": 17}} },
 *                                                             footpaths and trails as one thin dashed line, so they cannot be
 *                                                             taken for a street; "hide" lists the kinds not drawn at all,
 *                                                             "late" the kinds drawn only closer in (a sidewalk mapped as a
 *                                                             plain footway is a second line along the street edge)
 *     "patterns": [{ "on": "water|park|buildings|built", "kind": "hatch|rule45|dots", "ink": "#1A1A1A", "minzoom": 11, "until": 15 }],
 *     "outline": { "water": { "color", "width" } },          a shoreline
 *     "labels": { "placeCaps": true, "haloWidth": 2,
 *                 "streetSigns": true,                        street names as signs write them: W 135th St, Crenshaw Blvd
 *                 "repeat": { "major": 560, "minor": 400 },   px along a road before its name is written again; a name is
 *                                                             not written twice within half of this, so the two halves of
 *                                                             a divided road carry one name between them
 *                 "pathNamesBeside": -0.9,                    path and trail names sit this many letter heights beside
 *                                                             their line (above it, or below with a number above 0), so
 *                                                             the line does not run through the letters
 *                 "waterwayRibbon": 2.5,                      channel and stream names get an edge this many px wide in
 *                                                             the water colour: the name lies on a ribbon of water and
 *                                                             its thin blue line cannot show between the letters
 *                 "upright": true },                          street and channel names keep their size in a tilted view
 *                                                             (they face the screen); lying on the ground the far ones
 *                                                             shrink to a scribble
 *     "details": { "bike": {"color", "width"},                Road details on this theme (trafficLayer's last argument):
 *                  "lanes": {"from": 17, "inside": true},     bike paths as a thin line in this colour; lane counts only
 *                                                             from this zoom and, with "inside", in the middle of the
 *                                                             road and under the names
 *                  "intersections": {"from": 16,              at signals, from this zoom: round corners in the road
 *                    "road": {"major", "minor"},              colours (the theme's own road-major and road-minor), a
 *                    "marks": {"major", "minor"},             crosswalk on each leg and a stop line before it in the
 *                    "curb": "#C2C9D0"} }                     marks colour for that road; the side-street edge line.
 *                                                             Cut to the widths in roads.widthAt at zoom 16 (major 13,
 *                                                             minor 10): only for a theme that draws its roads so
 *     "contours": { "color", "index", "label", "width", "indexWidth", "from", "labelFrom", "opacity" }  contour lines, when the caller passes opts.contours
 *   }
 * Asked for by the themes on trial (TRIAL_THEMES), and by no other:
 *     "roads": { "colorAt": {class: [[13, "#C8D0DA"], [15.5, "#8A95A3"]]},   a road's colour by zoom (bridges too; a tunnel
 *                "edgeAt":  {class: [[15, "#D6BE8E"], [16.5, "#5F6975"]]},   keeps the tunnel colour); the same for its edge
 *                "bridgeShadow": {"color", "opacity": 0.22, "width": 1.5, "blur": 0.7, "offset": [0, 2], "from": 13} }
 *                                                             a soft shadow under each bridge: a blurred line this many
 *                                                             times the road's width, moved this many px
 *     "buildingOpacity": 1,                                   buildings in their own colour (the stock style draws them half see-through)
 *     "hillshade": { ..., "until": 15 }                       the shading fades out over the three zooms before this one:
 *                                                             closer in, the ground heights are coarser than the streets
 *     "light": { "intensity": 0.15 },                         how much the light darkens the sides of 3D shapes (crash
 *                                                             columns): little, so a column keeps the colour of its legend
 *     "details": { "laneLines": {"from": 17, "white", "yellow", "quiet": 0.3,
 *                                "widths": {"highway": 16, "major": 13, "minor": 10}} }
 *                                                             lane lines where the road details carry a lane count (see
 *                                                             trafficLayer); widths are the roads' px at zoom 16
 * The data colours are part of every theme: "measure" is the accent (crash dots, lines) and "ramp-1".."ramp-6" the
 * six steps from best to worst. Day is the first theme and is built exactly as before.
 */
import { buildStyle, FONTS } from './build.js';
import { checkSkin, contrast } from './skin.js';
import { PATTERN_KINDS, patternName } from './patterns.js';
import { signNameExpression } from './street-names.js';
import day from '../skins/day.json' with { type: 'json' };
import grayscale from '../themes/grayscale.json' with { type: 'json' };
import planning from '../themes/planning.json' with { type: 'json' };
import newspaper from '../themes/newspaper.json' with { type: 'json' };
import topo from '../themes/topo.json' with { type: 'json' };
import streets from '../themes/streets.json' with { type: 'json' };
import calmDay from '../themes/trial/calm-day.json' with { type: 'json' };
import calmNight from '../themes/trial/calm-night.json' with { type: 'json' };

/**
 * Day first (the default), then the four other base maps. The Day file itself is not changed: the tag is added here.
 * Streets comes last: Day's colours with streets drawn for close work, kept apart so that Day stays as it is.
 */
export const THEMES = [{ ...day, bestFor: 'Everyday professional work' }, grayscale, planning, newspaper, topo, streets];
/**
 * Themes on trial: not in the picker and not in THEMES, so the six themes above are listed and drawn as before. One
 * opens by its id (useTheme('calm-day'), themeStyle('calm-night', opts), ?theme=calm-day in the demo). The names
 * are working names.
 */
export const TRIAL_THEMES = [calmDay, calmNight];
/** The road widths (px at zoom 16) the corners, crosswalks and stop lines in the road-details file are cut to. */
export const INTERSECTION_WIDTHS = { major: 13, minor: 10 };
export const ROAD_CLASSES = ['highway', 'major', 'link', 'minor', 'other'];
/** The accent colour must stand out this much from the theme's land, water and main roads. */
export const MIN_DATA_CONTRAST = 3;
const HEX = /^#[0-9a-f]{6}$/i;
const GREEN_KINDS = ['national_park', 'park', 'cemetery', 'protected_area', 'nature_reserve', 'forest', 'golf_course', 'wood'];
const BUILT_KINDS = ['residential', 'commercial', 'retail'];
const PATTERN_ON = { water: 'water', park: 'landuse_park', buildings: 'buildings', built: 'landuse_built' };
/** Water names may be quieter than other labels: big italic text, so the large-text figure applies. */
export const MIN_WATER_CONTRAST = 3;
/** No base-map colour may be more colourful than this (largest minus smallest of red, green, blue). */
export const MAX_BASE_CHROMA = 72;
const WATER_LABEL = /^"(label-water|water-label)" on "water" has contrast ([\d.]+)/;
const chroma = (hex) => { const v = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)); return Math.max(...v) - Math.min(...v); };

/** Everything wrong with a theme file, in plain words; an empty list means it is good. */
export function checkTheme(theme) {
  const problems = checkSkin(theme).filter((p) => { const m = WATER_LABEL.exec(p); return !m || Number(m[2]) < MIN_WATER_CONTRAST; });
  if (problems.length) return problems;
  if (typeof theme.bestFor !== 'string' || !theme.bestFor) problems.push('"bestFor" is missing');
  const c = theme.colors;
  for (const slot of ['earth', 'water', 'road-major', 'road-highway']) {
    const k = contrast(c.measure, c[slot]);
    if (k < MIN_DATA_CONTRAST) problems.push(`the data colour "measure" on "${slot}" has contrast ${k.toFixed(2)}; it needs ${MIN_DATA_CONTRAST}`);
  }
  for (const f of ['regular', 'semibold', 'bold', 'italic']) if (theme.fonts && typeof theme.fonts[f] !== 'string') problems.push(`font "${f}" is missing`);
  const look = theme.look ?? {};
  const colour = (v, what) => { if (v !== undefined && !HEX.test(v)) problems.push(`${what} must look like #1A2B3C`); };
  colour(look.built, 'look.built');
  const roads = look.roads ?? {};
  for (const part of ['edge', 'edgeWidth', 'width', 'far', 'edgeFrom', 'widthAt']) for (const k of Object.keys(roads[part] ?? {})) {
    if (!ROAD_CLASSES.includes(k)) problems.push(`look.roads.${part}: "${k}" is not a road class`);
  }
  for (const [k, v] of Object.entries(roads.edge ?? {})) colour(v, `look.roads.edge.${k}`);
  for (const [k, v] of Object.entries(roads.far ?? {})) colour(v?.color, `look.roads.far.${k}.color`);
  for (const [k, v] of Object.entries(roads.widthAt ?? {})) {
    const ok = Array.isArray(v) && v.length > 0 && v.every((p, i) => Array.isArray(p) && p.length === 2 && p.every((n) => typeof n === 'number' && n >= 0) && (i === 0 || p[0] > v[i - 1][0]));
    if (!ok) problems.push(`look.roads.widthAt.${k} must be [[zoom, px], ...] with rising zooms`);
  }
  if (roads.paths) {
    colour(roads.paths.color ?? '', 'look.roads.paths.color');
    if (!(roads.paths.width > 0)) problems.push('look.roads.paths.width must be a number above 0');
    if (roads.paths.dash !== undefined && !(Array.isArray(roads.paths.dash) && roads.paths.dash.length >= 2 && roads.paths.dash.every((n) => typeof n === 'number' && n >= 0))) problems.push('look.roads.paths.dash must be numbers, like [3, 3]');
    if (roads.paths.hide !== undefined && !(Array.isArray(roads.paths.hide) && roads.paths.hide.every((k) => typeof k === 'string' && k))) problems.push('look.roads.paths.hide must be a list of path kinds, like ["sidewalk", "crossing"]');
    const late = roads.paths.late;
    if (late !== undefined && !(Array.isArray(late?.kinds) && late.kinds.every((k) => typeof k === 'string' && k) && late.from > (roads.paths.from ?? 0) && late.from <= 22)) problems.push('look.roads.paths.late must be like {"kinds": ["footway"], "from": 17}, with a zoom after look.roads.paths.from');
  }
  for (const part of ['colorAt', 'edgeAt']) for (const [k, v] of Object.entries(roads[part] ?? {})) {
    if (!ROAD_CLASSES.includes(k)) problems.push(`look.roads.${part}: "${k}" is not a road class`);
    const ok = Array.isArray(v) && v.length > 0 && v.every((p, i) => Array.isArray(p) && p.length === 2 && typeof p[0] === 'number' && HEX.test(p[1]) && (i === 0 || p[0] > v[i - 1][0]));
    if (!ok) problems.push(`look.roads.${part}.${k} must be [[zoom, "#1A2B3C"], ...] with rising zooms`);
  }
  if (roads.bridgeShadow !== undefined) {
    const b = roads.bridgeShadow ?? {};
    colour(b.color ?? '', 'look.roads.bridgeShadow.color');
    if (b.opacity !== undefined && !(b.opacity > 0 && b.opacity <= 0.5)) problems.push('look.roads.bridgeShadow.opacity must be above 0 and at most 0.5: a shadow is soft');
  }
  if (look.light !== undefined && !(look.light?.intensity >= 0 && look.light.intensity <= 1)) problems.push('look.light.intensity must be a number from 0 to 1');
  if (look.buildingOpacity !== undefined && !(look.buildingOpacity > 0 && look.buildingOpacity <= 1)) problems.push('look.buildingOpacity must be above 0 and at most 1');
  if (look.hillshade && look.hillshade !== true && look.hillshade.until !== undefined && !(look.hillshade.until > 3 && look.hillshade.until <= 22)) problems.push('look.hillshade.until must be a zoom, like 15');
  if (roads.edgeBlur !== undefined && !(roads.edgeBlur >= 0 && roads.edgeBlur <= 1)) problems.push('look.roads.edgeBlur must be a number from 0 to 1');
  if (roads.alleysFrom !== undefined && !(roads.alleysFrom > 0 && roads.alleysFrom <= 22)) problems.push('look.roads.alleysFrom must be a zoom, like 16');
  const details = look.details ?? {};
  if (details.bike) {
    colour(details.bike.color ?? '', 'look.details.bike.color');
    if (!(details.bike.width > 0)) problems.push('look.details.bike.width must be a number above 0');
    else if (HEX.test(details.bike.color ?? '') && chroma(details.bike.color) > MAX_BASE_CHROMA) problems.push(`look.details.bike.color is too colourful for a quiet base (${chroma(details.bike.color)}; at most ${MAX_BASE_CHROMA})`);
  }
  if (details.lanes !== undefined && !(details.lanes?.from > 0 && details.lanes.from <= 22)) problems.push('look.details.lanes must be like {"inside": true, "from": 17}');
  if (details.intersections !== undefined) {
    const ix = details.intersections ?? {};
    if (!(ix.from >= 16 && ix.from <= 22)) problems.push('look.details.intersections.from must be a zoom from 16: the shapes are cut to the road widths drawn from there');
    for (const k of ['major', 'minor']) {
      colour(ix.marks?.[k] ?? '', `look.details.intersections.marks.${k}`);
      if ((ix.road?.[k] ?? '').toLowerCase() !== (theme.colors?.[`road-${k}`] ?? '').toLowerCase()) problems.push(`look.details.intersections.road.${k} must be the theme's road-${k} colour: a corner is road surface`);
      const at16 = roads.widthAt?.[k]?.find((s) => s[0] === 16)?.[1];
      if (at16 !== INTERSECTION_WIDTHS[k]) problems.push(`look.details.intersections needs look.roads.widthAt.${k} to be ${INTERSECTION_WIDTHS[k]} px at zoom 16: the shapes in the road-details file are cut to that width`);
    }
    colour(ix.curb, 'look.details.intersections.curb');
  }
  if (details.laneLines !== undefined) {
    const ll = details.laneLines ?? {};
    if (!(ll.from >= 16 && ll.from <= 22)) problems.push('look.details.laneLines.from must be a zoom from 16: lane lines are for close work');
    for (const k of ['white', 'yellow']) colour(ll[k] ?? '', `look.details.laneLines.${k}`);
    if (ll.quiet !== undefined && !(ll.quiet >= 0 && ll.quiet <= 1)) problems.push('look.details.laneLines.quiet must be a number from 0 to 1');
    for (const k of ['highway', 'major', 'minor']) {
      const at16 = roads.widthAt?.[k]?.find((s) => s[0] === 16)?.[1];
      if (!(ll.widths?.[k] > 0) || ll.widths[k] !== at16) problems.push(`look.details.laneLines.widths.${k} must be look.roads.widthAt.${k} at zoom 16: the lines are spaced across the road as drawn`);
    }
  }
  const labels = look.labels ?? {};
  for (const [k, v] of Object.entries(labels.repeat ?? {})) {
    if (!['major', 'minor'].includes(k)) problems.push(`look.labels.repeat: "${k}" is not major or minor`);
    else if (!(v >= 240)) problems.push(`look.labels.repeat.${k} must be 240 px or more: repeats of a name stay 120 px apart`);
  }
  if (labels.pathNamesBeside !== undefined && !(Math.abs(labels.pathNamesBeside) >= 0.8)) problems.push('look.labels.pathNamesBeside must be 0.8 or more (or -0.8 or less): nearer, the line touches the letters');
  if (labels.waterwayRibbon !== undefined && !(labels.waterwayRibbon > 0)) problems.push('look.labels.waterwayRibbon must be a number above 0');
  for (const p of look.patterns ?? []) {
    if (!PATTERN_ON[p.on]) problems.push(`pattern on "${p.on}": only water, park, buildings or built`);
    if (!PATTERN_KINDS.includes(p.kind)) problems.push(`pattern kind "${p.kind}" is not one of ${PATTERN_KINDS.join(', ')}`);
    colour(p.ink ?? '', 'pattern ink');
    if (!(p.minzoom >= 10)) problems.push('a pattern needs "minzoom" of 10 or more: hatching only when zoomed in');
  }
  if (PATTERN_ON.built && (look.patterns ?? []).some((p) => p.on === 'built') && !look.built) problems.push('a pattern on "built" needs look.built');
  colour(look.rivers, 'look.rivers');
  for (const k of ['buildingEdgeFrom', 'boundariesUntil']) if (look[k] !== undefined && !(look[k] > 0 && look[k] <= 22)) problems.push(`look.${k} must be a zoom, like 15`);
  if (look.waterlines) colour(look.waterlines.color ?? '', 'look.waterlines.color');
  if (look.hillshade && look.hillshade !== true) for (const k of ['shadow', 'highlight']) colour(look.hillshade[k], `look.hillshade.${k}`);
  for (const k of ['color', 'index', 'label']) if (look.contours) colour(look.contours[k] ?? '', `look.contours.${k}`);
  return problems;
}

/** The theme to draw with: the one given when it is good, Day when it is broken or unknown. */
export function useTheme(theme, onProblem = (list) => console.warn('Theme not used, showing Day instead:', list.join('; '))) {
  const found = typeof theme === 'string' ? [...THEMES, ...TRIAL_THEMES].find((t) => t.id === theme) : theme;
  const problems = typeof theme === 'string' && !found ? [`There is no theme called "${theme}"`] : checkTheme(found);
  if (!problems.length) return found;
  onProblem(problems);
  return THEMES[0];
}

/** A theme's colours under the names the data layers read ("--map-<id>-<colour>"), to merge into readTokens(). */
export function themeTokens(theme) {
  return Object.fromEntries(Object.entries(theme.colors).map(([slot, v]) => [`--map-${theme.id}-${slot}`, v.toLowerCase()]));
}

const roadClass = (id) => (/highway/.test(id) ? 'highway' : /major/.test(id) ? 'major' : /link/.test(id) ? 'link' : /minor_service|other/.test(id) ? 'other' : /minor/.test(id) ? 'minor' : null);
function scale(expr, k) {
  if (k === undefined || k === 1) return expr;
  if (typeof expr === 'number') return expr * k;
  if (Array.isArray(expr) && expr[0] === 'interpolate') return [...expr.slice(0, 3), ...expr.slice(3).map((v, i) => (i % 2 === 1 && typeof v === 'number' ? v * k : v))];
  return expr;
}
/** From the first zoom listed the width follows the given stops; below it the curve is as it was. */
function widthFrom(expr, stops) {
  if (!stops || !Array.isArray(expr) || expr[0] !== 'interpolate') return expr;
  const kept = [];
  for (let i = 3; i + 1 < expr.length; i += 2) if (expr[i] < stops[0][0]) kept.push(expr[i], expr[i + 1]);
  return [...expr.slice(0, 3), ...kept, ...stops.flat()];
}
/** A colour by zoom: one colour, or a line between the stops given. */
const zoomColour = (stops, f = (c) => c) => (stops.length === 1 ? f(stops[0][1]) : ['interpolate', ['linear'], ['zoom'], ...stops.flatMap(([z, c]) => [z, f(c)])]);
const mix = (a, b, k) => `#${[1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - k) + parseInt(b.slice(i, i + 2), 16) * k).toString(16).padStart(2, '0')).join('')}`.toUpperCase();
const ROAD_NAMES = /^roads_labels_(major|minor)$/;
const PATH_LAYER = /^roads_(tunnels_|bridges_)?other(_casing)?$/; // footpaths, sidewalks, crossings, bike paths, trails
const deep = (v, f) => (Array.isArray(v) ? v.map((x) => deep(x, f)) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, deep(x, f)])) : f(v));

function restyleRoad(l, roads, tone = (c) => c) {
  if (l.type !== 'line' || l['source-layer'] !== 'roads' || /rail|runway|taxiway|pier/.test(l.id)) return l;
  const cls = roadClass(l.id);
  if (!cls) return l;
  const paint = { ...l.paint };
  const layout = { ...l.layout };
  const casing = /casing/.test(l.id);
  // Footpaths: one thin dashed line and no edge, whatever the street classes are given. Drawn as wide white strips
  // with an edge they read as streets. By opacity, not minzoom (see buildingsFrom).
  if (roads.paths && PATH_LAYER.test(l.id)) {
    const p = roads.paths;
    if (casing) return { ...l, paint: { ...paint, 'line-opacity': 0 } };
    const filter = p.hide?.length && l.filter?.[0] === 'all' ? [...l.filter, ['!in', 'kind_detail', ...p.hide]] : l.filter;
    // The kinds that come late: not drawn until their own zoom. The zoom steps stay outermost, as MapLibre wants.
    const soon = p.late ? ['case', ['in', ['get', 'kind_detail'], ['literal', p.late.kinds]], 0, 1] : 1;
    const opacity = p.late ? ['step', ['zoom'], ...(p.from ? [0, p.from] : []), soon, p.late.from, 1] : p.from ? ['step', ['zoom'], 0, p.from, 1] : 1;
    return { ...l, filter, paint: { ...paint, 'line-color': p.color, 'line-width': p.width, 'line-opacity': opacity,
      ...(p.dash ? { 'line-dasharray': p.dash } : {}) }, layout: { ...layout, 'line-cap': 'butt', 'line-join': 'round' } };
  }
  if (casing) {
    if (roads.edge?.[cls]) paint['line-color'] = roads.edge[cls];
    paint['line-width'] = scale(paint['line-width'], roads.edgeWidth?.[cls]);
    paint['line-gap-width'] = scale(widthFrom(paint['line-gap-width'], roads.widthAt?.[cls]), roads.width?.[cls]);
    // By opacity, not minzoom: a style swap does not undo a layer's minzoom (see buildingsFrom).
    if (roads.edgeFrom?.[cls]) paint['line-opacity'] = ['step', ['zoom'], 0, roads.edgeFrom[cls], 1];
    if (roads.edgeBlur) paint['line-blur'] = roads.edgeBlur;
  } else {
    paint['line-width'] = scale(widthFrom(paint['line-width'], roads.widthAt?.[cls]), roads.width?.[cls]);
    const far = roads.far?.[cls];
    // Zoomed out, before the edges are drawn, a paper-coloured road would vanish: it is one ink line until then.
    if (far && !/tunnels|bridges/.test(l.id)) paint['line-color'] = ['step', ['zoom'], far.color, far.until, paint['line-color']];
  }
  // A colour that changes with zoom (a tinted main road that darkens close up, so white lane lines can be read on it).
  const byZoom = (casing ? roads.edgeAt : roads.colorAt)?.[cls];
  if (byZoom && !/tunnels/.test(l.id)) paint['line-color'] = zoomColour(byZoom, tone);
  // Alleys, driveways and parking aisles: zoomed out they fill every block with short white lines. By opacity (see buildingsFrom).
  if (roads.alleysFrom && /minor_service/.test(l.id)) paint['line-opacity'] = ['step', ['zoom'], 0, roads.alleysFrom, 1];
  // A bridge's edge keeps its square end: a round one would draw an arc across the road the bridge carries.
  if (roads.round) Object.assign(layout, { 'line-cap': casing && /bridges/.test(l.id) ? 'butt' : 'round', 'line-join': 'round' });
  for (const k of Object.keys(paint)) if (paint[k] === undefined) delete paint[k];
  return { ...l, paint, ...(Object.keys(layout).length ? { layout } : {}) };
}

function applyLook(style, theme, { contours, quiet }) {
  const look = theme.look ?? {};
  const c = theme.colors;
  let ls = style.layers;
  // Fonts: every label uses the theme's own family.
  if (theme.fonts) {
    const swap = Object.fromEntries(Object.keys(FONTS).map((k) => [FONTS[k], theme.fonts[k]]));
    // Route shields keep the shared sign lettering on every theme.
    ls = ls.map((l) => (l.type === 'symbol' && l.layout && l.id !== 'roads_shields' ? { ...l, layout: deep(l.layout, (v) => swap[v] ?? v) } : l));
  }
  // On a quiet base (opts.quiet) the colours given by zoom step back toward the land as the other colours do.
  const land = style.layers.find((l) => l.id === 'earth')?.paint?.['fill-color'];
  const tone = quiet && typeof land === 'string' ? (col) => mix(col, land, 0.4) : (col) => col;
  if (look.roads) ls = ls.map((l) => restyleRoad(l, look.roads, tone));
  // A soft shadow under each bridge, below every bridge layer and above the roads that pass under it.
  if (look.roads?.bridgeShadow) {
    const b = look.roads.bridgeShadow;
    const at = ls.findIndex((l) => /^roads_bridges_/.test(l.id));
    const decks = ls.filter((l) => /^roads_bridges_(minor|link|major|highway)$/.test(l.id));
    if (at > -1) ls.splice(at, 0, ...decks.map((l) => ({ id: `${l.id}_shadow`, type: 'line', source: l.source, 'source-layer': l['source-layer'], filter: l.filter,
      minzoom: b.from ?? 13, layout: { 'line-cap': 'butt', 'line-join': 'round' },
      paint: { 'line-color': b.color, 'line-opacity': b.opacity ?? 0.22, 'line-width': scale(l.paint['line-width'], b.width ?? 1.5),
        'line-blur': scale(l.paint['line-width'], b.blur ?? 0.7), 'line-translate': b.offset ?? [0, 2] } })));
  }
  if (look.buildingOpacity) ls = ls.map((l) => (l.id === 'buildings' ? { ...l, paint: { ...l.paint, 'fill-opacity': look.buildingOpacity } } : l));
  if (look.rivers) ls = ls.map((l) => (/^water_(stream|river)$/.test(l.id) ? { ...l, paint: { ...l.paint, 'line-color': look.rivers } } : l));
  if (look.buildingEdgeWidth) ls = ls.map((l) => (l.id === 'buildings_outline' ? { ...l, paint: { ...l.paint, 'line-width': look.buildingEdgeWidth } } : l));
  if (look.hillshade && look.hillshade !== true) {
    const h = look.hillshade;
    const strength = (now) => (h.until ? ['interpolate', ['linear'], ['zoom'], h.until - 3, h.strength ?? now, h.until, 0] : h.strength ?? now);
    ls = ls.map((l) => (l.type !== 'hillshade' ? l : { ...l, paint: { ...l.paint, 'hillshade-exaggeration': strength(l.paint['hillshade-exaggeration']),
      'hillshade-shadow-color': h.shadow ?? l.paint['hillshade-shadow-color'], 'hillshade-accent-color': h.shadow ?? l.paint['hillshade-accent-color'],
      'hillshade-highlight-color': h.highlight ?? l.paint['hillshade-highlight-color'] } }));
  }
  // Done with opacity, not minzoom: when the map swaps styles it does not take a layer's minzoom away again, and Day
  // would then lose its zoomed-out buildings after a visit to this theme.
  if (look.buildingEdgeFrom) ls = ls.map((l) => (l.id === 'buildings_outline' ? { ...l, paint: { ...l.paint, 'line-opacity': ['step', ['zoom'], 0, look.buildingEdgeFrom, 1] } } : l));
  // Country borders stay: there the line is the subject.
  if (look.boundariesUntil) ls = ls.map((l) => (l.id === 'boundaries' ? { ...l, paint: { ...l.paint, 'line-opacity': ['step', ['zoom'], 1, look.boundariesUntil, 0] } } : l));
  if (look.buildingsFrom) ls = ls.map((l) => (l.id === 'buildings' ? { ...l, paint: { ...l.paint, 'fill-opacity': ['step', ['zoom'], 0, look.buildingsFrom, l.paint['fill-opacity'] ?? 1] } } : l));
  // Built-up areas: the zoomed-out land cover, then the residential and commercial blocks.
  if (look.built) {
    ls = ls.map((l) => {
      if (l.id !== 'landcover') return l;
      const m = [...l.paint['fill-color']];
      const at = m.indexOf('urban_area');
      if (at > -1) m[at + 1] = look.builtZoom ? c.earth : look.built;
      return { ...l, paint: { ...l.paint, 'fill-color': m } };
    });
    const at = ls.findIndex((l) => l.id === 'landuse_park');
    ls.splice(at < 0 ? 2 : at, 0, { id: 'landuse_built', type: 'fill', source: 'basemap', 'source-layer': 'landuse',
      filter: ['in', 'kind', ...BUILT_KINDS], paint: { 'fill-color': look.built, 'fill-opacity': look.builtZoom
        ? ['interpolate', ['linear'], ['zoom'], look.builtZoom[0] - 1, 0, look.builtZoom[0], 1, look.builtZoom[1], 1, look.builtZoom[2], 0]
        : ['interpolate', ['linear'], ['zoom'], 6, 0, 9, 1] } });
  }
  // Patterns sit on top of the flat colour of the same shape, and only from the zoom the theme names.
  for (const p of look.patterns ?? []) {
    const at = ls.findIndex((l) => l.id === PATTERN_ON[p.on]);
    if (at < 0) continue;
    const base = ls[at];
    ls.splice(at + 1, 0, { id: `${base.id}_pattern`, type: 'fill', source: 'basemap', 'source-layer': base['source-layer'], minzoom: Math.max(p.minzoom, base.minzoom ?? 0),
      filter: p.on === 'park' ? ['in', 'kind', ...GREEN_KINDS] : base.filter,
      paint: { 'fill-pattern': patternName(p.kind, p.ink), 'fill-opacity': ['interpolate', ['linear'], ['zoom'], p.minzoom, 0, p.minzoom + 0.6, 1,
        ...(p.until ? [p.until - 0.6, 1, p.until, 0] : [])] } });
  }
  if (look.outline?.water) {
    const at = ls.findIndex((l) => l.id === 'water');
    ls.splice(at + 1 + (ls[at + 1]?.id === 'water_pattern' ? 1 : 0), 0, { id: 'water_shore', type: 'line', source: 'basemap', 'source-layer': 'water',
      filter: ['==', '$type', 'Polygon'], paint: { 'line-color': look.outline.water.color, 'line-width': look.outline.water.width ?? 1 } });
  }
  if (look.waterlines) {
    const w = look.waterlines;
    const at = ls.findIndex((l) => l.id === (ls.some((x) => x.id === 'water_shore') ? 'water_shore' : 'water'));
    ls.splice(at + 1, 0, ...w.offsets.map((off, i) => ({ id: `water_line_${i + 1}`, type: 'line', source: 'basemap', 'source-layer': 'water', minzoom: w.minzoom ?? 11,
      filter: ['==', '$type', 'Polygon'], paint: { 'line-color': w.color, 'line-width': w.width ?? 0.5, 'line-offset': off } })));
  }
  if (look.labels) {
    ls = ls.map((l) => {
      if (l.type !== 'symbol' || !l.layout?.['text-field']) return l;
      const layout = { ...l.layout };
      const paint = { ...l.paint };
      if (look.labels.placeCaps && /^places_/.test(l.id)) Object.assign(layout, { 'text-transform': 'uppercase', 'text-letter-spacing': 0.12 });
      if (look.labels.haloWidth && paint['text-halo-width'] !== undefined) paint['text-halo-width'] = look.labels.haloWidth;
      const road = ROAD_NAMES.exec(l.id)?.[1];
      if (road) {
        if (look.labels.streetSigns) layout['text-field'] = signNameExpression(['coalesce', ['get', 'name:en'], ['get', 'pgf:name'], ['get', 'name'], '']);
        if (look.labels.repeat?.[road]) layout['symbol-spacing'] = look.labels.repeat[road];
        if (look.labels.upright) layout['text-pitch-alignment'] = 'viewport';
        if (look.labels.pathNamesBeside && road === 'minor') layout['text-offset'] = ['case', ['==', ['get', 'kind'], 'path'], ['literal', [0, look.labels.pathNamesBeside]], ['literal', [0, 0]]];
      }
      // The letters are set close, so the edge of one reaches the next, also between words: one unbroken ribbon.
      if (look.labels.upright && l.id === 'water_waterway_label') layout['text-pitch-alignment'] = 'viewport';
      if (look.labels.waterwayRibbon && l.id === 'water_waterway_label') {
        Object.assign(paint, { 'text-halo-color': c.water, 'text-halo-width': look.labels.waterwayRibbon, 'text-halo-blur': 0 });
        layout['text-letter-spacing'] = 0.04;
      }
      return { ...l, layout, paint };
    });
  }
  // Contour lines cut from the ground heights: every line, heavier index lines, and their height in feet.
  if (look.contours && contours) {
    style.sources.contours = { type: 'vector', tiles: [contours], maxzoom: 15 };
    const k = look.contours;
    const line = (id, filter, color, width) => ({ id, type: 'line', source: 'contours', 'source-layer': 'contours', filter, ...(k.from ? { minzoom: k.from } : {}),
      paint: { 'line-color': color, 'line-width': width, 'line-opacity': k.opacity ?? 0.75 } });
    const at = ls.findIndex((l) => l.id === 'water');
    ls.splice(at < 0 ? ls.length : at, 0, line('contours', ['!=', ['get', 'level'], 1], look.contours.color, k.width ?? 0.6),
      line('contours_index', ['==', ['get', 'level'], 1], look.contours.index, k.indexWidth ?? 1.2));
    const firstName = ls.findIndex((l) => l.type === 'symbol');
    ls.splice(firstName < 0 ? ls.length : firstName, 0, { id: 'contours_label', type: 'symbol', source: 'contours', 'source-layer': 'contours',
      filter: ['==', ['get', 'level'], 1], minzoom: k.labelFrom ?? 11,
      layout: { 'symbol-placement': 'line', 'text-field': ['concat', ['number-format', ['get', 'ele'], {}], ' ft'], 'text-font': [theme.fonts?.italic ?? FONTS.italic],
        'text-size': 11, 'symbol-spacing': 420, 'text-max-angle': 25 },
      paint: { 'text-color': look.contours.label, 'text-halo-color': c['label-halo'], 'text-halo-width': 1.4 } });
  }
  // The light on 3D shapes, unless the style already has one (3D buildings or ground bring their own).
  const light = look.light && !style.light ? { light: { anchor: 'viewport', color: c.light, intensity: look.light.intensity } } : {};
  return { ...style, layers: ls, ...light };
}

/**
 * The MapLibre style for a theme (a theme object or the id of one of THEMES). Options are those of skinStyle, plus
 * contours: the tile address from contourTiles() (src/terrain/contours.js), for themes that draw contour lines.
 * A theme that does not shade hills ignores terrain.hillshade unless the caller asks for it by passing terrain.
 */
export function themeStyle(theme, opts) {
  const t = useTheme(theme);
  const { contours, ...rest } = opts;
  if (t.id === 'day') return buildStyle({}, day, rest); // Day: exactly the style it always was
  return applyLook(buildStyle({}, t, rest), t, { contours, quiet: !!rest.quiet });
}
