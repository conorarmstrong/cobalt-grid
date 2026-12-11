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
    s.setNames({ Sales: 'B1:B3' });
    put(s, rows[3], '=SUM(Sales)*2');
    s.setData([...rows], columns);
    expect(value(s, rows[3])).toBe(120);
  });

  it('reads a name in any case and leaves function names and strings alone', () => {
    const { s, rows } = setup();
    s.setNames({ sum: 'A1:A2', Tax: 'A1' });
    put(s, rows[3], '=SUM(tax, 2)&"Tax"');
    expect(value(s, rows[3])).toBe('3Tax');
  });

  it('follows its cells when the view is sorted', () => {
    const { s, rows } = setup();
    s.setNames({ First: 'B1' });
    put(s, rows[3], '=First+1');
    s.setView([...rows].reverse(), columns);
    s.setData([...rows], columns);
    expect(value(s, rows[3])).toBe(11);
  });

  it('gives #NAME? once a name is removed, and works again when it returns', () => {
    const { s, rows } = setup();
    s.setNames({ Sales: 'B1:B3' });
    put(s, rows[3], '=SUM(Sales)');
    expect(value(s, rows[3])).toBe(60);
    s.setNames({});
    const gone = value(s, rows[3]);
    expect(isFormulaError(gone) && gone.code).toBe('#NAME?');
    s.setNames({ Sales: 'B1:B2' });
    expect(value(s, rows[3])).toBe(30);
  });

  it('leaves out names and ranges it cannot use', () => {
    const { s, rows } = setup();
    s.setNames({ A1: 'B1', Q4: 'B1', '1st': 'B1', TRUE: 'B1', Ok: 'SUM(B1)', Past: 'B9', Good: 'B1' });
    put(s, rows[2], '=Good+Past');
    const out = value(s, rows[2]);
    expect(isFormulaError(out) && out.code).toBe('#NAME?');
    put(s, rows[3], '=Good');
    expect(value(s, rows[3])).toBe(10);
    expect(isValidRangeName('Net_Sales.2024')).toBe(true);
    expect(isValidRangeName('Ok')).toBe(true);
  });

  it('ignores the same map again and changes with a different one', () => {
    const { s, rows } = setup();
    s.setNames({ Sales: 'B1:B3' });
    put(s, rows[3], '=SUM(Sales)');
    expect(value(s, rows[3])).toBe(60);
    s.setNames({ Sales: 'B1:B3' });
    expect(value(s, rows[3])).toBe(60);
    s.setNames({ Sales: 'B1:B2' });
    expect(value(s, rows[3])).toBe(30);
  });

  it('exports the range a name stands for', () => {
    const { s, rows } = setup();
    s.setNames({ Sales: 'B1:B3' });
    put(s, rows[3], '=SUM(Sales)');
    const out = s.forExport([...rows], columns);
    expect((out[3].data as Rec).b).toBe('=SUM(B1:B3)');
  });
});
