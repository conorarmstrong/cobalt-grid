import { describe, expect, it } from 'vitest';
import {
  FormulaEngine,
  StableFormulaSheet,
  isFormulaError,
  type ColumnDef,
  type FormulaCellProvider,
  type GridRow,
} from '../index.js';

type Rec = Record<string, unknown>;

function sheetOf(rows: unknown[][]): FormulaCellProvider {
  return {
    getRawCellValue: (r, c) => rows[r]?.[c],
    getUsedRange: () => ({ rows: rows.length, cols: Math.max(0, ...rows.map((r) => r.length)) }),
  };
}

const fe = new FormulaEngine();
const ev = (f: string, p: FormulaCellProvider = sheetOf([])): unknown => {
  const r = fe.evaluate(f, p);
  return isFormulaError(r) ? r.code : r;
};

describe('a reference qualified with the sheet own name', () => {
  const columns: ColumnDef<Rec>[] = [
    { key: 'a', title: 'A', dataType: 'number' },
    { key: 'b', title: 'B' },
  ];

  it('is a precedent, so incremental recalc invalidates it', () => {
    const sheet = new StableFormulaSheet<Rec>();
    const base: GridRow<Rec>[] = [{ id: 'r1', data: { a: 1 } }];
    sheet.setData(base, columns);
    sheet.setView(base, columns);
    sheet.wrapProvider((p) => {
      const self: FormulaCellProvider = { ...p, resolveSheet: (n) => (n === 'P' ? self : undefined) };
      return self;
    });
    let rows: GridRow<Rec>[] = [{ id: 'r1', data: { a: 1 }, formulas: { b: sheet.bind('=P!A1') } }];
    sheet.setData(rows, columns);
    sheet.setView(rows, columns);
    expect(sheet.evaluate(rows[0], columns[1])).toBe(1);
    rows = [{ ...rows[0], data: { a: 9 } }];
    sheet.setData(rows, columns);
    sheet.setView(rows, columns);
    expect(sheet.evaluate(rows[0], columns[1])).toBe(9);
  });
});

describe('dates before 1900', () => {
  it('parsed text before 1900-01-01 is not a date', () => {
    expect(ev('=DATEVALUE("1899-12-31")')).toBe('#VALUE!');
    expect(ev('=YEAR("1899-12-31")')).toBe('#VALUE!');
  });

  it('EDATE and EOMONTH going before serial 1 are #NUM!', () => {
    expect(ev('=EDATE(DATE(1900,1,1),-1)')).toBe('#NUM!');
    expect(ev('=EOMONTH(DATE(1900,1,1),-2)')).toBe('#NUM!');
    // Checked in Excel: the end of the month before serial 1 is serial 0, which Excel refuses
    expect(ev('=EOMONTH(1,-1)')).toBe('#NUM!');
  });

  it('DATE still adds 1900 to a year below 1900', () => {
    expect(ev('=YEAR(DATE(99,1,1))')).toBe(1999);
  });
});

describe('LARGE and SMALL truncate k', () => {
  it('truncates', () => {
    expect(ev('=LARGE({10,20,30},1.9)')).toBe(30);
    expect(ev('=SMALL({10,20,30},1.9)')).toBe(10);
    expect(ev('=SMALL({10,20,30},2.2)')).toBe(20);
  });
  it('is #NUM! for k below 1 after truncating', () => {
    expect(ev('=LARGE({10,20,30},0.9)')).toBe('#NUM!');
    expect(ev('=SMALL({10,20,30},0.2)')).toBe('#NUM!');
  });
});

describe('SUMIF and AVERAGEIF with a short sum range', () => {
  const p = sheetOf([
    [1, 10],
    [2, 20],
    [3, 30],
  ]);
  it('resizes the sum range to the criteria range', () => {
    expect(ev('=SUMIF(A1:A3,">0",B1)', p)).toBe(60);
    expect(ev('=AVERAGEIF(A1:A3,">1",B1)', p)).toBe(25);
    expect(ev('=SUMIF(A1:A3,">1",B2:B2)', p)).toBe(30);
  });
  it('lists the resized range as a precedent', () => {
    expect(fe.extractReferences('=SUMIF(A1:A3,">0",B1)').ranges).toContainEqual({ r1: 0, r2: 2, c1: 1, c2: 1 });
    expect(fe.extractDependencies('=SUMIF(A1:A3,">0",B1)')).toContain('2:1');
  });
  it('leaves a full sized sum range alone', () => {
    expect(ev('=SUMIF(A1:A3,">1",B1:B3)', p)).toBe(50);
  });
});

describe('EOMONTH and Excel February 1900', () => {
  it('sees the phantom 29 Feb 1900', () => {
    expect(ev('=EOMONTH(DATE(1900,1,1),1)')).toBe(60);
    expect(ev('=EDATE(DATE(1900,1,31),1)')).toBe(60);
    expect(ev('=EOMONTH(DATE(1900,2,29),0)')).toBe(60);
    expect(ev('=EOMONTH(DATE(1900,2,29),1)')).toBe(91);
  });
});

describe('CHAR and CODE use Windows-1252 for 128 to 159', () => {
  it('maps the euro and friends', () => {
    expect(ev('=CHAR(128)')).toBe('€');
    expect(ev('=CHAR(150)')).toBe('–');
    expect(ev('=CODE("€")')).toBe(128);
    expect(ev('=CODE("–")')).toBe(150);
  });
  it('keeps Latin-1 above 159', () => {
    expect(ev('=CHAR(233)')).toBe('é');
    expect(ev('=CODE("é")')).toBe(233);
    expect(ev('=CHAR(160)')).toBe(' ');
  });
});
