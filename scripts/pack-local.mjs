// Stage 6 of the US map: make the package file the apps install, without publishing anything.
//   npm run pack:local        → data/pkg/aitt-map-<version>.tgz
// An app then has one line in its package.json:  "@aitt/map": "file:<that path>"
// Once the repo is pushed and tagged (the owner's call), that line becomes the tag's address instead; nothing else changes.
import { execSync } from 'node:child_process';
import { mkdirSync, readFileSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const out = join(ROOT, 'data', 'pkg');
mkdirSync(out, { recursive: true });
const { version } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
execSync(`npm pack --pack-destination "${out}"`, { cwd: ROOT, stdio: ['ignore', 'ignore', 'inherit'] });
const file = join(out, `aitt-map-${version}.tgz`);
console.log(`${file}  (${(statSync(file).size / 1e6).toFixed(1)} MB)`);
