# 3D theme: short PRD

Date: 7 December 2026. Branch: `themes` (local only). Source: the Claude Doc "3D theme PRD: Day with raised buildings",
plus the owner's decisions of 7 December (voice message).

The 3D theme is the Day map with every building raised from its own footprint, on real ground. Heights come only
from data. It loads only when someone picks it. Day and the other themes stay exactly as they are and open exactly as fast.

**Status.** Built locally on 7 December 2026 with the look the owner picked, "Soft massing". Results: `dataitt-map
eport-3d.md`.

**Change, 7 December 2026 (owner).** 3D is not a separate theme and is not in the theme picker. It is a **3D button on the map**: press it and the current map tilts, buildings rise (Soft massing, Overture heights), terrain turns on; press again for flat. For now the button is on Day only; themes without 3D do not show it (others later, Newspaper likely last). Where this PRD says "3D theme" or "picking 3D", read "the 3D button". The speed rule is unchanged: nothing 3D loads until the button is pressed.

## Purpose

- A tilted, realistic city view for site context and presentations.
- The base stays quiet: data layers (crashes, counts, corridors) always draw on top and are never hidden by buildings.
- Free stack only: MapLibre GL JS, our own tiles, Mapterhorn terrain. No MapTiler, no paid tiles.
- No height is invented by hand or by AI. A building's height comes from a data source or from the one stated default.

## Decisions (owner, 7 December 2026)

| # | Question | Decision |
|---|---|---|
| 1 | Where heights come from | **Overture buildings, from the start.** Our own 3D buildings file, built from the free Overture release. The heights already in our basemap tiles (OpenStreetMap, about 1 US building in 10) are not used for 3D. |
| 2 | A building with no height and no floor count | **6 m** (a two-storey house). One default for every building. |
| 3 | Terrain | **On in version 1.** Mapterhorn ground heights, only in the 3D theme. |
| 4 | The look | **Soft massing.** See "The look". |

Options that were weighed and not chosen stay in the Claude Doc as the record: heights from the tiles we already
have (too few), heights measured from USGS lidar (days of computing), a default by building type, terrain off in version 1.

## Height rules

For each building, in this order:

1. Overture `height`, in metres.
2. If missing: Overture `num_floors` x 3 + 2 m (the same rule our basemap tiles use).
3. If both are missing: 6 m.

Where a building starts:

4. A building part starts at `min_height`. If that is missing, at `min_floor` x 3 m. If both are missing, at the ground.
   This is what makes a tower sit on its podium.
5. A building marked `has_parts` is drawn as its parts only, never as its outline as well. Two shapes in the same
   place flicker.
6. Underground buildings (`is_underground`) are not raised.
7. Roofs are flat. MapLibre's style spec lists roof shapes, but MapLibre GL JS does not draw them yet.

The rules are written once, in the build of the buildings file, so the map style reads two ready numbers per shape:
top and bottom. The file also keeps which of rules 1 to 3 gave the height, so a default can be styled differently
if the look calls for it.

## Speed rules (hard requirement)

The owner's rule: having this theme must not slow anything down. "It should be like lightning."

- **Day and every other theme: no extra bytes, no extra requests and no extra code run at start.**
- The 3D theme's code, the buildings file and the terrain load **only when someone picks 3D**.
  The 3D code is a separate chunk of the package, fetched on the pick.
- The buildings file is cut into pieces under 512 MB each, like the basemap, so Cloudflare can cache them.
  The map fetches only the tiles on screen, never a whole file.
- Each zoom-15 buildings tile stays under 500 KB, so a downtown view fills in fast.
- Budgets on the owner's desktop:
  - Day opens in the same time as today (within 5%, and the same network requests).
  - Switching to 3D: under 1 s with tiles already loaded, under 2 s from cold.
  - Dragging stays at 50 frames a second or more at zoom 16, 60 degrees tilt, downtown San Francisco.

## The buildings file

- **Source.** Overture Maps buildings theme, release 2026-11-18.0: `building` and `building_part`. Free public
  download, no account. Licence ODbL (with CDLA Permissive 2.0 parts); credit "Overture Maps Foundation" and
  OpenStreetMap on the map when the theme is on.
- **Area.** The same outline as the US basemap (`scripts/us-outline.geojson`): 50 states, DC, Puerto Rico, US Virgin Islands.
- **Download.** `scripts/3d/get-overture-buildings.py` writes GeoParquet files to `data\aitt-map\3d\overture`.
- **Tiles (later step).** Zoom 13 to 15, stretched beyond 15. Each shape carries: top, bottom, which rule gave the
  height, and the building type where Overture gives one. Cut into cacheable pieces.
- **Nothing is uploaded** until the owner has seen the size and the monthly R2 cost.

