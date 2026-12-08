# Map themes: short PRD

Date: 6 December 2026. Revised 7 December 2026 after the owner's review (see "Revision 1" to "Revision 3"). Branch: `themes` (local only).

## Why

Day is a good everyday map. Some jobs need a different base map: a grey one so crash dots stand out, a
quiet one for report figures, an ink one for print, an earth-toned one for terrain. Today the package has one look (Day) and "skins" that only swap colours.

## What we are building

Four new base-map **themes**, next to Day, all drawn from the same map tiles. A theme picker on the demo
page (`localhost:5199/demo`). Day stays exactly as it is and stays the default.

| # | Theme | Best for | The look |
|---|---|---|---|
| 0 | Day | Everyday professional work | Unchanged |
| 1 | Grayscale (soft relief gray) | Crash and data analysis | Soft greys. White roads; only arterials and freeways get a grey edge. Built-up tint from zoom 8, gone by 14. Data colour is the only colour. |
| 2 | Planning | Plans, reports, presentations | Unchanged in revision 1. White land, warm built areas `#f4f2ed`, pale water `#d6e7ef`, parks `#dcebd2`. Roads all white, ranked by width. |
| 3 | Newspaper (ruled lines) | Print, posters, storytelling | One ink on newsprint `#f4efe3`. Built-up areas in 45-degree ruled lines, pale level water hatching with two waterlines along the coast, dotted parks, thin double-line roads. Newsreader labels, place names in capitals. |
| 4 | Topo (earth relief) | Terrain, trails, the outdoors | Earth tones, no red or pink. Tan contour lines and light hill shading from our own terrain. Soft green woods, grey-blue water, sand freeways with brown edges. |

Visual reference: the owner's sketch "Six map themes, one city", and the revision notes below.

## Revision 1 (7 December 2026, approved by the owner)

Day and Planning do not change. **Pop is removed.** New rule 10: the base stays quiet under data, with no saturated hues.

**Grayscale (soft relief gray).** Ground `#f2f2f1`. Built-up `#e9e9e8` from zoom 8 to 13, gone by 14. Water `#d6dfe5`,
water names `#667985` italic. Parks `#e1e8df`. Buildings `#e3e3e1` with a 0.5 px edge `#d6d6d3`, from zoom 15.
Roads white: local streets have no edge, arterial edge `#c9c9c6`, freeway edge `#a9a9a5`, widths as Day.
Labels Overpass 600 `#5a5b59`, white halo 1.5 px. No Esri files, fonts or values.

**Topo (earth relief).** No red, no pink. Ground `#f4f1e8`, built-up `#ebe6da`, woods `#dfe7d2`. Water `#c9dbe3`,
shore `#7f9fb0` 0.7 px, rivers `#9dbccb`, water names `#4f7a90` italic. Contours `#c4a888` 0.5 px from zoom 11;
every fifth `#b08f6c` 1 px, labelled from zoom 12. Light hill shading (about 15%, shadow `#6b5b4a`, white highlight,
light from the north-west) from the Mapterhorn terrain; skipped, and said so, when no terrain files are local.
Local streets white with edge `#d8cfbf` from zoom 13. Arterial fill `#fbf8f1`, edge `#a89a85`. Freeway fill `#ecdcbc`,
edge `#7d6b55`. Labels Overpass 600 `#4a3f35`, halo `#f4f1e8`.

**Newspaper (ruled lines).** Same look and the same `#f4efe3` paper. Changes only: the built-up fill is 45-degree ruled
lines `#bdb5a6`, 0.45 px, 6 px apart (it replaces the dot screen); road edges about half as thick (arterial about
0.4 px a side, freeway about 0.55 px); coastline 1 px; water is pale level hatching `#b9b09e`, 0.4 px every 6 px, plus
two waterlines `#5f584d` 0.55 px, 4 px and 8 px off the coast; labels in Newsreader (OFL).

**Water names** in Grayscale and Topo are quiet on purpose: they need contrast 3 or better against the water
(the figure for large text), not 4.5. All other labels keep 4.5.

