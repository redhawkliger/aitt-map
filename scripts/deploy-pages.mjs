// Build the demo against the hosted map files (hosting.json, from upload-r2.mjs) and deploy it to Cloudflare Workers.
//   npx wrangler login        (once; opens a browser to sign in to your Cloudflare account)
//   npm run deploy
import { readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';

const h = JSON.parse(readFileSync('hosting.json', 'utf8'));
// Topo's hill shading and contour lines read the hosted ground heights (terrainUrl, written by upload-r2.mjs).
if (!h.terrainUrl) console.warn('hosting.json has no terrainUrl: the Topo theme will be flat (no hill shading or contour lines). Run npm run upload first.');
const env = { ...process.env, VITE_BASEMAP_URL: h.basemapUrl, VITE_ROAD_DETAILS_URL: h.roadDetailsUrl,
  ...(h.terrainUrl ? { VITE_TERRAIN_URL: h.terrainUrl } : {}) };
execSync('npx vite build', { stdio: 'inherit', env });
execSync('npx wrangler deploy', { stdio: 'inherit', env });
console.log('Deployed. Demo: https://map.aitransportationtools.com/demo/ (also https://aitt-map.akshaeysabha.workers.dev/demo/)');