## Terrain

- Mapterhorn ground heights (the files we already have for Topo's hill shading), at true height, no exaggeration.
- Switched on with the theme and off when leaving it. No other theme gets 3D ground.
- To check before it ships: that MapLibre seats raised buildings correctly on sloping ground (San Francisco hills).
  If it does not, version 1 ships with flat ground and says so.

## Camera and layers (not part of the look)

- Picking the theme tilts the map. Maximum tilt 60 degrees.
- Labels stay on top. Data layers are drawn above the buildings, so a crash dot is never hidden behind a tower.
- Route shields keep clear of data points, as on every theme.
- Leaving the theme returns to the flat map: tilt 0, no sky, no terrain, no buildings left behind.

## The look: Soft massing (picked by the owner, 7 December 2026)

- Walls `#D7DBE0`, roofs `#E9ECEF`, east (shaded) face `#C3C9D0`. Opacity 0.92. Vertical gradient. No height tint. Flat roofs.
- White light from the north-west. The owner gave intensity 0.4; MapLibre's 0.4 makes shaded walls about `#81848A`,
  so the build uses 0.1, which gives the shaded colour that was asked for. To be confirmed by the owner.
- Buildings fade in from zoom 14.5 to 15.5. Picking 3D tilts to 55 degrees; the most is 60.
- Ground: Mapterhorn, no exaggeration, very light hill shading (shadow `#AEB6BF`). Buildings sit on slopes.
- **See-through buildings (owner's decision, 8 December 2026; replaces the raised lines tried earlier that day).**
  Nothing is lifted. Route lines, crash dots, road names and route shields stay on the ground, at road level, as on
  the flat map. A building that stands between the camera and one of them is drawn see-through (22% strength); every
  other building stays solid. The rule is worked out again as the map moves (at most 8 times a second) and when data
  or labels change (`src/three-d/see-through.js`, loaded with the 3D code).
  - What counts as data: every GeoJSON line and circle layer that is switched on, the basemap's road names and route
    shields, and any label layer an app adds. Place names and shop names do not make a building see-through.
  - How: each building in the tile file carries a number (its tile feature id, from the Overture id; the parts of one
    building share it). The 3D code works out on screen which buildings cover data and marks them; the style draws a
    marked building in a faint layer and leaves it out of the solid ones.
  - Limits: a hill between the camera and the data still hides it (the ground cannot be see-through). A dot or name
    that shows in front of a see-through building is drawn under the same faint wash. Where streets are full of names
    and dots, many buildings turn see-through. Filled areas (polygons) do not count as data yet. Road-name positions
    are read from MapLibre's placement record, which has no public call; if a later MapLibre moves it, names stop
    counting and lines and dots still work.
- On every theme: Ctrl-drag or right-drag rotates and tilts, two fingers on touch, the compass resets north-up and flat.
- The tile file holds zoom 14 and 15 only (not 13): buildings do not show before zoom 14.5.

## Tests (done means all pass)

1. Day's style is identical to today's, line for line.
2. Day opens with the same network requests as today, and load time within 5%.
3. 3D code, buildings and terrain are fetched only after picking 3D.
4. The height rules: unit tests for each rule, in order, on made-up buildings (height, floors only, neither,
   part with `min_height`, part with `min_floor`, `has_parts`, underground).
5. Only the 3D style has a raised-buildings layer. No other theme has one.
6. A building with parts shows only its parts, with no flicker.
7. No zoom-15 buildings tile is over 500 KB. No piece is over 512 MB.
8. Frame rate at least 50 a second at zoom 16, 60 degrees tilt, downtown San Francisco.
9. Crash dots and route lines draw in front of buildings at 60 degrees tilt. Labels are readable.
10. Switching 3D back to Day leaves no tilt, sky, terrain or buildings behind.
11. Buildings sit on the ground on a hill, with terrain on.
12. Screenshots: downtown San Francisco (tall, well mapped), Union City (suburb, mostly default), a hill area.

## Build plan

1. **Done:** download the US Overture buildings; report the share with a height or floor count by metro area,
   the file size and the monthly R2 cost. Nothing uploaded.
2. Build the 3D buildings tile file with the height rules applied (does not depend on the look; starts on the owner's go-ahead).
3. **Waits for the look:** the 3D style and its place in the theme picker, loaded only when picked.
4. Terrain in the 3D theme, with the hill check.
5. Run every test. Report to `data\aitt-map\report-3d.md`. Local only: nothing pushed, uploaded or deployed.

## Out of scope

- Pitched roofs, textures, trees, bridges in 3D.
- Buildings outside the US outline.
- Changing Day, any other theme, or any app.
- Push, upload, deploy, anything paid.
