// @vitest-environment node
import { inflateRawSync, deflateRawSync } from 'node:zlib';
import { describe, expect, it, vi } from 'vitest';
import {
  detectDelimiter,
  exportToCSV,
  exportToHTML,
  exportToMarkdown,
  exportToTSV,
  exportToXlsxBytes,
  exportToXlsxStream,
  exportWorkbookToXlsxBytes,
  importFromCSV,
  importFromXlsx, exportToJSON,
} from '../index.js';
import type { ColumnDef, GridRow } from '../types.js';
import { ZipStreamWriter } from '../zip-writer.js';
import { xlsxLimits } from '../xlsx-read-kit.js';

/** Runs `fn` with lower reader limits, then puts them back */
async function withLimits(limits: Partial<typeof xlsxLimits>, fn: () => Promise<unknown>): Promise<void> {
  const old = { ...xlsxLimits };
  Object.assign(xlsxLimits, limits);
  try {
    await fn();
  } finally {
    Object.assign(xlsxLimits, old);
  }
}

type Rec = Record<string, unknown>;

const row = (id: string, data: Rec, extra: Partial<GridRow<Rec>> = {}): GridRow<Rec> => ({
  id,
  data,
  ...extra,
});

// ---------- independent ZIP reader used to verify structure ----------

interface ParsedEntry {
  name: string;
  method: number;
  crc: number;
  compSize: number;
  size: number;
  localOffset: number;
  data: Uint8Array;
}

function crcRef(buf: Uint8Array): number {
  let crc = ~0;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let k = 0; k < 8; k++) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
  }
  return ~crc >>> 0;
}

function parseZip(bytes: Uint8Array): Map<string, ParsedEntry> {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const eocd = bytes.length - 22;
  expect(v.getUint32(eocd, true)).toBe(0x06054b50);
  const count = v.getUint16(eocd + 10, true);
  expect(v.getUint16(eocd + 8, true)).toBe(count);
  const cdSize = v.getUint32(eocd + 12, true);
  const cdOff = v.getUint32(eocd + 16, true);
  expect(cdOff + cdSize).toBe(eocd);
  const out = new Map<string, ParsedEntry>();
  let p = cdOff;
  for (let i = 0; i < count; i++) {
    expect(v.getUint32(p, true)).toBe(0x02014b50);
    const method = v.getUint16(p + 10, true);
    const crc = v.getUint32(p + 16, true);
    const compSize = v.getUint32(p + 20, true);
    const size = v.getUint32(p + 24, true);
    const nl = v.getUint16(p + 28, true);
    const localOffset = v.getUint32(p + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nl));
    // local header must agree with central directory
    expect(v.getUint32(localOffset, true)).toBe(0x04034b50);
    expect(v.getUint32(localOffset + 14, true)).toBe(crc);
    expect(v.getUint32(localOffset + 18, true)).toBe(compSize);
    expect(v.getUint32(localOffset + 22, true)).toBe(size);
    const lnl = v.getUint16(localOffset + 26, true);
    expect(new TextDecoder().decode(bytes.subarray(localOffset + 30, localOffset + 30 + lnl))).toBe(name);
    const start = localOffset + 30 + lnl + v.getUint16(localOffset + 28, true);
    const body = bytes.subarray(start, start + compSize);
    const data = method === 8 ? new Uint8Array(inflateRawSync(body)) : body;
    out.set(name, { name, method, crc, compSize, size, localOffset, data });
    p += 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  expect(p).toBe(eocd);
  return out;
}

const text = (e: ParsedEntry | undefined): string => new TextDecoder().decode(e?.data);

const cols: ColumnDef<Rec>[] = [
  { key: 'name', title: 'Name', width: 140 },
  { key: 'qty', title: 'Qty', dataType: 'number', decimals: 0 },
  { key: 'price', title: 'Price', dataType: 'currency', currency: 'EUR', decimals: 2, width: 90 },
  { key: 'pct', title: 'Share', dataType: 'percent', decimals: 1 },
  { key: 'when', title: 'When', dataType: 'date' },
  { key: 'ok', title: 'OK', dataType: 'boolean' },
  { key: 'total', title: 'Total' },
];

