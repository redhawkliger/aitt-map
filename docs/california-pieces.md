# The California map in pieces under 512 MB: the steps (nothing done yet)

**Status:** a plan only. Nothing was cut, uploaded, or changed on Cloudflare. Each step marked **you** needs the
owner's yes at that step.

## Why

The live basemap is one 1.5 GB file. Cloudflare's free plan keeps a file near the visitor only when it is 512 MB or
less, so today every map piece is read from the bucket itself. On a first visit to another street, waiting for the
first map piece is the slowest step (load check, 2026-12-31). Files under the limit can be kept at Cloudflare's edge,
which should shorten that wait. How much is not known until it is measured on the live site.

## What is already there

- `src/pieces.js` and `src/map.js` already read a map cut in pieces: a basemap address ending in `.json` is a list
  of pieces, and each tile is sent to the piece that holds it. The US map works this way on this computer.
- `npm run basemap:us` already cuts a map into squares of 500 million bytes or less (`scripts/get-us-basemap.mjs`,
  `cutSquares`) and writes the list (`data/us/pieces.json`).
- The ground heights are hosted this way today (`terrain/california.json`): the same idea, already live.

## Steps

1. **Make the California list (this computer, no upload).** Two ways; the first is less work:
   - **a. From the US pieces already on disk** (`data/us/`, build 20261203): write `data/us/california.json`, a list of
     the zoomed-out file and the US pieces that touch California, the way `npm run terrain:us -- --step=california`
     does for the ground heights. This needs a small new step in `scripts/get-us-basemap.mjs` (about 20 lines, with a
     test). The map then moves from build 20261114 to 20261203.
   - **b. From the live file itself** (`data/california.pmtiles`, build 20261114): cut it with `cutSquares`, with
     California's outline in place of the US one. Same map as today, a little more new code.
2. **Check it (this computer).** `npm run check:us` for the list, then open
   `http://localhost:5199/demo/?basemap=/data/us/california.json` and run the browser tests against it.
3. **Teach three scripts about a basemap in pieces (code, on a branch).**
   - `scripts/upload-r2.mjs`: `planUpload` sends the pieces first and the list last (as it does for terrain).
   - `scripts/make-opening.mjs` and `demo/open.js`: the opening view's early pieces are named by their place in one
     file. They must name the piece file too.
   - `scripts/deploy-pages.mjs`: its size check reads one file; it must read the list.
4. **you: upload.** `npm run upload -- --dry-run` first (lists what would go up), then `npm run upload`. Needs the
   R2 keys in your own terminal (`docs/HOSTING.md`). About 1.5 GB more in the bucket; the free tier has room
   (10 GB, about 5 GB used). The old single file stays, so the live map keeps working until the deploy.
5. **you: one Cloudflare setting.** A cache rule for `tiles.aitransportationtools.com` that keeps `.pmtiles` files
   at the edge. Without it the pieces are small enough to be kept, but are not kept.
6. **Measure before the deploy.** Build against the new list and run the load check on a local production build,
   beside the current build, the same way as for the other speed fixes.
7. **you: deploy**, then run the load check on the live site and compare with `docs/load-check-baseline.md`.
8. **Later, you:** delete the old 1.5 GB file from the bucket once nothing reads it (the other apps use it too:
   check each app's map address first).

## What is needed from the owner

- A choice between 1a (newer map data, least work) and 1b (exactly today's map).
- A yes for the upload, the cache rule, the deploy, and later the delete, each at its own step.
- The other apps (CrashIQ, Street Canvas, DemandIQ) keep working on the old address until each is moved.

## Risks

- A piece list adds one small request before the first map piece. The page already asks for such lists early
  (`public/preload-pieces.js`), but it must be measured (step 6).
- Tiles at zoom 7 and deeper that lie over two squares are stored in both, so the pieces add up to a little more than
  the single file.
