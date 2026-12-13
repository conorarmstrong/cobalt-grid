import { describe, expect, it } from 'vitest';
import { GridEngine } from '../grid-engine.js';
import { isAutoHeightColumn, isWrapColumn } from '../row-heights.js';
import { RowHeightCache, rowValueSignature, scrollTopToVirtual, virtualToScrollTop } from '../row-heights-measure.js';
import type { ColumnDef } from '../types.js';

type Rec = Record<string, unknown>;

describe('column opt-in', () => {
  it('needs autoHeight on the column, or the grid option plus wrapText', () => {
    expect(isAutoHeightColumn({ key: 'a', title: 'A' })).toBe(false);
    expect(isAutoHeightColumn({ key: 'a', title: 'A', wrapText: true })).toBe(false);
    expect(isAutoHeightColumn({ key: 'a', title: 'A', wrapText: true }, true)).toBe(true);
    expect(isAutoHeightColumn({ key: 'a', title: 'A' }, true)).toBe(false);
    expect(isAutoHeightColumn({ key: 'a', title: 'A', autoHeight: true })).toBe(true);
    expect(isAutoHeightColumn({ key: 'a', title: 'A', autoHeight: false, wrapText: true }, true)).toBe(false);
    expect(isAutoHeightColumn({ key: 'a', title: 'A', autoHeight: true, wrapText: false })).toBe(false);
  });

  it('wraps for wrapText or autoHeight unless wrapText is false', () => {
    expect(isWrapColumn({ key: 'a', title: 'A' })).toBe(false);
    expect(isWrapColumn({ key: 'a', title: 'A', wrapText: true })).toBe(true);
    expect(isWrapColumn({ key: 'a', title: 'A', autoHeight: true })).toBe(true);
    expect(isWrapColumn({ key: 'a', title: 'A', autoHeight: true, wrapText: false })).toBe(false);
  });
});

describe('RowHeightCache', () => {
  it('records the tallest column and never goes below the minimum', () => {
    const c = new RowHeightCache();
    c.setLayoutSignature('w1');
    expect(c.record('r1', new Map([['a', 80], ['b', 50]]), 'v', 36)).toBe(true);
    expect(c.get('r1')).toBe(80);
    expect(c.record('r2', new Map([['a', 10]]), 'v', 36)).toBe(true);
    expect(c.get('r2')).toBe(36);
  });

  it('reports no change when the same height is recorded again', () => {
    const c = new RowHeightCache();
    c.record('r1', new Map([['a', 80]]), 'v', 36);
    expect(c.record('r1', new Map([['a', 80]]), 'v', 36)).toBe(false);
  });

  it('adds columns measured later to a fresh entry', () => {
    const c = new RowHeightCache();
    c.record('r1', new Map([['a', 60]]), 'v', 36);
    c.record('r1', new Map([['b', 120]]), 'v', 36);
    expect(c.get('r1')).toBe(120);
  });

  it('goes stale on a new layout or new values but still answers as an estimate', () => {
    const c = new RowHeightCache();
    c.setLayoutSignature('w1');
    c.record('r1', new Map([['a', 90]]), 'x', 36);
    expect(c.isFresh('r1', 'x')).toBe(true);
    expect(c.isFresh('r1', 'y')).toBe(false);
    c.setLayoutSignature('w2');
    expect(c.isFresh('r1', 'x')).toBe(false);
    expect(c.get('r1')).toBe(90);
    // Re-measuring under the new layout drops the old column heights
    c.record('r1', new Map([['a', 50]]), 'x', 36);
    expect(c.get('r1')).toBe(50);
  });

  it('evicts the oldest entry past its limit', () => {
    const c = new RowHeightCache(2);
    c.record('a', new Map([['k', 50]]), '', 36);
    c.record('b', new Map([['k', 50]]), '', 36);
    c.record('c', new Map([['k', 50]]), '', 36);
    expect(c.size).toBe(2);
    expect(c.get('a')).toBeUndefined();
  });

  it('builds a value signature from the given columns only', () => {
    const cols: ColumnDef<Rec>[] = [{ key: 'a', title: 'A' }];
    const engine = new GridEngine<Rec>({ rows: [{ id: 1, a: 'x', b: 'y' }], columns: cols });
    const row = engine.getState().visibleRows[0];
    expect(rowValueSignature(row, cols)).toBe('x');
  });
});

describe('scroll mapping', () => {
  it('is the identity below the canvas limit', () => {
    expect(virtualToScrollTop(500, 9_000, 400, 10_000)).toBe(500);
    expect(scrollTopToVirtual(500, 9_000, 400, 10_000)).toBe(500);
  });

  it('round-trips on a scaled canvas', () => {
    const total = 50_000_000;
    const top = scrollTopToVirtual(2_000_000, total, 600, 10_000_000);
    expect(top).toBeGreaterThan(2_000_000);
    expect(virtualToScrollTop(top, total, 600, 10_000_000)).toBeCloseTo(2_000_000, 3);
  });
});

