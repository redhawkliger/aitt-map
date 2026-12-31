import { FONTS, VARIANTS } from '../style/build.js';

/**
 * Road details (the traffic-control layer): what generic basemaps leave out and a traffic engineer looks for first. Built from
 * OpenStreetMap by schema/traffic.yml into data/traffic.pmtiles (layers: control, streets, transit).
 *
 * Controls are drawn the way an engineer reads them: one signal per intersection, at its middle, and a stop or yield
 * sign only on the leg that has to stop (scripts/controls.mjs works that out when the file is built).
 *
 * Icons are drawn on a canvas from the map tokens (no sprite sheet), so each style variant gets its own colours.
 * A signal, a bus stop and a mini roundabout are drawn twice: tc-<kind>-s-<variant> for the size shown below zoom 17
 * and tc-<kind>-<variant> for zoom 17 and closer, both at twice the screen's pixels. A picture made for one size and
 * shrunk to another loses its edges. (The stop sign and the quiet bus stop are made at the screen's own pixels: their
 * strokes are a pixel wide.) A sign with words on it (stop, yield, rail crossing) has the one picture, and is
 * shown only where its words can be read: a stop sign too small for STOP is a red dot, and a tilted view was full of
 * them. installTrafficIcons adds them all, again after each style swap.
 */

/** Signals and bus stops show from this zoom. Further out they are dots over the whole map, and no help. */
export const ICONS_FROM = 16;
/**
 * Signs (stop, yield, rail crossing) show from this zoom, complete, one per leg, and never one on another: each stands
 * beside its own leg, on the right of the traffic it stops (scripts/controls.mjs, STOP_SIDE). Below it nothing
 * stands for them: not a small octagon without its word, and not one sign at the middle of an all-way stop.
 */
export const LEGS_FROM = 17;
/** An icon's width on screen, in px, below LEGS_FROM and from it (before 'icon-size' grows it with zoom). */
export const ICON_PX = { small: 16, large: 20 };

/** A crosswalk's and a stop line's width in map px at zoom 16 (CORNER.walk in scripts/controls.mjs is the crosswalk's). */
export const CROSSWALK_PX16 = 3;
export const STOP_LINE_PX16 = 0.7;
/** Lane counts and names keep this many px clear of a crosswalk's and a stop line's middle line (a crosswalk is 6 px wide at zoom 17). */
export const MARKS_CLEAR = 6;

