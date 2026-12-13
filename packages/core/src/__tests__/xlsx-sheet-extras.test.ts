// @vitest-environment node
import { inflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { exportToCSV, exportToXlsxBytes, exportWorkbookToXlsxBytes, importFromXlsx } from '../index.js';
import { sheetPasswordHash } from '../xlsx-extras.js';
import type { ColumnDef, GridRow } from '../types.js';

type Rec = Record<string, unknown>;
const row = (id: string, data: Rec): GridRow<Rec> => ({ id, data });
const cols: ColumnDef<Rec>[] = [
  { key: 'a', title: 'Name', editable: true },
  { key: 'b', title: 'Qty', dataType: 'number' },
];
const rows = [row('1', { a: 'x', b: 1 }), row('2', { a: 'y', b: 2 })];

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
    out.set(name, new TextDecoder().decode(method === 8 ? new Uint8Array(inflateRawSync(body)) : body));
    p += 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  return out;
}
const sheetOf = (opts: Parameters<typeof exportToXlsxBytes<Rec>>[2], r = rows) => {
  const files = unzip(exportToXlsxBytes(r, cols, opts));
  return { files, sheet: files.get('xl/worksheets/sheet1.xml') ?? '' };
};

describe('Excel tables', () => {
  it('writes a table over the header and the rows', () => {
    const { files, sheet } = sheetOf({ table: true, autoFilter: true });
    const table = files.get('xl/tables/table1.xml') ?? '';
    expect(table).toContain('ref="A1:B3"');
    expect(table).toContain('name="Table1"');
    expect(table).toContain('<tableColumn id="1" name="Name"/>');
    expect(table).toContain('TableStyleMedium2');
    expect(sheet).toContain('<tablePart r:id="rId1"/>');
    expect(sheet).not.toContain('<autoFilter');
    expect(files.get('xl/workbook.xml')).not.toContain('_FilterDatabase');
    expect(files.get('xl/worksheets/_rels/sheet1.xml.rels')).toContain('../tables/table1.xml');
    expect(files.get('[Content_Types].xml')).toContain('/xl/tables/table1.xml');
  });
  it('makes repeated titles unique in the header and the table', () => {
    const dup: ColumnDef<Rec>[] = [{ key: 'a', title: 'Same' }, { key: 'b', title: 'same' }, { key: 'c', title: '' }];
    const files = unzip(exportToXlsxBytes(rows, dup, { table: { name: 'My Table', style: 'TableStyleLight9', stripes: false } }));
    const table = files.get('xl/tables/table1.xml') ?? '';
    expect(table).toContain('name="same (2)"');
    expect(table).toContain('name="Column3"');
    expect(table).toContain('name="My_Table"');
    expect(table).toContain('TableStyleLight9');
    expect(table).toContain('showRowStripes="0"');
    expect(files.get('xl/sharedStrings.xml')).toContain('same (2)');
  });
  it('gives each table in a workbook its own name', () => {
    const files = unzip(
      exportWorkbookToXlsxBytes([
        { name: 'A', rows, columns: cols, table: { name: 'Sales' } },
        { name: 'B', rows, columns: cols, table: { name: 'sales' } },
      ])
    );
    expect(files.get('xl/tables/table1.xml')).toContain('name="Sales"');
    expect(files.get('xl/tables/table2.xml')).toContain('name="sales_2"');
  });
  it('leaves the table out when there are no rows or detail rows', () => {
    expect(sheetOf({ table: true }, []).files.has('xl/tables/table1.xml')).toBe(false);
    expect(sheetOf({ table: true, detailRows: () => [['x']] }).files.has('xl/tables/table1.xml')).toBe(false);
  });
  it('still reads back', async () => {
    const out = await importFromXlsx(exportToXlsxBytes(rows, cols, { table: true }));
    expect(out.sheets[0].rows).toEqual([{ Name: 'x', Qty: 1 }, { Name: 'y', Qty: 2 }]);
  });
});

