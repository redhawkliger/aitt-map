/**
 * Shields keep clear of data (docs/themes-prd.md, revision 3).
 *
 * MapLibre keeps labels apart from other labels only: a circle layer of crash dots is invisible to that check, so a
 * route shield can land on a dot. For a data layer marked `shieldsAvoid`, the map adds a hidden twin of its points:
 * one invisible marker per point, the size of the dot, which is always placed and is placed just before the shields.
 * A shield that would touch one is not drawn. While a twin is on the map the shields also get spare spots along each
 * road (a second, denser shield layer under the first), so a blocked shield reappears at the nearest clear spot.
 * A map with no marked layer gets none of this: its style is unchanged.
 */
export const GUARD_IMAGE = 'aitt-guard';
export const SHIELD_LAYER = 'roads_shields';
export const SPARE_LAYER = 'roads_shields_spare';
const BOX = 16; // the invisible image is 16 px square; icon-size scales it to the dot
const MARGIN = 1; // clear space around a dot, in pixels (both sides together)
const DEFAULT_SIZE = 22; // for points that are not plain dots (icons), unless the app gives a size
/** Spare spots: one about every 60 px along a road, used only when 10 px clear of dots, shields and names. */
export const SPARE = { spacing: 60, padding: 10 };

/** The invisible image the markers use, or null when the name is not ours. */
export function guardImage(name) {
  return name === GUARD_IMAGE ? { width: BOX, height: BOX, data: new Uint8Array(BOX * BOX * 4), pixelRatio: 1 } : null;
}

const isExpr = (v) => Array.isArray(v);
const usesZoom = (v) => isExpr(v) && (v[0] === 'zoom' || v.some(usesZoom));

/** Icon size for a clear area of `px` pixels across. `px` is a number or a style expression. */
function sizeFor(px) {
  if (typeof px === 'number') return px / BOX;
  // A zoom curve must stay the outermost expression, so scale each of its outputs.
  if (isExpr(px) && (px[0] === 'interpolate' || px[0] === 'step') && usesZoom(px)) {
    const out = [...px];
    const first = px[0] === 'interpolate' ? 4 : 2;
    for (let i = first; i < out.length; i += 2) out[i] = sizeFor(out[i]);
    return out;
  }
  if (isExpr(px) && !usesZoom(px)) return ['/', px, BOX];
  return DEFAULT_SIZE / BOX;
}

/** Width across of what a layer draws at a point: the dot and its outline, plus a little air. */
function clearWidth(layer, size) {
  if (typeof size === 'number') return size;
  if (layer.type !== 'circle') return DEFAULT_SIZE;
  const r = layer.paint?.['circle-radius'] ?? 5;
  const stroke = typeof layer.paint?.['circle-stroke-width'] === 'number' ? layer.paint['circle-stroke-width'] : 0;
  const extra = 2 * stroke + MARGIN;
  if (typeof r === 'number') return 2 * r + extra;
  if (isExpr(r) && (r[0] === 'interpolate' || r[0] === 'step') && usesZoom(r)) {
    const out = [...r];
    const first = r[0] === 'interpolate' ? 4 : 2;
    for (let i = first; i < out.length; i += 2) out[i] = typeof out[i] === 'number' ? 2 * out[i] + extra : ['+', ['*', 2, out[i]], extra];
    return out;
  }
  return isExpr(r) && !usesZoom(r) ? ['+', ['*', 2, r], extra] : DEFAULT_SIZE;
}

export const isGuard = (layer) => layer?.metadata?.['aitt:guard'] === true;

/**
 * The hidden twins for a data layer's point layers (circle layers, and symbol layers placed at points).
 * @param {object[]} layers  the data layer's own MapLibre layers
 * @param {true|{size?: number}} opt  size: the clear area in pixels, for points that are not plain dots
 */
export function guardLayers(layers, opt = true) {
  const size = typeof opt === 'object' ? opt.size : undefined;
  const points = ['match', ['geometry-type'], ['Point', 'MultiPoint'], true, false];
  return layers
    .filter((l) => !isGuard(l) && (l.type === 'circle' || (l.type === 'symbol' && (l.layout?.['symbol-placement'] ?? 'point') === 'point' && l.layout?.['icon-image'])))
    .map((l) => ({
      id: `${l.id}-keep-clear`, type: 'symbol', source: l.source, metadata: { 'aitt:guard': true },
      ...(l['source-layer'] ? { 'source-layer': l['source-layer'] } : {}),
      ...(l.minzoom !== undefined ? { minzoom: l.minzoom } : {}), ...(l.maxzoom !== undefined ? { maxzoom: l.maxzoom } : {}),
      filter: l.filter ? ['all', points, l.filter] : points,
      layout: { 'icon-image': GUARD_IMAGE, 'icon-size': sizeFor(clearWidth(l, size)), 'icon-padding': 0,
        'icon-allow-overlap': true, 'icon-ignore-placement': false },
    }));
}

/** The spare-spots layer: the shield layer again, with many more spots along each road and a wider clear margin. */
export function spareShieldLayer(shieldLayer) {
  return { ...shieldLayer, id: SPARE_LAYER,
    layout: { ...shieldLayer.layout, 'symbol-spacing': SPARE.spacing, 'icon-padding': SPARE.padding, 'text-padding': SPARE.padding } };
}

/**
 * Put the twins and the spare spots where they work in a list of style layers: twins just above the shield layer
 * (so they are placed just before it), spare spots just under it. Without a shield layer nothing is added.
 * @param {object[]} layers  style layers, twins anywhere in the list
 * @param {{spare?: boolean}} [o]  spare: false leaves the spare spots out (every twin is hidden)
 */
export function arrangeGuards(layers, { spare = true } = {}) {
  const guards = layers.filter(isGuard);
  const rest = layers.filter((l) => !isGuard(l) && l.id !== SPARE_LAYER);
  const at = rest.findIndex((l) => l.id === SHIELD_LAYER);
  if (at < 0 || !guards.length) return rest;
  return [...rest.slice(0, at), ...(spare ? [spareShieldLayer(rest[at])] : []), rest[at], ...guards, ...rest.slice(at + 1)];
}
