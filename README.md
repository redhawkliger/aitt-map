# aitt-map

The map platform for [AI Transportation Tools](https://aitransportationtools.com): a California basemap we own
(vector tiles from OpenStreetMap, cut from the Protomaps build), one Signal Flow style, a layer switcher and a
measure tool. Every tool (StreetCanvas, Crash, Demand, Traffic) will use this one map.

- Why and the whole platform: [docs/design/2026-11-15-agentic-platform-design.md](docs/design/2026-11-15-agentic-platform-design.md)
- The build plan, layer by layer: [docs/plans/2026-11-15-map-platform.md](docs/plans/2026-11-15-map-platform.md)

Map data © OpenStreetMap contributors (ODbL). Basemap build: Protomaps.

## Run

```sh
npm install
npm run basemap   # once: cuts California out of the newest Protomaps build → data/california.pmtiles (~1.5 GB, under a minute)
npm run dev       # the demo page
npm test          # unit (Vitest) + browser (Playwright) tests
```

The basemap tool is go-pmtiles 1.31.2 (downloaded into `bin/` on first run). California, bbox
-124.5,32.4,-114.0,42.1, zooms 0–15 (closer zooms reuse z15). First build: Protomaps 2026-11-14, 1.52 GB.
`data/` is never committed.

## The whole US, in pieces (stage 1 of the US map)

```sh
npm run basemap:us   # downloads the US (about 18 GB) from the Protomaps build, cuts it into pieces → data/us/
npm run check:us     # sizes, total, and the pieces compared tile by tile with the uncut US file
npx playwright test tests/e2e/us.spec.js   # state lines, names in every state, piece edges (pictures in test-results/us/)
```

One 18 GB file is too big for Cloudflare to cache (its free plan stops at 512 MB a file), so the US map is cut into
pieces of 500 MB or less. `data/us/pieces.json` lists them; open the demo with `?basemap=/data/us/pieces.json`.

- The area: the 50 states, DC, Puerto Rico and the US Virgin Islands, with a margin of about 20 km past the border
  (`scripts/us-outline.geojson`).
- `world-z0-6.pmtiles` is the zoomed-out map of the whole world (zoom 0 to 6).
- Each other piece is one square of the tile grid, named `z-x-y.pmtiles`, holding zoom 7 to 15 inside that square.
  The script starts with big squares and splits any that come out over the limit into four.
- The piece router (`src/pieces.js`, about 60 lines) picks the piece for each tile in the browser. Give `createMap`
  and `buildStyle` the address of `pieces.json` where they took a `.pmtiles` address before; nothing else changes.

Nothing here is uploaded. Putting the pieces on R2 is a later stage.

## Search and jump (stage 2 of the US map)

```sh
npm run search:build   # reads the US pieces, writes the backup search files → data/us/search/ (about 0.6 GB, 10 minutes)
npm run photon         # starts Photon, our own address search, on this computer (port 2322)
npx playwright test tests/e2e/search.spec.js   # the search tests; results are listed in data/us/shots/search-*.json
```

The demo has a search box. What you type is answered in this order:

1. Coordinates (`38.58, -121.49`) are read directly.
2. Intersections (`Mission Blvd and Decoto Rd, Union City CA`) come from our own search files.
3. Everything else (house addresses, cities, landmarks) goes to Photon when it is running.
4. With Photon off, our own search files still answer places, landmarks, and streets in a named city.

The search files are cut from our own map tiles: every place name, every named street, and every spot where two
named streets meet at ground level, filed under the nearest city, town or village. Photon is free and open source;
its US data (about 11 GB to download) goes in `data/photon/`. In code: `createSearch()` and `mountSearchBox()`.

## Look

Night is the main style, accepted by the owner on 2026-11-15 after polish (freeway glow, height-shaded 3D buildings,
sky and haze; bigger, brighter street names). Then a sharpness pass the owner asked for, aiming at Google-like
clarity: roads 1.45x wider, Night contrast raised, building outlines, clearer Day water and parks. Day and Plan exist.

## Use it in a tool

```sh
npm install github:redhawkliger/aitt-map#v0.1.0
```

```js
import 'maplibre-gl/dist/maplibre-gl.css';
import '@aitt/map/src/theme/map-tokens.css';
import { createMap, buildStyle, readTokens, useBasemap, addDataLayer, mountLayerPanel, mountMeasureBar, ATTRIBUTION } from '@aitt/map';

const basemapUrl = 'https://tiles.aitransportationtools.com/basemap/v20261114.pmtiles'; // see hosting.json
const glyphs = 'https://tiles.aitransportationtools.com/fonts/{fontstack}/{range}.pbf';
const styleFor = (v) => buildStyle(readTokens(), v, { basemapUrl: 'pmtiles://' + basemapUrl, glyphs, attribution: ATTRIBUTION });
const map = await createMap({ container, basemapUrl, style: () => styleFor('night') });
useBasemap(map, styleFor, 'night');
addDataLayer(map, { id: 'crashes', name: 'Crashes', group: 'data', source: {...}, layers: [...] });
```

`demo/main.js` is the full example (layer panel, measure bar, Night/Day/Plan).

## Online

How it's hosted for $0 (Cloudflare R2 for the map files, Pages for the demo), with the owner's click-through
steps: [docs/HOSTING.md](docs/HOSTING.md). `npm run upload` sends the files, `npm run deploy` publishes the demo.
