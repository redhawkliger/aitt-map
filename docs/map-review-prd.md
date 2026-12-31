# Map review team: short PRD

Date: December 30, 2026. Status: built; the review half was tried once on pictures (`docs/map-review-round0.md`). The fixing half has not run yet; that is the first run on the owner's PC.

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
| Measuring code (no AI) | 9 checks: color differences, road widths, smooth edges, text size, panels, framing, view lock, errors | No |
| Cartographer | 5: names, sign-style wording, intersections, quiet base, depth | No |
| UI/UX designer | 3: data seen first, nothing hidden, labels whole | No |
| QA/QC checker | 3: sign symbols, drawing faults, marks at the right place | No |
| Builder | At most 3 fixes a round, one commit each | Yes, but not the scorecard |
| Lead | Runs the rounds, reports, asks the owner | No |

The one who fixes never scores, and the ones who score never see the last score. That stops a team from grading itself up.

## The scorecard

20 checks (`map-review/scorecard.json`), 5 points each; the score is the share of points won, out of 100, on the checks that apply
to that map. One check, standing buildings in the tilted view, is parked until buildings start (owner's order, Dec 30: flat map
first). Full, half or zero, with the words for each written down.
A check takes its worst view. A map without data on it is scored on the checks that apply, as a share of 100.

**The same answer twice.** Nine checks are measured by code and never vary. The other eleven are read twice by separate readers,
and the lower answer counts. The report says how often the two agreed.

## What counts as a pass

**85 of 100**, nothing at zero, every check tested, and these three full: the data is seen first, edges are smooth, and the map
agrees with the numbers and the ground.

85 is not a round number picked in advance: it is what Google Maps itself scores on this card, at the same two places in
Hawthorne. The widths and color limits were set by measuring Google's map there. Apple's map could not be captured at the same
places from here, so it is a picture to look at (tilted view, depth), not a score. One check, "the base map stays quiet", is the
owner's own rule; Google fails it, because its map is made to sell places, so it doesn't count toward Google's 85.

## How fixes go back

Each fault has a box on the picture, the smallest fix, and an owner: `style`, `layers`, `data` or `app`. The builder fixes the
first three kinds here on a branch. `app` faults (the CrashIQ page) go to that page's session as a written list.

## When it stops

- It passes, or
- 5 rounds are used, or
- 2 rounds in a row gain under 3 points each.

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
