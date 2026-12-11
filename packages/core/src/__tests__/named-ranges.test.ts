import { describe, expect, it } from 'vitest';
import { StableFormulaSheet, isFormulaError, isValidRangeName, type ColumnDef, type GridRow } from '../index.js';

type Rec = Record<string, unknown>;
const columns: ColumnDef<Rec>[] = [
  { key: 'a', title: 'A' },
  { key: 'b', title: 'B' },
];
const data = (): GridRow<Rec>[] => [
  { id: 'r1', data: { a: 1, b: 10 } },
  { id: 'r2', data: { a: 2, b: 20 } },
  { id: 'r3', data: { a: 3, b: 30 } },
  { id: 'r4', data: { a: 4, b: '' } },
];

function setup(view?: GridRow<Rec>[]) {
  const rows = data();
  const s = new StableFormulaSheet<Rec>();
  s.setData(rows, columns);
  s.setView(view ?? rows, columns);
  return { s, rows };
}
// A formula typed in a cell, stored as the sheet binds it
const put = (s: StableFormulaSheet<Rec>, row: GridRow<Rec>, text: string) => {
  (row.data as Rec).b = s.bind(text);
};
const value = (s: StableFormulaSheet<Rec>, row: GridRow<Rec>) => s.evaluate(row, columns[1]);

describe('named ranges', () => {
  it('uses a name in a formula', () => {
    const { s, rows } = setup();
    expect(s.defineName('Sales', 'B1:B3')).toBe(true);
    put(s, rows[3], '=SUM(Sales)*2');
    s.setData([...rows], columns);
    expect(value(s, rows[3])).toBe(120);
  });

  it('reads a name in any case and leaves function names and strings alone', () => {
    const { s, rows } = setup();
    s.defineName('sum', 'A1:A2');
    s.defineName('Tax', 'A1');
    put(s, rows[3], '=SUM(tax, 2)&"Tax"');
    expect(value(s, rows[3])).toBe('3Tax');
  });

  it('follows its cells when the view is sorted', () => {
    const { s, rows } = setup();
    s.defineName('First', 'B1');
    put(s, rows[3], '=First+1');
    const reversed = [...rows].reverse();
    s.setView(reversed, columns);
    s.setData([...rows], columns);
    expect(value(s, rows[3])).toBe(11);
    expect(s.getNames()).toEqual({ First: 'B4' });
  });

  it('gives #NAME? once a name is removed, and works again when it returns', () => {
    const { s, rows } = setup();
    s.defineName('Sales', 'B1:B3');
    put(s, rows[3], '=SUM(Sales)');
    expect(value(s, rows[3])).toBe(60);
    expect(s.removeName('sales')).toBe(true);
    const gone = value(s, rows[3]);
    expect(isFormulaError(gone) && gone.code).toBe('#NAME?');
    s.defineName('Sales', 'B1:B2');
    expect(value(s, rows[3])).toBe(30);
    expect(s.removeName('nope')).toBe(false);
  });

  it('refuses names and ranges it cannot use', () => {
    const { s } = setup();
    expect(s.defineName('A1', 'B1')).toBe(false);
    expect(s.defineName('Q4', 'B1')).toBe(false);
    expect(s.defineName('1st', 'B1')).toBe(false);
    expect(s.defineName('TRUE', 'B1')).toBe(false);
    expect(s.defineName('Ok', 'SUM(B1)')).toBe(false);
    expect(s.defineName('Past', 'B9')).toBe(false);
    expect(s.getNames()).toEqual({});
    expect(isValidRangeName('Net_Sales.2024')).toBe(true);
  });

  it('is set whole from a map, and ignores the same map again', () => {
    const { s } = setup();
    s.setNames({ Sales: 'B1:B3', bad: 'nope' });
    expect(s.getNames()).toEqual({ Sales: 'B1:B3' });
    s.setNames({ Sales: 'B1:B3', bad: 'nope' });
    s.setNames(undefined);
    expect(s.getNames()).toEqual({});
  });

  it('exports the range a name stands for', () => {
    const { s, rows } = setup();
    s.defineName('Sales', 'B1:B3');
    put(s, rows[3], '=SUM(Sales)');
    const out = s.forExport([...rows], columns);
    expect((out[3].data as Rec).b).toBe('=SUM(B1:B3)');
  });
});
