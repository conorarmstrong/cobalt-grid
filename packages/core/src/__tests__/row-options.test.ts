import { describe, expect, it, vi } from 'vitest';
import { GridEngine } from '../grid-engine.js';
import { AxisVirtualizer } from '../virtualizer.js';
import type { GridRow } from '../types.js';

type Rec = { id: number; n: number };
const rows = Array.from({ length: 10 }, (_, i) => ({ id: i + 1, n: i }));
const make = (extra: Partial<ConstructorParameters<typeof GridEngine<Rec>>[0]> = {}) =>
  new GridEngine<Rec>({ rows, columns: [{ key: 'n', title: 'N' }], getRowId: (d) => d.id, defaultRowHeight: 20, ...extra });

describe('row selection options', () => {
  it('skips rows isRowSelectable refuses in toggle, select all and set', () => {
    const e = make({ isRowSelectable: (r: GridRow<Rec>) => r.data.n % 2 === 0 });
    e.toggleRowSelection(2, true);
    expect([...e.getState().selectedRowIds]).toEqual([]);
    e.toggleRowSelection(1, true);
    expect([...e.getState().selectedRowIds]).toEqual([1]);
    e.selectAllRows(true);
    expect(e.getState().selectedRowIds.size).toBe(5);
    e.setSelectedRowIds([1, 2, 3]);
    expect([...e.getState().selectedRowIds]).toEqual([1, 3]);
    // Taking a row out is always allowed
    e.toggleRowSelection(1, false);
    expect([...e.getState().selectedRowIds]).toEqual([3]);
  });

  it('keeps one row in single mode', () => {
    const e = make({ selectionMode: 'single' });
    e.toggleRowSelection(1);
    e.toggleRowSelection(2);
    expect([...e.getState().selectedRowIds]).toEqual([2]);
    e.selectAllRows(true);
    expect(e.getState().selectedRowIds.size).toBe(0);
    e.setSelectedRowIds([4, 5]);
    expect([...e.getState().selectedRowIds]).toEqual([4]);
  });

  it('trims to one row when the mode changes to single', () => {
    const e = make();
    e.setSelectedRowIds([1, 2, 3]);
    e.setSelectionOptions({ selectionMode: 'single' });
    expect([...e.getState().selectedRowIds]).toEqual([1]);
  });

  it('allows everything by default, including ids it does not hold', () => {
    const e = make();
    e.setSelectedRowIds([1, 99]);
    expect([...e.getState().selectedRowIds]).toEqual([1, 99]);
  });

  it('changes the selectable version only when the function is replaced', () => {
    const e = make();
    const fn = () => true;
    e.setSelectionOptions({ isRowSelectable: fn });
    const v = e.getSelectableVersion();
    e.setSelectionOptions({ isRowSelectable: fn, selectionMode: 'multiple' });
    expect(e.getSelectableVersion()).toBe(v);
    e.setSelectionOptions({ isRowSelectable: () => true });
    expect(e.getSelectableVersion()).toBe(v + 1);
  });
});

describe('row height function and spacing', () => {
  it('applies getRowHeight, and a row own height wins', () => {
    const e = make({ getRowHeight: (r) => (r.data.n === 3 ? 60 : undefined) });
    const v = e.getVirtualizer();
    expect(v.getRowHeight(3)).toBe(60);
    expect(v.getRowHeight(2)).toBe(20);
    expect(v.getRowOffset(4)).toBe(120);
    expect(e.getFixedRowHeight(e.getState().visibleRows[3])).toBe(60);
    expect(e.getFixedRowHeight(e.getState().visibleRows[0])).toBeUndefined();
  });

  it('ignores answers that are not a positive number', () => {
    const e = make({ getRowHeight: (r) => (r.data.n === 1 ? NaN : r.data.n === 2 ? -5 : r.data.n === 3 ? 0 : undefined) });
    expect(e.getVirtualizer().getRowHeight(1)).toBe(20);
    expect(e.getVirtualizer().getRowHeight(2)).toBe(20);
    expect(e.getVirtualizer().getRowHeight(3)).toBe(20);
  });

  it('puts a measured height under getRowHeight', () => {
    const e = make({ getRowHeight: (r) => (r.data.n === 0 ? 50 : undefined) });
    e.setRowHeightResolver(() => 33);
    const v = e.getVirtualizer();
    expect(v.getRowHeight(0)).toBe(50);
    expect(v.getRowHeight(1)).toBe(33);
  });

  it('tells listeners about a new function only when heights moved', () => {
    const e = make({ getRowHeight: () => undefined });
    const fn = vi.fn();
    e.subscribe(fn);
    e.setRowHeightFn(() => undefined);
    expect(fn).not.toHaveBeenCalled();
    e.setRowHeightFn(() => 30);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(e.getVirtualizer().getRowOffset(2)).toBe(60);
  });

  it('counts spacing in every row, with and without custom heights', () => {
    const e = make({ rowSpacing: 4 });
    const v = e.getVirtualizer();
    expect(v.getRowOffset(3)).toBe(72);
    e.setRowSpacing(0);
    expect(v.getRowOffset(3)).toBe(60);
    const custom = make({ rowSpacing: 5, getRowHeight: (r) => (r.data.n === 0 ? 30 : undefined) });
    expect(custom.getVirtualizer().getRowOffset(2)).toBe(35 + 25);
  });

  it('reports whether the sizes changed', () => {
    const v = new AxisVirtualizer({ count: 3, defaultSize: 10 });
    expect(v.update({ getItemSize: () => 10 })).toBe(true);
    expect(v.update({ getItemSize: () => 10 })).toBe(false);
    expect(v.update({ getItemSize: (i) => (i === 1 ? 12 : 10) })).toBe(true);
    expect(v.update({ getItemSize: undefined })).toBe(true);
    expect(v.update({})).toBe(false);
  });
});

describe('forEachRow, forEachFilteredRow, forEachVisibleRow', () => {
  const ids = (go: (fn: (r: GridRow<Rec>, i: number) => boolean | void) => void): number[] => {
    const out: number[] = [];
    go((r) => {
      out.push(r.id as number);
    });
    return out;
  };

  it('go over all rows, the filtered and sorted rows, and the page', () => {
    const e = make();
    e.setSortModel([{ colKey: 'n', direction: 'desc' }]);
    e.setFilters([{ colKey: 'n', operator: 'gt', value: 5 }]);
    e.setPagination({ enabled: true, pageSize: 2 });
    expect(ids((f) => e.forEachRow(f))).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(ids((f) => e.forEachFilteredRow(f))).toEqual([10, 9, 8, 7]);
    expect(ids((f) => e.forEachVisibleRow(f))).toEqual([10, 9]);
  });

  it('give the index and stop on false', () => {
    const e = make();
    const seen: Array<[number, number]> = [];
    e.forEachRow((r, i) => {
      seen.push([r.id as number, i]);
      return i < 2;
    });
    expect(seen).toEqual([[1, 0], [2, 1], [3, 2]]);
  });
});

describe('setReadOnly', () => {
  it('starts from the option, changes state and tells listeners once', () => {
    const e = make({ readOnly: true });
    expect(e.getState().readOnly).toBe(true);
    const seen = vi.fn();
    e.subscribe(seen);
    e.setReadOnly(true);
    expect(seen).not.toHaveBeenCalled();
    e.setReadOnly(false);
    expect(e.getState().readOnly).toBe(false);
    expect(seen).toHaveBeenCalledTimes(1);
  });
});
