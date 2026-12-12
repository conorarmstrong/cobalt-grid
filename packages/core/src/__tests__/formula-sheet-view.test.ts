import { describe, expect, it } from 'vitest';
import type { ColumnDef, GridRow } from '../types.js';
import { FormulaSheet } from '../formula-sheet.js';

type Rec = { a: number };
const cols = [{ key: 'a', title: 'A' }] as unknown as ColumnDef<Rec>[];

function rows(kinds: string[], reads: { n: number }): GridRow<Rec>[] {
  return kinds.map((kind, i) => {
    const r = { id: `r${i}`, data: { a: i } } as unknown as GridRow<Rec>;
    Object.defineProperty(r, 'kind', {
      get() {
        reads.n++;
        return kind;
      },
    });
    return r;
  });
}

describe('FormulaSheet.setView', () => {
  it('does not scan the rows until a formula reads the view', () => {
    const reads = { n: 0 };
    const sheet = new FormulaSheet<Rec>();
    sheet.setView(rows(['data', 'data', 'data'], reads), cols);
    expect(reads.n).toBe(0);
    sheet.bind('=A1');
    expect(reads.n).toBeGreaterThan(0);
  });

  it('still counts only record rows for A1', () => {
    const reads = { n: 0 };
    const sheet = new FormulaSheet<Rec>();
    const view = rows(['group', 'data', 'detail', 'data'], reads);
    sheet.setView(view, cols);
    // A2 is the second record, which is the fourth row of the view
    expect(sheet.bind('=A2')).toContain(String(view[3].id));
  });
});
