import { defineConfig, devices } from '@playwright/test';
import { existsSync } from 'node:fs';

const BASE_URL = process.env.BASE_URL ?? 'http://localhost:5199';

const DESKTOP = { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } };

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  // Each browser draws the map in software (SwiftShader); more than two at once starves the CPU and tests time out.
  workers: 2,
  use: {
    baseURL: BASE_URL,
    launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] },
  },
  // Tests tagged @alone time one map as one person sees it. Beside a second browser drawing in software they measured
  // that browser instead (1.6 s became 3.2 s), so npm run test:e2e runs them afterwards, with nothing else going.
  projects: [
    { name: 'desktop', grepInvert: /@alone/, use: DESKTOP },
    { name: 'alone', grep: /@alone/, workers: 1, use: DESKTOP },
  ],
  webServer: process.env.BASE_URL ? undefined : [
    { command: 'npx vite --port 5199 --strictPort', url: BASE_URL + '/demo/', reuseExistingServer: true },
    // The production build, for the phone timing gate (tests/e2e/gate-phone.spec.js). Always built fresh: reusing a
    // running preview once timed a stale build.
    // Built the way the deploy builds it: Topo reads the hosted terrain list (here, the same California list off disk).
    { command: 'npx vite build && npx vite preview --port 5198 --strictPort', url: 'http://localhost:5198/demo/',
      env: existsSync('data/us/terrain/california.json') ? { VITE_TERRAIN_URL: '/data/us/terrain/california.json' } : {},
      reuseExistingServer: false, timeout: 180_000 },
  ],
});