// Each icon: the token slots it uses and how to draw it on an s x s canvas (s is in picture pixels). `close: true`
// marks a sign shown only from LEGS_FROM; `px` is its own width on screen where ICON_PX does not suit it.
export const TRAFFIC_ICONS = {
  traffic_signals: {
    slots: ['tc-signal', 'tc-lamp-red', 'tc-lamp-amber', 'tc-lamp-green', 'tc-white'],
    draw(g, s, c) {
      const w = s * 0.42, h = s * 0.9, x = (s - w) / 2, y = (s - h) / 2;
      round(g, x, y, w, h, w * 0.35); g.fillStyle = c['tc-signal']; g.fill();
      g.lineWidth = s * 0.05; g.strokeStyle = c['tc-white']; g.globalAlpha = 0.55; g.stroke(); g.globalAlpha = 1;
      [c['tc-lamp-red'], c['tc-lamp-amber'], c['tc-lamp-green']].forEach((col, i) => {
        g.beginPath(); g.arc(s / 2, y + h * (0.2 + 0.3 * i), w * 0.3, 0, Math.PI * 2); g.fillStyle = col; g.fill();
      });
    },
  },
  // The stop sign (MUTCD R1-1): a red octagon, a white border just inside its edge, the word STOP. Always all three.
  // The word is not type: at this size a font's letters are 4 px tall and come out as STOP, SIOP or STCP, depending on
  // where the sign falls between two pixels. The four letters are drawn here as strokes (STOP_LETTERS), 7 px tall, on
  // a picture made at the screen's own pixels (`exact`), so each stroke is a pixel and a quarter wide wherever the sign
  // lands, and the octagon's last pixel is a soft step, so its slanted sides are not staircases. The sign is as small
  // as that allows (24 px, 12 m of street at zoom 17): each stands beside its own leg, 7 m
  // right of the middle line, so the signs of one intersection are 14 m or more apart and none covers another. No shadow, no glow. Never a white bar: a red shape with a white bar is DO NOT ENTER (R5-1).
  stop: {
    slots: ['tc-stop', 'tc-white'],
    close: true,
    exact: true,
    px: { large: 24 },
    word: 'STOP',
    draw(g, s, c) {
      const cx = s / 2;
      // Flat sides on the picture's own edges: the octagon is as wide as the picture.
      const octagon = (flat, col) => {
        const r = flat / 2 / Math.cos(Math.PI / 8);
        g.beginPath();
        for (let i = 0; i < 8; i++) { const a = Math.PI / 8 + (i * Math.PI) / 4; g.lineTo(cx + r * Math.cos(a), cx + r * Math.sin(a)); }
        g.closePath(); g.fillStyle = col; g.fill();
      };
      const u = s / 24; // one screen pixel at the sign's own size
      // The outer edge is soft over its last pixel (a see-through step, then the red): a hard slanted edge at the
      // screen's own pixels is a staircase.
      g.globalAlpha = 0.45; octagon(s, c['tc-stop']); g.globalAlpha = 1;
      octagon(s - 2 * u, c['tc-stop']);
      octagon(s - 3.6 * u, c['tc-white']); // the border, a pixel wide
      octagon(s - 5.8 * u, c['tc-stop']);
      // Letters 7 px tall and 3.5 px wide, most of a pixel apart and clear of the border, so the P's bowl is not lost in it.
      const w = 3.5 * u, h = 7 * u, gap = 0.7 * u, t = 1.25 * u;
      const x0 = cx - (4 * w + 3 * gap) / 2, y0 = Math.round(cx - h / 2);
      g.strokeStyle = c['tc-white']; g.lineWidth = t; g.lineCap = 'butt'; g.lineJoin = 'round';
      [...this.word].forEach((ch, i) => {
        g.save(); g.translate(x0 + i * (w + gap), y0); g.beginPath(); STOP_LETTERS[ch](g, w, h, t / 2, u); g.stroke(); g.restore();
      });
    },
  },
  give_way: {
    slots: ['tc-stop', 'tc-white'],
    close: true,
    draw(g, s, c) {
      g.beginPath(); g.moveTo(s * 0.06, s * 0.12); g.lineTo(s * 0.94, s * 0.12); g.lineTo(s / 2, s * 0.9); g.closePath();
      g.fillStyle = c['tc-white']; g.fill(); g.lineJoin = 'round'; g.lineWidth = s * 0.12; g.strokeStyle = c['tc-stop']; g.stroke();
    },
  },
  // The railroad crossbuck (MUTCD R15-1): two white blades crossed at a right angle, edged in black, on its post,
  // with RAILROAD CROSSING on the blades. It is drawn as wide as its words need to be read (44 px, letters 6 px
  // tall), and never without them. A bare X with round ends reads as "closed".
  level_crossing: {
    slots: ['tc-signal', 'tc-white'],
    close: true,
    px: { large: 44 },
    draw(g, s, c) {
      const cx = s / 2, cy = s * 0.43, len = s * 0.96, wide = s * 0.22, edge = Math.max(1, s * 0.028);
      g.fillStyle = c['tc-signal']; g.fillRect(cx - s * 0.04, cy, s * 0.08, s * 0.57 - 1); // the post
      g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `700 ${Math.round(wide * 0.68)}px "Overpass", "Arial Narrow", Arial, sans-serif`;
      // CROSSING runs up to the right, behind; RAILROAD runs down to the right, in front.
      for (const [turn, words] of [[-Math.PI / 4, ['CROSS', 'ING']], [Math.PI / 4, ['RAIL', 'ROAD']]]) {
        g.save(); g.translate(cx, cy); g.rotate(turn);
        g.fillStyle = c['tc-signal']; g.fillRect(-len / 2, -wide / 2, len, wide);
        g.fillStyle = c['tc-white']; g.fillRect(-len / 2 + edge, -wide / 2 + edge, len - 2 * edge, wide - 2 * edge);
        g.fillStyle = c['tc-signal']; words.forEach((w, i) => g.fillText(w, (i ? 1 : -1) * len * 0.3, wide * 0.05, len * 0.35));
        g.restore();
      }
    },
  },
  mini_roundabout: {
    slots: ['tc-signal', 'tc-white'],
    draw(g, s, c) {
      g.beginPath(); g.arc(s / 2, s / 2, s * 0.4, 0, Math.PI * 2); g.fillStyle = c['tc-signal']; g.fill();
      g.lineWidth = s * 0.1; g.strokeStyle = c['tc-white']; g.beginPath(); g.arc(s / 2, s / 2, s * 0.22, 0, Math.PI * 2); g.stroke();
    },
  },
  bus: {
    slots: ['tc-bus', 'tc-white'],
    draw(g, s, c) {
      round(g, s * 0.1, s * 0.1, s * 0.8, s * 0.8, s * 0.2); g.fillStyle = c['tc-bus']; g.fill();
      g.fillStyle = c['tc-white'];
      round(g, s * 0.27, s * 0.24, s * 0.46, s * 0.44, s * 0.08); g.fill();
      g.fillStyle = c['tc-bus']; g.fillRect(s * 0.32, s * 0.3, s * 0.36, s * 0.16);
      g.fillStyle = c['tc-white'];
      g.fillRect(s * 0.3, s * 0.68, s * 0.1, s * 0.08); g.fillRect(s * 0.6, s * 0.68, s * 0.1, s * 0.08);
    },
  },
  // The quiet bus stop (a theme asks for it with look.details.bus.quiet): a small solid grey bus seen from the side,
  // the way a map marks a stop. No panel, no square, no colour: it is not a road sign and cannot be taken for one, and
  // on a pale map a blue square is the first thing seen, before the road being studied.
  bus_quiet: {
    slots: ['tc-label', 'tc-white'],
    exact: true,
    px: { small: 14, large: 14 },
    draw(g, s, c) {
      const u = s / 14, at = (v) => Math.round(v * u);
      const grey = c['tc-label'], white = c['tc-white'];
      g.globalAlpha = 0.8; // the label grey, a step paler: a mid grey on the pale land
      // The body (12 by 7) and the two wheels, filled as one shape: the grey is as pale where a wheel meets the body.
      g.fillStyle = grey; round(g, at(1), at(3), at(12), at(7), 1.5 * u);
      for (const x of [4, 10]) { g.moveTo(at(x) + 1.5 * u, at(10)); g.arc(at(x), at(10), 1.5 * u, 0, Math.PI * 2); }
      g.fill();
      g.globalAlpha = 1; g.fillStyle = white;
      g.fillRect(at(2), at(5), at(2), at(2)); g.fillRect(at(5), at(5), at(2), at(2)); g.fillRect(at(8), at(5), at(4), at(2)); // two windows and the windscreen
    },
  },
};
// Crosswalks are in the data (kind "crossing") but not drawn: their icon, a grey square with white bars, crowded
// every intersection (owner, 2026-12-06).
const CONTROL_KINDS = ['traffic_signals', 'stop', 'give_way', 'mini_roundabout'];
const SIGN_KINDS = CONTROL_KINDS.filter((k) => TRAFFIC_ICONS[k].close);

