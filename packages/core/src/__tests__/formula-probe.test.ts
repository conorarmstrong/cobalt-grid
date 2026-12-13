import { describe, expect, it } from 'vitest';
import { FormulaEngine } from '../formula-engine.js';
import { isFormulaError } from '../formula-error.js';
import { FORMULA_PENDING, FormulaSheet } from '../formula-sheet.js';
import type { ColumnDef, GridRow } from '../types.js';

type Rec = { a: number; b: number };
const cols = [
  { key: 'a', title: 'A' },
  { key: 'b', title: 'B' },
] as unknown as ColumnDef<Rec>[];
const rows = [
  { id: 1, data: { a: 1, b: 10 } },
  { id: 2, data: { a: 2, b: 20 } },
] as unknown as GridRow<Rec>[];

describe('FormulaEngine.probe', () => {
  const engine = new FormulaEngine();
  const provider = {
    getRawCellValue: (r: number, c: number) => rows[r]?.data[c === 0 ? 'a' : 'b'],
    getFormula: () => undefined,
    isFormulaAllowed: () => true,
    getUsedRange: () => ({ rows: 2, cols: 2 }),
  };
  it('works a formula out and keeps nothing', () => {
    expect(engine.probe('=A1+B2', provider, { row: 0, col: 0 })).toEqual({ ok: true, value: 21 });
  });
  it('gives the reason a formula cannot be read', () => {
    const r = engine.probe('=(1+', provider);
    expect(r.ok).toBe(false);
    expect(r.ok === false && r.message.length > 0).toBe(true);
  });
  it('reads only when asked not to evaluate', () => {
    expect(engine.probe('=A1', provider, undefined, false)).toEqual({ ok: true, value: undefined });
    expect(engine.probe('=1+', provider, undefined, false).ok).toBe(false);
  });
  it('returns a formula that fails as a value', () => {
    const r = engine.probe('=1/0', provider);
    expect(r.ok && isFormulaError(r.value)).toBe(true);
  });
});

describe('FormulaSheet.probe', () => {
  it('is pending without an engine', () => {
    const sheet = new FormulaSheet<Rec>();
    expect(sheet.probe('=A1', rows[0], cols[0])).toEqual({ ok: true, value: FORMULA_PENDING });
  });
  it('reads typed A1 text against the view', () => {
    const sheet = new FormulaSheet<Rec>(new FormulaEngine());
    sheet.setData(rows, cols);
    sheet.setView(rows, cols);
    expect(sheet.probe('=A2*B1', rows[0], cols[0])).toEqual({ ok: true, value: 20 });
    expect(sheet.probe('=A2*', rows[0], cols[0]).ok).toBe(false);
    expect(sheet.probe('=A2*', rows[0], cols[0], false).ok).toBe(false);
  });
});
