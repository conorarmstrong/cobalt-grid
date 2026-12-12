// @vitest-environment node
import { inflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { exportToXlsxBytes, exportWorkbookToXlsxBytes, importFromXlsx, shapeExport } from '../index.js';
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

  describe('notes', () => {
    const cols: ColumnDef<Rec>[] = [
      { key: 'a', title: 'A' },
      { key: 'b', title: 'B' },
      { key: 'c', title: 'C' },
    ];
    const rows = ['1', '2', '3'].map((id) => row(id, { a: `a${id}`, b: `b${id}`, c: `c${id}` }));

    /** A small well-formedness check: tags nest and close, attributes are quoted, one root. */
    function wellFormed(xml: string): void {
      const body = xml.replace(/^<\?xml[^>]*\?>\s*/, '');
      const stack: string[] = [];
      let roots = 0;
      const re = /<(\/?)([A-Za-z_][\w:.-]*)((?:\s+[\w:.-]+="[^"<]*")*)\s*(\/?)>|([^<]+)/g;
      let end = 0;
      for (let m = re.exec(body); m; m = re.exec(body)) {
        if (m.index !== end) throw new Error(`bad markup at ${end}`);
        end = re.lastIndex;
        if (m[5] !== undefined) {
          if (/[<>]|&(?!(amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/.test(m[5])) throw new Error('bad text');
          if (stack.length === 0 && m[5].trim()) throw new Error('text outside root');
        } else if (m[1]) {
          if (stack.pop() !== m[2]) throw new Error(`mismatched </${m[2]}>`);
        } else {
          if (stack.length === 0) roots++;
          if (!m[4]) stack.push(m[2]);
        }
      }
      if (end !== body.length || stack.length > 0 || roots !== 1) throw new Error('not well formed');
    }

    it('writes the comments, the VML, the relationships and the content types', () => {
      const files = unzip(
        exportToXlsxBytes(rows, cols, {
          notes: [
            { rowId: '1', colKey: 'a', text: 'first <&> "q"' },
            { rowId: '3', colKey: 'c', text: 'line1\nline2' },
          ],
        })
      );
      const comments = files.get('xl/comments1.xml') ?? '';
      expect(comments).toContain('<comment ref="A2" authorId="0">');
      expect(comments).toContain('first &lt;&amp;&gt; "q"');
      expect(comments).toContain('<comment ref="C4" authorId="0">');
      const vml = files.get('xl/drawings/vmlDrawing1.vml') ?? '';
      expect(vml).toContain('<x:Row>1</x:Row><x:Column>0</x:Column>');
      expect(vml).toContain('<x:Row>3</x:Row><x:Column>2</x:Column>');
      expect(vml).toContain('id="_x0000_s1025"');
      expect(vml).toContain('data="1"');
      const sheet = files.get('xl/worksheets/sheet1.xml') ?? '';
      expect(sheet).toContain('<legacyDrawing r:id="rId2"/>');
      const rels = files.get('xl/worksheets/_rels/sheet1.xml.rels') ?? '';
      expect(rels).toContain('Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments" Target="../comments1.xml"');
      expect(rels).toContain('Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/vmlDrawing" Target="../drawings/vmlDrawing1.vml"');
      const types = files.get('[Content_Types].xml') ?? '';
      expect(types).toContain('<Default Extension="vml" ContentType="application/vnd.openxmlformats-officedocument.vmlDrawing"/>');
      expect(types).toContain('<Override PartName="/xl/comments1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.comments+xml"/>');
      for (const text of files.values()) wellFormed(text);
    });

    it('counts rows after prepended rows and group header rows', () => {
      const grouped: ColumnDef<Rec>[] = [{ ...cols[0], groupHeader: 'G' }, { ...cols[1], groupHeader: 'G' }, cols[2]];
      const files = unzip(exportToXlsxBytes(rows, grouped, { prependRows: [['title']], groupHeaders: true, notes: [{ rowId: '2', colKey: 'b', text: 'n' }] }));
      // title at 1, group header at 2, header at 3, first data row 4, so row 2 is at 5
      expect(files.get('xl/comments1.xml')).toContain('ref="B5"');
      expect(files.get('xl/drawings/vmlDrawing1.vml')).toContain('<x:Row>4</x:Row><x:Column>1</x:Column>');
    });

    it('leaves out notes on skipped rows, unknown rows and columns, group rows and empty text', () => {
      const group = { id: 'g', kind: 'group', data: {}, depth: 0, groupValue: 'G' } as unknown as GridRow<Rec>;
      const loading = { id: 'l', kind: 'loading', data: {} } as unknown as GridRow<Rec>;
      const list = [rows[0], group, loading, rows[1], rows[2]];
      const files = unzip(
        exportToXlsxBytes(list, cols, {
          notes: [
            { rowId: 'l', colKey: 'a', text: 'skipped' },
            { rowId: 'g', colKey: 'a', text: 'group' },
            { rowId: 'nope', colKey: 'a', text: 'unknown row' },
            { rowId: '1', colKey: 'zz', text: 'unknown col' },
            { rowId: '1', colKey: 'b', text: '  ' },
            { rowId: '3', colKey: 'a', text: 'kept' },
          ],
        })
      );
      const comments = files.get('xl/comments1.xml') ?? '';
      // header 1, row 1 at 2, group at 3, loading skipped, row 2 at 4, row 3 at 5
      expect([...comments.matchAll(/ref="([A-Z]+\d+)"/g)].map((m) => m[1])).toEqual(['A5']);
      expect(comments).toContain('kept');
    });

    it('writes no parts when no note lands', () => {
      const files = unzip(exportToXlsxBytes(rows, cols, { notes: [{ rowId: 'nope', colKey: 'a', text: 'x' }] }));
      expect([...files.keys()].filter((n) => /comments|vml/i.test(n))).toEqual([]);
      expect(files.get('xl/worksheets/sheet1.xml')).not.toContain('legacyDrawing');
      expect(files.get('[Content_Types].xml')).not.toContain('vml');
    });

    it('numbers the parts across sheets and keeps pictures and links in the rels', () => {
      const bytes = exportWorkbookToXlsxBytes([
        { name: 'One', rows, columns: cols, hyperlinks: true, notes: [{ rowId: '1', colKey: 'a', text: 'one' }] },
        { name: 'Two', rows, columns: cols, notes: [{ rowId: '2', colKey: 'b', text: 'two' }] },
      ]);
      const files = unzip(bytes);
      expect(files.get('xl/comments1.xml')).toContain('one');
      expect(files.get('xl/comments2.xml')).toContain('two');
      expect(files.get('xl/drawings/vmlDrawing2.vml')).toContain('data="2"');
      expect(files.get('xl/worksheets/_rels/sheet2.xml.rels')).toContain('../comments2.xml');
      expect(files.get('[Content_Types].xml')).toContain('/xl/comments2.xml');
      for (const text of files.values()) wellFormed(text);
    });

    it('gives every note its own shape id past 1,024 notes', () => {
      const many = Array.from({ length: 1100 }, (_, i) => row(String(i), { a: i, b: 0, c: 0 }));
      const files = unzip(exportToXlsxBytes(many, cols, { notes: many.map((r) => ({ rowId: r.id, colKey: 'a', text: 'n' })) }));
      const vml = files.get('xl/drawings/vmlDrawing1.vml') ?? '';
      const ids = [...vml.matchAll(/<v:shape id="(_x0000_s\d+)"/g)].map((m) => m[1]);
      expect(ids).toHaveLength(1100);
      expect(new Set(ids).size).toBe(1100);
      expect(vml).toContain('data="1,2"');
    });

    it('keeps every shape id inside a block the idmap names', () => {
      const many = Array.from({ length: 2100 }, (_, i) => row(String(i), { a: i, b: 0, c: 0 }));
      const files = unzip(exportToXlsxBytes(many, cols, { notes: many.map((r) => ({ rowId: r.id, colKey: 'a', text: 'n' })) }));
      const vml = files.get('xl/drawings/vmlDrawing1.vml') ?? '';
      const blocks = (/data="([\d,]+)"/.exec(vml)?.[1] ?? '').split(',').map(Number);
      const ids = [...vml.matchAll(/<v:shape id="_x0000_s(\d+)"/g)].map((m) => Number(m[1]));
      expect(new Set(ids).size).toBe(2100);
      // Shape i belongs to the idmap block i / 1023, and a block's ids have to fall in its own 1,024
      ids.forEach((id, i) => expect(Math.floor(id / 1024)).toBe(blocks[Math.floor(i / 1023)]));
    });

    it('does not disturb a read back of the data', async () => {
      const bytes = exportToXlsxBytes(rows, cols, { notes: [{ rowId: '2', colKey: 'b', text: 'n' }] });
      const sheet = (await importFromXlsx(bytes)).sheets[0];
      expect(sheet.rows).toEqual([
        { A: 'a1', B: 'b1', C: 'c1' },
        { A: 'a2', B: 'b2', C: 'c2' },
        { A: 'a3', B: 'b3', C: 'c3' },
      ]);
    });
  });
});
