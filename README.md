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
npx playwright test tests/e2e/looks.spec.js        # the five styles at five places, against approved pictures
npx playwright test tests/e2e/map-features.spec.js # what is drawn and what a click finds, asked of the map itself (geowright)
npm run check:files   # needs PMTILES=<path of the pmtiles tool>; every map file on disk: sound, and holding what the styles read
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

## Skins and labels (stage 3 of the US map)

A skin is one JSON file: every colour of the map plus a few effects (`src/skins/`). A new look is a new file, not
new code. There is one default skin, Day: light and clean, like the phone maps people know. Night, Planner,
Newspaper and Retro were removed on 2026-12-06 (owner); "styles" will later mean different looks of the base map.

```js
import { skinStyle, loadSkin, checkSkin } from '@aitt/map';
map.setStyle(skinStyle('day', { basemapUrl }));              // the default skin
map.setStyle(skinStyle(await loadSkin('/my-skin.json'), { basemapUrl })); // your own file
```

The demo always shows Day and has no style picker; `?skin=/path/to/skin.json` tries your own file. A skin file that is missing, is not JSON, lacks a
colour, or has label text that cannot be read (contrast under 4.5 to 1) is not used: the map shows Day and the
console says why (`checkSkin` lists the problems). The label rules are checked on every skin (`lintStyle`): no label
layer may overlap another, text must read against its halo, at most three font families (all skins use one, Overpass).

State names: every state's own name is spelled out from zoom 4 and placed before any other label. New Jersey,
Maryland, Rhode Island and the District of Columbia are missing from the zoomed-out tiles, so they are drawn from
four points of our own, just off the coast as in an atlas, until the tiles carry them.

Tests: `npx vitest run tests/unit/skins.test.js` and `npx playwright test tests/e2e/skins.spec.js`. The second
compares Day at zoom 12, 15 and 18 with saved pictures (`tests/e2e/skins.spec.js-snapshots/`, 1% allowed);
after changing a skin on purpose, save new pictures with `--update-snapshots`.

## Terrain and 3D (stage 4 of the US map)

```sh
npm run terrain:us              # US ground heights from Mapterhorn (23 GB), cut into pieces of 512 MB or less → data/us/terrain/
npm run check:us -- --terrain   # sizes, and thousands of tiles compared with the uncut file
npx playwright test tests/e2e/terrain.spec.js
```

| What | How to turn it on (`buildStyle` / `skinStyle` option) | In the demo |
| --- | --- | --- |
| Hill shading | `terrain: { url: 'pmtiles://…/data/us/terrain/pieces.json' }` | `?terrain=1` |
| 3D ground | `terrain: { url, threeD: true, exaggeration: 1 }`, or `setGround3D(map, true)` later | not in the demo |
| 3D buildings (zoom 15 up) | `buildings3d: true` | not in the demo |
| Sky | comes with 3D ground, 3D buildings and the globe | |
| Globe when zoomed out | `globe: true` | not in the demo |

The demo is flat: no link turns 3D on (the old `&relief=3d`, `&buildings=3d` and `&globe=1` do nothing). The options
above are for code only.

The heights are zoom 0 to 12 (about 15 m per pixel in the lower 48), stored as 512 px webp pictures in the
"terrarium" coding. They use the same piece router as the basemap; outside the pieces (open ocean) the ground is
flat at sea level. The shading is drawn over the land colours and under water, roads and names, and every label
keeps a halo at least 1 px wide over it (`lintStyle` checks this).

