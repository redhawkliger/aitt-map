import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { parseDbf } from 'shpjs';
import { readTable } from '../../src/import/dbf.js';

/** A small .dbf file: columns [name, type, length], rows of already-encoded cells. */
function table(columns, rows) {
  const enc = new TextEncoder();
  const start = 32 + 32 * columns.length + 1; const length = 1 + columns.reduce((n, c) => n + c[2], 0);
  const out = new Uint8Array(start + length * rows.length + 1).fill(32);
  const v = new DataView(out.buffer);
  out.fill(0, 0, start);
  out[0] = 3; v.setUint32(4, rows.length, true); v.setUint16(8, start, true); v.setUint16(10, length, true);
  columns.forEach(([name, type, len], i) => { out.set(enc.encode(name), 32 + i * 32); out[32 + i * 32 + 11] = type.charCodeAt(0); out[32 + i * 32 + 16] = len; });
  out[start - 1] = 13;
  rows.forEach((row, r) => { let at = start + r * length + 1; row.forEach((c, i) => { out.set(typeof c === 'string' ? enc.encode(c) : c, at); at += columns[i][2]; }); });
  out[out.length - 1] = 26;
  return out;
}
const COLUMNS = [['NAME', 'C', 12], ['LANES', 'N', 4], ['MILES', 'F', 8], ['BUILT', 'D', 8], ['OPEN', 'L', 1]];

describe('reading a shapefile table', () => {
  it('reads text, numbers, dates and yes/no, the same as the library it stands in for', () => {
    const file = table(COLUMNS, [['Main St', '  4', '1.25', '20240131', 'T'], ['', '', '', '', 'N'], ['A\0B', '-2', '1e3', '19991231', 'y']]);
    const rows = readTable(file);
    expect(rows[0]).toEqual({ NAME: 'Main St', LANES: 4, MILES: 1.25, BUILT: new Date(2024, 0, 31), OPEN: true });
    expect(rows).toEqual(parseDbf(file));
  });
  it('reads accented names in the character set the .cpg file names', () => {
    const utf8 = table(COLUMNS, [['Cañada Rd', '2', '1', '20240101', 'T'], ['Plain', '1', '1', '20240101', 'F']]);
    const latin = table(COLUMNS, [[[67, 97, 0xF1, 97, 100, 97], '2', '1', '20240101', 'T']]);
    for (const cpg of [undefined, '', 'UTF-8', ' utf-8\r\n', 'no such set']) {
      expect(readTable(utf8, cpg)[0].NAME, String(cpg)).toBe('Cañada Rd');
      expect(readTable(utf8, cpg), String(cpg)).toEqual(parseDbf(utf8, cpg));
    }
    for (const cpg of ['1252', 'ANSI 1252', 'ISO-8859-1', 'windows-1252']) {
      expect(readTable(latin, cpg)[0].NAME, cpg).toBe('Cañada');
      expect(readTable(latin, cpg), cpg).toEqual(parseDbf(latin, cpg));
    }
  });
  it('reads a table that is one part of a larger block of memory (as it is after unzipping)', () => {
    const file = table(COLUMNS, [['Main St', '4', '1', '20240131', 'T']]);
    const big = new Uint8Array(file.length + 200).fill(200); big.set(file, 77);
    expect(readTable(big.subarray(77, 77 + file.length))).toEqual(readTable(file));
  });
  it('an empty table has no rows', () => expect(readTable(table(COLUMNS, []))).toEqual([]));

  const roads = 'data/layers/test/sp/roads_sp.dbf';
  it.skipIf(!existsSync(roads))('gives every row of a real county road file exactly as the library does', () => {
    const file = new Uint8Array(readFileSync(roads));
    const rows = readTable(file);
    expect(rows.length).toBe(26480);
    expect(rows).toEqual(parseDbf(file));
  });
});
