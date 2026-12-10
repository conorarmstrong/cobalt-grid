import { describe, expect, it } from 'vitest';
import { StableFormulaSheet, isFormulaError, type ColumnDef, type GridRow } from '../index.js';

type Rec = Record<string, unknown>;

const columns: ColumnDef<Rec>[] = [
  { key: 'a', title: 'A' },
  { key: 'b', title: 'B' },
];
const show = (v: unknown): unknown => (isFormulaError(v) ? v.code : v);

function setup() {
  const target: GridRow<Rec> = { id: 'tmp', data: { a: 5, b: 0 } };
  const holder: GridRow<Rec> = { id: 'x', data: { a: 1, b: '=A1*2' } };
  const rows = [target, holder];
  const sheet = new StableFormulaSheet<Rec>();
  sheet.setData(rows, columns);
  sheet.setView(rows, columns);
  sheet.bindLoaded(rows);
  return { target, holder, sheet };
}

function replaceId(
  sheet: StableFormulaSheet<Rec>,
  target: GridRow<Rec>,
  holder: GridRow<Rec>,
  oldId: string,
  newId: string
): GridRow<Rec>[] {
  sheet.alias(oldId, newId);
  const rows = [{ ...target, id: newId }, holder];
  sheet.setData(rows, columns);
  sheet.setView(rows, columns);
  return rows;
}

describe('row key replacement keeps references working', () => {
  it('follows a key replaced twice', () => {
    const { target, holder, sheet } = setup();
    replaceId(sheet, target, holder, 'tmp', 'srv1');
    replaceId(sheet, target, holder, 'srv1', 'srv2');
    expect(show(sheet.evaluate(holder, columns[1]))).toBe(10);
  });

  it('shows A1 text and exports a formula after a key was replaced', () => {
    const { target, holder, sheet } = setup();
    const rows = replaceId(sheet, target, holder, 'tmp', 'srv1');
    expect(sheet.display(holder, columns[1])).toBe('=A1*2');
    expect(sheet.forExport(rows, columns)[1].formulas).toEqual({ b: '=A1*2' });
  });
});

describe('a removed row', () => {
  it('shows #REF! in the editor text, not the internal binding', () => {
    const a: GridRow<Rec> = { id: 'a', data: { a: 5, b: 0 } };
    const b: GridRow<Rec> = { id: 'b', data: { a: 1, b: '=A1*2' } };
    const sheet = new StableFormulaSheet<Rec>();
    sheet.setData([a, b], columns);
    sheet.setView([a, b], columns);
    sheet.bindLoaded([a, b]);
    sheet.setData([b], columns);
    sheet.setView([b], columns);
    expect(show(sheet.evaluate(b, columns[1]))).toBe('#REF!');
    expect(sheet.display(b, columns[1])).toBe('=#REF!*2');
  });
});

describe('a formula that returns an array', () => {
  it('keeps its array result when a dependent was read first', () => {
    const rows: GridRow<Rec>[] = [
      { id: 'r1', data: { a: 1, b: 7 }, formulas: { a: '=[r1|b]:[r2|b]' } },
      { id: 'r2', data: { a: 2, b: 8 } },
      { id: 'r3', data: { a: 3, b: '=[r1|a]' } },
    ];
    const inc = new StableFormulaSheet<Rec>();
    const full = new StableFormulaSheet<Rec>(undefined, { incremental: false });
    inc.setData(rows, columns);
    full.setData(rows, columns);
    expect(inc.evaluate(rows[2], columns[1])).toBe(full.evaluate(rows[2], columns[1]));
    expect(inc.evaluate(rows[0], columns[0])).toEqual(full.evaluate(rows[0], columns[0]));
  });

  it('still recalculates a dependent of an array cell after an edit', () => {
    const rows: GridRow<Rec>[] = [
      { id: 'r1', data: { a: 1, b: 7 }, formulas: { a: '=[r1|b]:[r2|b]' } },
      { id: 'r2', data: { a: 2, b: 8 } },
      { id: 'r3', data: { a: 3, b: '=[r1|a]' } },
    ];
    const inc = new StableFormulaSheet<Rec>();
    inc.setData(rows, columns);
    expect(inc.evaluate(rows[2], columns[1])).toBe(7);
    const next = rows.slice();
    next[0] = { ...rows[0], data: { a: 1, b: 70 } };
    inc.setData(next, columns);
    expect(inc.evaluate(next[2], columns[1])).toBe(70);
  });
});

describe('a view with group and detail rows', () => {
  it('counts only records when A1 is typed and shown', () => {
    const r1: GridRow<Rec> = { id: 'r1', data: { a: 5, b: 0 } };
    const r2: GridRow<Rec> = { id: 'r2', data: { a: 6, b: 0 } };
    const group: GridRow<Rec> = { id: 'g:x', kind: 'group', data: {} };
    const detail: GridRow<Rec> = { id: 'r1:detail', kind: 'detail', data: {} };
    const sheet = new StableFormulaSheet<Rec>();
    sheet.setData([r1, r2], columns);
    sheet.setView([group, r1, detail, r2], columns);
    expect(sheet.bind('=A1+A2')).toBe('=[r1|a]+[r2|a]');
    r2.formulas = { b: '=[r1|a]+[r2|a]' };
    expect(sheet.display(r2, columns[1])).toBe('=A1+A2');
  });
});

describe('rows in the view that are copies of the data rows', () => {
  it('still redraws a dependent after an edit, as tree data copies its rows', () => {
    const raw = (a: number): GridRow<Rec>[] => [
      { id: 'r1', data: { a, b: 0 } },
      { id: 'r2', data: { a: 2, b: '=[r1|a]*2' } },
    ];
    const copies = (rows: GridRow<Rec>[]): GridRow<Rec>[] => rows.map((r) => ({ ...r, depth: 0 }));
    const sheet = new StableFormulaSheet<Rec>();
    let rows = raw(1);
    let view = copies(rows);
    sheet.setData(rows, columns);
    sheet.setView(view, columns);
    expect(sheet.evaluate(view[1], columns[1])).toBe(2);
    const before = sheet.rowVersion('r2');
    rows = raw(5);
    view = copies(rows);
    sheet.setData(rows, columns);
    sheet.setView(view, columns);
    expect(sheet.rowVersion('r2')).not.toBe(before);
    expect(sheet.evaluate(view[1], columns[1])).toBe(10);
  });
});
