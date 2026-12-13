// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { exportToExcelXml, exportWorkbookToExcelXml } from '../index.js';
import type { ColumnDef, GridRow } from '../types.js';

type Rec = Record<string, unknown>;
const row = (id: string, data: Rec): GridRow<Rec> => ({ id, data });
const cols: ColumnDef<Rec>[] = [
  { key: 'a', title: 'Name & <Co>', width: 100 },
  { key: 'b', title: 'Qty', dataType: 'number' },
  { key: 'c', title: 'On', dataType: 'boolean' },
  { key: 'd', title: 'When', dataType: 'date' },
  { key: 'e', title: 'At', dataType: 'datetime' },
];

describe('Excel 2003 XML export', () => {
  const xml = exportToExcelXml(
    [row('1', { a: 'x < y', b: 2.5, c: true, d: '2024-03-05', e: '2024-03-05T10:20:30' }), row('2', { a: '=SUM(A1)', b: null, c: false, d: null, e: null })],
    cols
  );
  it('writes the Excel 2003 XML shell', () => {
    expect(xml.startsWith('<?xml version="1.0"?>\n<?mso-application progid="Excel.Sheet"?>')).toBe(true);
    expect(xml).toContain('<Worksheet ss:Name="CobaltGrid"><Table>');
    expect(xml).toContain('xmlns="urn:schemas-microsoft-com:office:spreadsheet"');
    expect(xml.endsWith('</Workbook>')).toBe(true);
  });
  it('writes a header, widths and a frozen header', () => {
    expect(xml).toContain('<Column ss:AutoFitWidth="0" ss:Width="75"/>');
    expect(xml).toContain('<Cell ss:StyleID="h"><Data ss:Type="String">Name &amp; &lt;Co&gt;</Data></Cell>');
    expect(xml).toContain('<SplitHorizontal>1</SplitHorizontal>');
  });
  it('types the cells', () => {
    expect(xml).toContain('<Data ss:Type="String">x &lt; y</Data>');
    expect(xml).toContain('<Data ss:Type="Number">2.5</Data>');
    expect(xml).toContain('<Data ss:Type="Boolean">1</Data>');
    expect(xml).toContain('<Data ss:Type="Boolean">0</Data>');
    expect(xml).toContain('<Cell ss:StyleID="d"><Data ss:Type="DateTime">2024-03-05T00:00:00.000</Data></Cell>');
    expect(xml).toContain('<Cell ss:StyleID="dt"><Data ss:Type="DateTime">2024-03-05T10:20:30.000</Data></Cell>');
  });
  it('keeps a formula as text and writes an empty cell for no value', () => {
    expect(xml).toContain('<Data ss:Type="String">=SUM(A1)</Data>');
    expect(xml).not.toContain('ss:Formula');
    expect(xml).toContain('<Cell/>');
  });
  it('skips detail rows, labels groups, adds extra rows and drops bad characters', () => {
    const rows: GridRow<Rec>[] = [
      { id: 'g', kind: 'group', groupValue: 'North', groupChildCount: 2, data: null as never },
      row('1', { a: 'a\u0001b' }),
      { id: 'd', kind: 'detail', data: { a: 'hidden' } },
    ];
    const out = exportToExcelXml(rows, cols.slice(0, 2), { prependRows: [['Report', 1]], appendRows: [['End']], freezeHeader: false, columnWidths: false });
    expect(out).toContain('<Cell ss:StyleID="b"><Data ss:Type="String">North (2)</Data></Cell>');
    expect(out).toContain('<Data ss:Type="String">ab</Data>');
    expect(out).not.toContain('hidden');
    expect(out).toContain('<Row><Cell><Data ss:Type="String">Report</Data></Cell><Cell><Data ss:Type="Number">1</Data></Cell></Row>');
    expect(out).toContain('<Data ss:Type="String">End</Data>');
    expect(out).not.toContain('WorksheetOptions');
    expect(out).not.toContain('<Column');
  });
  it('writes several sheets with safe, unique names', () => {
    const out = exportWorkbookToExcelXml([
      { name: 'A/B', rows: [], columns: cols },
      { name: 'a:b', rows: [], columns: cols },
    ]);
    expect(out).toContain('ss:Name="A_B"');
    expect(out).toContain('ss:Name="a_b (2)"');
  });
  it('is well formed XML', () => {
    const parsed = new DOMParser().parseFromString(xml, 'application/xml');
    expect(parsed.getElementsByTagName('parsererror').length).toBe(0);
  });
});