Licence: the tiles are from [Mapterhorn](https://mapterhorn.com/attribution). In the US the source is USGS 3DEP
(public domain), with the Copernicus DEM as fill (free and open, credit required). The map credits show
"© Mapterhorn (USGS 3DEP, Copernicus DEM)" with a link to Mapterhorn's attribution page whenever terrain is on.

First view: `createMap` reads the tile under the starting point while MapLibre is still starting (`warmPieces`),
from a pieces list or a single file, and hands it to the map, so nothing is downloaded twice; the demo page asks for the lists while the code downloads
(`public/preload-pieces.js`).

### The opening view, and the next visit

The demo page shows a picture of the opening view at once and draws the live map under it (`demo/open.js`, written into
the page by `vite.config.js`). The same script asks for all map pieces of that view together, because where they are in
the map files is known when the site is built. A link to another place, zoom or data opens without the picture.

```sh
npm run dev -- --port 5199                    # in one window
npm run opening -- http://localhost:5199      # in another: positions and pictures → demo/opening.json, public/opening/
npm run opening                               # positions only
```

Run it after a new basemap or road-details file, or a change to a style; `tests/unit/opening.test.js` and
`tests/e2e/opening.spec.js` fail until you do.

Map pieces from a hosted file marked `immutable` (ours are) are kept in the visitor's browser, 60 MB at most, oldest out
first (`src/kept.js`). Every app that uses this package gets this. A new map has a new address, so an old piece is never
shown for a new map. Pieces from other files are not kept.

## Load check: does the map open fast?

`scripts/load-check.mjs` opens any web address in real Google Chrome (a visible window, 1440 by 900, graphics card
on) and times how fast the map opens. It works from the outside: the page is not changed, so the live site is measured
as it is.

```
npm run load:check -- https://map.aitransportationtools.com/demo/
npm run load:check -- A=https://map.aitransportationtools.com/demo/ "B=https://map.aitransportationtools.com/demo/#15/33.9095/-118.3265"
npm run load:check -- http://localhost:5198/demo/ --runs 3 --dry-run    # tries the script only: no window, numbers are worthless
```

For each address it makes 15 first visits (a new browser with an empty profile each time) and 15 repeat visits (that
browser closed and opened again with the same profile), and prints the middle and the slowest value, in milliseconds
from the start of the page load, next to the limits:

| | First picture | Map can be moved |
|---|---|---|
| First visit | 500 | 1000 |
| Repeat visit | 150 | 500 |

The limits are for the middle value. Any single run over 3000 fails the batch; its network log and a screenshot are
saved, and the slow step is named.

- **First picture:** the first frame the browser showed with a picture in it: the opening picture, or the live map.
- **Map can be moved:** short drags are tried one after another from the start; this is the press of the first one that
  moved the map. A moved map is seen in the web address (`#zoom/lat/lon`), so a page that does not write its view
  there gives "not seen".
- **Steps:** page answered (first byte of the page), code started (`jsBootMs`), map file header read
  (`pmtilesHeaderMs`), first map piece in (`firstTileMs`), first map drawing (`firstRenderMs`). On a repeat visit
  the map pieces are kept in the browser, so header and piece show "not seen".
- It stops if Chrome draws in software (SwiftShader), and it does not measure while a film is rendering on the
  computer (Blender, ffmpeg and the like, or a busy graphics card): a batch with a render in it is thrown away.
- Raw runs go to `data/load-check/` (not in git). `--summary docs/load-check-baseline.md` writes the table to a file;
  `--runs 5` changes the number of visits. Exit code 0 is pass, 1 fail, 2 not measured, 3 stopped.

The arithmetic is in `scripts/load-check-math.mjs`, tested by `tests/unit/load-check.test.js`.

## Your own layers (stage 5 of the US map)

Two ways in, by size.

**Small files, under about 20 MB: drop them on the map.** A shapefile (the `.zip`, or its `.shp`, `.dbf` and `.prj`
picked together) or a GeoJSON file. The browser reads it where it is; nothing is uploaded. A shapefile in a State
Plane or UTM projection is moved to the right place from its `.prj` file. With no `.prj` file and coordinates that are
not longitude and latitude, the map asks which projection it is in (every State Plane zone and UTM zone is listed).

```js
import { mountImport, mountLayerPanel, readLayerFiles, importedLayer, addDataLayer } from '@aitt/map';
const box = document.createElement('div');
mountImport(map, box);                         // the "Add a layer" button, and drag and drop onto the map
mountLayerPanel(map, panel, { footer: box });  // each imported layer gets a switch, an opacity slider and a remove button
// or without the button:
const [layer] = await readLayerFiles(fileInput.files);
addDataLayer(map, importedLayer({ id: 'parcels', name: layer.name, data: layer.data, kind: layer.kind, label: 'APN' }));
```

**Big files: convert them once on the workstation.** Any format GDAL reads (shapefile, GeoPackage, file geodatabase,
GeoJSON, KML...). GDAL moves it to longitude/latitude and Planetiler cuts it into vector tiles, zoom 0 to 14.

```sh
npm run layer -- parcels.shp --name="Parcels" --label=APN   # → data/layers/parcels.pmtiles and parcels.json
npm run layer -- survey.shp --projection=EPSG:2227          # a file with no .prj file: say which projection
```

```js
import { convertedLayer, addDataLayer } from '@aitt/map';
addDataLayer(map, (await convertedLayer('/data/layers/parcels.json')).spec);
```

In the demo: `?layer=/data/layers/parcels.json`. Needs GDAL (set `GDAL_HOME`, or have `ogr2ogr` on PATH) and Java 21
(`JAVA`). An 822 MB shapefile takes about two and a half minutes. A result over 500 MB must be cut into pieces before
it goes online (Cloudflare's cache limit), like the basemap.

Imported layers are drawn under the map's own names, so place and street names stay readable; an imported label only
shows where it covers none of them. Line widths are fixed in screen pixels.

Tests: `npx vitest run tests/unit/import.test.js` and `npx playwright test tests/e2e/import.spec.js`. The second needs
the test layers: Census TIGER 2024 roads of Alameda County, US counties and ZIP code areas in `data/layers/`.

## Look

Night is the main style, accepted by the owner on 2026-11-15 after polish (freeway glow, height-shaded 3D buildings,
sky and haze; bigger, brighter street names). Then a sharpness pass the owner asked for, aiming at Google-like
clarity: roads 1.45x wider, Night contrast raised, building outlines, clearer Day water and parks. Day and Plan exist.

## Use it in a tool

One line in the app's package.json (the address of the version; today a local file made by `npm run pack:local`):

```json
"@aitt/map": "file:C:/Users/aksha/Workspace/data/aitt-map/pkg/aitt-map-1.0.0.tgz"
```

```js
import '@aitt/map/style.css';
import { createMap, skinStyle, addDataLayer, maplibregl, ATTRIBUTION } from '@aitt/map';

const basemapUrl = import.meta.env.VITE_MAP_BASEMAP_URL; // the US pieces list, e.g. http://localhost:5199/data/us/pieces.json
const glyphs = import.meta.env.VITE_MAP_FONTS_URL;       // .../fonts/{fontstack}/{range}.pbf
const map = await createMap({ container, basemapUrl, style: () => skinStyle('day', { basemapUrl: 'pmtiles://' + basemapUrl, glyphs, attribution: ATTRIBUTION }) });
addDataLayer(map, { id: 'crashes', name: 'Crashes', group: 'data', source: {...}, layers: [...] });
new maplibregl.Marker().setLngLat([-122.02, 37.59]).addTo(map);
```

An app built with Vite needs one more line in its vite.config.js, or its dev server stops on the map's worker file:
`optimizeDeps: { exclude: ['@aitt/map'] }`.

`demo/main.js` is the full example (layer panel, measure bar, search, your own layers).

## Online

How it's hosted for $0 (Cloudflare R2 for the map files, Pages for the demo), with the owner's click-through
steps: [docs/HOSTING.md](docs/HOSTING.md). `npm run upload` sends the files, `npm run deploy` publishes the demo.

## One package for every app (stage 6 of the US map)

Version 1.1.0 (1.0.0 plus themes; the apps still use the 1.0.0 file). An app has one line for the map in its package.json: `"@aitt/map": "<address of the version>"`.
Changing that line is all it takes to move to a new map version.

- `import '@aitt/map/style.css'` brings every style the map needs, MapLibre's included.
- `import { createMap, skinStyle, addDataLayer, maplibregl } from '@aitt/map'`. The package hands out its own MapLibre
  (for a Marker or a Popup), so an app installs no map engine of its own.
- `npm run pack:local` writes the package file to data/pkg/. Nothing is published.
- `npm run app:check -- <app folder>` proves an app uses only the public functions: no reaching inside the package,
  no second map engine.

## Your own skins (stage 7 of the US map)

A skin is one JSON file: every colour of the map and a few effects. Three ways to make one, one check for all three.

- **Skin editor**: `npm run dev`, then open /demo/editor.html. Colour pickers, two sliders for the whole map, and
  "Save skin file". The checks run on every change; a skin that fails cannot be saved.
- **Describe it**: in Claude Code, in this repo, ask for a skin in words ("warm paper, brown ink"). The make-skin skill
  (.claude/skills/make-skin) writes the file and runs the check. It runs on your Claude plan; no API key, nothing paid.
- **By hand**: copy src/skins/day.json and change the colours.
- `npm run skin:check -- my-skin.json` is the check: every colour present, names readable against their halo
  (4.5 to 1), a valid style, no overlapping label layers, at most three font families.
- `npm run keys:check -- <folder> ...` looks for paid API keys in the map and the apps.
- See a skin on the map: /demo/?skin=/path/to/skin.json

## Themes

Five base maps on the same tiles: **Day** (the default, unchanged), **Grayscale**, **Planning**, **Newspaper** and **Topo**.
The base stays quiet under data: no saturated hues in any base map but Day's.
Each is one file in `src/themes/` (Day is `src/skins/day.json`). A theme holds every colour, its label fonts, its own data
colours (`measure` is the accent for dots and lines, `ramp-1` to `ramp-6` the six steps), a "best for" tag, and a small
`look` block for road edges and widths, patterns, capitals and contour lines. The why and the rules: `docs/themes-prd.md`.

```js
import { THEMES, themeStyle, themeTokens, contourTiles, setBasemapStyle, mountThemePicker, maplibregl } from '@aitt/map';
const style = themeStyle('grayscale', { basemapUrl: 'pmtiles://' + basemapUrl, glyphs, sprite, attribution });
// Topo: contour lines and hill shading from the terrain files
const contours = await contourTiles(maplibregl, terrainListUrl);
themeStyle('topo', { basemapUrl, glyphs, sprite, terrain: { url: 'pmtiles://' + terrainListUrl }, contours });
setBasemapStyle(map, style, 'grayscale');   // swap on a live map; data layers stay
```

Try them: `http://localhost:5199/demo/?basemap=/data/us/pieces.json`, the **Theme** button at the bottom right
(`&theme=topo` opens one directly, `&sample=1` adds made-up crash dots). Newspaper's label font is Newsreader, open-licence (OFL);
Grayscale and Topo use Overpass. Contours are cut in the
browser by maplibre-contour (BSD-3-Clause). The apps stay on Day and on package 1.0.0; themes are package 1.1.0.

### Route shields

Route numbers sit on real shield shapes, the same set on every theme and skin: Interstate (MUTCD M1-1), Business
Interstate (M1-2), US route (M1-4), state route (M1-5 circle, California's green spade, a rectangle for the states that
use one), county route (M1-6) and a plain sign for the rest. They are our own SVG paths (`src/style/shields.js`), drawn
in the browser at four times screen size; no sprite files. `shieldSvg(kind, size)` gives one as an SVG for a legend or a
report, and `shieldKind(network)` says which kind a route is. Pass `stateShields: false` to the style builder to use
the generic state circle everywhere.

**Shields keep clear of data.** A shield is never drawn on top of a point of a data layer marked `shieldsAvoid`:

```js
addDataLayer(map, { id: 'crashes', name: 'Crashes', group: 'data', source, layers, shieldsAvoid: true });
```

`pointsLayer()` sets it for you (`shieldsAvoid: false` turns it off). For icons, give the clear area in pixels:
`shieldsAvoid: { size: 24 }`. How it works: the map adds one invisible, always-placed marker under each point, just
above the shield layer, so MapLibre's label collision keeps shields off it; and while such a layer is showing, the
shields get spare spots along each road, so a blocked shield reappears at the nearest clear spot. A map with no marked
layer is not changed at all. Lake, sea and river names, one-way arrows and house numbers also keep clear of marked
points; street and place names do not. Where points cover every spot of a road on screen, that road shows no shield.
