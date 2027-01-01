// Split one map piece (a PMTiles file holding one square of the tile grid) into the four squares one zoom deeper,
// in plain JavaScript: no tool to install. The tiles are copied byte for byte, so the map looks the same.
// Used for the hosted terrain (scripts/get-us-terrain.mjs): wrangler's sign-in can only upload files up to
// 300 MiB, and some terrain pieces are bigger.
import { createHash } from 'node:crypto';
import { writeFileSync, statSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join } from 'node:path';
import { PMTiles, zxyToTileId } from 'pmtiles';
import { FileSource } from './check-basemap.mjs';
import { tileBounds } from '../src/pieces.js';

const HEADER = 127;
const ROOT_MAX = 16384 - HEADER; // a reader fetches the first 16 KB: the header and the root list must fit in it

function varint(out, v) {
  while (v >= 0x80) { out.push((v % 0x80) | 0x80); v = Math.floor(v / 0x80); }
  out.push(v);
}

/** The PMTiles v3 list of tiles: ids, run lengths, lengths, then offsets, each as varints. */
function directory(entries) {
  const out = [];
  varint(out, entries.length);
  let last = 0;
  for (const e of entries) { varint(out, e.id - last); last = e.id; }
  for (let i = 0; i < entries.length; i++) varint(out, 1);
  for (const e of entries) varint(out, e.length);
  entries.forEach((e, i) => {
    const prev = entries[i - 1];
    varint(out, prev && e.offset === prev.offset + prev.length ? 0 : e.offset + 1);
  });
  return gzipSync(Buffer.from(out));
}

/**
 * Write a PMTiles v3 file.
 * @param {string} path
 * @param {{z:number, x:number, y:number, data:Uint8Array}[]} tiles
 * @param {{tileType:number, tileCompression:number, bounds:[number,number,number,number], metadata:object}} info
 */
export function writePmtiles(path, tiles, { tileType, tileCompression, bounds, metadata }) {
  const sorted = tiles.map((t) => ({ ...t, id: zxyToTileId(t.z, t.x, t.y) })).sort((a, b) => a.id - b.id);
  const seen = new Map(); // identical tiles (flat sea) are stored once
  const chunks = [];
  let size = 0;
  const entries = sorted.map((t) => {
    const hash = createHash('sha1').update(t.data).digest('hex');
    let at = seen.get(hash);
    if (at === undefined) { at = size; seen.set(hash, at); chunks.push(Buffer.from(t.data)); size += t.data.length; }
    return { id: t.id, offset: at, length: t.data.length };
  });
  const root = directory(entries);
  if (root.length > ROOT_MAX) throw new Error(`${path}: ${entries.length} tiles do not fit in one tile list`);
  const meta = gzipSync(Buffer.from(JSON.stringify(metadata ?? {})));
  const zooms = sorted.map((t) => t.z);
  const [w, s, e, n] = bounds;

  const h = Buffer.alloc(HEADER);
  h.write('PMTiles', 0, 'latin1');
  h.writeUInt8(3, 7);
  const u64 = [HEADER, root.length, HEADER + root.length, meta.length, HEADER + root.length + meta.length, 0,
    HEADER + root.length + meta.length, size, entries.length, entries.length, chunks.length];
  u64.forEach((v, i) => h.writeBigUInt64LE(BigInt(v), 8 + 8 * i));
  h.writeUInt8(1, 96); // clustered: tile data is in tile order
  h.writeUInt8(2, 97); // the lists are gzipped
  h.writeUInt8(tileCompression, 98);
  h.writeUInt8(tileType, 99);
  h.writeUInt8(Math.min(...zooms), 100);
  h.writeUInt8(Math.max(...zooms), 101);
  [w, s, e, n].forEach((v, i) => h.writeInt32LE(Math.round(v * 1e7), 102 + 4 * i));
  h.writeUInt8(Math.min(...zooms), 118);
  h.writeInt32LE(Math.round(((w + e) / 2) * 1e7), 119);
  h.writeInt32LE(Math.round(((s + n) / 2) * 1e7), 123);
  writeFileSync(path, Buffer.concat([h, root, meta, ...chunks]));
}

/** The four squares one zoom deeper than z/x/y. */
export const quarters = (z, x, y) => [[0, 0], [1, 0], [0, 1], [1, 1]].map(([dx, dy]) => ({ z: z + 1, x: 2 * x + dx, y: 2 * y + dy }));

/**
 * Split the piece for square z/x/y into its four quarters, written to `dir` as <z>-<x>-<y>.pmtiles. Every tile is
 * read back from the new file and compared with the original. A quarter with no tiles (open sea) writes no file.
 * @returns {Promise<{z:number, x:number, y:number, name:string, bytes:number, tiles:number}[]>}
 */
export async function splitPiece(file, { z, x, y }, dir) {
  const source = new FileSource(file);
  const out = [];
  try {
    const src = new PMTiles(source);
    const header = await src.getHeader();
    if (header.tileCompression > 1) throw new Error(`${file}: compressed tiles cannot be copied as they are`);
    const metadata = await src.getMetadata();
    let copied = 0;
    for (const q of quarters(z, x, y)) {
      const tiles = [];
      for (let tz = q.z; tz <= header.maxZoom; tz++) {
        const span = 2 ** (tz - q.z);
        for (let tx = q.x * span; tx < (q.x + 1) * span; tx++) for (let ty = q.y * span; ty < (q.y + 1) * span; ty++) {
          const t = await src.getZxy(tz, tx, ty);
          if (t?.data?.byteLength) tiles.push({ z: tz, x: tx, y: ty, data: new Uint8Array(t.data) });
        }
      }
      if (!tiles.length) continue;
      const name = `${q.z}-${q.x}-${q.y}.pmtiles`;
      const path = join(dir, name);
      writePmtiles(path, tiles, { tileType: header.tileType, tileCompression: header.tileCompression, bounds: tileBounds(q.z, q.x, q.y), metadata });
      const check = new FileSource(path);
      try {
        const made = new PMTiles(check);
        for (const t of tiles) {
          const got = await made.getZxy(t.z, t.x, t.y);
          if (!got || Buffer.compare(Buffer.from(got.data), Buffer.from(t.data)) !== 0) throw new Error(`${path}: tile ${t.z}/${t.x}/${t.y} differs from ${file}`);
        }
      } finally { await check.close(); }
      copied += tiles.length;
      out.push({ ...q, name, bytes: statSync(path).size, tiles: tiles.length });
    }
    // Every tile of the original has to be in one of the quarters (the original starts one zoom below its square).
    if (copied !== header.numAddressedTiles) throw new Error(`${file}: ${header.numAddressedTiles} tiles, but ${copied} copied`);
  } finally { await source.close(); }
  return out;
}
