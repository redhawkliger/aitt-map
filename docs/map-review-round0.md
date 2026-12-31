# Map review, round 0 (December 30, 2026): where the maps stand

Pictures only: the live base map at map.aitransportationtools.com, and one saved picture of the
CrashIQ map pane, which uses stand-in streets, not the base map. No fix was made.

| Map | Score | Tested | Two readers agreed |
|---|---|---|---|
| Google Maps, same places | 85 | 10 checks | 5 of 5 |
| Base map (Day), Hawthorne | 18 (18.2) | 11 of 12 | 6 of 6 |
| CrashIQ map pane | 30 | 15 of 17 | 8 of 9 |

Not tested, because they need the live page: view locked in 3D, clean loading, smooth movement.

The card was reworded once during the trial. With the first wording Google scored zero on names and sign wording for small things
such as a name repeated twice, so the card was measuring neatness, not the level of Google. Three checks (C4, C5, U4) were
reworded and read again, twice, by fresh readers. The scores above use the final wording.

After this trial the owner raised the pass line from 85 to 95 and added two sign rules (Q7, Q8), which need the live map. The
scores above don't include them. The street picture shows four signals at one intersection, so Q7 starts at zero.

The buildings check (C8, "the tilted view has depth") is parked: the owner asked for the flat map first and buildings after.
With it, the base map would score 17 and the CrashIQ pane 28.

These pictures are from before the map work finished the same evening (branch `feat/crash-profile-map`, on the owner's PC only):
smooth edges, a quieter base map behind the data and a locked tilted view. That work has not been scored. Score it first.

## Base map: the first three fixes the team would make

1. **Give roads a color and their real width.** White on near-white differs by 2.3; Google's roads differ by 6.7 to 13.6. A side
   street is drawn 9 pixels wide where Google draws 23. (C1, C2; `src/skins/day.json`, `src/style/build.js`)
2. **Redraw the stop sign icon.** It is a red octagon with a white bar, which reads as DO NOT ENTER (MUTCD R5-1). R1-1 says STOP.
   (Q3; `src/layers/traffic.js`)
3. **Stop drawing sidewalks and crossings as white streets**, and name West 135th Street, the main cross street. (Q4, C5)

Next in line: smooth the edges of water and 3D shapes (Q1), move names off the lines they
name (C4), shorten names as signs do (C5).

These touch the owner's Day style, which is locked as "Day does not change" in `docs/themes-prd.md`. So the first run needs his OK
to change Day, or a copy of it.

Faults on the CrashIQ page are not listed here, because this repository is public. They go to that page's own session.
