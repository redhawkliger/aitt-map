// Stage 6 of the US map: does an app draw its map with the package's public functions only?
//   npm run app:check -- <app folder> [<another> ...]       exit code 0 when every app passes
//
// What it checks in the app's own source (node_modules, build output and tests left out):
//   - it depends on @aitt/map, and on one version line in package.json;
//   - every import from the package uses a public address: "@aitt/map", "@aitt/map/style.css", a theme file or a skin;
//     nothing reaches inside (…/src/…, node_modules/@aitt/map/…);
//   - every name it imports from "@aitt/map" is one the package exports;
//   - no other map engine is imported next to it (Leaflet, Mapbox, or MapLibre directly: the package hands out its own).
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const OTHER_ENGINES = /^(leaflet|react-leaflet|mapbox-gl|maplibre-gl|react-map-gl|ol|@deck\.gl\/.*)(\/|$)/;
const SKIP = new Set(['node_modules', 'dist', 'build', 'coverage', 'test-results', 'playwright-report', '.git', '.vite']);

/** The names the package exports, read from its index file. */
export function publicNames(indexSource = readFileSync(join(ROOT, 'src', 'index.js'), 'utf8')) {
  const names = new Set();
  for (const m of indexSource.matchAll(/export\s*\{([^}]*)\}/g)) for (const part of m[1].split(',')) { const n = part.trim().split(/\s+as\s+/).pop().trim(); if (n) names.add(n); }
  for (const m of indexSource.matchAll(/export\s+(?:const|function|class)\s+(\w+)/g)) names.add(m[1]);
  for (const m of indexSource.matchAll(/export\s*\*\s*as\s+(\w+)/g)) names.add(m[1]);
  return names;
}

/** Is this import address one the package offers? */
export function publicAddress(spec) {
  return spec === '@aitt/map' || spec === '@aitt/map/style.css' || spec === '@aitt/map/package.json'
    || /^@aitt\/map\/theme\/[\w-]+\.css$/.test(spec) || /^@aitt\/map\/skins\/[\w-]+\.json$/.test(spec);
}

/**
 * Everything wrong in one source file, in plain words.
 * @param {string} file  its name, for the messages
 * @param {string} source
 * @param {Set<string>} names  the package's exports
 */
export function fileProblems(file, source, names = publicNames()) {
  const problems = [];
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const specs = [...code.matchAll(/(?:import|export)\s+(?:[^'";]*?\s+from\s+)?['"]([^'"]+)['"]/g), ...code.matchAll(/import\(\s*['"]([^'"]+)['"]\s*\)/g),
    ...code.matchAll(/@import\s+(?:url\()?['"]([^'"]+)['"]/g)];
  for (const m of specs) {
    const spec = m[1];
    if (/@aitt\/map/.test(spec) && !publicAddress(spec)) problems.push(`${file}: imports "${spec}", which reaches inside the package`);
    if (OTHER_ENGINES.test(spec)) problems.push(`${file}: imports "${spec}"; the map must come from @aitt/map`);
  }
  for (const m of code.matchAll(/import\s*\{([^}]*)\}\s*from\s*['"]@aitt\/map['"]/g)) {
    for (const part of m[1].split(',')) { const n = part.trim().split(/\s+as\s+/)[0].trim(); if (n && !names.has(n)) problems.push(`${file}: imports "${n}", which @aitt/map does not export`); }
  }
  return problems;
}

function sources(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name) || name.startsWith('dist')) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) sources(p, out);
    // a .d.ts file only describes types (a TypeScript app types the package by hand); nothing in it runs
    else if (/\.(jsx?|tsx?|mjs|css|vue|svelte)$/.test(name) && !/\.(test|spec)\./.test(name) && !/\.d\.ts$/.test(name)) out.push(p);
  }
  return out;
}

/** Check one app folder (the one holding its package.json). */
export function checkApp(dir) {
  const problems = [];
  const pkgFile = join(dir, 'package.json');
  if (!existsSync(pkgFile)) return { problems: [`${dir} has no package.json`], files: 0, uses: 0 };
  const pkg = JSON.parse(readFileSync(pkgFile, 'utf8'));
  const dep = pkg.dependencies?.['@aitt/map'];
  if (!dep) problems.push('package.json does not depend on @aitt/map');
  for (const engine of ['leaflet', 'react-leaflet', 'mapbox-gl', 'maplibre-gl']) if (pkg.dependencies?.[engine]) problems.push(`package.json still depends on ${engine}`);
  const names = publicNames();
  const src = existsSync(join(dir, 'src')) ? join(dir, 'src') : dir;
  const files = sources(src);
  let uses = 0;
  for (const f of files) {
    const text = readFileSync(f, 'utf8');
    if (text.includes('@aitt/map')) uses++;
    problems.push(...fileProblems(relative(dir, f).replace(/\\/g, '/'), text, names));
  }
  if (dep && !uses) problems.push('no source file imports @aitt/map');
  return { problems, files: files.length, uses, version: dep };
}

if (process.argv[1]?.endsWith('check-app.mjs')) {
  const dirs = process.argv.slice(2);
  if (!dirs.length) { console.error('Which app folder?  npm run app:check -- ../street-canvas/app'); process.exit(2); }
  let bad = 0;
  for (const dir of dirs) {
    const r = checkApp(dir);
    if (r.problems.length) { bad++; console.log(`${dir}: ${r.problems.length} problem${r.problems.length > 1 ? 's' : ''}`); for (const p of r.problems) console.log(`  - ${p}`); }
    else console.log(`${dir}: uses only the package's public functions (${r.uses} of ${r.files} files import it; "@aitt/map": "${r.version}")`);
  }
  process.exit(bad ? 1 : 0);
}
