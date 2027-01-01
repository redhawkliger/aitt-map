---
name: make-skin
description: Make a map skin for aitt-map from a description in words ("warm paper and brown ink", "dark with teal water"). Use when the owner asks for a new skin, look, theme or colour scheme for the map, or to change one. Writes one skin JSON file and proves it passes the skin checks. Runs inside Claude Code on the owner's plan; it never calls a paid API.
---

# Make a skin from a description

A skin is one JSON file: every colour of the map plus a few effects. You write the file; a plain script checks it.
The same checks apply to a skin made by hand, in the skin editor, or by you.

## Steps

1. Read `src/skins/day.json`. It is the pattern: every colour name the map needs is in it. Read the comment at the
   top of `src/style/skin.js` for the format.
2. Ask nothing unless the description is too thin to choose colours from. Decide: light or dark (`"dark"`), the
   ground, water, parks, the road colours from small to freeway, the label colours and their halo.
3. Write the skin to `skins/<id>.json` in the repo (make the folder if needed). Never overwrite `src/skins/day.json`:
   Day is the only default skin, and only the owner adds defaults.
   - `id`: lower-case letters, digits and dashes. `name`: what a person calls it. `about`: one plain sentence.
   - `colors`: one `#RRGGBB` value for every name in `day.json`. No other names. No short forms, no `rgb()`.
   - `effects` (all optional): `"threeD": true` for 3D buildings, `"noPois": true` to hide shop and place icons,
     `"glow": [["roads_highway", 0.3, 1]]` for a glow under a layer.
4. Run the checker and fix what it reports until it prints "passes every check":

   ```sh
   npm run skin:check -- skins/<id>.json
   ```

   The usual problem is contrast: every label colour must read against `label-halo` at 4.5 to 1 or more, and the two
   water label colours against `water`. Darken the text or lighten the halo (the reverse on a dark skin).
5. Tell the owner how to look at it, and stop for their opinion:
   - `npm run dev`, then open `http://localhost:5173/demo/?skin=/skins/<id>.json` (add `&basemap=/data/us/pieces.json`
     for the whole US).
   - Or open `http://localhost:5173/demo/editor.html`, press "Open a skin file", and adjust colours there.

## Rules

- Never add an API key, a paid service or a network call. The checker and the preview are local.
- Do not edit `src/style/` or the checker to make a skin pass. Change the skin.
- A skin changes colours and effects only. A different kind of map (other layers, other data) is not a skin.
