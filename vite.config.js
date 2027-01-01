import { defineConfig } from 'vite';
import { createReadStream, statSync, existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { pipeline } from 'node:stream';
import { join, normalize, dirname, sep, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { KEPT_STORE } from './src/kept.js';
import { otherSites } from './demo/urls.js';
import { LAST_VIEW_STORE, lastViewKey, lastViewFromHash, showLastView } from './src/last-view.js';

// The project folder, whatever folder the server was started from.
const ROOT = dirname(fileURLToPath(import.meta.url));
const DATA = join(ROOT, 'data');

// A short name for how the base map looks in this build: it changes when anything that draws the map changes (the
// styles, themes and skins, or the map engine). A picture of the map kept in a browser is only shown under the same
// name (src/last-view.js), so a look that changed is never covered by a picture of the old one.
function lookVersion() {
  const hash = createHash('sha256');
  const add = (path) => {
    if (statSync(path).isDirectory()) for (const name of readdirSync(path).sort()) add(join(path, name));
    else hash.update(path.slice(ROOT.length).replaceAll(sep, '/')).update(readFileSync(path));
  };
  for (const part of ['src/style', 'src/themes', 'src/skins', 'src/theme/map-tokens.css', 'package-lock.json']) add(join(ROOT, part));
  return hash.digest('hex').slice(0, 10);
}
const LOOK = lookVersion();

// Serves data/*.pmtiles with HTTP range requests (PMTiles reads the file in pieces).
function serveData() {
  const handler = (req, res, next) => {
    const raw = (req.url ?? '').split('?')[0];
    if (!raw.startsWith('/data/')) return next();
    if (req.method === 'OPTIONS') {
      res.statusCode = 204; res.setHeader('Access-Control-Allow-Origin', '*'); res.setHeader('Access-Control-Allow-Headers', 'Range'); return res.end();
    }
    let url;
    try { url = decodeURIComponent(raw); } catch { res.statusCode = 400; return res.end(); }
    const file = normalize(join(ROOT, url));
    // Only files inside data/ (no folders, nothing outside it).
    if (!file.startsWith(DATA + sep) || !existsSync(file) || !statSync(file).isFile()) { res.statusCode = 404; return res.end(); }
    // pipeline closes the file when the browser cancels a request (PMTiles cancels many while panning).
    const send = (stream) => pipeline(stream, res, () => {});
    const size = statSync(file).size;
    // The apps' own dev servers (other ports on this computer) read the same map data while they are tested.
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Expose-Headers', 'Content-Range, Accept-Ranges, Content-Length, ETag');
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Type', 'application/octet-stream');
    const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '');
    if (!m) { res.setHeader('Content-Length', size); return send(createReadStream(file)); }
    const start = Number(m[1]);
    const end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
    if (start >= size || start > end) { res.statusCode = 416; res.setHeader('Content-Range', `bytes */${size}`); return res.end(); }
    res.statusCode = 206;
    res.setHeader('Content-Range', `bytes ${start}-${end}/${size}`);
    res.setHeader('Content-Length', end - start + 1);
    send(createReadStream(file, { start, end }));
  };
  return {
    name: 'aitt-serve-data',
    configureServer: (s) => { s.middlewares.use(handler); },
    configurePreviewServer: (s) => { s.middlewares.use(handler); },
  };
}

// The local preview of the built site sends the same headers as Cloudflare Pages (public/_headers, "/*" rules only),
// so the browser tests check the map really loads under the production security policy.
function previewHeaders() {
  const rules = [];
  let inAll = false;
  const read = (dir) => {
    for (const line of readFileSync(join(dir, '_headers'), 'utf8').split(/\r?\n/)) {
      if (!line.trim() || line.trim().startsWith('#')) continue;
      if (!/^\s/.test(line)) { inAll = line.trim() === '/*'; continue; }
      const i = line.indexOf(':');
      if (inAll && i > 0) rules.push([line.slice(0, i).trim(), line.slice(i + 1).trim()]);
    }
  };
  return {
    name: 'aitt-preview-headers',
    configurePreviewServer: (s) => { read(resolve(ROOT, s.config.build.outDir)); s.middlewares.use((req, res, next) => { for (const [k, v] of rules) res.setHeader(k, v); next(); }); },
  };
}

// Writes demo/open.js into the demo page, with what it needs to know: where the opening view's pieces are in the map
// files this build uses, and the pictures (demo/opening.json, npm run opening).
function openingView() {
  let config;
  const script = (bundle) => {
    const o = JSON.parse(readFileSync(join(ROOT, 'demo', 'opening.json'), 'utf8'));
    const part = ({ z, x, y, index, tiles }, url, later) => ({ url, z, x, y, index, tiles, ...(later ? { later } : {}) });
    const opening = { store: KEPT_STORE, lastStore: LAST_VIEW_STORE, look: LOOK, zoom: o.zoom, pictures: o.pictures,
      worker: Object.keys(bundle ?? {}).filter((f) => /maplibre-gl-worker/.test(f)).map((f) => '/' + f)[0],
      code: Object.keys(bundle ?? {}).find((f) => /assets\/src-.*\.js$/.test(f)), // the big one, with the map itself
      files: [part(o.basemap, config.env.VITE_BASEMAP_URL ?? '/data/california.pmtiles'),
        part(o.roadDetails, config.env.VITE_ROAD_DETAILS_URL ?? '/data/traffic.pmtiles', true)] };
    const code = readFileSync(join(ROOT, 'demo', 'open.js'), 'utf8').replace(/^\s*\/\/.*\n/gm, '').trim();
    // The three functions that find and show a kept picture of the last view, as text: the same ones the map uses.
    const shared = [lastViewKey, lastViewFromHash, showLastView].map((f) => f.toString().replace(/^\s*\/\/.*\n/gm, ''));
    return `<script>${code.replace(/\(OPENING\)$/, () => `(${JSON.stringify(opening)}, ${shared.join(', ')})`)}</script>`;
  };
  return {
    name: 'aitt-opening-view',
    configResolved: (c) => { config = c; },
    transformIndexHtml: { order: 'post', handler: (html, ctx) => html.replace('<script>/* OPENING */</script>', () => script(ctx.bundle))
      // Map files on another site (the hosted build): the connection to it is opened with the page. The map reads
      // them without cookies, which is a connection of its own kind: "crossorigin" asks for that one.
      .replace(/[ \t]*<!-- PRECONNECT -->\r?\n?/, () => otherSites([config.env.VITE_BASEMAP_URL, config.env.VITE_ROAD_DETAILS_URL, config.env.VITE_TERRAIN_URL])
        .map((site) => `  <link rel="preconnect" href="${site}" crossorigin>\n`).join('')) },
    // The security policy only runs scripts that came as files, or whose exact text it names: name this one.
    writeBundle() { // builds only: a dev server never gets here
      const out = resolve(ROOT, config.build.outDir);
      const html = readFileSync(join(out, 'demo', 'index.html'), 'utf8');
      const names = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => `'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`);
      const file = join(out, '_headers');
      writeFileSync(file, readFileSync(file, 'utf8').replace("script-src 'self'", () => `script-src 'self' ${names.join(' ')}`));
    },
  };
}

export default defineConfig({
  plugins: [serveData(), openingView(), previewHeaders()],
  define: { __AITT_LOOK__: JSON.stringify(LOOK) }, // demo/main.js names the look the same way the page does
  // data/ holds hundreds of thousands of large files; watching it for edits freezes the dev server.
  server: { watch: { ignored: ['**/data/**'] } },
  build: { rollupOptions: { input: { demo: 'demo/index.html', sim: 'demo/sim.html', editor: 'demo/editor.html' } } },
  test: { include: ['tests/unit/**/*.test.js'] },
});
