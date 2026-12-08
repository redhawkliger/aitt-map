/**
 * The 3D theme (docs/3d-prd.md): the Day map with every building raised from its own footprint, on real ground.
 * This file is loaded only when someone picks 3D (load3D): Day and the other themes never fetch or run it.
 * Look "Soft massing": pale walls, lighter flat roofs, soft white light from the north-west, no height tint.
 * Heights come ready from the buildings tile file (scripts/3d/build-tiles.py): `top` and `base`, in metres.
 */
export const SOFT_MASSING = { wall: '#D7DBE0', roof: '#E9ECEF', shade: '#C3C9D0', opacity: 0.92, fade: [14.5, 15.5],
  // Intensity: the look asked for 0.4, but in MapLibre that makes a shaded wall 40% darker (#81848A). 0.1 gives the
  // shaded east face the colour that was asked for (about #C3C9D0 against #D7DBE0 walls).
  light: { anchor: 'map', position: [1.5, 315, 55], color: '#FFFFFF', intensity: 0.1 }, lightAsked: 0.4, hillShadow: '#AEB6BF',
  sky: '#DCE6F0', haze: '#ECEEF0', pitch: 55, maxPitch: 60,
  seeThrough: 0.22 }; // how strongly a building in front of data is still drawn (see-through.js)
import { seeThrough, SEE } from './see-through.js';

export { seeThrough };
export const BUILDINGS_SOURCE = 'buildings-3d';
export const BUILDINGS_ATTRIBUTION = '<a href="https://overturemaps.org">© Overture Maps Foundation</a>';
const L = SOFT_MASSING;

/**
 * The 3D style: the Day style it is given, plus raised buildings, real ground and a light sky. Day is not changed.
 * @param {object} dayStyle  a finished Day style (buildStyle / themeStyle('day'))
 * @param {{buildingsUrl: string, terrainUrl?: string|null, terrainAttribution?: string}} o
 *        buildingsUrl: full pmtiles:// URL of the 3D buildings file. terrainUrl: full pmtiles:// URL of the ground
 *        heights; left out, the ground stays flat.
 */
export function threeDStyle(dayStyle, { buildingsUrl, terrainUrl = null, terrainAttribution = '' }) {
  const fade = ['interpolate', ['linear'], ['zoom'], L.fade[0], 0, L.fade[1], L.opacity];
  const common = { type: 'fill-extrusion', source: BUILDINGS_SOURCE, 'source-layer': 'building', minzoom: L.fade[0] };
  // A building in front of data is marked `see` (see-through.js). The solid layers then leave it out and the faint
  // layer draws it. MapLibre cannot hide one shape of a layer, so a shape that is left out is sent far up, out of view.
  const see = ['boolean', ['feature-state', SEE], false];
  const AWAY = 5e6;
  const solid = (v) => ['case', see, AWAY, v];
  const faint = ['interpolate', ['linear'], ['zoom'], L.fade[0], 0, L.fade[1], L.seeThrough];
  const raised = [
    { id: 'buildings-3d', ...common, paint: { 'fill-extrusion-color': L.wall, 'fill-extrusion-height': solid(['get', 'top']), 'fill-extrusion-base': solid(['get', 'base']),
      'fill-extrusion-opacity': fade, 'fill-extrusion-vertical-gradient': true } },
    // Flat roofs in their own lighter colour: a thin cap on each shape (MapLibre has no separate roof colour yet).
    { id: 'buildings-3d-roof', ...common, paint: { 'fill-extrusion-color': L.roof, 'fill-extrusion-height': solid(['+', ['get', 'top'], 0.15]),
      'fill-extrusion-base': solid(['-', ['get', 'top'], 0.15]), 'fill-extrusion-opacity': fade, 'fill-extrusion-vertical-gradient': false } },
    { id: 'buildings-3d-see', ...common, paint: { 'fill-extrusion-color': L.wall, 'fill-extrusion-height': ['case', see, ['get', 'top'], AWAY], 'fill-extrusion-base': ['case', see, ['get', 'base'], AWAY],
      'fill-extrusion-opacity': faint, 'fill-extrusion-vertical-gradient': true } },
  ];
  // Day's own layers, without its flat hill shading if it had one; buildings go under every name, so labels and data stay on top.
  const layers = dayStyle.layers.filter((l) => l.type !== 'hillshade');
  const firstName = layers.findIndex((l) => l.type === 'symbol');
  layers.splice(firstName < 0 ? layers.length : firstName, 0, ...raised);
  const sources = { ...dayStyle.sources, [BUILDINGS_SOURCE]: { type: 'vector', url: buildingsUrl, attribution: BUILDINGS_ATTRIBUTION } };
  if (terrainUrl) {
    const dem = () => ({ type: 'raster-dem', url: terrainUrl, tileSize: 512, encoding: 'terrarium', attribution: terrainAttribution });
    // MapLibre wants the 3D ground and the hill shading on two sources, or the shading shows seams.
    Object.assign(sources, { 'terrain-3d': dem(), 'terrain-shade': dem() });
    const water = layers.findIndex((l) => l.id === 'water');
    layers.splice(water < 0 ? 1 : water, 0, { id: 'hillshade-3d', type: 'hillshade', source: 'terrain-shade',
      paint: { 'hillshade-exaggeration': 0.18, 'hillshade-illumination-direction': 315, 'hillshade-shadow-color': L.hillShadow,
        'hillshade-accent-color': L.hillShadow, 'hillshade-highlight-color': '#FFFFFF' } });
  }
  return { ...dayStyle, name: 'aitt-3d', sources, layers, light: L.light,
    sky: { 'sky-color': L.sky, 'horizon-color': L.haze, 'fog-color': L.haze, 'sky-horizon-blend': 0.6, 'horizon-fog-blend': 0.7, 'fog-ground-blend': 0.6 },
    ...(terrainUrl ? { terrain: { source: 'terrain-3d', exaggeration: 1 } } : {}) };
}

/** Tilt into the 3D view (55 degrees; the map allows up to 60), and keep the data in view through the buildings. */
export function enter3D(map, { animate = true } = {}) {
  map.setMaxPitch(L.maxPitch);
  seeThrough(map); // a building in front of a route line, dot or label turns see-through (see-through.js)
  if (map.getPitch() < 1) map[animate ? 'easeTo' : 'jumpTo']({ pitch: L.pitch, duration: 600 });
}

/** Back to the flat map: no tilt, north up. The style swap takes the buildings, sky and ground away. */
export function leave3D(map, { animate = true } = {}) {
  seeThrough(map)();
  map[animate ? 'easeTo' : 'jumpTo']({ pitch: 0, bearing: 0, duration: 400 });
}
