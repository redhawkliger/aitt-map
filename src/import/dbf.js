/**
 * Read a shapefile's attribute table (.dbf): one object per row, in file order.
 *
 * Gives the same rows as shpjs's own reader, which makes a new text decoder and two copies of the bytes for every
 * cell: 0.6 s of a frozen page for a 10 MB county road file. Here the table is turned into text once.
 */

/** The text decoder a .cpg file asks for ("UTF-8", "1252", "ANSI 1252", "ISO-8859-1"); UTF-8 when it says nothing usable. */
function decoderFor(cpg) {
  const label = (cpg ?? '').trim();
  for (const name of [label, `windows-${/(\d+)$/.exec(label)?.[1]}`]) {
    try { if (name) return new TextDecoder(name); } catch { /* not a name the browser knows */ }
  }
  return new TextDecoder();
}
const tidy = (s) => (s.includes('\0') ? s.replaceAll('\0', '') : s).trim();
const value = {
  N: parseFloat, F: parseFloat, O: parseFloat,
  D: (s) => new Date(s.slice(0, 4), parseInt(s.slice(4, 6), 10) - 1, s.slice(6, 8)),
  L: (s) => /^[yt]$/i.test(s),
};

/**
 * @param {Uint8Array} bytes  the .dbf file
 * @param {string} [cpg]  the text of its .cpg file, which names the character set
 * @returns {object[]}
 */
export function readTable(bytes, cpg) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const decoder = decoderFor(cpg);
  const count = v.getUint32(4, true); const start = v.getUint16(8, true); const length = v.getUint16(10, true);
  // Plain ASCII means the same in every character set here, with one letter per byte: cut the cells out of one string.
  const plain = bytes.every((b) => b < 128) ? new TextDecoder('latin1').decode(bytes) : null;
  const cell = plain ? (a, b) => tidy(plain.slice(a, b)) : (a, b) => tidy(decoder.decode(bytes.subarray(a, b)));
  const columns = [];
  // Each column is described in 32 bytes; a carriage return ends the list. A row starts with a "deleted" mark (1 byte).
  for (let at = 32, from = 1; at + 32 <= start && bytes[at] !== 13; at += 32) {
    const to = from + bytes[at + 16];
    columns.push({ name: cell(at, at + 11), from, to, read: value[String.fromCharCode(bytes[at + 11])] });
    from = to;
  }
  const rows = [];
  for (let i = 0, at = start; i < count; i++, at += length) {
    const row = {};
    for (const c of columns) { const s = cell(at + c.from, at + c.to); row[c.name] = c.read ? c.read(s) : s; }
    rows.push(row);
  }
  return rows;
}
