// @vitest-environment node
import { inflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { exportToXlsxBytes, shapeExport } from '../index.js';
import type { ColumnDef, GridRow } from '../types.js';

type Rec = Record<string, unknown>;

const row = (id: string, data: Rec): GridRow<Rec> => ({ id, data });

/** Reads the entries of a ZIP written by the writer (stored or deflated). */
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
    out.set(name, new TextDecoder('latin1').decode(data));
    p += 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  return out;
}

const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

describe('XLSX export extras', () => {
  it('writes group header rows, merges them and moves the header down', () => {
    const cols: ColumnDef<Rec>[] = [
      { key: 'a', title: 'A', groupHeader: 'Team' },
      { key: 'b', title: 'B', groupHeader: 'Team' },
      { key: 'c', title: 'C' },
    ];
    const files = unzip(exportToXlsxBytes([row('1', { a: 1, b: 2, c: 3 })], cols, { groupHeaders: true, autoFilter: true }));
    const sheet = files.get('xl/worksheets/sheet1.xml') ?? '';
    expect(sheet).toContain('<mergeCell ref="A1:B1"/>');
    expect(sheet).toContain('<row r="2">');
    expect(sheet).toContain('<pane ySplit="2" topLeftCell="A3"');
    expect(sheet).toContain('<autoFilter ref="A2:C3"/>');
    expect(sheet.indexOf('</sheetData>')).toBeLessThan(sheet.indexOf('<autoFilter'));
    expect(sheet.indexOf('<autoFilter')).toBeLessThan(sheet.indexOf('<mergeCells'));
    expect(files.get('xl/workbook.xml')).toContain('$A$2:$C$3');
  });

  it('writes prepended and appended rows as text, and shifts formulas', () => {
    const cols: ColumnDef<Rec>[] = [
      { key: 'a', title: 'A' },
      { key: 'b', title: 'B' },
    ];
    const r = row('1', { a: 1, b: null });
    r.formulas = { b: '=A1*2' };
    const sheet =
      unzip(
        exportToXlsxBytes([r], cols, { prependRows: [['=1+1', 'Report']], appendRows: [['Total', 5]] })
      ).get('xl/worksheets/sheet1.xml') ?? '';
    // Header is row 2, data row 3, appended row 4
    expect(sheet).toContain('<row r="2">');
    expect(sheet).toContain('<row r="4">');
    expect(sheet).toMatch(/<c r="A1"[^>]*t="s"|<c r="A1"[^>]*t="inlineStr"/);
    expect(sheet).not.toContain('<f>1+1</f>');
    expect(sheet).toContain('<f>A3*2</f>');
  });

  it('freezes columns and writes outline levels', () => {
    const cols: ColumnDef<Rec>[] = [
      { key: 'a', title: 'A', groupHeader: 'G' },
      { key: 'b', title: 'B' },
    ];
    const sheet =
      unzip(exportToXlsxBytes([row('1', { a: 1, b: 2 })], cols, { freezeColumns: 1, columnOutline: true })).get(
        'xl/worksheets/sheet1.xml'
      ) ?? '';
    expect(sheet).toContain('<pane xSplit="1" ySplit="1" topLeftCell="B2" activePane="bottomRight" state="frozen"/>');
    expect(sheet).toContain('outlineLevelCol="1"');
    expect(sheet).toContain('outlineLevel="1"');
  });

  it('merges spans and skips covered cells', () => {
    const cols: ColumnDef<Rec>[] = [
      { key: 'a', title: 'A', colSpan: (r) => (r.id === '1' ? 2 : 1), rowSpan: (r) => (r.id === '1' ? 2 : 1) },
      { key: 'b', title: 'B' },
    ];
    const sheet =
      unzip(exportToXlsxBytes([row('1', { a: 'x', b: 'hidden' }), row('2', { a: 'y', b: 'also' })], cols, { mergeCells: true })).get(
        'xl/worksheets/sheet1.xml'
      ) ?? '';
    expect(sheet).toContain('<mergeCell ref="A2:B3"/>');
    expect(sheet).not.toContain('hidden');
  });

  describe('merges by hand', () => {
    const cols: ColumnDef<Rec>[] = [
      { key: 'a', title: 'A' },
      { key: 'b', title: 'B' },
      { key: 'c', title: 'C' },
    ];
    const rows = ['1', '2', '3', '4'].map((id) => row(id, { a: `a${id}`, b: `b${id}`, c: `c${id}` }));
    const found = (r: GridRow<Rec>[], c: ColumnDef<Rec>[], merges: Array<{ rowId: string; colKey: string; rowSpan: number; colSpan: number }>, extra = {}) =>
      [...(unzip(exportToXlsxBytes(r, c, { merges, ...extra })).get('xl/worksheets/sheet1.xml') ?? '').matchAll(/<mergeCell ref="([^"]+)"/g)].map((m) => m[1]);

    it('writes a merge without mergeCells, and blanks the covered cells', () => {
      const files = unzip(exportToXlsxBytes(rows, cols, { merges: [{ rowId: '2', colKey: 'a', rowSpan: 2, colSpan: 2 }] }));
      expect(files.get('xl/worksheets/sheet1.xml')).toContain('<mergeCell ref="A3:B4"/>');
      const text = [...files.values()].join('');
      expect(text).toContain('a2');
      expect(text).toContain('c3');
      for (const covered of ['b2', 'a3', 'b3']) expect(text).not.toContain(covered);
    });
    it('counts rows after a row that is not written, and drops the merges of that row', () => {
      const loading = { id: 'l', kind: 'loading', data: {} } as unknown as GridRow<Rec>;
      const list = [loading, ...rows];
      expect(found(list, cols, [{ rowId: '3', colKey: 'a', rowSpan: 2, colSpan: 1 }])).toEqual(['A4:A5']);
      expect(found(list, cols, [{ rowId: 'l', colKey: 'a', rowSpan: 2, colSpan: 1 }])).toEqual([]);
    });
    it('is cut at a group row', () => {
      const group = { id: 'g', kind: 'group', data: {}, depth: 0, groupValue: 'G' } as unknown as GridRow<Rec>;
      const list = [rows[0], rows[1], group, rows[2]];
      expect(found(list, cols, [{ rowId: '1', colKey: 'a', rowSpan: 3, colSpan: 1 }])).toEqual(['A2:A3']);
    });
    it('is left out when it touches a colSpan', () => {
      const spanCols: ColumnDef<Rec>[] = [{ ...cols[0], colSpan: (r) => (r.id === '1' ? 2 : 1) }, cols[1], cols[2]];
      expect(found(rows, spanCols, [{ rowId: '1', colKey: 'b', rowSpan: 2, colSpan: 1 }], { mergeCells: true })).toEqual(['A2:B2']);
    });
    it('ignores an unknown row id', () => {
      expect(found(rows, cols, [{ rowId: 'nope', colKey: 'a', rowSpan: 2, colSpan: 1 }])).toEqual([]);
    });
  });

  it('writes links for http, https and mailto only', () => {
    const cols: ColumnDef<Rec>[] = [{ key: 'u', title: 'U' }];
    const rows = [
      row('1', { u: 'https://example.com/a?b=1&c=2' }),
      row('2', { u: 'javascript:alert(1)' }),
      row('3', { u: 'mailto:a@b.co' }),
    ];
    const files = unzip(exportToXlsxBytes(rows, cols, { hyperlinks: true }));
    const sheet = files.get('xl/worksheets/sheet1.xml') ?? '';
    const rels = files.get('xl/worksheets/_rels/sheet1.xml.rels') ?? '';
    expect(sheet).toContain('<hyperlinks><hyperlink ref="A2" r:id="rId1"/><hyperlink ref="A4" r:id="rId2"/></hyperlinks>');
    expect(rels).toContain('Target="https://example.com/a?b=1&amp;c=2" TargetMode="External"');
    expect(rels).not.toContain('javascript');
  });

  it('puts a picture in a cell with a drawing part', () => {
    const cols: ColumnDef<Rec>[] = [{ key: 'img', title: 'Img' }];
    const files = unzip(exportToXlsxBytes([row('1', { img: PNG }), row('2', { img: 'data:image/png;base64,AAAA' })], cols, { images: true }));
    const sheet = files.get('xl/worksheets/sheet1.xml') ?? '';
    expect(sheet).toContain('<drawing r:id="rId1"/></worksheet>');
    expect(files.get('xl/worksheets/_rels/sheet1.xml.rels')).toContain('../drawings/drawing1.xml');
    expect(files.get('xl/drawings/drawing1.xml')).toContain('<xdr:row>1</xdr:row>');
    expect(files.get('xl/drawings/_rels/drawing1.xml.rels')).toContain('../media/image1.png');
    expect(files.has('xl/media/image1.png')).toBe(true);
    const types = files.get('[Content_Types].xml') ?? '';
    expect(types).toContain('Extension="png" ContentType="image/png"');
    expect(types).toContain('/xl/drawings/drawing1.xml');
  });

  it('leaves the output alone when no new option is set', () => {
    const cols: ColumnDef<Rec>[] = [{ key: 'a', title: 'A' }];
    const sheet = unzip(exportToXlsxBytes([row('1', { a: 1 })], cols)).get('xl/worksheets/sheet1.xml') ?? '';
    expect(sheet).not.toContain('mergeCell');
    expect(sheet).not.toContain('hyperlink');
    expect(sheet).toContain('<pane ySplit="1" topLeftCell="A2"');
  });
});