// The four letters of STOP as strokes in a box w wide and h tall: i is half the stroke (the strokes stay inside the
// box), r the corner radius. Plain shapes, drawn here: no font, nothing copied.
const STOP_LETTERS = {
  S(g, w, h, i, r) {
    g.moveTo(w - i, i + r * 0.6); g.arcTo(w - i, i, w - i - r, i, r); g.arcTo(i, i, i, i + r, r); g.arcTo(i, h / 2, i + r, h / 2, r);
    g.arcTo(w - i, h / 2, w - i, h / 2 + r, r); g.arcTo(w - i, h - i, w - i - r, h - i, r); g.arcTo(i, h - i, i, h - i - r, r); g.lineTo(i, h - i - r * 0.6);
  },
  T(g, w, h, i) { g.moveTo(0, i); g.lineTo(w, i); g.moveTo(w / 2, i); g.lineTo(w / 2, h); },
  O(g, w, h, i, r) { round(g, i, i, w - 2 * i, h - 2 * i, r, false); },
  P(g, w, h, i, r) {
    g.moveTo(i, h); g.lineTo(i, i); g.lineTo(w - i - r, i); g.arcTo(w - i, i, w - i, i + r, r);
    g.arcTo(w - i, h * 0.56, w - i - r, h * 0.56, r); g.lineTo(i, h * 0.56);
  },
};

