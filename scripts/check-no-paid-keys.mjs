// Stage 7 of the US map: a grep check that no paid API key sits anywhere in the map or the apps.
//   node scripts/check-no-paid-keys.mjs [<folder> ...]      (default: this repo)    exit code 0 when clean
// It reads source and settings files (not node_modules, build output, virtual environments or map data) and looks
// for the shapes real keys have. Names of settings (ANTHROPIC_API_KEY=) with no value are listed as notes, not failures.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const SKIP = /^(node_modules|dist.*|build|coverage|test-results|playwright-report|\.git|\.vite|\.venv.*|venv|__pycache__|data|Data|bin|\.wrangler|\.superpowers)$/;
const TEXT = /\.(jsx?|tsx?|mjs|cjs|json|html|css|md|ya?ml|toml|py|sh|ps1|txt|env.*|example)$|^\.env/;

/** [what it is, the shape of a real key] */
export const KEY_SHAPES = [
  ['an Anthropic API key', /sk-ant-[A-Za-z0-9_-]{20,}/],
  ['an OpenAI API key', /\bsk-(?:proj-)?[A-Za-z0-9]{32,}\b/],
  ['a Google API key', /\bAIza[0-9A-Za-z_-]{35}\b/],
  ['a Mapbox token', /\b[ps]k\.eyJ[0-9A-Za-z_-]{20,}\.[0-9A-Za-z_-]{10,}/],
  ['an AWS access key', /\bAKIA[0-9A-Z]{16}\b/],
  ['a Stripe live key', /\b[sr]k_live_[0-9A-Za-z]{20,}/],
];
/** Paid services named in code: worth a look, not a failure by itself. */
export const PAID_NAMES = /ANTHROPIC_API_KEY|OPENAI_API_KEY|api\.anthropic\.com|api\.openai\.com|api\.mapbox\.com|maps\.googleapis\.com/;

/** Keys found in one file's text: [{what, line}] (the key itself is never printed). */
export function keysIn(text) {
  const found = [];
  text.split(/\r?\n/).forEach((line, i) => { for (const [what, shape] of KEY_SHAPES) if (shape.test(line)) found.push({ what, line: i + 1 }); });
  return found;
}

function files(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (SKIP.test(name)) continue;
    const p = join(dir, name);
    let st; try { st = statSync(p); } catch { continue; }
    if (st.isDirectory()) files(p, out);
    else if (TEXT.test(name) && st.size < 3_000_000 && name !== 'package-lock.json') out.push(p);
  }
  return out;
}

/** Scan a folder. */
export function scan(dir) {
  const keys = []; const notes = [];
  const list = files(dir);
  for (const f of list) {
    const text = readFileSync(f, 'utf8');
    const rel = relative(dir, f).replace(/\\/g, '/');
    for (const k of keysIn(text)) keys.push(`${rel}:${k.line}: ${k.what}`);
    if (PAID_NAMES.test(text) && !/check-no-paid-keys|no-paid-keys\.test/.test(rel)) notes.push(rel);
  }
  return { files: list.length, keys, notes };
}

if (process.argv[1]?.endsWith('check-no-paid-keys.mjs')) {
  const dirs = process.argv.slice(2).length ? process.argv.slice(2) : [ROOT];
  let bad = 0;
  for (const dir of dirs) {
    const r = scan(dir);
    console.log(`${dir}: ${r.files} files read, ${r.keys.length} key${r.keys.length === 1 ? '' : 's'} found`);
    for (const k of r.keys) { bad++; console.log(`  - ${k}`); }
    if (r.notes.length) console.log(`  note: a paid service is named (no key) in: ${r.notes.slice(0, 12).join(', ')}${r.notes.length > 12 ? ` and ${r.notes.length - 12} more` : ''}`);
  }
  process.exit(bad ? 1 : 0);
}