describe('shapeExport', () => {
  const cols: ColumnDef<Rec>[] = [{ key: 'a', title: 'A' }];
  const rows = [row('1', { a: 1 }), row('2', { a: 2 }), row('3', { a: 3 })];

  it('returns the inputs when nothing is set', () => {
    const out = shapeExport(rows, cols, {}, 'csv');
    expect(out.rows).toBe(rows);
    expect(out.columns).toBe(cols);
  });

  it('skips rows and changes values without touching the originals', () => {
    const out = shapeExport(rows, cols, { skipRow: ({ row: r }) => r.id === '2', processCell: ({ value, rowIndex }) => `${value}-${rowIndex}` }, 'csv');
    expect(out.rows.map((r) => r.id)).toEqual(['1', '3']);
    expect(out.columns[0].valueGetter?.(out.rows[1])).toBe('3-1');
    expect(cols[0].valueGetter).toBeUndefined();
  });

  it('keeps text from processCell as text in XLSX', () => {
    const out = shapeExport(rows, cols, { processCell: () => '=SUM(A1)' }, 'xlsx');
    const sheet = unzip(exportToXlsxBytes(out.rows, out.columns)).get('xl/worksheets/sheet1.xml') ?? '';
    expect(sheet).not.toContain('<f>');
  });
});
