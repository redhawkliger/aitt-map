# Map review team: short PRD

Date: December 30, 2026. Status: built; the review half was tried once on pictures (`docs/map-review-round0.md`). The fixing half has not run yet; the owner said yes to the first run, on the owner's PC.

## Why

The owner wants the map and the road drawings to reach the level of Apple Maps and Google Maps, and wants a team of agents to
review, fix and repeat until they do (his words, December 30). Reviews so far were one-time: on December 7 a critic, a senior
cartographer and a senior graphic designer redesigned three themes, and nothing was kept that could be run again.

## What it is

One command, `/map-review`, in Claude Code. It takes fixed pictures, scores them on one card, fixes the three worst things, takes
the same pictures again, and keeps the change only if the score went up and nothing got worse.
(In computer science this is called hill climbing: try a step, keep it only if you are higher.)

## Who does what

| Who | Checks | Can change code |
|---|---|---|
| Measuring code (no AI) | 11 checks: color differences, road widths, smooth edges, text size, panels, framing, view lock, errors, signals, stop signs | No |
| Cartographer | 5: names, sign-style wording, intersections, quiet base, depth | No |
| UI/UX designer | 3: data seen first, nothing hidden, labels whole | No |
| QA/QC checker | 3: sign symbols, drawing faults, marks at the right place | No |
| Builder | At most 3 fixes a round, one commit each | Yes, but not the scorecard |
| Lead | Runs the rounds, reports, asks the owner | No |

The one who fixes never scores, and the ones who score never see the last score. That stops a team from grading itself up.

## The scorecard

22 checks (`map-review/scorecard.json`), 5 points each; the score is the share of points won, out of 100, on the checks that apply
to that map. One check, standing buildings in the tilted view, is parked until buildings start (owner's order, Dec 30: flat map
first). Full, half or zero, with the words for each written down.
A check takes its worst view. A map without data on it is scored on the checks that apply, as a share of 100.

**The same answer twice.** Eleven checks are measured by code and never vary. The other eleven are read twice by separate readers,
and the lower answer counts. The report says how often the two agreed.

## What counts as a pass

**95 of 100**, nothing at zero, every check tested, and these five full: the data is seen first, edges are smooth, the map agrees
with the numbers and the ground, one signal icon per intersection, and stop signs only on the legs that stop.

95 is the owner's number (December 30). It is above Google Maps, which scores 85 on this card at the same two places in Hawthorne;
the widths and color limits were set by measuring Google's map there. With 14 checks on the base map, 95 leaves room for one
half-point and no more. No check may be loosened to reach it. Three checks are the owner's own rules and are not scored for
Google: the base map stays quiet, and the two sign rules below. Apple's map could not be captured at the same places from here,
so it is a picture to look at, not a score.

## The two sign rules

The owner's rules (December 30): one signal per intersection, like other maps, not one per approach; and a stop sign only on the leg
that is controlled. Both are measured by code from the icons the map really drew, not read from a picture.

| Rule | How OpenStreetMap says it | What the check wants |
|---|---|---|
| One signal icon (Q7) | `highway=traffic_signals`, on the crossing or on each approach. `traffic_signals:direction`, or the one-way direction, tells which crossing an approach signal belongs to. | One icon per crossing. Crossings of the same two roads within 45 metres are one intersection, so a divided road gets one. |
| Stop signs (Q8) | `highway=stop` on a leg, with `direction=forward` or `backward`: that leg. `stop=all`: every leg. `stop=minor`: the leg it is on. On the crossing itself without `stop=all`: it doesn't say. | A sign within 15 metres of the stop line, on those legs only. Where it doesn't say, no sign; the crossing is counted and listed. |

How often the data is there, in the sample area (Hawthorne, OpenStreetMap of December 31, 492 places):

| | Count |
|---|---|
| Signalized | 59. 17 of them carry two or more signal points, so drawing every point gives them too many icons. |
| No signal, stop sign known | 107 of 433, one in four. 21 are all-way stops. |
| No signal, the data doesn't say | 326 of 433, three in four. Listed in `map-review/truth/hawthorne-not-said.md`. |
| On the sample road itself, Crenshaw Boulevard | 5 crossings without a signal; the stop sign is known at 1 (West 144th Street). |

So the rule is safe but leaves most side streets without a sign. Filling the gap needs someone to add the signs to OpenStreetMap,
from the street or from pictures whose terms allow it.

## How fixes go back

Each fault has a box on the picture, the smallest fix, and an owner: `style`, `layers`, `data` or `app`. The builder fixes the
first three kinds here on a branch. `app` faults (the CrashIQ page) go to that page's session as a written list.

## When it stops

There is no limit on rounds. It stops when:

- it passes, or
- 2 rounds in a row bring no gain, or
- every fault left needs data that isn't free.

Then the owner gets before and after pictures and what is left. Merging and going live are always the owner's call.

## What it uses

Pictures, measuring and scoring use no tokens. The trial's six readers used about 1.2 million tokens for three maps, most of it
the same standing instructions loaded again by each reader in the cloud session it ran in. The reader files allow four or five
tools only, so a round on the PC should use less; round 0 there will give the real figure. The share of the weekly plan can't be
read from here. Building fixes is not measured yet: no fix was built in the trial.

## Out of scope

Paid data or tools, API keys, copying anything from Apple or Google, photo-real 3D cities, phone layouts.

## Where the target may be out of reach with free data

| What Apple or Google show | Free data | What that means |
|---|---|---|
| Colored roads at real width, clean names, right symbols, smooth edges | Yes, already in the map files or in code | Reachable everywhere in California. This is most of the score. |
| Standing buildings with light and shade | Mostly. Los Angeles County's outlines carry heights (300 square feet and up); other places have gaps | Real heights there, a sensible default by building type elsewhere. Plain blocks, not detailed towers. To check: the terms of use before importing. |
| Crosswalks, stop lines, turn lanes, medians | Partly. OpenStreetMap has crossings and lane counts, but not the painted lines | Good for one study road drawn with care. Not for the whole state at Google's detail. |
| Trees | Partly | Rows of simple trees are possible; true positions are not everywhere. |
| Hand-made landmarks, photo-real 3D cities, every shop kept current | No | Not reachable. Not needed for crash work either. |
