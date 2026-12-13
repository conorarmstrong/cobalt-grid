// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { importFromExcelFile, importFromXls, importFromXlsb } from '../legacy-excel.js';
import { makeOle, makeXls, makeXlsb, rkHundredths, rkInt } from './legacy-excel-fixtures.js';

describe('importFromXls', () => {
  const book = makeXls({
    sst: ['Name', 'Qty', 'Ann', 'Zoë'],
    sheets: [
      {
        name: 'People',
        cells: [
          { r: 0, c: 0, sst: 0 },
          { r: 0, c: 1, sst: 1 },
          { r: 0, c: 2, label: 'Joined' },
          { r: 0, c: 3, label: 'Ok' },
          { r: 1, c: 0, sst: 2 },
          { r: 1, c: 1, number: 2.5 },
          { r: 1, c: 2, number: 45356, xf: 1 },
          { r: 1, c: 3, bool: true },
          { r: 2, c: 0, sst: 3 },
          { r: 2, c: 1, rk: rkInt(-7) },
          { r: 2, c: 2, number: 45356.5, xf: 2 },
          { r: 2, c: 3, error: 7 },
          { r: 3, c: 0, formulaText: 'Joined text' },
          { r: 3, c: 1, formula: 9 },
          { r: 3, c: 2, formulaBool: false },
          { r: 3, c: 3, blank: true },
          { r: 4, c: 1, rk: rkHundredths(12.34) },
          { r: 4, c: 2, mulrk: [1, 2] },
        ],
      },
      { name: 'Empty', cells: [] },
      { name: 'Chart', kind: 2, cells: [] },
    ],
  });

  it('reads sheet names, text, numbers, booleans, errors, dates and formula results', async () => {
    const { sheets, warnings } = await importFromXls(book);
    expect(warnings).toEqual([]);
    expect(sheets.map((s) => s.name)).toEqual(['People', 'Empty']);
    expect(sheets[0].headers).toEqual(['Name', 'Qty', 'Joined', 'Ok']);
    expect(sheets[0].rows).toEqual([
      { Name: 'Ann', Qty: 2.5, Joined: '2024-03-05', Ok: true },
      { Name: 'Zoë', Qty: -7, Joined: '2024-03-05T12:00:00', Ok: '#DIV/0!' },
      { Name: 'Joined text', Qty: 9, Joined: false, Ok: null },
      { Name: null, Qty: 12.34, Joined: 1, Ok: 2 },
    ]);
  });
  it('gives the matrix as a block with null for empty cells', async () => {
    const { sheets } = await importFromXls(book, { headerRow: false });
    expect(sheets[0].matrix[0]).toEqual(['Name', 'Qty', 'Joined', 'Ok']);
    expect(sheets[0].matrix[4]).toEqual([null, 12.34, 1, 2]);
    expect(sheets[1].matrix).toEqual([]);
  });
  it('reads one sheet by name or index, and rejects an unknown one', async () => {
    expect((await importFromXls(book, { sheet: 'empty' })).sheets.map((s) => s.name)).toEqual(['Empty']);
    expect((await importFromXls(book, { sheet: 0 })).sheets.map((s) => s.name)).toEqual(['People']);
    await expect(importFromXls(book, { sheet: 'Nope' })).rejects.toThrow('not found');
  });
  it('reads dates from the 1904 system', async () => {
    const b = makeXls({ date1904: true, sheets: [{ name: 'S', cells: [{ r: 0, c: 0, number: 1 }, { r: 1, c: 0, number: 43894, xf: 1 }] }] });
    expect((await importFromXls(b, { headerRow: false })).sheets[0].matrix[1][0]).toBe('2024-03-05');
  });
  it('joins a shared string that CONTINUE records carry on, in both widths', async () => {
    const long = 'abcdefghij'.repeat(30);
    const wideText = 'Zoë€'.repeat(40);
    for (const text of [long, wideText]) {
      const b = makeXls({ sst: [text, 'next'], splitSst: 17, sheets: [{ name: 'S', cells: [{ r: 0, c: 0, sst: 0 }, { r: 0, c: 1, sst: 1 }] }] });
      expect((await importFromXls(b, { headerRow: false })).sheets[0].matrix[0]).toEqual([text, 'next']);
    }
  });
  it('reads a workbook that sits in the mini stream or a stream called Book', async () => {
    const small = makeXls({ streamName: 'Book', sheets: [{ name: 'S', cells: [{ r: 0, c: 0, number: 5 }] }] });
    expect((await importFromXls(small, { headerRow: false })).sheets[0].matrix).toEqual([[5]]);
    const big = makeXls({ pad: true, sheets: [{ name: 'S', cells: [{ r: 0, c: 0, number: 6 }] }] });
    expect((await importFromXls(big, { headerRow: false })).sheets[0].matrix).toEqual([[6]]);
  });
  it('rejects files it cannot read', async () => {
    await expect(importFromXls(new Uint8Array(100))).rejects.toThrow('not an Excel');
    await expect(importFromXls(makeXls({ version: 0x500, sheets: [] }))).rejects.toThrow('Excel 5');
    await expect(importFromXls(makeXls({ filepass: true, sheets: [] }))).rejects.toThrow('password');
    await expect(importFromXls(makeOle([{ name: 'Other', data: [1, 2, 3] }]))).rejects.toThrow('no workbook');
  });
  it('does not loop on a sector chain that points at itself', async () => {
    const bytes = makeXls({ pad: true, sheets: [{ name: 'S', cells: [] }] });
    // Point the workbook stream's first sector at itself in the allocation table
    const v = new DataView(bytes.buffer);
    const fatSector = v.getUint32(0x4c, true);
    for (let i = 0; i < 128; i++) v.setUint32(512 + fatSector * 512 + i * 4, 0, true);
    await expect(importFromXls(bytes)).rejects.toThrow();
  });
});

