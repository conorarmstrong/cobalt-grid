import { describe, expect, it } from 'vitest';
import type { ColumnDef } from '@cobalt-grid/core';
import { buildModels, fakeEngine } from '../testing/index.js';
import { wrapText } from '../features/wrap-text.js';

type Rec = Record<string, unknown>;
const COLS: ColumnDef<Rec>[] = [
  { key: 'a', title: 'A', width: 100 },
  { key: 'b', title: 'B', width: 100, wrapText: true },
  { key: 'c', title: 'C', width: 100, autoHeight: true },
  { key: 'd', title: 'D', width: 100, autoHeight: true, wrapText: false },
];
const ROWS: Rec[] = [{ id: 1, a: 'x', b: 'y', c: 'z', d: 'w' }];

describe('wrapText', () => {
  it('is needed only when a column wraps', () => {
    expect(wrapText.needed({} as never, fakeEngine(ROWS, COLS).getState() as never)).toBe(true);
    expect(wrapText.needed({} as never, fakeEngine(ROWS, [COLS[0]]).getState() as never)).toBe(false);
  });

  it('marks the cells of wrapping columns with the class and the column key', () => {
    const [row] = buildModels(fakeEngine(ROWS, COLS), [wrapText as never]);
    const by = (k: string) => row.cells.find((c) => c.colKey === k)!;
    expect(by('a').cls).not.toContain('cg-cell-wrap');
    expect(by('a').attrs['data-ck']).toBeUndefined();
    expect(by('b').cls).toContain('cg-cell-wrap');
    expect(by('b').attrs['data-ck']).toBe('b');
    expect(by('c').cls).toContain('cg-cell-wrap');
    // An explicit wrapText of false wins over autoHeight
    expect(by('d').cls).not.toContain('cg-cell-wrap');
  });

  it('keeps the key of a wrapping cell apart from a plain one', () => {
    const [plain] = buildModels(fakeEngine(ROWS, COLS), []);
    const [wrapped] = buildModels(fakeEngine(ROWS, COLS), [wrapText as never]);
    expect(wrapped.cells[1].key).not.toBe(plain.cells[1].key);
  });
});
