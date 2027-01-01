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
 * shrunk to another loses its edges. A sign with words on it (stop, yield, rail crossing) has the one picture, and is
 * shown only where its words can be read: a stop sign too small for STOP is a red dot, and a tilted view was full of
 * them. installTrafficIcons adds them all, again after each style swap.
 */

/** Signals and bus stops show from this zoom. Further out they are dots over the whole map, and no help. */
export const ICONS_FROM = 16;
/**
 * Signs (stop, yield, rail crossing) show from this zoom, complete, one per leg, and may touch. Below it nothing
 * stands for them: not a small octagon without its word, and not one sign at the middle of an all-way stop.
 */
export const LEGS_FROM = 17;
/** An icon's width on screen, in px, below LEGS_FROM and from it (before 'icon-size' grows it with zoom). */
export const ICON_PX = { small: 16, large: 20 };

/** A crosswalk's and a stop line's width in map px at zoom 16 (CORNER.walk in scripts/controls.mjs is the crosswalk's). */
export const CROSSWALK_PX16 = 3;
export const STOP_LINE_PX16 = 0.7;

/** Lane lines: a road has at most this many lanes drawn (one line between each two). */
export const MAX_LANES = 8;
/** A lane line's width in map px at zoom 16 (about 0.3 m: wider than paint, so it shows at zoom 17), and each line of a double yellow. */
export const LANE_LINE_PX16 = 0.3;
export const CENTRE_LINE_PX16 = 0.25;
// The road classes of the base map, by OpenStreetMap highway value: lane lines are spaced across the road as it is drawn.
const LANE_CLASSES = { highway: ['motorway', 'trunk'], major: ['primary', 'secondary', 'tertiary'], minor: ['residential', 'unclassified', 'living_street'] };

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
  // The stop sign (MUTCD R1-1): a red octagon, a white border just inside its edge, the word STOP. Always all three:
  // it is as small as the word allows (18 px, letters 6 px tall), so the signs of one intersection stand apart and
  // their red does not outdraw the road. Never a white bar or a smear of letters: a red shape with a white bar is
  // DO NOT ENTER (R5-1).
  stop: {
    slots: ['tc-stop', 'tc-white'],
    close: true,
    px: { large: 18 },
    draw(g, s, c) {
      const cx = s / 2;
      const octagon = (r, col) => {
        g.beginPath();
        for (let i = 0; i < 8; i++) { const a = Math.PI / 8 + (i * Math.PI) / 4; g.lineTo(cx + r * Math.cos(a), cx + r * Math.sin(a)); }
        g.closePath(); g.fillStyle = col; g.fill();
      };
      octagon(s * 0.49, c['tc-stop']);
      octagon(s * 0.45, c['tc-white']); // the border
      octagon(s * 0.4, c['tc-stop']);
      g.fillStyle = c['tc-white']; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = `700 ${Math.round(s * 0.34)}px "Overpass", "Arial Narrow", Arial, sans-serif`;
      g.fillText('STOP', cx, cx + s * 0.02, s * 0.66);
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
};
// Crosswalks are in the data (kind "crossing") but not drawn: their icon, a grey square with white bars, crowded
// every intersection (owner, 2026-12-06).
const CONTROL_KINDS = ['traffic_signals', 'stop', 'give_way', 'mini_roundabout'];
const SIGN_KINDS = CONTROL_KINDS.filter((k) => TRAFFIC_ICONS[k].close);

function round(g, x, y, w, h, r) {
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}

/**
 * Add every icon for every style variant to the map: now, and again after each style change (setStyle clears images).
 * Call once per map, before the layer is added, with the same tokens the style was built from. Icons are added up
 * front because MapLibre 6 lays out tiles without an image it is only given later from "styleimagemissing".
 */
export function installTrafficIcons(map, tokens) {
  // Twice the screen's own pixels: shown at half size every edge is the average of four, so it is smooth, not stepped.
  const ratio = 2 * Math.min(2, Math.max(1, Math.ceil(globalThis.devicePixelRatio ?? 1)));
  const addAll = () => {
    for (const variant of VARIANTS) for (const [kind, icon] of Object.entries(TRAFFIC_ICONS)) for (const size of icon.close ? ['large'] : ['small', 'large']) {
      const id = `tc-${kind}${size === 'small' ? '-s' : ''}-${variant}`;
      if (map.hasImage(id)) continue;
      const c = Object.fromEntries(icon.slots.map((s) => [s, tokens[`--map-${variant}-${s}`]]));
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
 * @param {{bike?: {color: string, width: number}, lanes?: {inside?: boolean, from: number},
 *         intersections?: {from: number, road: {major: string, minor: string}, marks: {major: string, minor: string}, curb?: string}}} [look]
 *        a theme's own way with the details (its look.details); without it they are drawn as on Day.
 *        bike: bike paths and lanes as a line this wide in this colour. lanes: lane counts from this zoom and, with
 *        inside, in the middle of the road and under the map's names (which then win the space).
 *        intersections: at every intersection with a signal, from this zoom: round corners (the road surface inside
 *        the kerb, in the theme's own road colours), one crosswalk across each leg and a stop line before it, in the
 *        `marks` colour for the road they lie on. They are cut to the road widths of the Streets theme
 *        (scripts/controls.mjs, intersections), so only a theme that draws its roads that wide may ask for them.
 *        laneLines: {from, white, yellow, widths: {highway, major, minor}, quiet}: lane lines from this zoom, only on a
 *        street whose lane count is in the data (a street without one gets no line). A white dashed line between two
 *        lanes going the same way. A double yellow line between the two directions, only on a street that is not
 *        one-way (a divided road is two one-way streets in the data), and only where the data says where the middle
 *        is: lanes:forward and lanes:backward that add up to the count, or an even count. An odd count without them
 *        (a middle turn lane, or two lanes one way and one the other) gets no lines at all. widths: the px at zoom 16
 *        each class of road is drawn. At a signal the lines stop short of the crosswalk (needs `intersections`).
 *        quiet: true when the page shows its own data (crash columns): the lane lines fade to laneLines.quiet.
 */
export function trafficLayer(tokens, variant, url, look = {}) {
  const { bike, lanes: lanesLook, intersections: ix, laneLines: ll, quiet } = look ?? {};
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
  const groundLayer = (id, type, filter, paint, layout) => ({ id, type, source: SRC, 'source-layer': 'intersection', minzoom: ix.from,
    metadata: { under: 'labels' }, filter, paint, ...(layout ? { layout } : {}) });
  const intersections = !ix ? [] : [
    groundLayer('traffic-corner', 'fill', part('corner'), { 'fill-color': ['case', onMajor, ix.road.major, ix.road.minor] }),
    // A side street has an edge line; its rounded corner carries it round. (A main road has none to carry.)
    ...(ix.curb ? [groundLayer('traffic-curb', 'line', ['all', part('curb'), ['!', onMajor]], { 'line-color': ix.curb, 'line-width': 1 },
      { 'line-cap': 'round', 'line-join': 'round' })] : []),
    // Bars along the way traffic runs (the high-visibility crosswalk): a line as wide as the crosswalk, dashed.
    groundLayer('traffic-crosswalk', 'line', part('crosswalk'), { 'line-color': ['case', onMajor, ix.marks.major, ix.marks.minor],
      'line-width': ground(CROSSWALK_PX16), 'line-dasharray': [0.5, 0.5] }),
    groundLayer('traffic-stop-line', 'line', part('stop'), { 'line-color': ['case', onMajor, ix.marks.major, ix.marks.minor],
      'line-width': ground(STOP_LINE_PX16) }),
  ];
  const laneLayers = [];
  if (ll) {
    const n = ['get', 'lanes'];
    const oneway = ['in', ['coalesce', ['get', 'oneway'], ''], ['literal', ['yes', '-1']]];
    const split = ['all', ['has', 'lanes_fwd'], ['has', 'lanes_bwd'], ['==', ['+', ['get', 'lanes_fwd'], ['get', 'lanes_bwd']], n]];
    const even = ['==', ['%', n, 2], 0];
    // How many lanes lie left of the middle line (in the way the street is mapped); -1 when there is no middle line.
    const centre = ['case', oneway, -1, split, ['get', 'lanes_bwd'], even, ['/', n, 2], -1];
    const drawn = ['all', ['has', 'lanes'], ['>=', n, 2], ['<=', n, MAX_LANES], ['in', ['get', 'highway'], ['literal', Object.values(LANE_CLASSES).flat()]],
      ['any', oneway, split, even]];
    const width16 = ['match', ['get', 'highway'], LANE_CLASSES.highway, ll.widths.highway, LANE_CLASSES.major, ll.widths.major, ll.widths.minor];
    // The line after lane i, counted from the left edge: (i / lanes - 1/2) of the road's width right of its middle.
    const offset = (i) => { const at16 = ['*', ['-', ['/', i, n], 0.5], width16]; return ['interpolate', ['exponential', 2], ['zoom'], 16, at16, 22, ['*', at16, 64]]; };
    const opacity = ['interpolate', ['linear'], ['zoom'], ll.from, 0, ll.from + 0.5, quiet ? ll.quiet ?? 0.3 : 1];
    const line = (id, filter, paint) => ({ id, type: 'line', source: SRC, 'source-layer': 'streets', minzoom: ll.from, metadata: { under: 'labels' }, filter,
      layout: { 'line-cap': 'butt', 'line-join': 'round' }, paint: { ...paint, 'line-opacity': opacity } });
    for (let i = 1; i < MAX_LANES; i++) laneLayers.push(line(`traffic-lane-${i}`, ['all', drawn, ['>', n, i], ['!=', centre, i]],
      { 'line-color': ll.white, 'line-width': ground(LANE_LINE_PX16), 'line-offset': offset(i), 'line-dasharray': [10, 30] }));
    laneLayers.push(line('traffic-lane-centre', ['all', drawn, ['>', centre, 0], ['<', centre, n]],
      { 'line-color': ll.yellow, 'line-width': ground(CENTRE_LINE_PX16), 'line-gap-width': ground(CENTRE_LINE_PX16 * 1.4), 'line-offset': offset(centre) }));
    // At a signal the lane lines stop: a patch of road surface over each leg, from the middle of the intersection to
    // as far again beyond the crosswalk. Side-street patches first, so the main road's surface runs through.
    if (ix) laneLayers.push({ ...groundLayer('traffic-lane-end', 'line', part('crosswalk'), { 'line-color': ['case', onMajor, ix.road.major, ix.road.minor],
      'line-width': ['interpolate', ['exponential', 2], ['zoom'], 16, ['case', onMajor, 20, 18], 22, ['case', onMajor, 1280, 1152]] },
      { 'line-cap': 'butt', 'line-sort-key': ['case', onMajor, 1, 0] }), minzoom: Math.max(ix.from, ll.from) });
  }
  // The lines go over the corners and under the crosswalks and stop lines.
  const marksAt = intersections.findIndex((l) => l.id === 'traffic-crosswalk');
  if (laneLayers.length) intersections.splice(marksAt < 0 ? intersections.length : marksAt, 0, ...laneLayers);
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
      // MapLibre places the top layer's symbols first, so each layer below gives way to the ones after it: a crossbuck
      // to a bus stop and a signal, a bus stop to a signal or a sign.
      { id: 'traffic-rail', type: 'symbol', source: SRC, 'source-layer': 'control', minzoom: LEGS_FROM,
        filter: ['==', ['get', 'kind'], 'level_crossing'],
        layout: { 'icon-image': `tc-level_crossing-${variant}`, 'icon-size': iconSize, 'icon-padding': 2 } },
      { id: 'traffic-bus', type: 'symbol', source: SRC, 'source-layer': 'transit', minzoom: ICONS_FROM,
        layout: { 'icon-image': icon('bus'), 'icon-size': iconSize } },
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
          'icon-padding': 1,
          // Below LEGS_FROM no signal is drawn on another; from it every leg's sign is shown, and they have the room.
          'icon-allow-overlap': ['step', ['zoom'], false, LEGS_FROM, true],
        } },
    ],
  };
}
