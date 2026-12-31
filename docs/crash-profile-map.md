# The map behind the CrashIQ crash profile page

Written 2026-12-30. Branch `feat/crash-profile-map` in aitt-map, on this PC only: not pushed, not merged, not
released, nothing uploaded, the live map site untouched. Package version on the branch: 1.2.0. The code is commit
`61c8c44` (`61c8c4430afceb71bdb153b92e442ff3bb42f4b2`); the commit after it only adds this line.

The CrashIQ page is on `feat/profile-options` in redhawkliger/crashiq (read at commit `bf7b7b9`). Nothing in CrashIQ
was changed; this file says what that page has to set or call.

## 1. What the package already gave (1.1.0), checked

| | What 1.1.0 did | Good enough? |
| --- | --- | --- |
| Smoothing (antialiasing) | Off, and `createMap` had no way to turn it on. MapLibre smooths lines, dots and names itself, in every map. It does not smooth the edges of solid 3D shapes; only the browser's own smoothing does that, and it must be asked for when the map is made. | Flat map: yes. Columns: no. |
| Screen pixel ratio | Not set, so MapLibre uses the screen's own. A sharp screen (2x, 3x) gets a map drawn at that many pixels. The base map is vector tiles to zoom 15 and is redrawn at every zoom, so it never turns into blocks. Route shields are drawn at 4x. | Yes |
| Street names | Our own Overpass glyphs (`public/fonts`), stored as shapes, not pictures: sharp at any size, ratio or tilt. Sizes grow with zoom (13 to 19.5 px for side streets, 12 to 21 px for main roads), semibold, 2 px halo. In a tilted view a street name lies along its road. | Yes |
| Tilt | Allowed up to 60 degrees. No camera help: the app worked out its own framing. | Worked, with extra code in the app |

So the trace was right: **the jagged edges came from smoothing being off**. The page calls
`createMap({ container, basemapUrl, style, center, zoom, controls: false, onStyle })` (`frontend/src/lib/map.js`), and
with 1.1.0 it could not have asked for smoothing through the package. Three more things made the columns look rough,
all in the page's own drawing (`ProfileMap.jsx`, `lib/mapcats.js`):

- a column had 20 sides, so its outline was a visible polygon;
- columns were 8% see-through (`fill-extrusion-opacity: 0.92`), so the far side and the slab below showed through;
- the Day base under them is busy for this job: blue water, yellow freeways, thousands of building outlines and
  side-street outlines that shimmer when tilted.

## 2. What changed in the package (1.2.0)

Nothing changes for an app that does not ask: Day without `quiet` is the same style as before, and `smooth` is off
unless set.

| New | What it does |
| --- | --- |
| `createMap({ smooth: true })` | 4x smoothing of solid shapes. Only settable when the map is made. |
| `createMap({ pixelRatio, pitch, bearing, maxPitch })` | Passed to MapLibre. Leave `pixelRatio` out to follow the screen. |
| `skinStyle('day', { quiet: true })` (also `buildStyle`, `themeStyle`) | The base steps back: land a shade darker so white roads need no outline, water, parks and freeways paler, buildings faint and only from zoom 15.5, alleys and parking aisles only from 16.5, no shop icons or one-way arrows, and a tilted view fades toward its far edge. Names keep their colours and sizes. |
| `columnsLayer`, `columnsData`, `columnTops`, `columnRing` | Round (64 sides), solid columns of stacked slabs, each on a soft shadow. Slab colours are drawn as given, top to bottom, so they match a legend. |
| `dataView(map)` | The camera. `flat(points)`: straight down, north up, pan and zoom, no turning or tilting. `tilted(points)`: 55 degrees, locked; only zoom, about the middle of the view, from 1.25 levels out to 3 levels in. Call either again with other points and the view moves to them. It frames again by itself when the map's box changes size (a tab that was hidden). |
| `fitView(points, box)` | The sum behind `dataView`: the centre and zoom that put every point, and the top of every column, inside the padding at a given tilt and direction. |

Pictures, 1280 x 800 at one picture pixel per screen pixel (the hardest case), made-up crashes on Crenshaw Blvd,
Hawthorne, 33.8946 to 33.9135, -118.32655. In `docs/screens/profile/`:

| | Before (1.1.0, the page's own recipe) | After |
| --- | --- | --- |
| Flat, whole road | `before-flat.png` | `after-flat.png` (`after-flat-day.png`: same, without `quiet`) |
| Tilted, whole road | `before-tilt.png` | `after-tilt.png` |
| Tilted, Rosecrans Ave picked | `before-tilt-rosecrans.png` | `after-tilt-rosecrans.png` |
| Flat, Rosecrans Ave picked | | `after-flat-rosecrans.png` |

Each has a `-close.png`: the middle of the picture at three times its size, where the stepped column edges of
"before" and the smooth ones of "after" can be seen. Take them again with the dev server running:
`node scripts/profile-shots.mjs http://localhost:5199`.

Compared with Apple Maps and Google Maps from knowledge of how they look, not side by side on screen, and nothing of
theirs is used: the tiles are ours (OpenStreetMap through Protomaps), the font is Overpass, the shields are our own
drawings. What is now alike: white roads on quiet land with no outlines at city zoom, pale water and parks, faint
buildings only when close, smooth 3D edges, haze in the distance. Where they are still ahead: names in a tilted view
(theirs stand upright and thin out with distance; ours lie on the road), 3D buildings (a later step), and lane-level
road detail when very close.

## 3. What the CrashIQ page has to set or call

**a. The package.** One line in `frontend/package.json`. While the branch is only on this PC, make the file and point
at it:

```sh
npm run pack:local        # in aitt-map, on this branch → C:/Users/aksha/Workspace/data/aitt-map/pkg/aitt-map-1.2.0.tgz
```
```json
"@aitt/map": "file:C:/Users/aksha/Workspace/data/aitt-map/pkg/aitt-map-1.2.0.tgz"
```

Once the owner pushes and tags it, that line becomes the tag's address, as it is today for v1.1.0.

**b. `frontend/src/lib/map.js`: a smooth map on a quiet base.**

```js
export const dayStyle = (url) => skinStyle('day', { basemapUrl: `pmtiles://${url}`, glyphs: FONTS_URL, sprite: SPRITE_URL,
  attribution: ATTRIBUTION, quiet: true })
