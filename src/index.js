// MapLibre itself, for the few things an app builds by hand (a Marker, a Popup): the same copy the map uses.
export * as maplibregl from 'maplibre-gl';
/** The package version. An app moves to a new map by changing one line: its "@aitt/map" dependency. */
export const VERSION = '1.2.0';
export { createMap, setGround3D, warmPieces, viewFromHash, FEEL, hasWebGL, standInStyle, ATTRIBUTION, DEFAULT_CENTER, DEFAULT_ZOOM } from './map.js';
export { indexPieces, pieceFor, tileBounds, tileAt } from './pieces.js';
export { buildStyle, VARIANTS, FONTS, MAP_SLOTS, TERRAIN_ATTRIBUTION } from './style/build.js';
export { readTokens } from './style/tokens.js';
export { SKINS, checkSkin, useSkin, loadSkin, skinStyle, lintStyle, contrast } from './style/skin.js';
export { addDataLayer, removeDataLayer, setLayerVisible, setLayerOpacity, setLayerFade, listLayers, setBasemapVariant, setBasemapStyle, useBasemap, basemapVariant, setLayerData,
  LayerExistsError } from './layers/registry.js';
export { THEMES, themeStyle, useTheme, checkTheme, themeTokens } from './style/theme.js';
export { mountThemePicker } from './themes/picker.js';
export { shieldSvg, shieldKind, shieldStats, SHIELD_KINDS } from './style/shields.js';
export { contourTiles } from './terrain/contours.js';
export { mountLayerPanel } from './layers/panel.js';
export { pointsLayer, linesLayer, onFeatureClick, RAMP } from './layers/overlays.js';
export { columnsLayer, columnsData, columnRing, columnTops, COLUMN_SIDES } from './layers/columns.js';
export { dataView, fitView } from './view/data-view.js';
export { trafficLayer, installTrafficIcons, TRAFFIC_ICONS } from './layers/traffic.js';
export { distanceFt, areaSqFt, measureValue, formatMeasure } from './measure/geo.js';
export { startMeasure, mountMeasureBar } from './measure/tool.js';
export { readLayerFiles, listProjections, describe as describeLayer, BROWSER_LIMIT, NeedsProjectionError, TooLargeError } from './import/read.js';
export { importedLayer, convertedLayer, labelZoom, IMPORT_COLORS } from './import/layer.js';
export { mountImport } from './import/ui.js';
export { createSearch, readCoordinates, readIntersection } from './search/index.js';
export { mountSearchBox, goTo } from './search/box.js';