describe('XLSX writer structure', () => {
  const rows = [
    row('1', { name: 'Alpha', qty: 3, price: 9.5, pct: 0.256, when: new Date('2024-03-05T00:00:00Z'), ok: true, total: null }, {
      formulas: { total: '=B2*C2' },
    }),
    row('2', { name: 'Beta', qty: 4, price: 2, pct: 0.5, when: '2024-12-31', ok: false, total: '=B3*C3' }),
  ];

  it('produces a well formed stored ZIP with all required parts and correct CRCs', () => {
    const bytes = exportToXlsxBytes(rows, cols, { sheetName: 'Data' });
    expect([...bytes.subarray(0, 4)]).toEqual([0x50, 0x4b, 0x03, 0x04]);
    const zip = parseZip(bytes);
    for (const part of [
      '[Content_Types].xml',
      '_rels/.rels',
      'docProps/core.xml',
      'docProps/app.xml',
      'xl/workbook.xml',
      'xl/_rels/workbook.xml.rels',
      'xl/styles.xml',
      'xl/sharedStrings.xml',
      'xl/worksheets/sheet1.xml',
    ]) {
      expect(zip.has(part), part).toBe(true);
    }
    for (const e of zip.values()) {
      expect(e.method).toBe(0);
      expect(e.size).toBe(e.data.length);
      expect(e.crc, e.name).toBe(crcRef(e.data));
    }
    expect(zip.get('[Content_Types].xml')?.name).toBe('[Content_Types].xml');
    const ct = text(zip.get('[Content_Types].xml'));
    expect(ct).toContain('/xl/styles.xml');
    expect(ct).toContain('/xl/sharedStrings.xml');
    expect(ct).toContain('/docProps/core.xml');
    const rels = text(zip.get('xl/_rels/workbook.xml.rels'));
    expect(rels).toContain('worksheets/sheet1.xml');
    expect(rels).toContain('Target="styles.xml"');
    expect(rels).toContain('Target="sharedStrings.xml"');
  });

  it('emits styles, widths, freeze pane, formulas and number formats', () => {
    const zip = parseZip(exportToXlsxBytes(rows, cols, { sheetName: 'Data', autoFilter: true }));
    const sheet = text(zip.get('xl/worksheets/sheet1.xml'));
    const styles = text(zip.get('xl/styles.xml'));
    expect(sheet).toContain('state="frozen"');
    expect(sheet).toContain('<autoFilter ref="A1:G3"/>');
    // Grid row 1 is worksheet row 2 (row 1 is the header), so references move down one
    expect(sheet).toContain('<f>B3*C3</f>');
    expect(sheet).toContain('<f>B4*C4</f>');
    expect(sheet).toMatch(/<col min="1" max="1" width="19.29" customWidth="1"\/>/);
    expect(sheet).toContain('t="b"');
    expect(styles).toContain('formatCode="&quot;€&quot;#,##0.00"');
    expect(styles).toContain('formatCode="0.0%"');
    expect(styles).toContain('formatCode="yyyy-mm-dd"');
    expect(styles).toContain('<b/>');
    expect(styles).toContain('FFD9E1F2');
    expect(text(zip.get('xl/workbook.xml'))).toContain('_xlnm._FilterDatabase');
    // 2024-03-05 is serial 45356
    expect(sheet).toContain('<v>45356</v>');
    // 2024-12-31 string in a date column is converted to a serial
    expect(sheet).toContain('<v>45657</v>');
  });

  it('keeps the legacy positional sheetName and truncates to 31 chars', () => {
    const zip = parseZip(exportToXlsxBytes(rows, cols, { sheetName: 'x'.repeat(40) }));
    expect(text(zip.get('xl/workbook.xml'))).toContain(`name="${'x'.repeat(31)}"`);
  });

  it('writes cached formula values from the callback', () => {
    const bytes = exportToXlsxBytes(rows, cols, {
      formulaValue: (r, _c, f) => (f === '=B2*C2' ? 28.5 : r.id === '2' ? 'n/a' : undefined),
    });
    const sheet = text(parseZip(bytes).get('xl/worksheets/sheet1.xml'));
    expect(sheet).toContain('<f>B3*C3</f><v>28.5</v>');
    expect(sheet).toContain('t="str"><f>B4*C4</f><v>n/a</v>');
  });

  it('escapes XML and control characters', () => {
    const r = [row('1', { name: 'a<b>&"\'\u0001\u000b_x0041_ z', qty: 1 })];
    const zip = parseZip(exportToXlsxBytes(r, cols.slice(0, 2)));
    const sst = text(zip.get('xl/sharedStrings.xml'));
    expect(sst).toContain('a&lt;b&gt;&amp;"\'_x0001__x000B__x005F_x0041_ z');
    // no raw control characters remain anywhere
    for (const e of zip.values()) {
      // eslint-disable-next-line no-control-regex
      expect(text(e)).not.toMatch(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/);
    }
  });

  it('skips detail and loading rows and flags group rows', () => {
    const r = [
      row('g', {}, { kind: 'group', groupValue: 'EMEA', groupChildCount: 2, depth: 0 }),
      row('a', { name: 'A', qty: 1 }, { depth: 1 }),
      row('d', { name: 'DETAIL' }, { kind: 'detail' }),
      row('l', { name: 'LOADING' }, { kind: 'loading' }),
    ];
    const zip = parseZip(exportToXlsxBytes(r, cols.slice(0, 2)));
    const sheet = text(zip.get('xl/worksheets/sheet1.xml'));
    expect(sheet).toContain('<row r="3" outlineLevel="1">');
    expect(sheet).not.toContain('r="4"');
    expect(sheet).toContain('outlineLevelRow="1"');
    expect(text(zip.get('xl/sharedStrings.xml'))).toContain('EMEA (2)');
    expect(text(zip.get('xl/sharedStrings.xml'))).not.toContain('DETAIL');
  });

  it('deduplicates and sanitizes sheet names', () => {
    const bytes = exportWorkbookToXlsxBytes([
      { name: 'A:B', rows: [], columns: [] },
      { name: 'a_b', rows: [], columns: [] },
      { name: '', rows: [], columns: [] },
    ]);
    const wb = text(parseZip(bytes).get('xl/workbook.xml'));
    expect(wb).toContain('name="A_B"');
    expect(wb).toContain('name="a_b (2)"');
    expect(wb).toContain('name="Sheet3"');
  });

  it('compress option yields valid DEFLATE entries with matching CRCs', () => {
    const many = Array.from({ length: 400 }, (_, i) =>
      row(String(i), { name: `Row number ${i % 7}`, qty: i, price: i / 3, pct: 0.1, when: '2024-01-02', ok: i % 2 === 0 })
    );
    const stored = exportToXlsxBytes(many, cols);
    const packed = exportToXlsxBytes(many, cols, { compress: true });
    expect(packed.length).toBeLessThan(stored.length);
    const a = parseZip(stored);
    const b = parseZip(packed);
    expect([...b.values()].some((e) => e.method === 8)).toBe(true);
    for (const [name, e] of b) {
      expect(e.crc, name).toBe(crcRef(e.data));
    }
    for (const name of ['xl/worksheets/sheet1.xml', 'xl/sharedStrings.xml', 'xl/styles.xml']) {
      expect(text(b.get(name))).toBe(text(a.get(name)));
    }
  });

  it('deflate handles incompressible and tiny inputs', () => {
    const noise = Array.from({ length: 300 }, (_, i) =>
      row(String(i), { name: Math.random().toString(36).repeat(3) + i })
    );
    const zip = parseZip(exportToXlsxBytes(noise, cols.slice(0, 1), { compress: true }));
    for (const e of zip.values()) expect(e.crc).toBe(crcRef(e.data));
  });
});

