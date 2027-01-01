# Speed fixes, measured 2026-12-31 to 2027-01-01

Three fixes were tried one at a time on `perf/load-speed`, each measured before and after. Nothing is live.

## How it was measured

- A local production build, made the way the deploy makes it: the page and its code from this computer, the map
  files from the hosted address. So the numbers are **lower than the live baseline** (`docs/load-check-baseline.md`
  on `feat/load-check`) and cannot be compared with it: the page itself answers in 15 ms here, about 100 ms live.
- The load check script from `feat/load-check`, unchanged: real Chrome, a 1440 by 900 window, graphics card on,
  15 first visits and 15 repeat visits per address. No film was rendering.
- A: the opening view. B: another street (`#15/33.9095/-118.3265`).
- Milliseconds, middle / slowest of 15.

## Results

| Build | Visit | A first picture | A movable | B first picture | B movable |
|---|---|---|---|---|---|
| main | first | 267 / 289 | 327 / 492 | 850 / 934 | 285 / 468 |
| main | repeat | 72 / 114 | 114 / 148 | 372 / 404 | 105 / 183 |
| 1. preconnect | first | 256 / 278 | 300 / 456 | 850 / 22412 (one hang) | 292 / 461 |
| 1. preconnect | repeat | 75 / 92 | 111 / 202 | 359 / 388 | 102 / 165 |
| 1 + 2. all pieces early | first | 254 / 276 | 300 / 473 | 794 / 874 (and one hang) | 277 / 451 |
| 1 + 2. all pieces early | repeat | 68 / 96 | 107 / 178 | 362 / 765 | 104 / 211 |
| before 3 (same build as 1 + 2) | first | 261 / 295 | 294 / 461 | 840 / 959 | 306 / 459 |
| before 3 | repeat | 71 / 110 | 103 / 127 | 363 / 408 | 99 / 187 |
| 3. kept picture | first | 234 / 301 | 322 / 479 | 831 / 1018 | 281 / 462 |
| 3. kept picture | repeat | 68 / 108 | 101 / 163 | **70 / 91** | 104 / 166 |
| the branch as it stands (1 + 3) | first | 260 / 319 | 327 / 504 | 842 / 952 | 292 / 459 |
| the branch as it stands (1 + 3) | repeat | 83 / 105 | 106 / 119 | **73 / 100** | 109 / 202 |

The rows from "before 3" on have a repeat visit that follows an untouched first visit (see the limits below).

B first picture again, each build three or four times in turn, to tell a gain from drift between batches:
main 850, 846, 856. Fixes 1 + 2: 794, 835, 877, 840. The difference (about 15 ms) is smaller than the drift.

## What each fix did

1. **Preconnect: kept, small.** The map file's header is read sooner in every batch (A 409 to 318, B 374 to about
   330; 101 to 69 ms per request over 40 visits each, in turn). The first picture does not move, see below.
2. **All pieces of the first view early: undone.** No step moved. The map already asks for all its pieces in the same
   instant, as soon as it knows where they are; asking a moment earlier from the page gained nothing. Same number of
   requests and bytes with and without it, so nothing was downloaded twice either way.
3. **Kept picture of the last view: kept, large on repeat visits.** B repeat 363 to 70 ms. The picture is on screen
   33 to 49 ms after the page starts (middle 37); looking it up and decoding it takes 8 to 11 ms. Saving: 121 KB
   (WebP, 1440 by 900); the copy takes under 1 ms, making the file 162 to 276 ms (middle 201) and storing it 4 to
   29 ms, both off the page's main thread (after its first drawing the page was busy no longer than without the
   picture: 5 visits each).

## Why B's first visit did not get faster

On a first visit the wait is not the network. With the header in at about 330 ms, the next request only leaves at
520 to 650 ms: the page is busy starting the map (style, workers) and cannot act on the answer. And A, which has
every piece by 370 ms, still shows its first live drawing at 800 ms, as late as B. So the first live drawing is
bounded by the map's own start, about 800 ms here. Only a picture beats that, and a first visit to another street
has none. To move B's first visit, the map's start has to get shorter (fewer workers to load, a lighter first style,
or the single icon sheet and `fadeDuration` that were out of scope this round).

## Limits of the kept picture

- The load check drags the map from the first millisecond, so its first visit never rests at the opening view and
  keeps no picture of it. For fix 3 the repeat visit was therefore measured after a first visit that was left alone
  for 4.5 s (an adapted copy of the script, not in git). "Before 3" was measured the same way.
- In the demo the road details go on after the first view, so one picture is kept per visit: of the view it opened at.
- A view that was moved before its first drawing finished keeps no picture of the link it opened from.

## Open point

Two first visits hung (one for 21 s, one for over 30 s) waiting for the first bytes of the map file, both on builds
with the preconnect line: 2 in about 200 such visits, against 0 in about 130 without it. That is too few to say the
line causes it (it may be the line to the map files' host), and 40 visits each in turn showed none. Worth watching
on the live site with the load check before and after.
