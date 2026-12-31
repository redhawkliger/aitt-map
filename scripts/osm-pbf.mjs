// A small reader for OpenStreetMap .osm.pbf files: nodes (with tags) and ways, block by block. Enough for
// scripts/build-controls.mjs; it skips relations and everything about who edited what.
// Format: https://wiki.openstreetmap.org/wiki/PBF_Format
import { openSync, readSync, closeSync, fstatSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { PbfReader as Pbf } from 'pbf';

function blob(buf) {
  let out = null;
  new Pbf(buf).readFields((tag, _, pbf) => {
    if (tag === 1) out = pbf.readBytes();
    else if (tag === 3) out = inflateSync(pbf.readBytes());
  }, null);
  if (!out) throw new Error('An OSM block uses a compression this reader does not know (only zlib)');
  return out;
}

/**
 * Read the file once, in order. onNodes(ids, lats, lons, tagsOf) is called per block of nodes: three arrays, and
 * tagsOf(i) gives node i's tags as an object, or null when it has none. onWay(id, refs, tags) per way.
 * Return false from onNodes or onWay to stop reading (e.g. once the nodes are done).
 */
export function readOsm(file, { onNodes, onWay }) {
  const fd = openSync(file, 'r');
  const size = fstatSync(fd).size;
  const head = Buffer.alloc(4);
  let at = 0;
  try {
    while (at < size) {
      readSync(fd, head, 0, 4, at); at += 4;
      const hbuf = Buffer.alloc(head.readUInt32BE(0));
      readSync(fd, hbuf, 0, hbuf.length, at); at += hbuf.length;
      const h = new Pbf(hbuf).readFields((tag, o, pbf) => { if (tag === 1) o.type = pbf.readString(); else if (tag === 3) o.size = pbf.readVarint(); }, {});
      const body = Buffer.alloc(h.size);
      readSync(fd, body, 0, h.size, at); at += h.size;
      if (h.type !== 'OSMData') continue;
      if (block(blob(body), onNodes, onWay) === false) return;
    }
  } finally { closeSync(fd); }
}

function block(buf, onNodes, onWay) {
  const b = new Pbf(buf).readFields((tag, o, pbf) => {
    if (tag === 1) pbf.readMessage((t, s, p) => { if (t === 1) s.push(p.readBytes()); }, o.strings);
    else if (tag === 2) o.groups.push(pbf.readBytes());
    else if (tag === 17) o.granularity = pbf.readVarint();
    else if (tag === 19) o.latOffset = pbf.readVarint(true);
    else if (tag === 20) o.lonOffset = pbf.readVarint(true);
  }, { strings: [], groups: [], granularity: 100, latOffset: 0, lonOffset: 0 });
  const text = new Array(b.strings.length);
  const str = (i) => (text[i] ??= Buffer.from(b.strings[i]).toString('utf8'));
  for (const g of b.groups) {
    let stop = false;
    new Pbf(g).readFields((tag, _, pbf) => {
      if (stop) return;
      if (tag === 2 && onNodes) {
        const d = pbf.readMessage((t, o, p) => {
          if (t === 1) p.readPackedSVarint(o.id); else if (t === 8) p.readPackedSVarint(o.lat);
          else if (t === 9) p.readPackedSVarint(o.lon); else if (t === 10) p.readPackedVarint(o.kv);
        }, { id: [], lat: [], lon: [], kv: [] });
        const n = d.id.length;
        const ids = new Float64Array(n); const lats = new Float64Array(n); const lons = new Float64Array(n);
        let [id, la, lo] = [0, 0, 0];
        for (let i = 0; i < n; i++) {
          id += d.id[i]; la += d.lat[i]; lo += d.lon[i];
          ids[i] = id; lats[i] = 1e-9 * (b.latOffset + b.granularity * la); lons[i] = 1e-9 * (b.lonOffset + b.granularity * lo);
        }
        // keys_vals: key, value, key, value, 0 for each node in turn. Remember where each node's run starts.
        let starts = null;
        const tagsOf = (i) => {
          if (!d.kv.length) return null;
          if (!starts) { starts = new Int32Array(n); let k = 0; for (let j = 0; j < n; j++) { starts[j] = k; while (d.kv[k] !== 0) k += 2; k++; } }
          let k = starts[i];
          if (d.kv[k] === 0) return null;
          const tags = {};
          for (; d.kv[k] !== 0; k += 2) tags[str(d.kv[k])] = str(d.kv[k + 1]);
          return tags;
        };
        if (onNodes(ids, lats, lons, tagsOf) === false) stop = true;
      } else if (tag === 3 && onWay) {
        const w = pbf.readMessage((t, o, p) => {
          if (t === 1) o.id = p.readVarint(); else if (t === 2) p.readPackedVarint(o.keys);
          else if (t === 3) p.readPackedVarint(o.vals); else if (t === 8) p.readPackedSVarint(o.refs);
        }, { id: 0, keys: [], vals: [], refs: [] });
        let ref = 0;
        for (let i = 0; i < w.refs.length; i++) { ref += w.refs[i]; w.refs[i] = ref; }
        const tags = {};
        for (let i = 0; i < w.keys.length; i++) tags[str(w.keys[i])] = str(w.vals[i]);
        if (onWay(w.id, w.refs, tags) === false) stop = true;
      }
    }, null);
    if (stop) return false;
  }
  return true;
}