describe('Excel page setup', () => {
  it('writes orientation, paper, fit, margins, headers and footers in schema order', () => {
    const { sheet, files } = sheetOf({
      pageSetup: {
        orientation: 'landscape',
        paperSize: 'a4',
        fitToWidth: true,
        margins: { left: 1, top: 2 },
        header: { left: 'Sales & Co', right: '{date}' },
        footer: 'Page {page} of {pages}',
        gridLines: true,
        printTitles: true,
      },
    });
    expect(sheet).toContain('<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>');
    expect(sheet).toContain('<printOptions gridLines="1"/>');
    expect(sheet).toContain('<pageMargins left="1" right="0.7" top="2" bottom="0.75" header="0.3" footer="0.3"/>');
    expect(sheet).toContain('<pageSetup paperSize="9" fitToWidth="1" fitToHeight="0" orientation="landscape"/>');
    expect(sheet).toContain('<oddHeader>&amp;LSales &amp;&amp; Co&amp;R&amp;D</oddHeader>');
    expect(sheet).toContain('<oddFooter>&amp;CPage &amp;P of &amp;N</oddFooter>');
    expect(sheet.indexOf('<printOptions')).toBeLessThan(sheet.indexOf('<pageMargins'));
    expect(sheet.indexOf('<pageSetup')).toBeLessThan(sheet.indexOf('<headerFooter'));
    expect(files.get('xl/workbook.xml')).toContain('name="_xlnm.Print_Titles" localSheetId="0">\'CobaltGrid\'!$1:$1');
  });
  it('writes a scale, and ignores it when a fit is set', () => {
    expect(sheetOf({ pageSetup: { scale: 80, paperSize: 5 } }).sheet).toContain('<pageSetup paperSize="5" scale="80"/>');
    expect(sheetOf({ pageSetup: { scale: 80, fitToWidth: 2, fitToHeight: 3 } }).sheet).toContain('fitToWidth="2" fitToHeight="3"');
  });
  it('puts the print rows before the drawing and the table', () => {
    const { sheet } = sheetOf({ pageSetup: { header: 'H' }, table: true });
    expect(sheet.indexOf('<headerFooter')).toBeLessThan(sheet.indexOf('<tableParts'));
  });
  it('writes the header row repeat on the right row under prepended rows', () => {
    const { files } = sheetOf({ pageSetup: { printTitles: true }, prependRows: [['Report']] });
    expect(files.get('xl/workbook.xml')).toContain('$2:$2');
  });
});

describe('Excel sheet protection', () => {
  it('hashes a password as Excel does', () => {
    expect(sheetPasswordHash('password')).toBe('83AF');
    expect(sheetPasswordHash('')).toBe('CE4B');
  });
  it('protects the sheet before the filter and leaves editable columns unlocked', () => {
    const { sheet, files } = sheetOf({ protect: { password: 'password', allow: ['sort', 'autoFilter'] }, autoFilter: true });
    expect(sheet).toContain('<sheetProtection password="83AF" sheet="1" objects="1" scenarios="1" sort="0" autoFilter="0"/>');
    expect(sheet.indexOf('<sheetProtection')).toBeLessThan(sheet.indexOf('<autoFilter'));
    expect(sheet.indexOf('</sheetData>')).toBeLessThan(sheet.indexOf('<sheetProtection'));
    const styles = files.get('xl/styles.xml') ?? '';
    expect(styles).toContain('<protection locked="0"/>');
    // The unlocked style is on the editable column's cells and not on the other's
    expect(sheet).toMatch(/<c r="A2" s="\d+" t="s">/);
    expect(sheet).toMatch(/<c r="B2"( s="\d+")?><v>1<\/v>/);
    expect(sheet).not.toMatch(/<c r="B2" s="(?:[2-9]|\d\d+)"/);
  });
  it('locks everything with unlockEditable false and writes no password for true', () => {
    const { sheet, files } = sheetOf({ protect: { unlockEditable: false } });
    expect(sheet).toContain('<sheetProtection sheet="1" objects="1" scenarios="1"/>');
    expect(files.get('xl/styles.xml')).not.toContain('<protection');
    expect(sheetOf({ protect: true }).sheet).toContain('<sheetProtection sheet="1"');
  });
  it('unlocks a blank editable cell', () => {
    const { sheet } = sheetOf({ protect: true }, [row('1', { a: null, b: 1 })]);
    expect(sheet).toMatch(/<c r="A2" s="\d+"\/>/);
  });
  it('does not protect a sheet that did not ask', () => {
    expect(sheetOf({}).sheet).not.toContain('sheetProtection');
    expect(sheetOf({}).files.get('xl/styles.xml')).not.toContain('<protection');
  });
});

describe('Detail rows in exports', () => {
  const detail = (r: GridRow<Rec>) => (r.id === '1' ? [['Note one', 5], ['Second']] : null);
  it('writes the lines under their row, grouped, from the second column', () => {
    const { sheet } = sheetOf({ detailRows: detail });
    expect(sheet).toMatch(/<row r="3" outlineLevel="1"><c r="B3"/);
    expect(sheet).toMatch(/<row r="4" outlineLevel="1"><c r="B4"/);
    expect(sheet).toContain('<row r="5">');
    expect(sheet).toContain('<outlinePr summaryBelow="0"/>');
    expect(sheet).toContain('outlineLevelRow="1"');
    expect(sheet).toContain('<c r="C3"><v>5</v></c>');
  });
  it('keeps going when the callback throws, and writes formulas as their text', () => {
    const r = row('1', { a: 'x', b: null });
    r.formulas = { b: '=1+1' };
    const { sheet } = sheetOf({ detailRows: () => { throw new Error('no'); } }, [r]);
    expect(sheet).not.toContain('<f>');
    expect(sheet).toContain('<row r="2">');
  });
  it('writes lines in a CSV under each row', () => {
    const csv = exportToCSV(rows, cols, { detailRows: detail });
    expect(csv).toBe('Name,Qty\r\nx,1\r\n,Note one,5\r\n,Second\r\ny,2');
  });
});
