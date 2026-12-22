import { beforeAll, describe, expect, it } from 'vitest';
import {
  GridEngine,
  Workbook,
  cellFormatCss,
  exportToXlsxBytes,
  formatCellValue,
  formatNumberCode,
  importFromXlsx,
  mergeCellFormat,
  preload,
  setCellFormats,
  sheetToGrid,
  workbookFromXlsx,
  workbookToXlsxBytes,
  type CellFormat,
} from '../index.js';
import { importFileInto } from '../internal/import-file.js';

type Rec = Record<string, unknown>;
const enc = new TextEncoder();

beforeAll(() => preload('formulas'));

function storedZip(files: Array<{ name: string; data: Uint8Array }>): Uint8Array {
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let off = 0;
  for (const f of files) {
    const nb = new TextEncoder().encode(f.name);
    const crc = 0; // The reader does not check it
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

/** A workbook written by hand, as Excel writes one */
function file(sheet: string, styles: string, extra: Record<string, string> = {}): Uint8Array {
  const parts: Record<string, string> = {
    'xl/workbook.xml': '<workbook><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
    'xl/worksheets/sheet1.xml': `<worksheet>${sheet}</worksheet>`,
    'xl/styles.xml': `<styleSheet>${styles}</styleSheet>`,
    ...extra,
  };
  return storedZip(Object.entries(parts).map(([name, t]) => ({ name, data: enc.encode(t) })));
}
const text = (ref: string, v: string, s?: number) => `<c r="${ref}"${s === undefined ? '' : ` s="${s}"`} t="inlineStr"><is><t>${v}</t></is></c>`;

const STYLES =
  '<numFmts count="1"><numFmt numFmtId="164" formatCode="&quot;€&quot;#,##0.00"/></numFmts>' +
  '<fonts><font><sz val="11"/><color theme="1"/><name val="Calibri"/></font><font><b/><i/><u/><strike/><sz val="14"/><color rgb="FFFF0000"/><name val="Arial"/></font><font><sz val="11"/><color theme="0"/><name val="Calibri"/></font></fonts>' +
  '<fills><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFFF00"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor theme="4" tint="0.5"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor indexed="10"/></patternFill></fill></fills>' +
  '<borders><border><left/><right/><top/><bottom/></border><border><left style="thin"><color rgb="FF00FF00"/></left><right/><top/><bottom style="double"><color auto="1"/></bottom></border></borders>' +
  '<cellXfs><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>' +
  '<xf numFmtId="164" fontId="1" fillId="2" borderId="1"><alignment horizontal="center" vertical="top" wrapText="1"/></xf>' +
  '<xf numFmtId="0" fontId="2" fillId="3" borderId="0"/><xf numFmtId="15" fontId="0" fillId="4" borderId="0"/><xf numFmtId="9" fontId="0" fillId="0" borderId="0"/></cellXfs>' +
  '<dxfs><dxf><font><color rgb="FF9C0006"/></font><fill><patternFill><bgColor rgb="FFFFC7CE"/></patternFill></fill></dxf></dxfs>';

describe('cell formats', () => {
  it('turns a format into css, and picks a readable text colour on screen only', () => {
    const f: CellFormat = { fill: '#ffff00', bold: true, underline: true, strikethrough: true, fontSize: 14, borderTop: { style: 'thin', color: '#ff0000' }, borderLeft: { style: 'double' } };
    expect(cellFormatCss(f)).toEqual({ backgroundColor: '#ffff00', fontWeight: '700', textDecoration: 'underline line-through', fontSize: '14pt', borderTop: '1px solid #ff0000', borderLeft: '3px double' });
    expect(cellFormatCss(f, true).color).toBe('#000000');
    expect(cellFormatCss({ fill: '#1f3864' }, true).color).toBe('#ffffff');
    expect(cellFormatCss({ fill: '#1f3864', color: '#ff0000' }, true).color).toBe('#ff0000');
  });

  it('merges a patch, and null or false takes a setting away', () => {
    expect(mergeCellFormat({ bold: true, fill: '#fff' }, { bold: false, color: 'red' })).toEqual({ fill: '#fff', color: 'red' });
    expect(mergeCellFormat({ bold: true }, { bold: null })).toBeUndefined();
    expect(mergeCellFormat({ bold: true }, null)).toBeUndefined();
  });

  it.each([
    [1234.5, '#,##0.00', undefined, '1,234.50'],
    [-3, '#,##0;(#,##0)', undefined, '(3)'],
    [0.256, '0.0%', undefined, '25.6%'],
    ['2024-03-09', 'dd/mm/yyyy', undefined, '09/03/2024'],
    ['2024-03-09T14:05:00', 'd mmm yyyy h:mm AM/PM', undefined, '9 Mar 2024 2:05 PM'],
    ['14:05:00', 'h:mm', undefined, '14:05'],
    ['00123', '0.00', undefined, '00123'],
    ['12.5', '0.00', 'number', '12.50'],
    ['abc', '0.00;;;"<"@">"', undefined, '<abc>'],
    [null, '0.00', undefined, ''],
    [5, 'General', undefined, undefined],
    [-1, 'dd/mm/yyyy', undefined, '#####'],
    ['#DIV/0!', '0.00', undefined, undefined],
  ])('shows %s with %s', (value, code, type, want) => {
    expect(formatNumberCode(value, code, type)).toBe(want);
  });

  it('sets formats as one undo step, and keeps values and other formats edited since', () => {
    const engine = new GridEngine<Rec>({ columns: [{ key: 'a', title: 'A' }, { key: 'b', title: 'B' }], rows: [{ id: 1, a: 1, b: 2 }, { id: 2, a: 3, b: 4 }] });
    expect(setCellFormats(engine, [{ rowId: 1, colKey: 'a', format: { bold: true } }, { rowId: 2, colKey: 'a', format: { fill: '#ff0000' } }, { rowId: 9, colKey: 'a', format: { bold: true } }])).toBe(2);
    expect(engine.getState().hasCellFormats).toBe(true);
    expect(setCellFormats(engine, [{ rowId: 1, colKey: 'a', format: { bold: true } }])).toBe(0);
    engine.applyTransaction({ update: [{ id: 1, a: 100, b: 2 }] });
    expect(engine.getRowById(1)?.formats).toEqual({ a: { bold: true } });
    engine.undo();
    expect(engine.getRowById(1)?.formats).toEqual({});
    expect(engine.getRowById(1)?.data.a).toBe(100);
    engine.redo();
    expect(engine.getRowById(2)?.formats).toEqual({ a: { fill: '#ff0000' } });
  });

  it('keeps formats when the app passes plain keyed records again, and not for generated keys', () => {
    const engine = new GridEngine<Rec>({ columns: [{ key: 'a', title: 'A' }], rows: [{ id: 1, a: 1 }] });
    setCellFormats(engine, [{ rowId: 1, colKey: 'a', format: { bold: true } }]);
    engine.setRows([{ id: 1, a: 2 }]);
    expect(engine.getRowById(1)?.formats).toEqual({ a: { bold: true } });
    engine.setRows([{ id: 1, data: { a: 2 } }]);
    expect(engine.getRowById(1)?.formats).toBeUndefined();

    const auto = new GridEngine<Rec>({ columns: [{ key: 'a', title: 'A' }], rows: [{ a: 1 }] });
    const id = auto.getState().rawRows[0].id;
    setCellFormats(auto, [{ rowId: id, colKey: 'a', format: { bold: true } }]);
    auto.setRows([{ a: 'another file' }]);
    expect(auto.getState().rawRows[0].formats).toBeUndefined();
  });

  it('leaves formats off a wrapped row that has none, with data writes tracked too', () => {
    const engine = new GridEngine<Rec>({ trackDataMutations: true, columns: [{ key: 'a', title: 'A' }], rows: [{ id: 1, a: 1 }] });
    setCellFormats(engine, [{ rowId: 1, colKey: 'a', format: { bold: true } }]);
    engine.setRows([{ id: 1, data: { id: 1, a: 2 } }]);
    expect(engine.getRowById(1)?.formats).toBeUndefined();
  });

  it('a font name from a file cannot add another declaration', () => {
    expect(cellFormatCss({ fontFamily: 'x;background-image:url(https://a.test/p)' })).toEqual({ fontFamily: 'xbackground-imageurlhttps//a.test/p' });
    expect(cellFormatCss({ fontFamily: '"Segoe UI", Arial' })).toEqual({ fontFamily: '"Segoe UI", Arial' });
  });

  it('shows the number format of a cell over the column\'s own', () => {
    const col = { key: 'a', title: 'A', valueFormatter: () => 'column' };
    expect(formatCellValue(2, { id: 1, data: { a: 2 }, formats: { a: { numberFormat: '0.00' } } }, col)).toBe('2.00');
    expect(formatCellValue(2, { id: 1, data: { a: 2 } }, col)).toBe('column');
  });
});

describe('Excel files keep their look', () => {
  const sheet =
    '<cols><col min="1" max="1" width="20"/><col min="2" max="2" width="10" style="3"/><col min="3" max="3" hidden="1" width="9"/></cols>' +
    `<sheetData><row r="1">${text('A1', 'Name', 2)}${text('B1', 'Amount', 1)}${text('C1', 'Hidden')}</row>` +
    `<row r="2" ht="45" customHeight="1">${text('A2', 'x')}<c r="B2" s="1"><v>1234.5</v></c><c r="C2"><v>1</v></c></row>` +
    '<row r="3"/>' +
    `<row r="4">${text('A4', 'y', 2)}<c r="C4"><f>B2*2</f><v>2469</v></c></row>` +
    '<row r="5"><c r="A5" s="2"/></row></sheetData>' +
    '<mergeCells><mergeCell ref="A4:B4"/><mergeCell ref="A1:B1"/></mergeCells>' +
    '<conditionalFormatting sqref="B2:B5"><cfRule type="cellIs" dxfId="0" priority="1" operator="greaterThan"><formula>100</formula></cfRule></conditionalFormatting>' +
    '<conditionalFormatting sqref="C2:C5"><cfRule type="colorScale" priority="2"><colorScale><cfvo type="min"/><cfvo type="max"/><color rgb="FFFFFFFF"/><color rgb="FF00FF00"/></colorScale></cfRule></conditionalFormatting>' +
    '<conditionalFormatting sqref="A2:A2"><cfRule type="cellIs" dxfId="0" priority="3" operator="equal"><formula>1</formula></cfRule></conditionalFormatting>';

  it('reads fonts, fills, borders, alignment, number formats, sizes, merges and rules', async () => {
    const { sheets } = await importFromXlsx(file(sheet, STYLES));
    const grid = sheetToGrid(sheets[0]);
    expect(grid.rows.map((r) => r.data.Name)).toEqual(['x', null, 'y', null]);
    expect(grid.rows[0].formats?.Amount).toEqual({
      bold: true, italic: true, underline: true, strikethrough: true, color: '#FF0000', fontSize: 14, fontFamily: 'Arial', fill: '#FFFF00',
      borderLeft: { style: 'thin', color: '#00FF00' }, borderBottom: { style: 'double' }, align: 'center', verticalAlign: 'top', wrap: true, numberFormat: '"€"#,##0.00',
    });
    expect(grid.rows[0].formats?.Name).toBeUndefined();
    // A theme colour with a tint, and white text from the theme
    expect(grid.rows[2].formats?.Name).toEqual({ color: '#FFFFFF', fill: '#A2B9E2' });
    // The blank row takes the look of its column
    expect(grid.rows[1].formats?.Amount).toEqual({ color: '#000000', fill: '#FF0000', numberFormat: 'd-mmm-yy' });
    // A filled row after the last value is kept
    expect(grid.rows[3].formats?.Name?.fill).toBe('#A2B9E2');
    expect(grid.rows[0].height).toBe(60);
    expect(grid.columns.map((c) => [c.key, c.width, c.hidden])).toEqual([['Name', 145, undefined], ['Amount', 75, undefined], ['Hidden', undefined, true]]);
    expect(grid.columns[0].headerStyle).toEqual({ backgroundColor: '#A2B9E2', color: '#FFFFFF' });
    expect(grid.merges).toEqual([{ rowId: 'r2', colKey: 'Name', rowSpan: 1, colSpan: 2 }]);
    expect(grid.conditionalFormats).toEqual([{ id: 'xlsx-2', columns: ['Amount'], operator: 'gt', value: 100, valueTo: undefined, style: { color: '#9C0006', backgroundColor: '#FFC7CE' } }]);
    expect(grid.colourScales).toEqual([{ id: 'xlsx-1', columns: ['Hidden'], colours: ['#FFFFFF', '#00FF00'], min: 'min', max: 'max' }]);
  });

  it('draws the built-in style of a table', async () => {
    const bytes = file(`<sheetData><row r="1">${text('A1', 'N')}</row><row r="2"><c r="A2"><v>1</v></c></row><row r="3"><c r="A3" s="1"><v>2</v></c></row><row r="4"><c r="A4"><v>3</v></c></row></sheetData><tableParts><tablePart r:id="rId1"/></tableParts>`, STYLES, {
      'xl/worksheets/_rels/sheet1.xml.rels': '<Relationships><Relationship Id="rId1" Type="http://x/table" Target="../tables/table1.xml"/></Relationships>',
      'xl/tables/table1.xml': '<table ref="A1:A4"><tableStyleInfo name="TableStyleMedium2" showRowStripes="1"/></table>',
    });
    const grid = sheetToGrid((await importFromXlsx(bytes)).sheets[0]);
    expect(grid.columns[0].headerStyle).toMatchObject({ backgroundColor: '#4472C4', color: '#FFFFFF', fontWeight: '700' });
    expect(grid.rows[0].formats?.N.fill).toBe('#DAE3F3');
    // A cell's own fill wins over the table's
    expect(grid.rows[1].formats?.N.fill).toBe('#FFFF00');
    expect(grid.rows[2].formats?.N.fill).toBe('#DAE3F3');
  });

  it('takes a file with no styles part, and one with damaged styles', async () => {
    for (const styles of ['', '<cellXfs><xf fontId="99" fillId="x"', '<fonts><font><color theme="77"/></font></fonts><cellXfs><xf fontId="0" borderId="-1"/></cellXfs>']) {
      const grid = sheetToGrid((await importFromXlsx(file(`<sheetData><row r="1">${text('A1', 'N')}</row><row r="2"><c r="A2" s="0"><v>1</v></c></row></sheetData>`, styles))).sheets[0]);
      expect(grid.rows[0]).toEqual({ id: 'r0', kind: 'data', data: { N: 1 } });
    }
  });

  it('comes through a workbook, its snapshot, and out to Excel again', async () => {
    const wb = await workbookFromXlsx(file(sheet, STYLES));
    const again = Workbook.restore(JSON.parse(JSON.stringify(wb.serialize())));
    const back = await workbookFromXlsx(workbookToXlsxBytes(again));
    for (const w of [again, back]) {
      const s = w.sheets[0];
      const rows = s.engine.getState().rawRows;
      expect(rows[0].formats?.Amount).toEqual(wb.sheets[0].engine.getState().rawRows[0].formats?.Amount);
      expect(rows[2].formats?.Name).toEqual({ color: '#FFFFFF', fill: '#A2B9E2' });
      expect(rows[0].height).toBe(60);
      expect(s.merges).toEqual(wb.sheets[0].merges);
      expect(s.columns[0].headerStyle).toMatchObject({ backgroundColor: '#A2B9E2', color: '#FFFFFF' });
    }
    expect(again.sheets[0].conditionalFormats).toEqual(wb.sheets[0].conditionalFormats);
  });

  it('writes a date shown with a date code as a date', async () => {
    const rows = [{ id: 1, data: { d: '2024-03-09' }, formats: { d: { numberFormat: 'dd/mm/yyyy' } } }];
    const out = sheetToGrid((await importFromXlsx(exportToXlsxBytes(rows, [{ key: 'd', title: 'D' }]))).sheets[0]);
    expect(out.rows[0].data.D).toBe('2024-03-09');
    expect(out.rows[0].formats?.D).toEqual({ numberFormat: 'dd/mm/yyyy' });
  });

  it('colours the rows importFile adds', async () => {
    const engine = new GridEngine<Rec>({ columns: [{ key: 'amt', title: 'Amount' }, { key: 'name', title: 'Name' }], rows: [] });
    await importFileInto({ current: { engine, state: () => engine.getState(), props: {} } }, new Blob([file(sheet, STYLES) as BlobPart]), { name: 'a.xlsx' });
    const rows = engine.getState().rawRows;
    expect(rows).toHaveLength(2);
    expect(rows[0].formats?.amt.fill).toBe('#FFFF00');
    expect(rows[1].formats?.name.fill).toBe('#A2B9E2');
  });
});

describe('what a number format may show', () => {
  const show = (value: unknown, numberFormat: string, column: object) => formatCellValue(value, { id: 1, data: {}, kind: 'data', formats: { v: { numberFormat } } } as never, { key: 'v', title: 'V', ...column } as never);

  it('never a masked value', () => {
    expect(show('4111222233334444', '#,##0.00', { dataType: 'masked' })).not.toContain('4111');
  });

  it('the marks of the column locale', () => {
    expect(show(1234567.5, '#,##0.00', { dataType: 'number', locale: 'de-DE' })).toBe('1.234.567,50');
    expect(show(1234567.5, '#,##0.00', { dataType: 'number', locale: 'en-GB' })).toBe('1,234,567.50');
    expect(formatNumberCode(1234.5, '#,##0.00')).toBe('1,234.50');
  });
});

it('writes a number format as CSS that reads back whole', async () => {
  const { clipStyle } = await import('../cell-format-part.js');
  expect(clipStyle({ numberFormat: '"CHF"\\ #,##0.00' })).toBe("mso-number-format:'\\0022 CHF\\0022 \\\\ #,##0.00'");
});

describe('cells that are awkward to format', () => {
  it('a column named like a member of every object', () => {
    const engine = new GridEngine<Rec>({ rows: [{ id: 1, data: { constructor: 5 } }] as never, columns: [{ key: 'constructor', title: 'C', dataType: 'number' }] });
    expect(formatCellValue(5, engine.getRowById(1)!, engine.getState().columns[0])).toBe('5');
    expect(setCellFormats(engine, [{ rowId: 1, colKey: 'constructor', format: { bold: true } }])).toBe(1);
    expect(engine.getRowById(1)!.formats).toEqual({ constructor: { bold: true } });
    engine.undo();
    expect(engine.getRowById(1)!.formats).toEqual({});
  });

  it('a view made from another grid is refused, since its undo belongs to the source', () => {
    const engine = new GridEngine<Rec>({ rows: [{ id: 1, data: { a: 1 } }] as never, columns: [{ key: 'a', title: 'A' }] });
    engine.historySource = {} as never;
    expect(setCellFormats(engine, [{ rowId: 1, colKey: 'a', format: { bold: true } }])).toBe(0);
  });

  it('a file with a great many column entries is read in good time', async () => {
    const { readSheetLook } = await import('../xlsx-read-styles.js');
    const look = readSheetLook(`<cols>${'<col min="16000" max="16000" style="0"/>'.repeat(50_000)}</cols><sheetData></sheetData>`, { xfs: [{ bold: true }], dxfs: [], theme: [] } as never);
    const from = performance.now();
    for (let i = 0; i < 200_000; i++) look.at(i, 3);
    expect(performance.now() - from).toBeLessThan(1000);
    expect(look.at(0, 15_999)).toEqual({ bold: true });
  });

  it('JSON gives formats to the columns it names', async () => {
    const { copied, pasted } = await import('../cell-format-part.js');
    const engine = new GridEngine<Rec>({ rows: [{ id: 1, data: { a: 1, b: 2 }, formats: { a: { bold: true }, b: { italic: true } } }, { id: 2, data: { a: 3, b: 4 } }] as never, columns: [{ key: 'a', title: 'A' }, { key: 'b', title: 'B' }] });
    copied(engine.getState(), { start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: 0, colIndex: 1 } }, 'json');
    pasted(engine, 'json', [{ rowId: 2, colKey: 'b', r: 0, c: 0 }], undefined, true);
    expect(engine.getRowById(2)!.formats).toEqual({ b: { italic: true } });
  });
});

describe('Excel rules on text', () => {
  it('reads one that says the text is not there', async () => {
    const xml = `<sheetData><row r="1">${text('A1', 'N')}</row><row r="2">${text('A2', 'x')}</row></sheetData><conditionalFormatting sqref="A2:A2"><cfRule type="notContainsText" dxfId="0" priority="1" operator="notContains" text="late"><formula>1</formula></cfRule></conditionalFormatting>`;
    const grid = sheetToGrid((await importFromXlsx(file(xml, STYLES))).sheets[0]);
    expect(grid.conditionalFormats).toMatchObject([{ operator: 'notContains', value: 'late' }]);
  });
});