describe('XLSX round trip', () => {
  it('writes two sheets and reads them back with types, dates and formulas', async () => {
    const mixed: GridRow<Rec>[] = [
      row('1', { name: 'Alpha', qty: 3, price: 9.5, pct: 0.256, when: new Date('2024-03-05T00:00:00Z'), ok: true, total: null }, {
        formulas: { total: '=B2*C2' },
      }),
      row('2', { name: '  padded \n line  ', qty: -4, price: 2, pct: 0.5, when: '2024-12-31T13:45:30', ok: false, total: '=B3*C3' }),
      row('3', { name: 'café ☃ 😀', qty: null, price: undefined, pct: 0, when: null, ok: null, total: 'plain' }),
    ];
    const other = [row('x', { k: 'v1', n: 1.5 }), row('y', { k: 'v1', n: 2 })];
    const bytes = exportWorkbookToXlsxBytes<Rec>(
      [
        {
          name: 'Main',
          rows: mixed,
          columns: cols,
          formulaValue: (_r, _c, f) => (f === '=B2*C2' ? 28.5 : undefined),
        },
        { name: 'Other & more', rows: other, columns: [{ key: 'k', title: 'K' }, { key: 'n', title: 'N' }] },
      ],
      { compress: true }
    );
    const wb = await importFromXlsx(bytes);
    expect(wb.sheets.map((s) => s.name)).toEqual(['Main', 'Other & more']);

    const main = wb.sheets[0];
    expect(main.headers).toEqual(['Name', 'Qty', 'Price', 'Share', 'When', 'OK', 'Total']);
    expect(main.rows).toHaveLength(3);
    expect(main.rows[0]).toEqual({
      Name: 'Alpha',
      Qty: 3,
      Price: 9.5,
      Share: 0.256,
      When: '2024-03-05',
      OK: true,
      Total: 28.5,
    });
    expect(main.rows[1].Name).toBe('  padded \n line  ');
    expect(main.rows[1].Qty).toBe(-4);
    expect(main.rows[1].When).toBe('2024-12-31T13:45:30');
    expect(main.rows[1].OK).toBe(false);
    expect(main.rows[1].Total).toBe('=B3*C3');
    expect(main.rows[2].Name).toBe('café ☃ 😀');
    expect(main.rows[2].Qty).toBeNull();
    expect(main.rows[2].When).toBeNull();
    expect(main.rows[2].Total).toBe('plain');
    expect(main.matrix[0][0]).toBe('Name');
    expect(main.matrix).toHaveLength(4);

    const o = wb.sheets[1];
    expect(o.rows).toEqual([
      { K: 'v1', N: 1.5 },
      { K: 'v1', N: 2 },
    ]);
  });

  it('round trips stored (uncompressed) files and honours options', async () => {
    const bytes = exportWorkbookToXlsxBytes<Rec>([
      { name: 'One', rows: [row('1', { a: 1 })], columns: [{ key: 'a', title: 'A' }] },
      { name: 'Two', rows: [row('1', { a: 'z' })], columns: [{ key: 'a', title: 'A' }] },
    ]);
    const pick = await importFromXlsx(bytes, { sheet: 'two' });
    expect(pick.sheets).toHaveLength(1);
    expect(pick.sheets[0].rows).toEqual([{ A: 'z' }]);
    const byIndex = await importFromXlsx(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, { sheet: 0 });
    expect(byIndex.sheets[0].name).toBe('One');
    const raw = await importFromXlsx(bytes, { headerRow: false, sheet: 0 });
    expect(raw.sheets[0].headers).toEqual(['col_0']);
    expect(raw.sheets[0].rows).toEqual([{ col_0: 'A' }, { col_0: 1 }]);
    await expect(importFromXlsx(bytes, { sheet: 'nope' })).rejects.toThrow(/Sheet "nope" not found/);
  });

  it('reads a hand built workbook with inline strings, errors, booleans and custom date formats', async () => {
    const enc = new TextEncoder();
    const files: Record<string, string> = {
      'xl/workbook.xml':
        '<workbook xmlns:r="r"><workbookPr date1904="1"/><sheets><sheet name="S" sheetId="1" r:id="rId9"/></sheets></workbook>',
      'xl/_rels/workbook.xml.rels':
        '<Relationships><Relationship Target="/xl/worksheets/s.xml" Id="rId9" Type="x"/></Relationships>',
      'xl/styles.xml':
        '<styleSheet><numFmts count="2"><numFmt numFmtId="170" formatCode="dd/mm/yyyy"/><numFmt numFmtId="171" formatCode="0.00&quot;d&quot;"/></numFmts>' +
        '<cellXfs count="4"><xf numFmtId="0"/><xf numFmtId="170"/><xf numFmtId="171"/><xf numFmtId="14"/></cellXfs></styleSheet>',
      'xl/worksheets/s.xml':
        '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><r><t>Hel</t></r><r><t>lo</t></r></is></c><c r="B1" t="str"><v>X</v></c></row>' +
        '<row r="3"><c r="A3" s="1"><v>1</v></c><c r="B3" s="2"><v>5</v></c><c r="C3" t="e"><v>#DIV/0!</v></c><c r="D3" t="b"><v>1</v></c><c r="E3" s="3"><v>0.5</v></c></row></sheetData></worksheet>',
    };
    const bytes = storedZip(Object.entries(files).map(([name, c]) => ({ name, data: enc.encode(c) })));
    const wb = await importFromXlsx(bytes);
    const m = wb.sheets[0].matrix;
    expect(m[0].slice(0, 2)).toEqual(['Hello', 'X']);
    expect(m[1].every((v) => v === null)).toBe(true);
    // 1904 system: serial 1 is 1904-01-02
    expect(m[2][0]).toBe('1904-01-02');
    expect(m[2][1]).toBe(5);
    expect(m[2][2]).toBe('#DIV/0!');
    expect(m[2][3]).toBe(true);
    expect(m[2][4]).toBe('12:00:00');
  });

  it('warns about out of bounds cells, an unclosed cell and a missing sheet part', async () => {
    const enc = new TextEncoder();
    const book = (sheet: string | null): Uint8Array => {
      const files: Record<string, string> = {
        'xl/workbook.xml': '<workbook><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>',
        'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Target="worksheets/s.xml" Type="x"/></Relationships>',
      };
      if (sheet !== null) files['xl/worksheets/s.xml'] = sheet;
      return storedZip(Object.entries(files).map(([name, c]) => ({ name, data: enc.encode(c) })));
    };
    const clean = await importFromXlsx(book('<worksheet><sheetData><row r="1"><c r="A1" t="str"><v>x</v></c></row></sheetData></worksheet>'));
    expect(clean.warnings).toEqual([]);
    const oob = await importFromXlsx(book('<worksheet><sheetData><row r="1"><c r="A1" t="str"><v>x</v></c><c r="XFE1"><v>1</v></c><c r="A1048577"><v>1</v></c></row></sheetData></worksheet>'));
    expect(oob.warnings).toHaveLength(1);
    expect(oob.warnings[0].message).toMatch(/2 cells outside the sheet bounds/);
    const open = await importFromXlsx(book('<worksheet><sheetData><row r="1"><c r="B1"><v>2</v></row><row r="2"><c r="A2"><v>3</v></row></sheetData></worksheet>'));
    expect(open.warnings.some((w) => /no closing tag/.test(w.message))).toBe(true);
    const missing = await importFromXlsx(book(null));
    expect(missing.warnings[0].message).toMatch(/missing/);
  });

  it('reports cut cells and rows once through onTruncate', async () => {
    const calls: unknown[] = [];
    exportToXlsxBytes([row('1', { a: 'x'.repeat(40000) }), row('2', { a: 'ok' })], [{ key: 'a', title: 'A' }], {
      onTruncate: (i) => calls.push(i),
    });
    expect(calls).toEqual([{ rowsDropped: 0, cellsTruncated: 1 }]);
    calls.length = 0;
    exportToXlsxBytes([row('1', { a: 'ok' })], [{ key: 'a', title: 'A' }], { onTruncate: (i) => calls.push(i) });
    expect(calls).toEqual([]);

    function* many(): Generator<GridRow<Rec>> {
      for (let i = 0; i < 1048576 + 3; i++) yield row(String(i), { a: 1 });
    }
    for await (const _chunk of exportToXlsxStream(many(), [{ key: 'a', title: 'A' }], { onTruncate: (i) => calls.push(i) })) void _chunk;
    expect(calls).toEqual([{ rowsDropped: 4, cellsTruncated: 0 }]);
  }, 60000);

  it('rejects non zip input', async () => {
    await expect(importFromXlsx(new Uint8Array(40))).rejects.toThrow(/Invalid XLSX/);
  });
});