describe('importFromXls with a file another program wrote', () => {
  // A workbook made by the xlwt library, with a date and time format, a Unicode string and two sheets
  const SAMPLE =
    '0M8R4KGxGuEAAAAAAAAAAAAAAAAAAAAAPgADAP7/CQAGAAAAAAAAAAAAAAABAAAACQAAAAAAAAAAEAAA/v///wAAAAD+////AAAAAAgAAAD///////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////8JCBAAAAYFALsNzAcAAAAABgAAAOEAAgCwBMEAAgAAAOIAAABcAHAATm9uZSAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgIEIAAgCwBGEBAgAAAD0BBAABAAIAnAACAA4AGQACAAAAEgACAAAAYwACAAAAEwACAAAArwECAAAAvAECAAAAQAACAAAAjQACAAAAPQASAOABWgDPP04qOAAAAAAAAQBYAiIAAgAAAA4AAgABALcBAgAAANoAAgAAADEAFQDIAAAA/3+QAQAAAAABAAUAQXJpYWwxABUAyAAAAP9/kAEAAAAAAQAFAEFyaWFsMQAVAMgAAAD/f5ABAAAAAAEABQBBcmlhbDEAFQDIAAAA/3+QAQAAAAABAAUAQXJpYWwxABUAyAAAAP9/kAEAAAAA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AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAAAAIAAAADAAAABAAAAAUAAAAGAAAABwAAAP7////9/////v////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////////9SAG8AbwB0ACAARQBuAHQAcgB5AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAFgAFAf//////////AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAP7///8AAAAAAAAAAFcAbwByAGsAYgBvAG8AawAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAASAAIB////////////////AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAH///////////////8AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD+////AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAf///////////////wAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAP7///8AAAAAAAAAAA==';
  it('reads it', async () => {
    const { sheets, warnings } = await importFromXls(Uint8Array.from(Buffer.from(SAMPLE, 'base64')));
    expect(warnings).toEqual([]);
    expect(sheets.map((s) => s.name)).toEqual(['Orders', 'Other']);
    expect(sheets[0].rows).toEqual([
      { Name: 'Zoë', Qty: 2.75, Date: '2024-03-05T13:30:00', Paid: true },
      { Name: 'Bob', Qty: -1234567, Date: null, Paid: false },
    ]);
    expect(sheets[1].matrix).toEqual([['日本語']]);
  });
});

describe('importFromXlsb', () => {
  const book = makeXlsb({
    sst: ['Name', 'Qty', 'Ann', 'Zoë'],
    sheets: [
      {
        name: 'People',
        rows: [
          { r: 0, cells: [{ c: 0, sst: 0 }, { c: 1, sst: 1 }, { c: 2, text: 'Joined' }, { c: 3, text: 'Ok' }] },
          { r: 1, cells: [{ c: 0, sst: 2 }, { c: 1, real: 2.5 }, { c: 2, real: 45356, xf: 1 }, { c: 3, bool: true }] },
          { r: 2, cells: [{ c: 0, sst: 3 }, { c: 1, rk: rkInt(-7) }, { c: 2, real: 45356.5, xf: 2 }, { c: 3, error: 7 }] },
          { r: 3, cells: [{ c: 0, formulaText: 'text' }, { c: 1, formulaReal: 9 }, { c: 3, blank: true }] },
        ],
      },
      { name: 'Two', rows: [{ r: 0, cells: [{ c: 0, text: 'x' }] }] },
    ],
  });
  it('reads sheet names, text, numbers, booleans, errors, dates and formula results', async () => {
    const { sheets, warnings } = await importFromXlsb(book);
    expect(warnings).toEqual([]);
    expect(sheets.map((s) => s.name)).toEqual(['People', 'Two']);
    expect(sheets[0].rows).toEqual([
      { Name: 'Ann', Qty: 2.5, Joined: '2024-03-05', Ok: true },
      { Name: 'Zoë', Qty: -7, Joined: '2024-03-05T12:00:00', Ok: '#DIV/0!' },
      { Name: 'text', Qty: 9, Joined: null, Ok: null },
    ]);
  });
  it('picks a sheet and reads the 1904 date system', async () => {
    expect((await importFromXlsb(book, { sheet: 'two', headerRow: false })).sheets[0].matrix).toEqual([['x']]);
    const b = makeXlsb({ date1904: true, sheets: [{ name: 'S', rows: [{ r: 0, cells: [{ c: 0, real: 43894, xf: 1 }] }] }] });
    expect((await importFromXlsb(b, { headerRow: false })).sheets[0].matrix).toEqual([['2024-03-05']]);
  });
  it('rejects a ZIP that is not a workbook', async () => {
    await expect(importFromXlsb(new Uint8Array([1, 2, 3]))).rejects.toThrow();
  });
});

describe('importFromExcelFile', () => {
  it('tells the formats by their bytes', async () => {
    const xls = makeXls({ sheets: [{ name: 'A', cells: [{ r: 0, c: 0, number: 1 }] }] });
    const xlsb = makeXlsb({ sheets: [{ name: 'B', rows: [{ r: 0, cells: [{ c: 0, real: 1 }] }] }] });
    expect((await importFromExcelFile(xls)).sheets[0].name).toBe('A');
    expect((await importFromExcelFile(xlsb)).sheets[0].name).toBe('B');
    const { exportToXlsxBytes } = await import('../index.js');
    const xlsx = exportToXlsxBytes([{ id: '1', data: { a: 1 } }], [{ key: 'a', title: 'A' }], { sheetName: 'C' });
    expect((await importFromExcelFile(xlsx)).sheets[0].name).toBe('C');
  });
});
