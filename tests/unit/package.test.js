import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import * as kit from '../../src/index.js';
import { publicNames, publicAddress, fileProblems } from '../../scripts/check-app.mjs';

const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));

// The public functions of version 1. Adding one is fine (add it here); removing or renaming one breaks the apps.
const V1 = ['ATTRIBUTION', 'BROWSER_LIMIT', 'DEFAULT_CENTER', 'DEFAULT_ZOOM', 'FEEL', 'FONTS', 'IMPORT_COLORS', 'LayerExistsError', 'MAP_SLOTS',
  'NeedsProjectionError', 'RAMP', 'SKINS', 'TERRAIN_ATTRIBUTION', 'TRAFFIC_ICONS', 'TooLargeError', 'VARIANTS', 'VERSION', 'addDataLayer', 'areaSqFt',
  'basemapVariant', 'buildStyle', 'checkSkin', 'contrast', 'convertedLayer', 'createMap', 'createSearch', 'describeLayer', 'distanceFt', 'formatMeasure',
  'goTo', 'hasWebGL', 'importedLayer', 'indexPieces', 'installTrafficIcons', 'labelZoom', 'linesLayer', 'lintStyle', 'listLayers', 'listProjections',
  'loadSkin', 'maplibregl', 'measureValue', 'mountImport', 'mountLayerPanel', 'mountMeasureBar', 'mountSearchBox', 'onFeatureClick', 'pieceFor',
  'pointsLayer', 'readCoordinates', 'readIntersection', 'readLayerFiles', 'readTokens', 'removeDataLayer', 'setBasemapVariant', 'setGround3D',
  'setLayerData', 'setLayerFade', 'setLayerOpacity', 'setLayerVisible', 'skinStyle', 'standInStyle', 'startMeasure', 'tileAt', 'tileBounds',
  'trafficLayer', 'useBasemap', 'useSkin', 'warmPieces',
  // added in 1.1 (themes)
  'THEMES', 'themeStyle', 'useTheme', 'checkTheme', 'themeTokens', 'mountThemePicker', 'contourTiles', 'setBasemapStyle',
  // added with the route shields
  'shieldSvg', 'shieldKind', 'shieldStats', 'SHIELD_KINDS',
  // added with the faster first view
  'viewFromHash',
  // added for pages that show their own data on the map (a crash profile): round 3D columns, and the camera for them
  'columnsLayer', 'columnsData', 'columnRing', 'columnTops', 'COLUMN_SIDES', 'dataView', 'fitView'];

describe('the shared package, version 1', () => {
  it('exports exactly the public functions of version 1', () => {
    expect(Object.keys(kit).sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'case' }))).toEqual([...V1].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'case' })));
    expect([...publicNames()].sort()).toEqual([...V1].sort());
  });
  it('says its own version, the same as package.json', () => {
    expect(kit.VERSION).toBe(pkg.version);
    expect(pkg.version).toMatch(/^1\.\d+\.\d+$/);
    expect(pkg.name).toBe('@aitt/map');
  });
  it('every public address in package.json leads to a real file', () => {
    expect(Object.keys(pkg.exports)).toEqual(['.', './style.css', './theme/*.css', './skins/*.json', './themes/*.json', './package.json']);
    for (const target of ['./src/index.js', './src/theme/index.css', './src/theme/panel.css', './src/skins/day.json']) expect(existsSync(new URL('../../' + target, import.meta.url)), target).toBe(true);
    const css = readFileSync(new URL('../../src/theme/index.css', import.meta.url), 'utf8');
    for (const part of ['maplibre-gl/dist/maplibre-gl.css', 'map-tokens', 'controls', 'panel', 'measure', 'search', 'import']) expect(css).toContain(part);
  });
  it('hands out its own MapLibre, so an app needs no second copy', () => {
    expect(typeof kit.maplibregl.Marker).toBe('function');
    expect(typeof kit.maplibregl.Popup).toBe('function');
  });
});

describe('does an app use only the public functions? (npm run app:check)', () => {
  const names = publicNames();
  it('accepts the public addresses and names', () => {
    const ok = `import '@aitt/map/style.css';\nimport { createMap, addDataLayer as add, maplibregl } from '@aitt/map';\nimport day from '@aitt/map/skins/day.json';\nimport '@aitt/map/theme/panel.css';`;
    expect(fileProblems('Map.jsx', ok, names)).toEqual([]);
    expect(publicAddress('@aitt/map')).toBe(true);
  });
  it('catches reaching inside the package', () => {
    expect(fileProblems('a.js', `import '../node_modules/@aitt/map/src/theme/controls.css';`, names)[0]).toMatch(/reaches inside the package/);
    expect(fileProblems('a.js', `import { buildStyle } from '@aitt/map/src/style/build.js';`, names)[0]).toMatch(/reaches inside the package/);
    expect(fileProblems('a.css', `@import '@aitt/map/src/theme/panel.css';`, names)[0]).toMatch(/reaches inside the package/);
  });
  it('catches a name the package does not export, and a second map engine', () => {
    expect(fileProblems('a.js', `import { createMap, secretHelper } from '@aitt/map';`, names)).toEqual(['a.js: imports "secretHelper", which @aitt/map does not export']);
    expect(fileProblems('a.js', `import L from 'leaflet';`, names)[0]).toMatch(/the map must come from @aitt\/map/);
    expect(fileProblems('a.js', `import { Marker } from 'maplibre-gl';\nimport 'maplibre-gl/dist/maplibre-gl.css';`, names).length).toBe(2);
    expect(fileProblems('a.js', `// import L from 'leaflet';\nconst x = 1;`, names)).toEqual([]);
  });
});