/** Tiny independent stored ZIP writer for fixtures. */
function storedZip(files: Array<{ name: string; data: Uint8Array }>): Uint8Array {
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let off = 0;
  for (const f of files) {
    const nb = new TextEncoder().encode(f.name);
    const crc = crcRef(f.data);
    const lh = new Uint8Array(30 + nb.length);
    const lv = new DataView(lh.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, f.data.length, true);
    lv.setUint32(22, f.data.length, true);
    lv.setUint16(26, nb.length, true);
    lh.set(nb, 30);
    const ch = new Uint8Array(46 + nb.length);
    const cv = new DataView(ch.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, f.data.length, true);
    cv.setUint32(24, f.data.length, true);
    cv.setUint16(28, nb.length, true);
    cv.setUint32(42, off, true);
    ch.set(nb, 46);
    parts.push(lh, f.data);
    central.push(ch);
    off += lh.length + f.data.length;
  }
  const csize = central.reduce((s, c) => s + c.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, csize, true);
  ev.setUint32(16, off, true);
  const all = [...parts, ...central, eocd];
  const out = new Uint8Array(all.reduce((s, p) => s + p.length, 0));
  let p = 0;
  for (const a of all) {
    out.set(a, p);
    p += a.length;
  }
  return out;
}

describe('CSV', () => {
  it('parses quoted fields with embedded newlines, doubled quotes and CRLF', () => {
    const csv = 'a,b\r\n"line1\nline2","he said ""hi"""\r\n"x,y",\r\n';
    const r = importFromCSV(csv);
    expect(r.headers).toEqual(['a', 'b']);
    expect(r.records).toEqual([
      { a: 'line1\nline2', b: 'he said "hi"' },
      { a: 'x,y', b: '' },
    ]);
  });

  it('strips a BOM and handles bare CR and a missing final newline', () => {
    expect(importFromCSV('﻿a,b\r1,2').records).toEqual([{ a: '1', b: '2' }]);
    expect(importFromCSV('﻿a,b\n1,2').headers).toEqual(['a', 'b']);
  });

  it('keeps a trailing quoted empty field and handles hasHeaders false', () => {
    const r = importFromCSV('1,""', { hasHeaders: false });
    expect(r.headers).toEqual(['col_0', 'col_1']);
    expect(r.records).toEqual([{ col_0: '1', col_1: '' }]);
  });

  it('warns about extra cells and an unterminated quote', () => {
    const extra = importFromCSV('a,b\n1,2,3\n4,5');
    expect(extra.records).toEqual([{ a: '1', b: '2' }, { a: '4', b: '5' }]);
    expect(extra.warnings).toEqual([{ row: 2, message: expect.stringMatching(/1 extra cell was dropped/) }]);
    const open = importFromCSV('a,b\n1,"oops\n2,3\n4,5');
    expect(open.records).toHaveLength(1);
    expect(open.warnings).toEqual([{ row: 2, message: expect.stringMatching(/no closing quote/) }]);
    expect(importFromCSV('a,b\n1,2').warnings).toEqual([]);
  });

  it('infers decimal comma numbers when asked', () => {
    const r = importFromCSV('a;b;c;d\n"1,5";"1.234,50";1.234;-0,5', { delimiter: ';', inferTypes: true, decimal: ',' });
    expect(r.records[0]).toEqual({ a: 1.5, b: 1234.5, c: 1234, d: -0.5 });
    const dot = importFromCSV('a\n1.234', { inferTypes: true });
    expect(dot.records[0].a).toBe(1.234);
  });

  it('treats a mid-field quote literally', () => {
    expect(importFromCSV('a\n5" pipe').records[0].a).toBe('5" pipe');
  });

  it('auto-detects delimiters', () => {
    expect(detectDelimiter('a;b;c\n1;2;3')).toBe(';');
    expect(detectDelimiter('a\tb\tc\n1\t2\t3')).toBe('\t');
    expect(detectDelimiter('a|b|c\n1|2|3')).toBe('|');
    expect(detectDelimiter('a,b,c\n1,2,3')).toBe(',');
    expect(detectDelimiter('"a;b",c\n"1;2",3')).toBe(',');
    expect(detectDelimiter('single')).toBe(',');
    const r = importFromCSV('x;y\n1,5;2', { delimiter: 'auto' });
    expect(r.delimiter).toBe(';');
    expect(r.records).toEqual([{ x: '1,5', y: '2' }]);
  });

  it('infers types only when asked', () => {
    const csv = 'n,b,d,s,z\n12.5,TRUE,2024-01-02,hello,007\n-3,false,2024-01-02T10:00:00Z,,1e3';
    expect(importFromCSV(csv).records[0].n).toBe('12.5');
    const r = importFromCSV(csv, { inferTypes: true });
    expect(r.records[0].n).toBe(12.5);
    expect(r.records[0].b).toBe(true);
    expect(r.records[0].d).toEqual(new Date('2024-01-02T00:00:00Z'));
    expect(r.records[0].s).toBe('hello');
    expect(r.records[0].z).toBe('007');
    expect(r.records[1].n).toBe(-3);
    expect(r.records[1].b).toBe(false);
    expect(r.records[1].s).toBe('');
    expect(r.records[1].z).toBe(1000);
  });

  it('exports with BOM and formula injection guard', () => {
    const c: ColumnDef<Rec>[] = [{ key: 'a', title: '=Title' }, { key: 'n', title: 'N' }];
    const r = [
      row('1', { a: '=SUM(A1)', n: -5 }),
      row('2', { a: '+1', n: 2 }),
      row('3', { a: '-x', n: 3 }),
      row('4', { a: '@cmd', n: 4 }),
      row('5', { a: 'safe', n: 5 }),
    ];
    const plain = exportToCSV(r, c, { sanitizeFormulas: false });
    expect(plain.startsWith('=Title,N\r\n=SUM(A1),-5')).toBe(true);
    const safe = exportToCSV(r, c, { sanitizeFormulas: true, bom: true });
    expect(safe.charCodeAt(0)).toBe(0xfeff);
    const lines = safe.slice(1).split('\r\n');
    expect(lines[0]).toBe("'=Title,N");
    expect(lines[1]).toBe("'=SUM(A1),-5");
    expect(lines[2]).toBe("'+1,2");
    expect(lines[3]).toBe("'-x,3");
    expect(lines[4]).toBe("'@cmd,4");
    expect(lines[5]).toBe('safe,5');
  });

  it('round trips awkward text through export and import', () => {
    const c: ColumnDef<Rec>[] = [{ key: 'a', title: 'A, "x"' }, { key: 'b', title: 'B' }];
    const r = [row('1', { a: 'multi\nline', b: 'q"uote' }), row('2', { a: ';', b: '\t' })];
    for (const d of [',', ';', '\t', '|']) {
      const parsed = importFromCSV(exportToCSV(r, c, { delimiter: d, sanitizeFormulas: false }), { delimiter: d });
      expect(parsed.headers).toEqual(['A, "x"', 'B']);
      expect(parsed.records).toEqual([
        { 'A, "x"': 'multi\nline', B: 'q"uote' },
        { 'A, "x"': ';', B: '\t' },
      ]);
    }
    expect(exportToTSV(r, c)).toContain('\t');
  });

  it('skips detail and loading rows', () => {
    const c: ColumnDef<Rec>[] = [{ key: 'a', title: 'A' }];
    const r = [row('1', { a: 1 }), row('2', { a: 2 }, { kind: 'detail' }), row('3', { a: 3 }, { kind: 'loading' })];
    expect(exportToCSV(r, c)).toBe('A\r\n1');
  });
});