describe('engine row height resolver', () => {
  const rows = Array.from({ length: 10 }, (_, i) => ({ id: i, text: `row ${i}` }));
  const cols: ColumnDef<Rec>[] = [{ key: 'text', title: 'Text' }];

  it('stays on the uniform path without a resolver', () => {
    const engine = new GridEngine<Rec>({ rows, columns: cols, defaultRowHeight: 30 });
    const v = engine.getVirtualizer();
    expect(v.getRowOffset(5)).toBe(150);
    expect(v.getRowHeight(5)).toBe(30);
  });

  it('feeds resolved heights to the virtualiser and falls back to the default', () => {
    const engine = new GridEngine<Rec>({ rows, columns: cols, defaultRowHeight: 30 });
    const heights = new Map<unknown, number>([[2, 100]]);
    engine.setRowHeightResolver((row) => heights.get(row.id));
    const v = engine.getVirtualizer();
    expect(v.getRowHeight(2)).toBe(100);
    expect(v.getRowOffset(3)).toBe(30 * 2 + 100);
    heights.set(0, 50);
    engine.refreshRowHeights();
    expect(v.getRowOffset(3)).toBe(50 + 30 + 100);
  });

  it('notifies on refresh and returns to the default when removed', () => {
    const engine = new GridEngine<Rec>({ rows, columns: cols, defaultRowHeight: 30 });
    engine.setRowHeightResolver(() => 80);
    expect(engine.getVirtualizer().getRowHeight(0)).toBe(80);
    let calls = 0;
    engine.subscribe(() => calls++);
    engine.refreshRowHeights();
    expect(calls).toBe(1);
    engine.setRowHeightResolver(null);
    expect(engine.getVirtualizer().getRowHeight(0)).toBe(30);
  });

  it('keeps resolved heights after a sort', () => {
    const engine = new GridEngine<Rec>({ rows, columns: cols, defaultRowHeight: 30 });
    engine.setRowHeightResolver((row) => (row.id === 9 ? 120 : undefined));
    engine.setSortModel([{ colKey: 'text', direction: 'desc' }]);
    expect(engine.getVirtualizer().getRowHeight(0)).toBe(120);
  });

  it('finds the row at an offset', () => {
    const engine = new GridEngine<Rec>({ rows, columns: cols, defaultRowHeight: 30 });
    engine.setRowHeightResolver((row) => (row.id === 0 ? 100 : undefined));
    const v = engine.getVirtualizer();
    expect(v.getRowIndexAtOffset(99)).toBe(0);
    expect(v.getRowIndexAtOffset(100)).toBe(1);
  });
});

describe('set row heights', () => {
  const rows = Array.from({ length: 10 }, (_, i) => ({ id: i, text: `row ${i}` }));
  const cols: ColumnDef<Rec>[] = [{ key: 'text', title: 'Text' }];
  const make = () => new GridEngine<Rec>({ rows, columns: cols, defaultRowHeight: 30 });

  it('wins over row height and getRowHeight, and goes back when cleared', () => {
    const engine = make();
    engine.setRowHeightFn(() => 50);
    const v = engine.getVirtualizer();
    expect(engine.setRowHeight(rows[1].id as number, 90)).toBe(true);
    expect(v.getRowHeight(1)).toBe(90);
    expect(v.getRowOffset(2)).toBe(50 + 90);
    expect(engine.getFixedRowHeight(engine.getState().visibleRows[1])).toBe(90);
    expect(engine.setRowHeight(rows[1].id as number, 90)).toBe(false);
    expect(engine.setRowHeight(rows[1].id as number, null)).toBe(true);
    expect(v.getRowHeight(1)).toBe(50);
  });

  it('keeps the height with the row after a sort, and stops below 12 px', () => {
    const engine = make();
    engine.setRowHeight(rows[0].id as number, 2);
    expect(engine.getRowHeightOverrides().get(rows[0].id as number)).toBe(12);
    engine.setSortModel([{ colKey: 'text', direction: 'desc' }]);
    const at = engine.getState().visibleRows.findIndex((r) => r.id === rows[0].id);
    expect(engine.getVirtualizer().getRowHeight(at)).toBe(12);
  });

  it('tells subscribers', () => {
    const engine = make();
    let calls = 0;
    engine.subscribe(() => calls++);
    engine.setRowHeight(rows[0].id as number, 60);
    expect(calls).toBe(1);
  });
});

describe('row overscan', () => {
  const rows = Array.from({ length: 100 }, (_, i) => ({ id: i, text: `row ${i}` }));
  const cols: ColumnDef<Rec>[] = [{ key: 'text', title: 'Text' }];
  const shown = (e: GridEngine<Rec>) => e.getVirtualizer().computeViewport(300, 0, 300, 800).rowRange;

  it('draws 6 extra rows by default, and the number you set', () => {
    const e = new GridEngine<Rec>({ rows, columns: cols, defaultRowHeight: 30 });
    expect(shown(e).startIndex).toBe(4);
    e.setRowOverscan(0);
    expect(shown(e).startIndex).toBe(10);
    expect(e.getRowOverscan()).toBe(0);
    expect(new GridEngine<Rec>({ rows, columns: cols, defaultRowHeight: 30, rowOverscan: 2 }).getVirtualizer().computeViewport(300, 0, 300, 800).rowRange.startIndex).toBe(8);
  });

  it('draws every row with all, and keeps the setting through a sort and a height change', () => {
    const e = new GridEngine<Rec>({ rows, columns: cols, defaultRowHeight: 30, rowOverscan: 'all' });
    expect(shown(e).startIndex).toBe(0);
    expect(shown(e).endIndex).toBe(99);
    e.setSortModel([{ colKey: 'text', direction: 'desc' }]);
    e.setRowHeight(5, 50);
    expect(shown(e).endIndex).toBe(99);
    e.setRowOverscan(3);
    expect(shown(e).startIndex).toBe(7);
  });
});