## Revision 2 (7 December 2026, asked for by the owner): real route shields

Route numbers sit on real shield shapes, not grey boxes, and not removed. A reader should tell an Interstate from a
US route from a state route at a glance, on screen and on paper.

- **Shapes and colours follow the MUTCD** (the federal sign manual):
  Interstate M1-1 (red band over blue, white number); US route M1-4 (black number on a white shield);
  state route M1-5 (black number on a white circle, an oval for three digits or more), or the state's own shield
  where the map data names the state; county route M1-6 (yellow number on a blue pentagon).
  Business Interstates use the green M1-2 form.
- **Our own drawings.** Each shield is an SVG we drew from the MUTCD description. No third-party shield sprites.
- **One shared set** in Day, Grayscale, Topo and Newspaper, so all themes match. Signs keep their real colours on
  every theme: they are the one exception to rule 10.
- **Crisp at print size.** The shapes are vector paths. On the map they are drawn at 4 times screen size.
  `shieldSvg()` gives the same shape as an SVG for legends and reports.
- **State shields in this build:** California's green spade; a white rectangle for the states whose own marker is
  a plain rectangle (Texas, Illinois, Indiana, Massachusetts, Maine, Connecticut). Every other state gets the generic
  M1-5 circle. More states can be added one drawing at a time. State names are left off: they cannot be read at map size.
- **Routes the data does not classify** (parkways, turnpikes, anything outside the US) get a plain white rounded sign.
- **Speed.** Shields are drawn in the browser the first time a map needs one; nothing is downloaded. If per-state
  shields slow the first view noticeably, fall back to the generic M1-5 shield (`stateShields: false`). The report
  gives the timing with and without.
- **Day changes in this one way.** Rule 1 now reads: Day is unchanged except for the shared route shields.
  The four apps stay on package 1.0.0 and do not change.

## Revision 3 (7 December 2026, asked for by the owner): shields keep clear of data

**Newspaper keeps its full-colour shields.** It is not switched to a black-line version.

**The rule.** A route shield must not sit on top of a data point from an app, such as a red crash dot.
Shields are placed where no data object sits. Rule 11 below.

**How it works.**

- MapLibre only keeps *labels* (symbol layers) apart from each other. A layer of plain dots (a circle layer) is
  invisible to that check, so a shield can land on a dot.
- **Keep-clear markers.** For every data layer an app marks, the map adds a hidden twin: one invisible marker
  under each point, the size of the dot. The marker is a label as far as MapLibre is concerned, is always placed,
  and is placed just before the shields. A shield that would touch one is not drawn there.
- **Spare spots.** A blocked shield cannot literally slide: MapLibre fixes the possible shield spots along a road
  in advance. So while a marked layer is on the map, the shields get a second set of spots, about every 60 px
  along each road. A spare spot is used only when it is 10 px clear of dots, of other shields and of names. The
  effect is the one asked for: the shield moves along the road to the nearest clear spot.
- **Why this way.** The other option was to draw every app's points as label layers. That would force each app to
  redraw its data our way (dots, clusters, heat maps are all drawn differently). The hidden twin works the same for
  every app, whatever the app draws, and the app's own layer is not touched.
- **One switch for the apps.** `addDataLayer(map, { ..., shieldsAvoid: true })`. `pointsLayer()` (the ready-made
  dots the apps use) sets it by default; `shieldsAvoid: false` turns it off. `shieldsAvoid: { size: 24 }` gives the
  clear area in pixels for points that are not plain dots (icons).
- **Points only.** Lines and areas are not marked: a corridor line drawn along a freeway would remove every shield
  on that freeway.
- **All five themes** share it: it lives in the shared layer code, not in a theme file.
- **Speed.** Nothing is added to a map with no marked data layer: the base style is the same, byte for byte, so the
  first view does not change. The markers and the spare spots are added only when a marked layer is switched on.