describe('Markdown and HTML', () => {
  const c: ColumnDef<Rec>[] = [
    { key: 'a', title: 'Name|x', align: 'left' },
    { key: 'p', title: 'Price', dataType: 'currency', align: 'right' },
    { key: 'c', title: 'Mid', align: 'center' },
  ];
  const r = [
    row('1', { a: 'a|b\nc', p: 5, c: '<b>&</b>' }),
    row('2', { a: 'skip' }, { kind: 'detail' }),
    row('g', {}, { kind: 'group', groupValue: 'Grp', groupChildCount: 1 }),
  ];

  it('renders a GitHub table', () => {
    const md = exportToMarkdown(r, c).split('\n');
    expect(md[0]).toBe('| Name\\|x | Price | Mid |');
    expect(md[1]).toBe('| --- | ---: | :---: |');
    expect(md[2]).toBe('| a\\|b<br>c | $5.00 | &lt;b&gt;&&lt;/b&gt; |');
    expect(md[3]).toBe('| **Grp (1)** |  |  |');
    expect(md).toHaveLength(4);
    expect(exportToMarkdown(r.slice(0, 1), c, { formatted: false })).toContain('| a\\|b<br>c | 5 |');
  });

  it('renders an escaped HTML table', () => {
    const html = exportToHTML(r, c);
    expect(html.startsWith('<table>\n<thead>')).toBe(true);
    expect(html).toContain('<th style="text-align:left">Name|x</th>');
    expect(html).toContain('<td>a|b<br>c</td>'.replace('<td>', '<td style="text-align:left">'));
    expect(html).toContain('&lt;b&gt;&amp;&lt;/b&gt;');
    expect(html).not.toContain('<b>&</b>');
    expect(html).toContain('<strong>Grp (1)</strong>');
    expect(html).not.toContain('skip');
    expect(html.endsWith('</table>')).toBe(true);
  });
});