// in openMap:
createMap({ container: el, basemapUrl: BASEMAP_URL, style: dayStyle, center, zoom, controls: false, smooth: true, onStyle: got })
```

`quiet` is for the profile page. If `CorridorMap` should keep the full Day map, give `openMap` a switch for it.

**c. `frontend/src/components/ProfileMap.jsx`: flat first, columns tilted and locked.**

```js
import { addDataLayer, setLayerData, setLayerVisible, columnsLayer, columnsData, columnTops, dataView, maplibregl } from '@aitt/map'

// when the map is made (onStyle). Take out map.setMaxPitch(70) and map.setPitch(PITCH_3D).
addDataLayer(map, columnsLayer({ id: 'columns', name: 'Columns', columns: [], visible: false }))   // in place of the page's own 'columns' layer
viewRef.current = dataView(map, { padding: pad(60, 150, 0.1) })

// whenever the picked crashes, the "color by" choice or the view changes
const cols = /* one per location: { lon, lat, radius, slabs: [{ height, color, cat, count }], location, total } */
setLayerData(map, 'columns', columnsData(cols))
setLayerVisible(map, 'columns', showColumns)
const dots = shown.map((c) => [c.lon, c.lat])
if (showColumns) viewRef.current.tilted([...columnTops(cols), ...dots], { bearing: align, padding })
else viewRef.current.flat(dots, { padding })
```

- `showColumns` is true only where the severity columns are shown. `useState(true)` for `is3d` becomes flat first.
- `lib/mapcats.js` `columns()` keeps its counting and its fatal-and-serious floor. It returns one object per location
  with `slabs` (height in metres, colour, and whatever the hover needs) instead of ready polygons; `ring()` goes.
  Hover and click still use the map layer id `columns`; the page's own properties come back on the feature.
- `fit()`, `frameRef`, `FIT_3D_BACKOFF`, the `owed` and `ResizeObserver` code and both `cameraForBounds` calls go:
  `dataView` does the framing, the hidden-tab case and the resize. The "Fit" button calls `viewRef.current.refit()`.
- The rotate-left, rotate-right and compass buttons go, or show only in the flat view: the tilted view cannot turn.
  `bearing: align` still lays the road diagonally so columns do not hide each other.
- `padding` takes the same `{ top, right, bottom, left }` that `pad()` returns.
- On unmount: `viewRef.current.release()` before the map is removed (or just remove the map).

**d. Tests and the preview stand-ins.** `ProfileMap.test.jsx`, `CorridorMap.test.jsx` and `lib/map.test.js` mock
`@aitt/map`; the mocks need the new names (`columnsLayer`, `columnsData`, `columnTops`, `dataView`,
`setLayerVisible`). So do `frontend/.preview-design/shim.js` and `frontend/.preview-profile/shim.js`. The tests that
expect `pitch: 55` from a `jumpTo` or `easeTo` call change to expecting `view.tilted` or `view.flat`.

**e. To know.**

- `smooth` costs graphics memory (the map is drawn at four samples a pixel), most on a phone. It is right for this
  page; it stays off for the other apps unless they ask.
- A browser may refuse smoothing (some remote desktops, old graphics drivers). The map still draws; the edges are as
  before. `map.getCanvas().getContext('webgl2').getContextAttributes().antialias` says which.
- Column colours are the page's own (its severity ramp, checked by CrashIQ on its dark surface). Against the quiet
  land colour (#ECEEF1) their contrast is: fatal 3.8, property damage 4.6, possible injury 2.2, serious injury 2.2,
  minor injury 1.4 (3 is the usual least for a shape). The dots are fine: each has a dark ink outline. Columns have
  no outline, so a yellow or orange slab is told from the land by its shading and shadow, not by its colour alone.
  If that is not enough on a real screen, darken those three colours for the light map; that is CrashIQ's call.
- 3D buildings stay off: do not pass `buildings3d`.

## Checked

- `npx vitest run`: 300 tests pass (three new files: the camera sums, the columns, the quiet base).
- `tests/e2e/profile.spec.js`, 5 tests pass: smoothing is on; flat cannot be turned or tilted and pans; tilted ignores
  drags, double-clicks and arrow keys, zooms about the middle within its limits, follows a new pick, and is framed
  again after a resize.
- The older browser tests for looks, skins, overlays, feel, layers and usage: 65 pass. One did not run to the end
  because it needs the built site on port 5198, which was not started for this work.
- Not checked: a real phone, and a real graphics card (the pictures and tests use the software renderer the test
  suite uses).
