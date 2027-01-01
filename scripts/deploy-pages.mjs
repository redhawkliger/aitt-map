// Build the demo against the hosted map files (hosting.json, from upload-r2.mjs) and deploy it to Cloudflare Workers.
//   npx wrangler login        (once; opens a browser to sign in to your Cloudflare account)
//   npm run deploy
import { readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';

const h = JSON.parse(readFileSync('hosting.json', 'utf8'));
// Topo's hill shading and contour lines read the hosted ground heights (terrainUrl, written by upload-r2.mjs).
if (!h.terrainUrl) console.warn('hosting.json has no terrainUrl: the Topo theme will be flat (no hill shading or contour lines). Run npm run upload first.');
// The page asks for the opening view's pieces by their place in these files (demo/opening.json): they must be the same files.
const opening = JSON.parse(readFileSync('demo/opening.json', 'utf8'));
for (const [name, url] of [['basemap', h.basemapUrl], ['roadDetails', h.roadDetailsUrl]]) {
  const size = Number((await fetch(url, { method: 'HEAD' })).headers.get('content-length'));
  if (size !== opening[name].bytes) throw new Error(`${url} is not the ${name} file demo/opening.json was made from (${size} bytes, not ${opening[name].bytes}). Run npm run opening with the uploaded files in data/, then deploy again.`);
}
const env = { ...process.env, VITE_BASEMAP_URL: h.basemapUrl, VITE_ROAD_DETAILS_URL: h.roadDetailsUrl,
  ...(h.terrainUrl ? { VITE_TERRAIN_URL: h.terrainUrl } : {}) };
execSync('npx vite build', { stdio: 'inherit', env });
execSync('npx wrangler deploy', { stdio: 'inherit', env });
console.log('Deployed. Demo: https://map.aitransportationtools.com/demo/ (also https://aitt-map.akshaeysabha.workers.dev/demo/)');
