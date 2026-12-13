import { describe, expect, it, vi } from 'vitest';
import { findCellText } from '../find-search.js';
import { FIND_MATCH_CAP, createFindSearch, findPattern } from '../find-search-run.js';
import { formatCellValue } from '../data-pipeline.js';
import type { ColumnDef, GridRow } from '../types.js';

type Rec = Record<string, unknown>;
const cols: ColumnDef<Rec>[] = [
  { key: 'a', title: 'A' },
  { key: 'n', title: 'N', dataType: 'number', decimals: 2 },
];
const mk = (n: number): GridRow<Rec>[] => Array.from({ length: n }, (_, i) => ({ id: i, data: { a: i % 3 === 0 ? 'Needle' : 'hay', n: i } }));
const text = (row: GridRow<Rec>, _ri: number, col: ColumnDef<Rec>) => findCellText((row.data as Rec)[col.key], row, col);

describe('find search', () => {
  it('treats the query as plain text, case blind', () => {
    expect(findPattern('')).toBeNull();
    expect(findPattern('a.c')?.test('abc')).toBe(false);
    expect(findPattern('a.c')?.test('xA.C')).toBe(true);
    expect(findPattern('(')?.test('f(x)')).toBe(true);
  });
  it('matches displayed text, by row then column', () => {
    const s = createFindSearch({ rows: mk(7), columns: cols, pattern: findPattern('needle') as RegExp, text });
    s.step(1000);
    expect(s.done).toBe(true);
    expect(s.matches).toEqual([
      { rowIndex: 0, colIndex: 0 },
      { rowIndex: 3, colIndex: 0 },
      { rowIndex: 6, colIndex: 0 },
    ]);
  });
  it('reads the formatted number, not the raw one', () => {
    const rows = mk(3);
    expect(formatCellValue(1, rows[1], cols[1])).toBe('1.00');
    const s = createFindSearch({ rows, columns: cols, pattern: findPattern('1.00') as RegExp, text });
    s.step(1000);
    expect(s.matches).toEqual([{ rowIndex: 1, colIndex: 1 }]);
  });
  it('skips group rows and cells that draw no text', () => {
    const rows: GridRow<Rec>[] = [{ id: 'g', data: { a: 'needle' }, kind: 'group' }, ...mk(1)];
    const s = createFindSearch({ rows, columns: [{ key: 'a', title: 'A', dataType: 'boolean' }], pattern: findPattern('needle') as RegExp, text });
    s.step(1000);
    expect(s.matches).toEqual([]);
  });
  it('works in slices and stops at the cap', () => {
    const rows = mk(1_000_000).map((r) => ({ ...r, data: { a: 'x', n: 1 } }));
    const s = createFindSearch({ rows, columns: cols, pattern: findPattern('x') as RegExp, text });
    const start = Date.now();
    while (!s.step(4)) continue;
    expect(s.capped).toBe(true);
    expect(s.matches).toHaveLength(FIND_MATCH_CAP);
    expect(Date.now() - start).toBeLessThan(2000);
  });
  it('a million rows with no match is searched in many slices, each short', () => {
    // A clock that moves only as cells are read, so a busy machine cannot stretch a slice
    let clock = 0;
    const clockSpy = vi.spyOn(performance, 'now').mockImplementation(() => clock);
    const ticking: typeof text = (row, ri, col, ci) => {
      clock += 0.001;
      return text(row, ri, col, ci);
    };
    try {
      const rows = mk(1_000_000);
      const s = createFindSearch({ rows, columns: cols, pattern: findPattern('zzz') as RegExp, text: ticking });
      let slices = 0;
      let longest = 0;
      while (!s.done) {
        const t0 = clock;
        s.step(8);
        longest = Math.max(longest, clock - t0);
        slices++;
      }
      expect(slices).toBeGreaterThan(1);
      // The budget is 8 ms and it is checked every 256 rows, so a slice runs a little past it at most
      expect(longest).toBeLessThan(100);
      expect(longest).toBeGreaterThanOrEqual(8);
      expect(s.matches).toEqual([]);
    } finally {
      clockSpy.mockRestore();
    }
  });
});
