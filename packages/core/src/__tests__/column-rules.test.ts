import { describe, expect, it } from 'vitest';
import { GridEngine } from '../grid-engine.js';
import { isMultiSortGesture, limitSortColumns } from '../internal/sort-rules.js';
import type { GridOptions } from '../types.js';

type Rec = Record<string, unknown>;
const make = (extra: Partial<GridOptions<Rec>> = {}) =>
  new GridEngine<Rec>({
    columns: ['a', 'b', 'c'].map((key) => ({ key, title: key })),
    rows: [{ a: 1, b: 2, c: 3 }],
    ...extra,
  });
const keys = (e: GridEngine<Rec>) => e.getState().sortModel.map((s) => s.colKey);

describe('isMultiSortGesture', () => {
  it('reads the rule', () => {
    expect(isMultiSortGesture(undefined, { shiftKey: true })).toBe(true);
    expect(isMultiSortGesture(undefined, { metaKey: true })).toBe(true);
    expect(isMultiSortGesture(undefined, {})).toBe(false);
    expect(isMultiSortGesture('shift', { ctrlKey: true })).toBe(false);
    expect(isMultiSortGesture('shift', { shiftKey: true })).toBe(true);
    expect(isMultiSortGesture('ctrl', { metaKey: true })).toBe(true);
    expect(isMultiSortGesture('ctrl', { shiftKey: true })).toBe(false);
    expect(isMultiSortGesture('always', {})).toBe(true);
    expect(isMultiSortGesture('never', { shiftKey: true })).toBe(false);
  });
});

describe('limitSortColumns', () => {
  const m = ['a', 'b', 'c'].map((colKey) => ({ colKey, direction: 'asc' as const }));
  it('keeps the newest', () => {
    expect(limitSortColumns(m, 2).map((s) => s.colKey)).toEqual(['b', 'c']);
    expect(limitSortColumns(m, undefined)).toBe(m);
    expect(limitSortColumns(m, 0)).toBe(m);
  });
});

describe('engine multi-column sort rules', () => {
  it('multiSortKey never keeps one column even when asked for more', () => {
    const e = make({ multiSortKey: 'never' });
    e.toggleSort('a', true);
    e.toggleSort('b', true);
    expect(keys(e)).toEqual(['b']);
  });

  it('multiSortKey always adds on a plain click', () => {
    const e = make({ multiSortKey: 'always' });
    e.toggleSort('a');
    e.toggleSort('b');
    expect(keys(e)).toEqual(['a', 'b']);
  });

  it('maxSortColumns drops the oldest', () => {
    const e = make({ maxSortColumns: 2 });
    e.toggleSort('a', true);
    e.toggleSort('b', true);
    e.toggleSort('c', true);
    expect(keys(e)).toEqual(['b', 'c']);
  });

  it('setMultiSort changes the rule live, and the gesture follows it', () => {
    const e = make();
    expect(e.isMultiSortGesture({ ctrlKey: true })).toBe(true);
    e.setMultiSort({ key: 'shift' });
    expect(e.isMultiSortGesture({ ctrlKey: true })).toBe(false);
    expect(e.isMultiSortGesture({ shiftKey: true })).toBe(true);
  });
});

