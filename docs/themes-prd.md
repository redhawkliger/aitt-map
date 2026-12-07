# Map themes: short PRD

Date: 6 December 2026. Owner review: 7 December 2026. Branch: `themes` (local only).

## Why

Day is a good everyday map. Some jobs need a different base map: a grey one so crash dots stand out, a
quiet one for report figures, an ink one for print, a survey-style one for terrain, a bright one for
younger users. Today the package has one look (Day) and "skins" that only swap colours.

## What we are building

Five new base-map **themes**, next to Day, all drawn from the same map tiles. A theme picker on the demo
page (`localhost:5199/demo`). Day stays exactly as it is and stays the default.

| # | Theme | Best for | The look |
|---|---|---|---|
| 0 | Day | Everyday professional work | Unchanged |
| 1 | Grayscale | Crash and data analysis | All greys. White roads with grey edges. Data colour is the only colour. |
| 2 | Planning | Plans, reports, presentations | White land, warm built areas `#f4f2ed`, pale water `#d6e7ef`, parks `#dcebd2`. Roads all white, ranked by width, thin warm-grey edges. Dark grey labels, white halo. |
| 3 | Newspaper | Print, posters, storytelling | One black ink on newsprint `#f4efe3`. Hatched water, dotted parks, double-line roads, halftone buildings. Serif labels, place names in capitals. Hatching only at close zoom. |
| 4 | Topo | Terrain, trails, the outdoors | Classic survey-map feel. Contour lines from our own terrain. Green woods, pink built-up areas, red main roads, blue water. |
| 5 | Pop | Younger users, fun exploring | Bright but clean. Turquoise water, candy-green parks, coral and pink roads, rounded bold labels. |

Visual reference: the owner's sketch "Six map themes, one city".

## Rules

1. **Day does not change.** The Day style a theme build produces must be identical to today's Day style. A test proves it.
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
8. **Newspaper is our own design.** No Esri style files, fonts, icons or name. Fonts are open-licence (OFL).
9. **The four apps do not change.** They stay on Day and on package 1.0.0.

## Out of scope

- Changing Day, or any app.
- Dark themes.
- New map data, new icons.
- Push, upload, deploy, anything paid.

## How it works (short)

- `themeStyle(id, opts)` builds a MapLibre style for a theme. It reuses the Day builder, then applies the theme's `look`.
- Patterns (hatch, dots, halftone) are small images drawn in the browser from the theme's own two colours. No image files.
- Contours are cut in the browser from our terrain tiles (open-source code). No contour files to build or host.
- Serif and rounded label fonts are open-licence fonts, converted to map glyph files and kept in `public/fonts`.
- The demo picker lists the six themes with their "best for" tags and switches without reloading. `?theme=<id>` opens one directly.
- The demo can show sample crash dots, so data can be judged on each theme.

## Tests (done means all pass)

1. Day from the theme builder equals today's Day style, exactly.
2. Every theme file passes the skin checks and the label rules.
3. Every theme has a name, a "best for" tag, an accent colour and a six-step ramp.
4. Each theme's accent colour has contrast 3 or better against that theme's land, water and main road colours.
5. Newspaper uses no colour but its ink and paper greys for the base map (data colours excepted).
6. Hatching and dots appear only from close zoom.
7. In a browser: the picker shows six themes with tags; picking each one draws it with no errors; Day's saved pictures still match.
8. The existing unit tests and the Day browser tests still pass.

## Deliverables

- This PRD.
- Five theme files, the theme builder, the picker, the demo wiring, tests.
- `data\aitt-map\report-themes.md` with a screenshot of each theme.