function round(g, x, y, w, h, r, begin = true) {
  if (begin) g.beginPath();
  g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}

/**
 * Add every icon for every style variant to the map: now, and again after each style change (setStyle clears images).
 * Call once per map, before the layer is added, with the same tokens the style was built from. Icons are added up
 * front because MapLibre 6 lays out tiles without an image it is only given later from "styleimagemissing".
 */
export function installTrafficIcons(map, tokens) {
  // Twice the screen's own pixels: shown at half size every edge is the average of four, so it is smooth, not stepped.
  // A picture marked `exact` (thin strokes, small letters) is made at the screen's own pixels instead: MapLibre draws
  // it pixel for pixel, and a 1 px stroke is not halved into a grey smear.
  const screen = Math.min(3, Math.max(1, Math.ceil(globalThis.devicePixelRatio ?? 1)));
  const addAll = () => {
    for (const variant of VARIANTS) for (const [kind, icon] of Object.entries(TRAFFIC_ICONS)) for (const size of icon.close ? ['large'] : ['small', 'large']) {
      const id = `tc-${kind}${size === 'small' ? '-s' : ''}-${variant}`;
      if (map.hasImage(id)) continue;
      const c = Object.fromEntries(icon.slots.map((s) => [s, tokens[`--map-${variant}-${s}`]]));
      const ratio = icon.exact ? screen : 2 * Math.min(2, screen);
      const px = Math.round((icon.px?.[size] ?? ICON_PX[size]) * ratio);
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = px;
      const g = canvas.getContext('2d');
      icon.draw(g, px, c);
      map.addImage(id, g.getImageData(0, 0, px, px), { pixelRatio: ratio });
    }
  };
  addAll();
  map.on('styledata', addAll);
}

/**
 * The layer spec for addDataLayer.
 * @param {Record<string,string>} tokens  from readTokens()
 * @param {string} variant  one of VARIANTS
 * @param {string} url  full pmtiles:// URL of traffic.pmtiles
 * @param {{bike?: {color: string, width: number}, lanes?: {inside?: boolean, from: number}, bus?: {quiet?: boolean, from?: number},
 *         intersections?: {from: number, marksFrom?: number, road: {major: string, minor: string}, marks: {major: string, minor: string}, curb?: string}}} [look]
 *        a theme's own way with the details (its look.details); without it they are drawn as on Day.
 *        bike: bike paths and lanes as a line this wide in this colour. lanes: lane counts from this zoom and, with
 *        inside, in the middle of the road and under the map's names (which then win the space).
 *        bus: bus stops as the small solid grey bus (quiet) and only from this zoom.
 *        intersections: at every intersection with a signal, from this zoom: round corners (the road surface inside
 *        the kerb, in the theme's own road colours, laid under the map's roads so that no road is cut by one), one crosswalk across each leg and a stop line before it, in the
 *        `marks` colour for the road they lie on (from `marksFrom`, when that is later: at zoom 16 a crosswalk's bars
 *        are a pixel and a half wide and run together into a white band across the main road). They are cut to the road widths of the Streets theme
 *        (scripts/controls.mjs, intersections), so only a theme that draws its roads that wide may ask for them.
 */