describe('column locks', () => {
  const cols = (extra: Record<string, Partial<import('../types.js').ColumnDef<Rec>>> = {}) =>
    ['a', 'b', 'c', 'd'].map((key) => ({ key, title: key, ...extra[key] }));
  const eng = (extra: Record<string, Partial<import('../types.js').ColumnDef<Rec>>> = {}) => new GridEngine<Rec>({ columns: cols(extra), rows: [] });

  it('lets a plain column move and refuses reorderable false', () => {
    const e = eng({ b: { reorderable: false } });
    expect(e.canMoveColumn('a', 'c', 'after')).toBe(true);
    expect(e.canMoveColumn('b', 'c', 'after')).toBe(false);
  });

  it('lockPosition refuses moving it and shifting it, but not moves that leave it alone', () => {
    const e = eng({ b: { lockPosition: true } });
    expect(e.canMoveColumn('b', 'd', 'after')).toBe(false);
    expect(e.canMoveColumn('a', 'c', 'after')).toBe(false);
    expect(e.canMoveColumn('c', 'd', 'after')).toBe(true);
    expect(e.canMoveColumn('d', 'c', 'before')).toBe(true);
  });

  it('lockPinned refuses a move into another pinned zone', () => {
    const e = eng({ a: { pinned: 'left', lockPinned: true }, c: { pinned: 'left' } });
    expect(e.canMoveColumn('a', 'd', 'after')).toBe(false);
    expect(e.canMoveColumn('a', 'c', 'after')).toBe(true);
    expect(e.canMoveColumn('b', 'a', 'before')).toBe(true);
  });

  it('moveColumn itself still works for code', () => {
    const e = eng({ b: { lockPosition: true } });
    e.moveColumn('b', 'd', 'after');
    expect(e.getState().columnOrder).toEqual(['a', 'c', 'd', 'b']);
  });
});

describe('widestCell', () => {
  it('takes the widest, or the widest within the fence', async () => {
    const { widestCell } = await import('../internal/autosize.js');
    const w = [100, 102, 98, 101, 99, 100, 103, 600];
    expect(widestCell(w, false)).toBe(600);
    expect(widestCell(w, true)).toBe(103);
    expect(widestCell([10, 500], true)).toBe(500);
    expect(widestCell([], true)).toBe(0);
  });
});

describe('resetColumns and restoreState with only', () => {
  const make = () =>
    new GridEngine<Rec>({
      columns: [
        { key: 'a', title: 'a', width: 100 },
        { key: 'b', title: 'b', width: 120, hidden: true },
        { key: 'c', title: 'c', width: 140, pinned: 'left' },
      ],
      rows: [],
    });

  function mess(e: GridEngine<Rec>) {
    e.moveColumn('a', 'c', 'after');
    e.setColumnWidth('a', 300);
    e.setColumnHidden('b', false);
    e.setColumnHidden('a', true);
    e.setColumnPinned('c', null);
    e.setSortModel([{ colKey: 'a', direction: 'asc' }]);
  }

  it('puts every part back and leaves the sort', () => {
    const e = make();
    mess(e);
    e.resetColumns();
    const s = e.getState();
    expect(s.columnOrder).toEqual(['a', 'b', 'c']);
    expect(s.columnWidths).toEqual({ a: 100, b: 120, c: 140 });
    expect([...s.hiddenColumns]).toEqual(['b']);
    expect(s.pinnedColumns).toEqual({ c: 'left' });
    expect(s.sortModel).toHaveLength(1);
    expect(e.isColumnSizedByUser('a')).toBe(false);
  });

  it('resets only the parts named', () => {
    const e = make();
    mess(e);
    e.resetColumns(['order', 'pinning']);
    const s = e.getState();
    expect(s.columnOrder).toEqual(['a', 'b', 'c']);
    expect(s.pinnedColumns).toEqual({ c: 'left' });
    expect(s.columnWidths.a).toBe(300);
    expect(s.hiddenColumns.has('a')).toBe(true);
  });

  it('restoreState with only applies those fields of a saved layout', () => {
    const e = make();
    mess(e);
    const saved = e.serializeState();
    e.resetColumns();
    e.setSortModel([]);
    const report = e.restoreState(saved, { only: ['columnOrder', 'hiddenColumns'] });
    const s = e.getState();
    expect(report.dropped).toEqual([]);
    expect(s.columnOrder).toEqual(saved.columnOrder);
    expect([...s.hiddenColumns].sort()).toEqual(['a', 'b'].filter((k) => saved.hiddenColumns.includes(k)).sort());
    expect(s.columnWidths.a).toBe(100);
    expect(s.sortModel).toEqual([]);
  });
});
