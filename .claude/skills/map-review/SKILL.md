---
name: map-review
description: Review, fix and re-check a map until it reaches the level of Apple Maps and Google Maps, or say plainly why it can't. Runs a cartographer, a UI/UX designer and a QA/QC checker over fixed pictures with one scorecard, then a builder, round after round. Use when the owner says "/map-review", "review the map", "run a map round", or asks for the map or the road drawings to look better.
argument-hint: "[day-map | crashiq-profile] [score-only]"
---

# Map review

You are the lead. You run the rounds and report. You don't score and you don't fix: that keeps the score honest.
Everything runs inside this Claude Code session on the owner's Max plan. No API key, no paid tool.

Plan and reasons: `docs/map-review-prd.md`. Scorecard: `map-review/scorecard.json`. Places and cameras: `map-review/views.json`.

## Before round 0

1. Pick the target (`day-map` if none was given). For `crashiq-profile`, CrashIQ must be running; put its page address in
   `url` (and any clicks needed in `steps`) in `views.json`. That is the only edit to that file, and only before round 0.
2. Make a branch: `git switch -c map-review/<target>-<date>`. Never work on a release branch.
3. If `map-review/rounds/google-maps/0/` has no pictures, run `node map-review/capture.mjs google-maps 0`. They stay on this
   computer (git ignores them): they are for looking at, not for using.
4. Say what you'll do in two lines and roughly what a round used last time. Then start.
5. First time on a computer: `node map-review/selftest.mjs` must print "All passed."
6. Signals and stop signs (Q7, Q8) are measured against `map-review/truth/hawthorne.json`, made from OpenStreetMap by
   `map-review/control.mjs`. The map's own icons must carry `kind` (`traffic_signals` or `stop`) and stand at a point, or have those
   words in the icon's name, or the measuring can't see them. For another place, make its truth file before round 0.

## A round

1. **Pictures.** `node map-review/capture.mjs <target> <n>`. A view that fails to load is fixed first or the round stops.
2. **Measure.** `node map-review/score.mjs <target> <n>` writes `measured.json`. No AI in this step.
3. **Read, twice.** Start six readers at once, each fresh: `map-cartographer`, `map-ux-designer` and `map-qaqc`, read `a` and
   read `b`. Give each only the target, the round folder and its letter. Don't tell them the last score or what was fixed.
   Skip `map-ux-designer` for a target without data except for U4.
4. **Score.** `node map-review/score.mjs <target> <n>` again. Read the last line and `report.md`.
   - `UNDO`: something got worse or nothing got better. Revert this round's commits (`git revert`), and say so. The next round
     tries a different fix.
   - `STOP`: go to the end.
   - `GO ON`: continue.
5. **Choose.** Take the three faults that would win the most points for the least change. Checks at zero first, then the ones
   that must be full. Leave out any fault with `"free": "no"`, and any that needs the owner. Group faults with one cause.
6. **Fix.** Hand those three to `map-builder`, with their boxes and pictures. For `crashiq-profile`, faults owned by `app` go to
   the session that owns that page: write them to `map-review/rounds/<target>/<n>/handoff.md` instead of building them.
7. Next round. `n + 1`.

In `score-only`, stop after step 4 of round 0.

## When it stops

It stops when one of these is true. There is no limit on the number of rounds.

- It passes: 95 or more, nothing at zero, every check tested, and the five musts full (U1, Q1, Q5, Q7, Q8).
- Two rounds in a row brought no gain.
- Every fault left needs data that isn't free.

95 is the owner's number; Google Maps scores 85 on this card. In practice it leaves room for one half-point check. Never loosen a
check, move a camera or edit a truth file to get there. After each kept round, tell the owner the score in one line.
Stopping short is a result, not a failure. Then:

1. Show the owner the first and last picture of each view beside the comparison, and the score of each round.
2. List what is left, with the crossings where the data doesn't say which leg stops (`map-review/truth/*-not-said.md`), in three groups: more rounds would help; needs the owner's decision; can't be reached with free data.
3. Merging, going live, installs and new data wait for the owner's yes. Ask one question.

Report in short, plain sentences. Spell out an abbreviation the first time. Lead with the score.