- **Side effect, accepted.** MapLibre has one shared collision check, so the few label kinds placed after the shields
  also keep clear of marked points: lake and sea names, river names, one-way arrows and house numbers.
  Street names and place names are placed before the shields and are not affected.
- **What it cannot do.** Where dots are packed so densely that a road has no clear spot on screen, that road shows
  no shield there. The dot wins; the shield comes back when the reader zooms in or the layer is switched off.
  The report says where this happens.

## Rules

1. **Day does not change**, except for the shared route shields (revision 2). The Day style a theme build produces must be identical to the Day skin's style. A test proves it.
2. **One file per theme.** `src/themes/<id>.json`. It holds every colour, the fonts, and a small `look` block
   for what colours alone cannot do (road edges and widths, patterns, capitals, contours). A new theme is a new file, not new code.
3. **Same tiles.** No new map data. Topo reads the terrain we already have.
4. **Each theme sets its own data colours.** The accent colour (crash dots, lines) and the six-step ramp
   (best to worst) are part of the theme file. They must stand out from that theme's land, roads and water.
5. **Each theme has a "best for" tag**, shown in the picker.
6. **Labels stay readable.** Every theme passes the checks Day passes: label against halo contrast 4.5 or better,
   no overlapping labels, at most 3 font families.
7. **Planning follows classic cartography rules:** a quiet base, roads ranked by width and not by colour, few colours,
   detail only at the zooms that need it (no shop icons; small streets and buildings only when zoomed in).
8. **Newspaper is our own design.** No Esri style files, fonts, icons or name. It shows the shared colour shields (revision 2). Fonts are open-licence (OFL).
9. **The four apps do not change.** They stay on Day and on package 1.0.0.
10. **The base stays quiet under data.** No saturated hues in any base map but Day's. A test measures it. Route shields are the exception: signs keep their real colours.

11. **Shields keep clear of data.** No route shield is drawn on top of a point of a data layer marked `shieldsAvoid`. The app's dot always wins the spot.

## Out of scope

- Changing Day, or any app.
- Dark themes.
- New map data, new icons.
- Push, upload, deploy, anything paid.

## How it works (short)

- `themeStyle(id, opts)` builds a MapLibre style for a theme. It reuses the Day builder, then applies the theme's `look`.
- Patterns (level hatch, 45-degree ruled lines, dots) are small images drawn in the browser from the theme's own two colours. No image files.
- Contours are cut in the browser from our terrain tiles (open-source code). No contour files to build or host.
- The serif label font (Newsreader) is an open-licence font, converted to map glyph files and kept in `public/fonts`.
- The demo picker lists the five themes with their "best for" tags and switches without reloading. `?theme=<id>` opens one directly.
- The demo can show sample crash dots, so data can be judged on each theme.

## Tests (done means all pass)

1. Day from the theme builder equals today's Day style, exactly.
2. Every theme file passes the skin checks and the label rules.
3. Every theme has a name, a "best for" tag, an accent colour and a six-step ramp.
4. Each theme's accent colour has contrast 3 or better against that theme's land, water and main road colours.
5. Newspaper uses no colour but its ink and paper greys for the base map (data colours excepted).
6. Hatching and dots appear only from close zoom.
7. In a browser: the picker shows five themes with tags (no Pop); picking each one draws it with no errors; Day's saved pictures still match.
8. The existing unit tests and the Day browser tests still pass.
10. Shields: each kind of route gets its own shape; the shapes are our own SVGs; all four themes use the same set; state shields can be switched off.
11. Shields and data: with sample crash dots on, no shield overlaps a dot at city, corridor and street zoom, in every theme; with the layer off or unmarked the base style is unchanged; a dense cluster removes shields rather than covering dots.
9. No base-map colour of Grayscale, Planning, Newspaper or Topo is a saturated hue; Topo has no red or pink.

## Deliverables

- This PRD.
- Four theme files, the theme builder, the picker, the demo wiring, tests.
- `data\aitt-map\report-themes.md` with a screenshot of each theme.
