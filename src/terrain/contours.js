/**
 * Contour lines, cut in the browser from the ground-height tiles the map already has (npm run terrain:us). Nothing
 * extra to build or host. The cutting is done by maplibre-contour (open source, BSD-3-Clause), loaded only when a
 * theme asks for contours; it reads the height tiles through the map's own reader, so pieces lists work.
 */
import { readMapTile } from '../map.js';

const FT = 3.28084;
let made = null; // address of the terrain list -> the tile address template

/**
 * @param {typeof import('maplibre-gl')} maplibregl
 * @param {string} terrainUrl  full address of the terrain pieces list (…/terrain/pieces.json) or one PMTiles file
 * @param {{maxzoom?: number}} [o]  the deepest zoom the height tiles have (12 for the US set)
 * @returns {Promise<string>} the tile address to pass to themeStyle({contours})
 */
export async function contourTiles(maplibregl, terrainUrl, { maxzoom = 12 } = {}) {
  if (made?.[terrainUrl]) return made[terrainUrl];
  const { default: mlcontour } = await import('maplibre-contour');
  const dem = new mlcontour.DemSource({ url: `pmtiles://${terrainUrl}/{z}/{x}/{y}`, id: 'aitt-dem', encoding: 'terrarium', maxzoom, worker: false, timeoutMs: 20000 });
  dem.manager.getTile = async (url, abort) => ({ data: new Blob([(await readMapTile(url, abort)).data]) });
  dem.setupMaplibre(maplibregl);
  // [every line, index line] in feet, coarser when zoomed out
  const url = dem.contourProtocolUrl({ multiplier: FT, overzoom: 1, elevationKey: 'ele', levelKey: 'level', contourLayer: 'contours',
    thresholds: { 9: [500, 2500], 11: [200, 1000], 12: [100, 500], 13: [40, 200], 15: [20, 100] } });
  made = { ...made, [terrainUrl]: url };
  return url;
}
