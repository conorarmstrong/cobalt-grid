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
