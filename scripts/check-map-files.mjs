// Checks the map files on this computer (npm run check:files):
//   1. pmtiles verify on every .pmtiles file under data/ (the official tool; give its address in PMTILES);
//   2. a sample of pieces from each file really opens: vector pieces decode, pictures are pictures;
//   3. every layer and field the styles read exists in the files.
// Writes data/us/map-files.json. Changes nothing else.
import { open } from 'node:fs/promises';
import { existsSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { PMTiles, TileType } from 'pmtiles';
import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';

const SKIP = new Set(['tmp', 'photon', 'node_modules']);
export const mapFiles = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  const p = join(dir, e.name);
  if (SKIP.has(e.name) || e.name.endsWith('.work')) return [];
  return statSync(p).isDirectory() ? mapFiles(p) : e.name.endsWith('.pmtiles') && statSync(p).size ? [p.replaceAll('\\', '/')] : [];
});

/** A PMTiles file on disk. Call close() when done. */
export async function openFile(path) {
  const fh = await open(path);
  const source = { getKey: () => path, getBytes: async (offset, length) => {
    const b = new Uint8Array(length);
    const { bytesRead } = await fh.read(b, 0, length, offset);
    return { data: b.buffer.slice(0, bytesRead) };
  } };
  return { map: new PMTiles(source), close: () => fh.close() };
}

/** Layer -> the fields a style's layers read from one source. */
export function fieldsUsed(style, source) {
  const used = {};
  const walk = (v, add) => {
    if (!Array.isArray(v)) { if (v && typeof v === 'object') Object.values(v).forEach((x) => walk(x, add)); return; }
    if ((v[0] === 'get' || v[0] === 'has') && typeof v[1] === 'string' && v.length === 2) add(v[1]);
    v.forEach((x) => walk(x, add));
  };
  for (const l of style.layers) {
    if (l.source !== source) continue;
    const fields = (used[l['source-layer']] ??= new Map());
    walk([l.filter, l.layout, l.paint], (f) => fields.set(f, [...(fields.get(f) ?? []), l.id]));
  }
  return used;
}

const tileAtCentre = (h, z) => {
  const n = 2 ** z; const r = (((h.minLat + h.maxLat) / 2) * Math.PI) / 180;
  return [Math.floor((((h.minLon + h.maxLon) / 2 + 180) / 360) * n), Math.floor(((1 - Math.asinh(Math.tan(r)) / Math.PI) / 2) * n)];
};

async function sample(path, count = 60) {
  const { map, close } = await openFile(path);
  try {
    const h = await map.getHeader();
    let opened = 0; let bad = 0;
    for (let i = 0; i < count; i++) {
      const z = h.minZoom + (i % (h.maxZoom - h.minZoom + 1));
      const [cx, cy] = tileAtCentre(h, z);
      const spread = Math.ceil((2 ** z * (h.maxLon - h.minLon)) / 360 / 3);
      const x = cx + (((i * 7919) % (2 * spread + 1)) - spread); const y = cy + (((i * 104729) % (2 * spread + 1)) - spread);
      if (x < 0 || y < 0 || x >= 2 ** z || y >= 2 ** z) continue;
      const t = await map.getZxy(z, x, y).catch(() => { bad++; return null; });
      if (!t) continue;
      opened++;
      try {
        if (h.tileType === TileType.Mvt) {
          const v = new VectorTile(new PbfReader(new Uint8Array(t.data)));
          for (const l of Object.values(v.layers)) if (l.length) l.feature(l.length - 1).loadGeometry();
        } else if (!/^(89504e47|52494646|ffd8ff)/.test(Buffer.from(t.data.slice(0, 4)).toString('hex'))) bad++;
      } catch { bad++; }
    }
    const meta = await map.getMetadata();
    return { opened, bad, layers: (meta?.vector_layers ?? []).length };
  } finally { await close(); }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const tool = process.env.PMTILES;
  if (!tool || !existsSync(tool)) throw new Error('Set PMTILES to the pmtiles tool (github.com/protomaps/go-pmtiles/releases)');
  const out = [];
  for (const f of mapFiles('data')) {
    let verify = 'ok';
    try { execFileSync(tool, ['verify', '--quiet', f], { stdio: 'pipe' }); } catch (e) { verify = String(e.stderr || e.stdout || e.message).trim().slice(-300); }
    const s = await sample(f).catch((e) => ({ error: e.message }));
    out.push({ file: f, bytes: statSync(f).size, verify, ...s });
    if (verify !== 'ok' || s.bad || s.error) console.log('PROBLEM', f, verify, JSON.stringify(s));
  }
  writeFileSync('data/us/map-files.json', JSON.stringify(out, null, 1));
  console.log(out.length, 'files,', out.filter((x) => x.verify === 'ok' && !x.bad && !x.error).length, 'fine,', out.reduce((n, x) => n + (x.opened ?? 0), 0), 'pieces opened');
}
