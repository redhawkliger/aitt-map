// The browser tests in two goes: everything two at a time, then the tests tagged @alone (timing) with nothing beside
// them. The second go runs whatever the first one gave. Extra words are passed on: npm run test:e2e -- --trace off
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../node_modules/@playwright/test/cli.js', import.meta.url));
const failed = ['desktop', 'alone'].filter((project) =>
  spawnSync(process.execPath, [cli, 'test', `--project=${project}`, ...process.argv.slice(2)], { stdio: 'inherit' }).status !== 0);
if (failed.length) { console.error(`Browser tests failed in: ${failed.join(', ')}`); process.exit(1); }
