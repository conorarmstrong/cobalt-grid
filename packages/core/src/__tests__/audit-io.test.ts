// @vitest-environment node
import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { exportToXlsxBytes, importFromCSV, importFromXlsx } from '../io-engine.js';
import type { ColumnDef, GridRow } from '../types.js';

function crc32(buf: Uint8Array): number {
  let crc = ~0;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let k = 0; k < 8; k++) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
  }
  return ~crc >>> 0;
}

interface TestEntry {
  name: string;
  data: Uint8Array;
  /** Pre-compressed bytes. When set the entry is written with method 8. */
  deflated?: Uint8Array;
}

function buildZip(entries: TestEntry[]): Uint8Array {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const e of entries) {
    const name = enc.encode(e.name);
    const body = e.deflated ?? e.data;
    const method = e.deflated ? 8 : 0;
    const crc = crc32(e.data);
    const local = new Uint8Array(30 + name.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(8, method, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, body.length, true);
    lv.setUint32(22, e.data.length, true);
    lv.setUint16(26, name.length, true);
    local.set(name, 30);
    const cen = new Uint8Array(46 + name.length);
    const cv = new DataView(cen.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(10, method, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, body.length, true);
    cv.setUint32(24, e.data.length, true);
    cv.setUint16(28, name.length, true);
    cv.setUint32(42, offset, true);
    cen.set(name, 46);
    parts.push(local, body);
    central.push(cen);
    offset += local.length + body.length;
  }
  const cdSize = central.reduce((n, c) => n + c.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);
  const all = [...parts, ...central, eocd];
  const out = new Uint8Array(all.reduce((n, p) => n + p.length, 0));
  let pos = 0;
  for (const p of all) {
    out.set(p, pos);
    pos += p.length;
  }
  return out;
}

const enc = (s: string): Uint8Array => new TextEncoder().encode(s);

function workbook(sheetXml: Uint8Array, deflated?: Uint8Array): Uint8Array {
  return buildZip([
    {
      name: 'xl/workbook.xml',
      data: enc('<workbook><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>'),
    },
    {
      name: 'xl/_rels/workbook.xml.rels',
      data: enc(
        '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>'
      ),
    },
    { name: 'xl/worksheets/sheet1.xml', data: sheetXml, deflated },
  ]);
}

describe('audit: XLSX import limits', () => {
  it('rejects a sparse sheet that would pad to a huge matrix', async () => {
    const xml =
      '<worksheet><sheetData>' +
      '<row r="1"><c r="XFD1"><v>1</v></c></row>' +
      '<row r="1048576"><c r="A1048576"><v>2</v></c></row>' +
      '</sheetData></worksheet>';
    await expect(importFromXlsx(workbook(enc(xml)))).rejects.toThrow(/too large/i);
  }, 60000);

  it('rejects an entry that inflates past the size limit', async () => {
    const big = new Uint8Array(300 * 1024 * 1024);
    const bytes = workbook(big, deflateRawSync(big, { level: 1 }));
    await expect(importFromXlsx(bytes)).rejects.toThrow(/too large/i);
  }, 60000);
});

describe('audit: duplicate headers', () => {
  it('CSV keeps columns that share a header', () => {
    const r = importFromCSV('Name,Name\nA,B');
    expect(r.headers).toEqual(['Name', 'Name_2']);
    expect(r.records).toEqual([{ Name: 'A', Name_2: 'B' }]);
  });

  it('XLSX gives three distinct keys for a, a, a_2', async () => {
    const cols = [
      { key: 'a', title: 'a' },
      { key: 'b', title: 'a' },
      { key: 'c', title: 'a_2' },
    ] as ColumnDef[];
    const rows = [{ id: '1', data: { a: 1, b: 2, c: 3 } }] as GridRow<Record<string, unknown>>[];
    const wb = await importFromXlsx(exportToXlsxBytes(rows, cols));
    const sheet = wb.sheets[0];
    expect(new Set(sheet.headers).size).toBe(3);
    expect(Object.values(sheet.rows[0])).toEqual([1, 2, 3]);
  });
});

describe('audit: _xHHHH_ round trip', () => {
  it('restores strings with chained escape-like sequences', async () => {
    const text = '_x0041_x0042_';
    const cols = [{ key: 't', title: 't' }] as ColumnDef[];
    const rows = [{ id: '1', data: { t: text } }] as GridRow<Record<string, unknown>>[];
    const wb = await importFromXlsx(exportToXlsxBytes(rows, cols));
    expect(wb.sheets[0].rows[0].t).toBe(text);
  });
});