describe('XLSX limits, duplicate headers and escapes', () => {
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
      const big = new Uint8Array(2 * 1024 * 1024);
      const bytes = workbook(big, deflateRawSync(big, { level: 1 }));
      await withLimits({ partBytes: 1024 * 1024 }, () => expect(importFromXlsx(bytes)).rejects.toThrow(/too large/i));
    });

    it('keeps the real limits at 256 MiB a part and 512 MiB in all', async () => {
      expect(xlsxLimits).toEqual({ partBytes: 256 * 1024 * 1024, totalBytes: 512 * 1024 * 1024 });
      // A part that declares 300 MiB is refused before it is inflated
      const zip = buildZip([{ name: 'xl/workbook.xml', data: enc('x'), deflated: deflateRawSync(enc('x')) }]);
      const at = zip.findIndex((_, i) => i + 4 <= zip.length && new DataView(zip.buffer, zip.byteOffset).getUint32(i, true) === 0x02014b50);
      new DataView(zip.buffer, zip.byteOffset).setUint32(at + 24, 300 * 1024 * 1024, true);
      await expect(importFromXlsx(zip)).rejects.toThrow(/too large to read/);
    });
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
});

describe('export and import review fixes', () => {
  type Rec = Record<string, unknown>;

  const row = (id: string, data: Rec): GridRow<Rec> => ({ id, data });

  function unzip(bytes: Uint8Array): Map<string, string> {
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const eocd = bytes.length - 22;
    const count = v.getUint16(eocd + 10, true);
    let p = v.getUint32(eocd + 16, true);
    const out = new Map<string, string>();
    for (let i = 0; i < count; i++) {
      const method = v.getUint16(p + 10, true);
      const compSize = v.getUint32(p + 20, true);
      const nl = v.getUint16(p + 28, true);
      const local = v.getUint32(p + 42, true);
      const name = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nl));
      const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
      const body = bytes.subarray(start, start + compSize);
      const data = method === 8 ? new Uint8Array(inflateRawSync(body)) : body;
      out.set(name, new TextDecoder().decode(data));
      p += 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
    }
    return out;
  }

  const sheetOf = (bytes: Uint8Array): string => unzip(bytes).get('xl/worksheets/sheet1.xml') ?? '';
  const merges = (sheet: string): string[] => [...sheet.matchAll(/<mergeCell ref="([^"]+)"/g)].map((m) => m[1]);

  const PNG =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

  describe('merged cells', () => {
    it('does not overlap a colSpan with a column an earlier rowSpan covers', () => {
      const cols: ColumnDef<Rec>[] = [
        { key: 'a', title: 'A', colSpan: (r) => (r.id === '2' ? 2 : 1) },
        { key: 'b', title: 'B', rowSpan: (r) => (r.id === '1' ? 3 : 1) },
      ];
      const rows = [1, 2, 3].map((n) => row(String(n), { a: `a${n}`, b: `b${n}` }));
      const found = merges(sheetOf(exportToXlsxBytes(rows, cols, { mergeCells: true })));
      expect(found).toEqual(['B2:B4']);
    });

    it('never lets a rowSpan run across a group row, and keeps every data cell', async () => {
      const cols: ColumnDef<Rec>[] = [
        { key: 'a', title: 'A', rowSpan: (r) => (r.id === '1' ? 2 : 1) },
        { key: 'b', title: 'B' },
      ];
      const group = { id: 'g', kind: 'group', data: {}, depth: 0, groupValue: 'G' } as unknown as GridRow<Rec>;
      const rows = [row('1', { a: 'one', b: 1 }), group, row('2', { a: 'two', b: 2 }), row('3', { a: 'three', b: 3 })];
      const bytes = exportToXlsxBytes(rows, cols, { mergeCells: true });
      expect(merges(sheetOf(bytes))).toEqual([]);
      const back = await importFromXlsx(bytes);
      expect(back.sheets[0].matrix.map((r) => r[0])).toEqual(['A', 'one', 'G', 'two', 'three']);
    });

    it('still merges a rowSpan that stays inside one run of data rows', () => {
      const cols: ColumnDef<Rec>[] = [{ key: 'a', title: 'A', rowSpan: (r) => (r.id === '2' ? 5 : 1) }];
      const group = { id: 'g', kind: 'group', data: {}, depth: 0, groupValue: 'G' } as unknown as GridRow<Rec>;
      const rows = [group, row('2', { a: 'x' }), row('3', { a: 'y' }), row('4', { a: 'z' })];
      expect(merges(sheetOf(exportToXlsxBytes(rows, cols, { mergeCells: true })))).toEqual(['A3:A5']);
    });
  });

  describe('XLSX import formulas', () => {
    it('reads a formula that has a cached value', async () => {
      const r = row('1', { a: 2, b: null });
      r.formulas = { b: '=A1*3' };
      const cols: ColumnDef<Rec>[] = [
        { key: 'a', title: 'A' },
        { key: 'b', title: 'B' },
      ];
      const bytes = exportToXlsxBytes([r], cols, { formulaValue: () => 6 });
      expect(sheetOf(bytes)).toContain('<v>6</v>');
      expect((await importFromXlsx(bytes)).sheets[0].rows[0].B).toBe(6);
      expect((await importFromXlsx(bytes, { formulas: 'values' })).sheets[0].rows[0].B).toBe(6);
      const back = await importFromXlsx(bytes, { formulas: 'text' });
      expect(back.sheets[0].rows[0].B).toBe('=A1*3');
    });

    it('returns formula text by default when the file holds no cached value', async () => {
      const r = row('1', { a: 2, b: null });
      r.formulas = { b: '=A1*3' };
      const cols: ColumnDef<Rec>[] = [
        { key: 'a', title: 'A' },
        { key: 'b', title: 'B' },
      ];
      const back = await importFromXlsx(exportToXlsxBytes([r], cols));
      expect(back.sheets[0].rows[0].B).toBe('=A1*3');
    });

    it('keeps the cached value of a shared formula child with an empty body', async () => {
      const xml =
        '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>H</t></is></c></row>' +
        '<row r="2"><c r="A2"><f t="shared" ref="A2:A3" si="0">1+1</f><v>2</v></c></row>' +
        '<row r="3"><c r="A3"><f t="shared" si="0"/><v>5</v></c></row></sheetData></worksheet>';
      const bytes = minimalXlsx(xml);
      expect((await importFromXlsx(bytes)).sheets[0].matrix.map((r) => r[0])).toEqual(['H', 2, 5]);
      const back = await importFromXlsx(bytes, { formulas: 'text' });
      expect(back.sheets[0].matrix.map((r) => r[0])).toEqual(['H', '=1+1', 5]);
    });
  });

  /** A stored workbook with one sheet, built by hand. */
  function minimalXlsx(sheetXml: string): Uint8Array {
    const zip = new ZipStreamWriter();
    const enc = new TextEncoder();
    const out: Uint8Array[] = [];
    const parts: Array<[string, string]> = [
      ['xl/workbook.xml', '<workbook><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>'],
      [
        'xl/_rels/workbook.xml.rels',
        '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
      ],
      ['xl/worksheets/sheet1.xml', sheetXml],
    ];
    for (const [name, text] of parts) {
      const raw = enc.encode(text);
      out.push(zip.begin(name, 0), zip.track(raw, raw), zip.end());
    }
    out.push(zip.finish());
    const total = out.reduce((n, p) => n + p.length, 0);
    const all = new Uint8Array(total);
    let at = 0;
    for (const p of out) {
      all.set(p, at);
      at += p.length;
    }
    return all;
  }

  describe('XLSX import limits', () => {
    it('rejects a workbook whose parts together inflate past the total cap', async () => {
      const zip = new ZipStreamWriter();
      const enc = new TextEncoder();
      const out: Uint8Array[] = [];
      const sheets = [1, 2, 3].map((n) => `<sheet name="S${n}" sheetId="${n}" r:id="rId${n}"/>`).join('');
      const rels = [1, 2, 3].map((n) => `<Relationship Id="rId${n}" Target="worksheets/sheet${n}.xml"/>`).join('');
      const small: Array<[string, string]> = [
        ['xl/workbook.xml', `<workbook><sheets>${sheets}</sheets></workbook>`],
        ['xl/_rels/workbook.xml.rels', `<Relationships>${rels}</Relationships>`],
      ];
      for (const [name, text] of small) {
        const raw = enc.encode(text);
        out.push(zip.begin(name, 0), zip.track(raw, raw), zip.end());
      }
      // Zeros deflate to almost nothing, so the file stays small while each part inflates to 200 MiB
      const big = new Uint8Array(1024 * 1024);
      const packed = deflateRawSync(big);
      for (let n = 1; n <= 3; n++) out.push(zip.begin(`xl/worksheets/sheet${n}.xml`, 8), zip.track(big, packed), zip.end());
      out.push(zip.finish());
      const all = new Uint8Array(out.reduce((n, p) => n + p.length, 0));
      let at = 0;
      for (const p of out) {
        all.set(p, at);
        at += p.length;
      }
      // Each part is under the per-part cap. Together they pass the total.
      await withLimits({ totalBytes: 2 * 1024 * 1024 }, () => expect(importFromXlsx(all)).rejects.toThrow(/parts are too large/));
    });

    it('rejects a single part past the part limit', async () => {
      const zip = new ZipStreamWriter();
      const big = new Uint8Array(2 * 1024 * 1024);
      const out = [zip.begin('xl/workbook.xml', 8), zip.track(big, deflateRawSync(big)), zip.end(), zip.finish()];
      const all = new Uint8Array(out.reduce((n, p) => n + p.length, 0));
      let at = 0;
      for (const p of out) {
        all.set(p, at);
        at += p.length;
      }
      await withLimits({ partBytes: 1024 * 1024 }, () => expect(importFromXlsx(all)).rejects.toThrow(/too large to read/));
    });
  });

  describe('pictures', () => {
    const cols: ColumnDef<Rec>[] = [{ key: 'img', title: 'Img' }];

    it('stops adding pictures past the count cap', () => {
      // Distinct, valid pictures: vary the trailing bytes of the data
      const rows = Array.from({ length: 1100 }, (_, i) => {
        const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, i >> 8, i & 255, 1, 2]);
        return row(String(i), { img: `data:image/png;base64,${Buffer.from(bytes).toString('base64')}` });
      });
      const files = unzip(exportToXlsxBytes(rows, cols, { images: true }));
      const media = [...files.keys()].filter((k) => k.startsWith('xl/media/'));
      expect(media).toHaveLength(1000);
    });

    it('stops adding pictures past the total byte cap', () => {
      const rows = Array.from({ length: 20 }, (_, i) => {
        const bytes = new Uint8Array(1_800_000);
        bytes.set([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, i]);
        return row(String(i), { img: `data:image/png;base64,${Buffer.from(bytes).toString('base64')}` });
      });
      const files = unzip(exportToXlsxBytes(rows, cols, { images: true }));
      const media = [...files.keys()].filter((k) => k.startsWith('xl/media/'));
      expect(media.length).toBeGreaterThan(0);
      expect(media.length).toBeLessThan(20);
      expect(media.length * 1_800_000).toBeLessThanOrEqual(32 * 1024 * 1024);
    });

    it('does not decode a rejected picture again', () => {
      const png = (i: number) => {
        const bytes = new Uint8Array(1_800_000);
        bytes.set([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, i]);
        return `data:image/png;base64,${Buffer.from(bytes).toString('base64')}`;
      };
      // 20 distinct pictures pass the byte cap, then the last one repeats 50 times
      const urls = [...Array.from({ length: 20 }, (_, i) => png(i)), ...Array.from({ length: 50 }, () => png(19))];
      const rows = urls.map((u, i) => row(String(i), { img: u }));
      const decode = vi.spyOn(globalThis, 'atob');
      try {
        exportToXlsxBytes(rows, cols, { images: true });
        expect(decode).toHaveBeenCalledTimes(20);
      } finally {
        decode.mockRestore();
      }
    });

    it('does not decode any picture once the count cap is reached', () => {
      const rows = Array.from({ length: 1100 }, (_, i) => {
        const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, i >> 8, i & 255, 1, 2]);
        return row(String(i), { img: `data:image/png;base64,${Buffer.from(bytes).toString('base64')}` });
      });
      const decode = vi.spyOn(globalThis, 'atob');
      try {
        exportToXlsxBytes(rows, cols, { images: true });
        expect(decode).toHaveBeenCalledTimes(1000);
      } finally {
        decode.mockRestore();
      }
    });

    it('does not export a masked column as a picture or a link', () => {
      const masked: ColumnDef<Rec>[] = [{ key: 'img', title: 'Img', dataType: 'masked' }];
      const files = unzip(exportToXlsxBytes([row('1', { img: PNG })], masked, { images: true }));
      expect([...files.keys()].some((k) => k.startsWith('xl/media/'))).toBe(false);
      const link: ColumnDef<Rec>[] = [{ key: 'u', title: 'U', dataType: 'masked' }];
      const out = unzip(exportToXlsxBytes([row('1', { u: 'https://secret.example/token' })], link, { hyperlinks: true }));
      expect(out.has('xl/worksheets/_rels/sheet1.xml.rels')).toBe(false);
      expect([...out.values()].join('')).not.toContain('secret.example');
    });
  });

  describe('__proto__ keys', () => {
    it('keeps a __proto__ CSV header as an own column', () => {
      const res = importFromCSV('__proto__,b\nx,y');
      expect(Object.keys(res.records[0])).toEqual(['__proto__', 'b']);
      expect(Object.getPrototypeOf(res.records[0])).toBe(Object.prototype);
      expect(Object.getOwnPropertyDescriptor(res.records[0], '__proto__')?.value).toBe('x');
    });

    it('keeps a __proto__ XLSX header as an own column', async () => {
      const xml =
        '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>__proto__</t></is></c></row>' +
        '<row r="2"><c r="A2" t="inlineStr"><is><t>v</t></is></c></row></sheetData></worksheet>';
      const back = await importFromXlsx(minimalXlsx(xml));
      expect(Object.getOwnPropertyDescriptor(back.sheets[0].rows[0], '__proto__')?.value).toBe('v');
    });

    it('writes a __proto__ column to JSON', () => {
      const json = exportToJSON([row('1', { ['__proto__']: 'x' })], [{ key: '__proto__', title: 'P' }], { pretty: false });
      expect(json).toContain('"__proto__":"x"');
    });
  });

  describe('small fixes', () => {
    it('falls back to now for an invalid created date', () => {
      const cols: ColumnDef<Rec>[] = [{ key: 'a', title: 'A' }];
      expect(() => exportToXlsxBytes([row('1', { a: 1 })], cols, { created: new Date(NaN) })).not.toThrow();
    });

    it('strips control characters from sheet names', () => {
      const cols: ColumnDef<Rec>[] = [{ key: 'a', title: 'A' }];
      const files = unzip(exportToXlsxBytes([row('1', { a: 1 })], cols, { sheetName: 'Re\u0001po\u001frt\u007f' }));
      expect(files.get('xl/workbook.xml')).toContain('name="Report"');
    });

    it('keeps the clear error for a direct writer entry past the limit without zip64', () => {
      const zip = new ZipStreamWriter({ limit: 10 });
      zip.begin('a.bin', 0);
      const data = new Uint8Array(20);
      expect(() => zip.track(data, data)).toThrow(/zip64: true/);
      const wide = new ZipStreamWriter({ limit: 10 });
      wide.begin('a.bin', 0, true);
      expect(() => wide.track(data, data)).not.toThrow();
    });

    it('opens the streamed sheet part with ZIP64 so it cannot fail mid-stream', async () => {
      const cols: ColumnDef<Rec>[] = [{ key: 'a', title: 'A' }];
      const rows = Array.from({ length: 300 }, (_, i) => row(String(i), { a: i }));
      for (const compress of [false, true]) {
        const chunks: Uint8Array[] = [];
        for await (const c of exportToXlsxStream(rows, cols, { zip64Limit: 2000, compress })) chunks.push(c);
        const all = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
        let at = 0;
        for (const c of chunks) {
          all.set(c, at);
          at += c.length;
        }
        // Local header versions: 45 means the entry announces ZIP64
        const text = new TextDecoder('latin1').decode(all);
        const v = new DataView(all.buffer);
        const versions = new Map<string, number>();
        for (let at = text.indexOf('PK\x03\x04'); at >= 0; at = text.indexOf('PK\x03\x04', at + 4)) {
          const name = text.slice(at + 30, at + 30 + v.getUint16(at + 26, true));
          if (/^[[\w]/.test(name) && !versions.has(name)) versions.set(name, v.getUint16(at + 4, true));
        }
        expect(versions.get('xl/worksheets/sheet1.xml')).toBe(45);
        expect(versions.get('[Content_Types].xml')).toBe(20);
        const back = await importFromXlsx(all);
        expect(back.sheets[0].rows).toHaveLength(300);
      }
    });
  });


  describe('CSV grouped headers', () => {
    const cols: ColumnDef<Record<string, unknown>>[] = [
      { key: 'a', title: 'A', groupHeader: ['G, one', 'H'] },
      { key: 'b', title: 'B', groupHeader: ['G, one'] },
      { key: 'c', title: 'C' },
    ];
    it('is off by default', async () => {
      const { exportToCSV } = await import('../text-writers.js');
      expect(exportToCSV([], cols)).toBe('A,B,C');
    });
    it('writes a row per level with the name in the first column of the group', async () => {
      const { exportToCSV } = await import('../text-writers.js');
      expect(exportToCSV([], cols, { groupHeaders: true })).toBe('"G, one",,\r\nH,,\r\nA,B,C');
    });
    it('writes none without headers', async () => {
      const { exportToCSV } = await import('../text-writers.js');
      expect(exportToCSV([], cols, { groupHeaders: true, includeHeaders: false })).toBe('');
    });
  });
});
