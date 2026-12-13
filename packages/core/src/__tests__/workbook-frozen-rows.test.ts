import { describe, expect, it } from 'vitest';
import {
  Workbook,
  exportToXlsxBytes,
  importFromXlsx,
  workbookFromXlsx,
  workbookToXlsxBytes,
  type ColumnDef,
} from '../index.js';

type Rec = Record<string, unknown>;

const cols: ColumnDef<Rec>[] = [{ key: 'A', title: 'A', dataType: 'number', editable: true }];
const rows = [1, 2, 3, 4].map((A) => ({ A }));

const sheetXml = async (bytes: Uint8Array): Promise<string> => {
  // The export is stored, so the part is readable as it is
  return new TextDecoder().decode(bytes);
};

describe('frozen rows in XLSX', () => {
  it('writes the header and the frozen rows above the split', async () => {
    const wb = new Workbook({ sheets: [{ name: 'S', columns: cols, rows, frozenRows: 2 }] });
    expect(await sheetXml(workbookToXlsxBytes(wb))).toContain('<pane ySplit="3" topLeftCell="A4" activePane="bottomLeft" state="frozen"/>');
  });

  it('keeps the header split alone when no rows are frozen', async () => {
    const wb = new Workbook({ sheets: [{ name: 'S', columns: cols, rows }] });
    expect(await sheetXml(workbookToXlsxBytes(wb))).toContain('<pane ySplit="1" topLeftCell="A2"');
  });

  it('round trips frozen rows for each sheet', async () => {
    const wb = new Workbook({
      sheets: [
        { name: 'One', columns: cols, rows, frozenRows: 2 },
        { name: 'Two', columns: cols, rows },
        { name: 'Three', columns: cols, rows, frozenRows: 1 },
      ],
    });
    const back = await workbookFromXlsx(workbookToXlsxBytes(wb));
    expect(back.sheets.map((s) => s.frozenRows)).toEqual([2, 0, 1]);
  });

  it('reads the split of a file that has no header freeze', async () => {
    const bytes = exportToXlsxBytes(rows.map((data, i) => ({ id: i, data })), cols, { freezeHeader: false, freezeRows: 2 });
    const { sheets } = await importFromXlsx(bytes);
    expect(sheets[0].frozenRows).toBe(2);
    const plain = await importFromXlsx(exportToXlsxBytes(rows.map((data, i) => ({ id: i, data })), cols, { freezeHeader: false }));
    expect(plain.sheets[0].frozenRows).toBe(0);
  });
});

describe('frozen columns in XLSX', () => {
  const two: ColumnDef<Rec>[] = [...cols, { key: 'B', title: 'B', dataType: 'number', editable: true }];
  const data = [1, 2].map((A) => ({ A, B: A * 2 }));

  it('writes xSplit for the frozen columns', async () => {
    const wb = new Workbook({ sheets: [{ name: 'S', columns: two, rows: data, frozenColumns: 1 }] });
    expect(await sheetXml(workbookToXlsxBytes(wb))).toContain('<pane xSplit="1" ySplit="1" topLeftCell="B2" activePane="bottomRight" state="frozen"/>');
  });

  it('round trips frozen columns and rows for each sheet', async () => {
    const wb = new Workbook({
      sheets: [
        { name: 'One', columns: two, rows: data, frozenColumns: 2, frozenRows: 1 },
        { name: 'Two', columns: two, rows: data },
        { name: 'Three', columns: two, rows: data, frozenColumns: 1 },
      ],
    });
    const back = await workbookFromXlsx(workbookToXlsxBytes(wb));
    expect(back.sheets.map((s) => s.frozenColumns)).toEqual([2, 0, 1]);
    expect(back.sheets.map((s) => s.frozenRows)).toEqual([1, 0, 0]);
  });

  it('reports xSplit on an imported sheet', async () => {
    const bytes = exportToXlsxBytes(data.map((d, i) => ({ id: i, data: d })), two, { freezeColumns: 1 });
    const { sheets } = await importFromXlsx(bytes);
    expect(sheets[0].frozenColumns).toBe(1);
  });
});
