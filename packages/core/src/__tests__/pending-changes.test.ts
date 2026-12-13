import { describe, expect, it } from 'vitest';
import { GridEngine } from '../grid-engine.js';
import type { ColumnDef, GridOptions, SortModelItem, ColumnFilter } from '../types.js';

type Rec = Record<string, unknown>;

function make() {
  return new GridEngine<Rec>({
    columns: [
      { key: 'id', title: 'id' },
      { key: 'name', title: 'name' },
    ],
    rows: [
      { id: 1, name: 'a' },
      { id: 2, name: 'b' },
    ],
    getRowId: (d) => d.id as number,
  });
}

describe('pending changes', () => {
  it('starts empty', () => {
    const pc = make().getState().pendingChanges;
    expect(pc.cells).toEqual({});
    expect(pc.rows).toEqual({});
    expect(pc.rejections).toEqual({});
  });

  it('marks and confirms a cell', () => {
    const e = make();
    const v = e.getState().version;
    e.markPending({ rowId: 1, colKey: 'name' });
    expect(e.getState().pendingChanges.cells['1::name']).toBe(true);
    expect(e.getState().version).toBeGreaterThan(v);
    e.confirmChange({ rowId: 1, colKey: 'name' });
    expect(e.getState().pendingChanges.cells).toEqual({});
  });

  it('marks and confirms a row', () => {
    const e = make();
    e.markPending({ rowId: 2 });
    expect(e.getState().pendingChanges.rows['2']).toBe(true);
    expect(e.getState().pendingChanges.cells).toEqual({});
    e.confirmChange({ rowId: 2 });
    expect(e.getState().pendingChanges.rows).toEqual({});
  });

  it('rejects a cell, restores the value and records the reason', () => {
    const e = make();
    e.updateCell(1, 'name', 'typed');
    e.markPending({ rowId: 1, colKey: 'name' });
    e.rejectChange({ rowId: 1, colKey: 'name' }, { code: 'validation_failed', message: 'Too short' }, { value: 'a' });
    const s = e.getState();
    expect(s.rawRows[0].data.name).toBe('a');
    expect(s.pendingChanges.cells).toEqual({});
    expect(s.pendingChanges.rejections['1::name']).toMatchObject({
      rowId: 1,
      colKey: 'name',
      code: 'validation_failed',
      message: 'Too short',
      seq: 1,
    });
  });

  it('rejects without restoring when no value is given', () => {
    const e = make();
    e.updateCell(1, 'name', 'typed');
    e.rejectChange({ rowId: 1, colKey: 'name' }, { message: 'No' });
    expect(e.getState().rawRows[0].data.name).toBe('typed');
  });

  it('keeps a row rejection after the row is removed', () => {
    const e = make();
    e.markPending({ rowId: 2 });
    e.applyTransaction({ remove: [2] });
    e.rejectChange({ rowId: 2 }, { code: 'duplicate_key', message: 'Key taken' });
    const pc = e.getState().pendingChanges;
    expect(pc.rows).toEqual({});
    expect(pc.rejections['2']?.message).toBe('Key taken');
  });

  it('a new pending mark and clearRejection clear the reason', () => {
    const e = make();
    e.rejectChange({ rowId: 1, colKey: 'name' }, { message: 'No' });
    e.markPending({ rowId: 1, colKey: 'name' });
    expect(e.getState().pendingChanges.rejections).toEqual({});
    e.rejectChange({ rowId: 1, colKey: 'name' }, { message: 'No' });
    e.clearRejection({ rowId: 1, colKey: 'name' });
    expect(e.getState().pendingChanges.rejections).toEqual({});
  });

  it('numbers rejections in order', () => {
    const e = make();
    e.rejectChange({ rowId: 1, colKey: 'name' }, { message: 'one' });
    e.rejectChange({ rowId: 2 }, { message: 'two' });
    expect(e.getState().pendingChanges.rejectionSeq).toBe(2);
    expect(e.getState().pendingChanges.rejections['2'].seq).toBe(2);
  });

  it('follows a row to its new id', () => {
    const e = make();
    e.markPending({ rowId: 1 });
    e.markPending({ rowId: 1, colKey: 'name' });
    e.rejectChange({ rowId: 2, colKey: 'name' }, { message: 'x' });
    e.replaceRowId(1, 10);
    e.replaceRowId(2, 20);
    const pc = e.getState().pendingChanges;
    expect(pc.rows).toEqual({ '10': true });
    expect(pc.cells).toEqual({ '10::name': true });
    expect(pc.rejections['20::name'].rowId).toBe(20);
  });
});

describe('held rows that leave and come back', () => {
  type Rec = { id: number; a: number };
  const cols: ColumnDef<Rec>[] = [
    { key: 'a', title: 'A', editable: true },
    { key: 'b', title: 'B' },
  ];
  const mk = (o: Partial<GridOptions<Rec>> = {}) =>
    new GridEngine<Rec>({
      columns: cols,
      rows: [
        { id: 1, a: 3 },
        { id: 2, a: 2 },
        { id: 3, a: 1 },
      ],
      getRowId: (d) => d.id,
      ...o,
    });

  describe('held rows that leave and come back', () => {
    it('shows a re-added row that passes the filter', () => {
      const e = mk({ deferReordering: true });
      e.setFilters([{ colKey: 'a', operator: 'gt', value: 1.5 }] as ColumnFilter[]);
      e.updateCell(1, 'a', 4);
      // row 3 (a = 1) is filtered out. Remove it, then add it back passing the filter.
      e.applyTransaction({ remove: [3] });
      e.applyTransaction({ add: [{ id: 3, a: 9 }] });
      const ids = e.getState().visibleRows.map((r) => r.id);
      expect(ids).toContain(3);
    });
  });

  describe('review fixes', () => {
    it('commit over held value is not overwritten later', async () => {
      const e = mk();
      e.setEditingCell({ rowIndex: 0, colIndex: 0 });
      e.applyExternalUpdate(1, { a: 99 }, { version: 2 });
      e.updateCell(1, 'a', 50);
      e.setEditingCell(null);
      await Promise.resolve();
      await Promise.resolve();
      expect((e.getRowById(1)!.data as Rec).a).toBe(50);
    });

    it('releases the hold when the open editor row is removed', () => {
      const e = mk();
      e.setSortModel([{ colKey: 'a', direction: 'asc' }] as SortModelItem[]);
      e.setEditingCell({ rowIndex: 0, colIndex: 0 });
      e.updateCell(e.getState().visibleRows[0].id as number, 'a', 100);
      expect(e.getState().reorderHeld).toBe(true);
      e.applyTransaction({ remove: [e.getState().visibleRows[0].id] });
      expect(e.getState().editingCell).toBe(null);
      expect(e.getState().reorderHeld).toBe(false);
    });
  });
});