export function trafficLayer(tokens, variant, url, look = {}) {
  const { bike, lanes: lanesLook, intersections: ix, bus } = look ?? {};
  const t = (slot) => tokens[`--map-${variant}-${slot}`];
  // The small picture below LEGS_FROM, the large one from it; each is shown at its own size or a little larger.
  // (A sign is not on the map below LEGS_FROM, so the small picture it does not have is never asked for.)
  const icon = (kind) => ['step', ['zoom'], ['concat', 'tc-', kind, `-s-${variant}`], LEGS_FROM, ['concat', 'tc-', kind, `-${variant}`]];
  const iconSize = ['interpolate', ['linear'], ['zoom'], ICONS_FROM, 1, LEGS_FROM - 0.001, 1.1, LEGS_FROM, 1, 19, 1.3];
  const mid = ['==', ['coalesce', ['get', 'mid'], 0], 1];
  const SRC = 'traffic';
  const bikeTrack = ['any', ['==', ['get', 'highway'], 'cycleway'], ['in', ['get', 'cycleway'], ['literal', ['track', 'separate']]]];
  const bikeLane = ['in', ['get', 'cycleway'], ['literal', ['lane', 'buffered_lane', 'shared_lane', 'share_busway']]];
  // Shapes on the ground: under the map's names, as wide in px as they are on the street (twice as wide each zoom).
  const onMajor = ['==', ['get', 'on'], 'major'];
  const part = (name) => ['==', ['get', 'part'], name];
  const ground = (px16) => ['interpolate', ['exponential', 2], ['zoom'], 16, px16, 22, px16 * 64];
  const marksFrom = Math.max(ix?.from ?? 0, ix?.marksFrom ?? 0);
  const groundLayer = (id, type, filter, paint, layout, under = 'labels') => ({ id, type, source: SRC, 'source-layer': 'intersection', minzoom: under === 'roads' ? ix.from : marksFrom,
    metadata: { under }, filter, paint, ...(layout ? { layout } : {}) });
  const intersections = !ix ? [] : [
    // A corner is the ground between the two street edges and the kerb's curve: more road surface, in the main-road
    // colour only between two main roads. It lies UNDER the map's road surfaces (and over their edge lines, which it
    // takes round the curve): painted on top, a side street's white corner cut the tinted main road in two wherever
    // the drawn road was not exactly where the corner was worked out. Under them, every road runs through unbroken.
    groundLayer('traffic-corner', 'fill', part('corner'), { 'fill-color': ['case', onMajor, ix.road.major, ix.road.minor] }, null, 'roads'),
    // A side street has an edge line; its rounded corner carries it round. (A main road has none to carry.)
    ...(ix.curb ? [groundLayer('traffic-curb', 'line', ['all', part('curb'), ['!', onMajor]], { 'line-color': ix.curb, 'line-width': 1 },
      { 'line-cap': 'round', 'line-join': 'round' }, 'roads')] : []),
    // Bars along the way traffic runs (the high-visibility crosswalk): a line as wide as the crosswalk, dashed.
    groundLayer('traffic-crosswalk', 'line', part('crosswalk'), { 'line-color': ['case', onMajor, ix.marks.major, ix.marks.minor],
      'line-width': ground(CROSSWALK_PX16), 'line-dasharray': [0.5, 0.5] }),
    groundLayer('traffic-stop-line', 'line', part('stop'), { 'line-color': ['case', onMajor, ix.marks.major, ix.marks.minor],
      'line-width': ground(STOP_LINE_PX16) }),
  ];
  const lanes = ['concat', ['to-string', ['get', 'lanes']], ['case', ['==', ['get', 'lanes'], 1], ' lane', ' lanes']];
  return {
    id: SRC, name: 'Road details', group: 'data', visible: true, opacity: 1,
    // No attribution here: the basemap already credits OpenStreetMap, and MapLibre would list it twice.
    source: { type: 'vector', url },
    layers: [
      ...intersections,
      { id: 'traffic-bike', type: 'line', source: SRC, 'source-layer': 'streets', minzoom: 13, filter: bikeTrack,
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': bike?.color ?? t('tc-bike'), 'line-width': bike?.width ?? ['interpolate', ['linear'], ['zoom'], 13, 1, 16, 2, 19, 4],
          'line-opacity': 0.9 } },
      { id: 'traffic-bike-lane', type: 'line', source: SRC, 'source-layer': 'streets', minzoom: 14, filter: bikeLane,
        paint: { 'line-color': bike?.color ?? t('tc-bike'), 'line-width': bike?.width ?? ['interpolate', ['linear'], ['zoom'], 14, 1, 16, 1.6, 19, 3],
          'line-dasharray': [2, 2], 'line-opacity': 0.9,
          'line-offset': ['interpolate', ['exponential', 1.6], ['zoom'], 14, 2, 17, 6, 20, 30] } },
      { id: 'traffic-lanes-label', type: 'symbol', source: SRC, 'source-layer': 'streets', minzoom: Math.max(16, lanesLook?.from ?? 0),
        // Beside the road the count lies on the kerb line of a wide street. Inside it, it shares the middle line with
        // the street's name, so it goes under the map's names: they are placed first and the count takes what is left.
        ...(lanesLook?.inside ? { metadata: { under: 'labels' } } : {}),
        filter: ['any', ['has', 'lanes'], ['has', 'maxspeed']],
        layout: {
          'symbol-placement': 'line', 'symbol-spacing': 420, 'text-font': [FONTS.regular],
          'text-size': ['interpolate', ['linear'], ['zoom'], 16, 10.5, 19, 13],
          'text-offset': lanesLook?.inside ? [0, 0] : [0, 1.15], 'text-letter-spacing': 0.02,
          ...(lanesLook?.inside ? { 'text-pitch-alignment': 'viewport' } : {}),
          'text-field': ['case',
            ['all', ['has', 'lanes'], ['has', 'maxspeed']], ['concat', lanes, ' · ', ['get', 'maxspeed']],
            ['has', 'lanes'], lanes,
            ['get', 'maxspeed']],
        },
        paint: { 'text-color': t('tc-label'), 'text-halo-color': t('label-halo'), 'text-halo-width': 1.6 } },
      // Nothing is written on a crosswalk or a stop line: marks along them, never drawn, take that room before the
      // lane counts (and the map's names) are placed. A count that would lie on the bars is left out there.
      ...(ix ? [{ id: 'traffic-marks-guard', type: 'symbol', source: SRC, 'source-layer': 'intersection', minzoom: marksFrom,
        filter: ['in', ['get', 'part'], ['literal', ['crosswalk', 'stop']]],
        layout: { 'symbol-placement': 'line', 'symbol-spacing': 6, 'text-field': 'I', 'text-font': [FONTS.regular], 'text-size': 11,
          'text-padding': MARKS_CLEAR, 'text-pitch-alignment': 'viewport' },
        paint: { 'text-opacity': 0 } }] : []),
      // MapLibre places the top layer's symbols first, so each layer below gives way to the ones after it: a crossbuck
      // to a bus stop and a signal, a bus stop to a signal or a sign.
      { id: 'traffic-rail', type: 'symbol', source: SRC, 'source-layer': 'control', minzoom: LEGS_FROM,
        filter: ['==', ['get', 'kind'], 'level_crossing'],
        layout: { 'icon-image': `tc-level_crossing-${variant}`, 'icon-size': iconSize, 'icon-padding': 2 } },
      // The zoom a theme asks for is a filter, not a minzoom: a style swap does not take a layer's minzoom away again.
      { id: 'traffic-bus', type: 'symbol', source: SRC, 'source-layer': 'transit', minzoom: ICONS_FROM,
        ...(bus?.from > ICONS_FROM ? { filter: ['>=', ['zoom'], bus.from] } : {}),
        layout: bus?.quiet ? { 'icon-image': `tc-bus_quiet-${variant}` } : { 'icon-image': icon('bus'), 'icon-size': iconSize } },
      { id: 'traffic-control', type: 'symbol', source: SRC, 'source-layer': 'control', minzoom: ICONS_FROM,
        // A stop or yield sign: on its leg, from LEGS_FROM. The one sign the data keeps for the middle of an all-way
        // stop (`mid`) is never drawn: it stood for the leg signs below LEGS_FROM, as an octagon without its word.
        filter: ['all', ['in', ['get', 'kind'], ['literal', CONTROL_KINDS]],
          ['case', mid, false, ['in', ['get', 'kind'], ['literal', SIGN_KINDS]], ['>=', ['zoom'], LEGS_FROM], true]],
        layout: {
          'icon-image': icon(['get', 'kind']),
          'icon-size': iconSize,
          // Signals win over signs when space is short.
          'symbol-sort-key': ['match', ['get', 'kind'], 'traffic_signals', 0, 'stop', 1, 'give_way', 1, 2],
          // No icon is ever drawn on another (no 'icon-allow-overlap'). From LEGS_FROM the signs may touch: each is
          // beside its own leg, 14 m or more from the next (28 px at zoom 17, more closer in), and all of them fit.
          'icon-padding': ['step', ['zoom'], 1, LEGS_FROM, 0],
        } },
    ],
  };
}
