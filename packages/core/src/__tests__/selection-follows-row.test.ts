import { describe, expect, it } from 'vitest';
import { GridEngine } from '../grid-engine.js';
import type { ColumnDef } from '../types.js';

type Rec = Record<string, unknown>;

const cols: ColumnDef<Rec>[] = ['id', 'n', 'm'].map((key) => ({ key, title: key }));
const rec = (id: number): Rec => ({ id, n: id, m: id * 2 });

function make(count = 10) {
  return new GridEngine<Rec>({
    columns: cols,
    rows: Array.from({ length: count }, (_, i) => rec(i)),
  });
}

const ids = (e: GridEngine<Rec>) => e.getState().visibleRows.map((r) => r.id);

describe('selection follows the row', () => {
  it('moves the active cell when rows are inserted above it', () => {
    const e = make();
    e.setActiveCell({ rowIndex: 5, colIndex: 1 });
    e.applyTransaction({ add: [rec(100), rec(101)], addIndex: 0 });
    expect(e.getState().activeCell).toMatchObject({ rowIndex: 7, rowId: 5, colKey: 'n' });
  });

  it('moves the active cell when rows above are removed', () => {
    const e = make();
    e.setActiveCell({ rowIndex: 5, colIndex: 1 });
    e.applyTransaction({ remove: [0, 1, 2] });
    expect(e.getState().activeCell).toMatchObject({ rowIndex: 2, rowId: 5 });
  });

  it('clamps the active cell when its row is removed, and clears it when no rows remain', () => {
    const e = make();
    e.setActiveCell({ rowIndex: 9, colIndex: 1 });
    e.applyTransaction({ remove: [9] });
    expect(e.getState().activeCell).toMatchObject({ rowIndex: 8, rowId: 8 });
    e.applyTransaction({ remove: ids(e) });
    expect(e.getState().activeCell).toBeNull();
  });

  it('follows the record through a sort', () => {
    const e = make();
    e.setActiveCell({ rowIndex: 2, colIndex: 0 });
    e.setSortModel([{ colKey: 'n', direction: 'desc' }]);
    expect(e.getState().activeCell).toMatchObject({ rowIndex: 7, rowId: 2 });
    e.setSortModel([]);
    expect(e.getState().activeCell).toMatchObject({ rowIndex: 2, rowId: 2 });
  });

  it('follows the column when columns are reordered', () => {
    const e = make();
    e.setActiveCell({ rowIndex: 0, colIndex: 2 });
    e.moveColumn('m', 'id', 'before');
    expect(e.getState().activeCell).toMatchObject({ colIndex: 0, colKey: 'm' });
  });

  it('keeps the editor through inserts and closes it when its row is filtered out', () => {
    const e = make();
    e.setEditingCell({ rowIndex: 4, colIndex: 1 });
    e.applyTransaction({ add: [rec(50)], addIndex: 0 });
    expect(e.getState().editingCell).toMatchObject({ rowIndex: 5, rowId: 4 });
    e.setFilters([{ colKey: 'n', operator: 'gt', value: 6 }]);
    expect(e.getState().editingCell).toBeNull();
  });

  it('keeps a range as the rectangle between its moved corners', () => {
    const e = make();
    e.setSelectionRanges([{ start: { rowIndex: 2, colIndex: 0 }, end: { rowIndex: 4, colIndex: 1 } }]);
    e.setSortModel([{ colKey: 'n', direction: 'desc' }]);
    const r = e.getState().selectionRanges[0];
    expect(r.start).toMatchObject({ rowIndex: 7, rowId: 2 });
    expect(r.end).toMatchObject({ rowIndex: 5, rowId: 4 });
  });

  it('clamps one lost corner and drops a range with both corners lost', () => {
    const e = make();
    e.setSelectionRanges([
      { start: { rowIndex: 2, colIndex: 0 }, end: { rowIndex: 4, colIndex: 1 } },
      { start: { rowIndex: 6, colIndex: 0 }, end: { rowIndex: 7, colIndex: 1 } },
    ]);
    e.applyTransaction({ remove: [4, 6, 7] });
    const ranges = e.getState().selectionRanges;
    expect(ranges).toHaveLength(1);
    expect(ranges[0].start).toMatchObject({ rowIndex: 2, rowId: 2 });
    expect(ranges[0].end.rowId).toBe(ids(e)[ranges[0].end.rowIndex]);
  });

  it('fills rowId and colKey on addresses it is given', () => {
    const e = make();
    e.setSelectionRanges([{ start: { rowIndex: 1, colIndex: 0 }, end: { rowIndex: 3, colIndex: 2 } }]);
    const r = e.getState().selectionRanges[0];
    expect(r.start).toMatchObject({ rowId: 1, colKey: 'id' });
    expect(r.end).toMatchObject({ rowId: 3, colKey: 'm' });
  });

  it('a single-cell edit leaves the selection objects untouched', () => {
    const e = make();
    e.setActiveCell({ rowIndex: 3, colIndex: 1 });
    const before = e.getState();
    e.updateCell(5, 'n', 99);
    const after = e.getState();
    expect(after.activeCell).toBe(before.activeCell);
    expect(after.selectionRanges).toBe(before.selectionRanges);
  });

  it('stays consistent through many transactions', () => {
    const e = make(30);
    e.setActiveCell({ rowIndex: 10, colIndex: 1 });
    let next = 1000;
    for (let i = 0; i < 40; i++) {
      const rows = e.getState().visibleRows;
      const victim = rows[(i * 7) % rows.length]?.id;
      e.applyTransaction({
        add: [rec(next++)],
        addIndex: (i * 3) % rows.length,
        remove: i % 4 === 0 && victim !== undefined ? [victim] : [],
      });
      const a = e.getState().activeCell;
      if (a) expect(ids(e)[a.rowIndex]).toBe(a.rowId);
    }
  });

  it('does not adopt another row when the active row moves to another page', () => {
    const e = new GridEngine<Rec>({
      columns: cols,
      rows: Array.from({ length: 20 }, (_, i) => rec(i)),
      pagination: { enabled: true, pageIndex: 0, pageSize: 10 },
    } as never);
    e.setActiveCell({ rowIndex: 2, colIndex: 0 });
    e.setSortModel([{ colKey: 'n', direction: 'desc' }]);
    const a = e.getState().activeCell;
    expect(a === null || a.rowId === 2).toBe(true);
    e.setSortModel([]);
    const b = e.getState().activeCell;
    expect(b === null || b.rowId === 2).toBe(true);
  });

  it('clears the active cell, not adopts a row, when the page changes', () => {
    const e = new GridEngine<Rec>({
      columns: cols,
      rows: Array.from({ length: 20 }, (_, i) => rec(i)),
      pagination: { enabled: true, pageIndex: 0, pageSize: 10 },
    });
    e.setActiveCell({ rowIndex: 2, colIndex: 0 });
    e.setPageIndex(1);
    expect(e.getState().activeCell).toBeNull();
  });
});
