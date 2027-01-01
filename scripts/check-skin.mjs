// Stage 7 of the US map: check a skin file. The same checks for every skin, whoever made it: by hand, in the skin
// editor (demo/editor.html), or by an agent (.claude/skills/make-skin). A plain script: no AI, no network.
//
//   npm run skin:check -- my-skin.json [another.json ...]     exit code 0 when every file passes
//
// What it checks: the file is one JSON object with an id, a name and every map colour; every label colour reads
// against its halo (contrast 4.5 to 1 or more); the map style built from it is valid; no label layer may overlap
// another; at most three font families. With terrain on, labels must still read over the hill shading.
import { readFileSync } from 'node:fs';
import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import { checkSkin, lintStyle, MAX_FONT_FAMILIES } from '../src/style/skin.js';
import { buildStyle } from '../src/style/build.js';

const OPTS = { basemapUrl: 'pmtiles://http://localhost/data/us/pieces.json', glyphs: 'http://localhost/fonts/{fontstack}/{range}.pbf', sprite: 'http://localhost/sprites/v4/light' };
const TERRAIN = { ...OPTS, terrain: { url: 'pmtiles://http://localhost/data/us/terrain/pieces.json', threeD: true }, globe: true, buildings3d: true };

/** Everything wrong with a skin (an object, or the text of a skin file), in plain words. Empty means it passes. */
export function skinProblems(skin) {
  if (typeof skin === 'string') {
    try { skin = JSON.parse(skin); } catch (err) { return [`The file is not valid JSON (${err.message})`]; }
  }
  const problems = checkSkin(skin);
  if (problems.length) return problems;
  for (const [what, opts] of [['', OPTS], ['with terrain on: ', TERRAIN]]) {
    let style;
    try { style = buildStyle({}, skin, opts); } catch (err) { return [`${what}the map style could not be built (${err.message})`]; }
    problems.push(...validateStyleMin(style).map((e) => `${what}${e.message}`));
    const lint = lintStyle(style);
    problems.push(...lint.problems.map((p) => what + p));
    if (lint.families.length > MAX_FONT_FAMILIES) problems.push(`${what}${lint.families.length} font families; at most ${MAX_FONT_FAMILIES}`);
  }
  return problems;
}

if (process.argv[1]?.endsWith('check-skin.mjs')) {
  const files = process.argv.slice(2);
  if (!files.length) { console.error('Which skin file?  npm run skin:check -- my-skin.json'); process.exit(2); }
  let bad = 0;
  for (const file of files) {
    let problems;
    try { problems = skinProblems(readFileSync(file, 'utf8')); } catch (err) { problems = [`The file could not be read (${err.message})`]; }
    if (problems.length) { bad++; console.log(`${file}: ${problems.length} problem${problems.length > 1 ? 's' : ''}`); for (const p of problems) console.log(`  - ${p}`); }
    else console.log(`${file}: passes every check`);
  }
  process.exit(bad ? 1 : 0);
}
