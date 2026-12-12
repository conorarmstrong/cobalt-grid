import { describe, expect, it } from 'vitest';
import { GridEngine } from '../grid-engine.js';
import { createEnterprisePipelineHook } from '../index.js';
import type { ColumnDef, GridOptions } from '../types.js';

interface Item {
  id: number;
  name: string;
  group: string;
  a: number;
  b: number;
  c: number;
}

const COLUMNS: ColumnDef<Item>[] = [
  { key: 'name', title: 'Name', field: 'name' },
  { key: 'group', title: 'Group', field: 'group' },
  { key: 'a', title: 'A', field: 'a', dataType: 'number' },
  { key: 'b', title: 'B', field: 'b', dataType: 'number' },
  { key: 'c', title: 'C', field: 'c', dataType: 'number' },
];

const ROWS: Item[] = Array.from({ length: 10 }, (_, i) => ({
  id: i + 1,
  name: `Row ${i + 1}`,
  group: i < 5 ? 'G1' : 'G2',
  a: i + 1,
  b: (i + 1) * 10,
  c: (i + 1) * 100,
}));

function makeEngine(options: Partial<GridOptions<Item>> = {}) {
  return new GridEngine<Item>({
    rows: ROWS,
    columns: COLUMNS,
    getRowId: (r) => r.id,
    ...options,
  });
}

function totalRangeCells(engine: GridEngine<Item>): number {
  return engine.getState().selectionRanges.reduce((sum, r) => {
    const rows = Math.abs(r.end.rowIndex - r.start.rowIndex) + 1;
    const cols = Math.abs(r.end.colIndex - r.start.colIndex) + 1;
    return sum + rows * cols;
  }, 0);
}

describe('maxSelectedRows', () => {
  it('defaults to unlimited when unset', () => {
    const engine = makeEngine();
    expect(engine.getMaxSelectedRows()).toBeNull();
    engine.selectAllRows(true);
    expect(engine.getState().selectedRowIds.size).toBe(10);
  });

  it('ignores additions beyond the cap in toggleRowSelection while always allowing deselection', () => {
    const engine = makeEngine({ maxSelectedRows: 2 });
    expect(engine.getMaxSelectedRows()).toBe(2);

    engine.toggleRowSelection(1, true);
    engine.toggleRowSelection(2, true);
    engine.toggleRowSelection(3, true);
    expect([...engine.getState().selectedRowIds]).toEqual([1, 2]);

    // Toggle without explicit boolean also ignores new additions beyond cap
    engine.toggleRowSelection(4);
    expect([...engine.getState().selectedRowIds]).toEqual([1, 2]);

    // Deselecting is always allowed
    engine.toggleRowSelection(1);
    expect([...engine.getState().selectedRowIds]).toEqual([2]);

    // Once under the cap, another row can be selected
    engine.toggleRowSelection(3, true);
    expect([...engine.getState().selectedRowIds]).toEqual([2, 3]);
  });

  it('clamps setSelectedRowIds and respects isRowSelectable', () => {
    const engine = makeEngine({
      maxSelectedRows: 3,
      isRowSelectable: (r) => r.id !== 2,
    });
    engine.setSelectedRowIds([1, 2, 3, 4, 5]);
    expect([...engine.getState().selectedRowIds]).toEqual([1, 3, 4]);
  });

  it('clamps selectAllRows(true) to maxSelectedRows and clears on selectAllRows(false)', () => {
    const engine = makeEngine({ maxSelectedRows: 3 });
    engine.selectAllRows(true);
    expect([...engine.getState().selectedRowIds]).toEqual([1, 2, 3]);

    engine.selectAllRows(false);
    expect(engine.getState().selectedRowIds.size).toBe(0);
  });

  it('enforces maxSelectedRows in toggleGroupSelection and allows group deselection', () => {
    const engine = makeEngine({
      maxSelectedRows: 3,
      groupSelectsChildren: true,
      grouping: { columns: ['group'], defaultExpanded: false },
    });
    engine.registerPipelineHook(createEnterprisePipelineHook<Item>());
    const groupRow = engine.getState().visibleRows[0];
    expect(groupRow.kind).toBe('group');

    engine.toggleGroupSelection(groupRow, true);
    expect(engine.getState().selectedRowIds.size).toBe(3);

    engine.toggleGroupSelection(groupRow, false);
    expect(engine.getState().selectedRowIds.size).toBe(0);
  });

  it('allows zero as a limit (no rows may be selected)', () => {
    const engine = makeEngine({ maxSelectedRows: 0 });
    engine.toggleRowSelection(1, true);
    engine.setSelectedRowIds([1, 2]);
    engine.selectAllRows(true);
    expect(engine.getState().selectedRowIds.size).toBe(0);
  });

  it('trims existing selection when setSelectionOptions lowers maxSelectedRows, and removes limit with null', () => {
    const engine = makeEngine();
    engine.setSelectedRowIds([1, 2, 3, 4, 5]);
    expect(engine.getState().selectedRowIds.size).toBe(5);

    engine.setSelectionOptions({ maxSelectedRows: 2 });
    expect([...engine.getState().selectedRowIds]).toEqual([1, 2]);

    engine.setSelectionOptions({ maxSelectedRows: null });
    expect(engine.getMaxSelectedRows()).toBeNull();
    engine.selectAllRows(true);
    expect(engine.getState().selectedRowIds.size).toBe(10);
  });

  it('respects selectionMode single even when maxSelectedRows is higher', () => {
    const engine = makeEngine({ selectionMode: 'single', maxSelectedRows: 5 });
    engine.setSelectedRowIds([1, 2, 3]);
    expect([...engine.getState().selectedRowIds]).toEqual([1]);

    engine.toggleRowSelection(2, true);
    expect([...engine.getState().selectedRowIds]).toEqual([2]);
  });
});

describe('maxSelectedCells', () => {
  it('defaults to unlimited when unset', () => {
    const engine = makeEngine();
    expect(engine.getMaxSelectedCells()).toBeNull();
    engine.setSelectionRanges([{ start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: 9, colIndex: 4 } }]);
    expect(totalRangeCells(engine)).toBe(50);
  });

  it('clamps single-column and single-row ranges from start toward end', () => {
    const engine = makeEngine({ maxSelectedCells: 4 });
    expect(engine.getMaxSelectedCells()).toBe(4);

    // 10 rows x 1 col -> clamped to 4 rows x 1 col
    engine.setSelectionRanges([{ start: { rowIndex: 1, colIndex: 0 }, end: { rowIndex: 9, colIndex: 0 } }]);
    expect(engine.getState().selectionRanges).toHaveLength(1);
    expect(engine.getState().selectionRanges[0].start).toMatchObject({ rowIndex: 1, colIndex: 0, rowId: 2, colKey: 'name' });
    expect(engine.getState().selectionRanges[0].end).toMatchObject({ rowIndex: 4, colIndex: 0, rowId: 5, colKey: 'name' });
    expect(totalRangeCells(engine)).toBe(4);

    // 1 row x 5 cols -> clamped to 1 row x 4 cols
    engine.setSelectionRanges([{ start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: 0, colIndex: 4 } }]);
    expect(engine.getState().selectionRanges[0].end).toMatchObject({ rowIndex: 0, colIndex: 3, colKey: 'b' });
    expect(totalRangeCells(engine)).toBe(4);
  });

  it('clamps 2D ranges and reverse-direction ranges while populating rowId and colKey', () => {
    const engine = makeEngine({ maxSelectedCells: 6 });

    // 5 rows x 3 cols = 15 > 6 -> 2 rows x 3 cols = 6
    engine.setSelectionRanges([{ start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: 4, colIndex: 2 } }]);
    expect(engine.getState().selectionRanges[0].end).toMatchObject({ rowIndex: 1, colIndex: 2, rowId: 2, colKey: 'a' });
    expect(totalRangeCells(engine)).toBe(6);

    // Reverse direction: (5, 3) -> (0, 1) is 6 rows x 3 cols = 18 > 6 -> 2 rows x 3 cols: (5, 3) -> (4, 1)
    engine.setSelectionRanges([{ start: { rowIndex: 5, colIndex: 3 }, end: { rowIndex: 0, colIndex: 1 } }]);
    expect(engine.getState().selectionRanges[0].start).toMatchObject({ rowIndex: 5, colIndex: 3, rowId: 6, colKey: 'b' });
    expect(engine.getState().selectionRanges[0].end).toMatchObject({ rowIndex: 4, colIndex: 1, rowId: 5, colKey: 'group' });
    expect(totalRangeCells(engine)).toBe(6);
  });

  it('enforces cumulative cell cap across multiple ranges', () => {
    const engine = makeEngine({ maxSelectedCells: 5 });

    // First range: 2x2 = 4 cells; second range: 3x1 = 3 cells -> clamped to 1 cell; third range dropped
    engine.setSelectionRanges([
      { start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: 1, colIndex: 1 } },
      { start: { rowIndex: 3, colIndex: 0 }, end: { rowIndex: 5, colIndex: 0 } },
      { start: { rowIndex: 7, colIndex: 0 }, end: { rowIndex: 7, colIndex: 0 } },
    ]);
    const ranges = engine.getState().selectionRanges;
    expect(ranges).toHaveLength(2);
    expect(ranges[0].end).toMatchObject({ rowIndex: 1, colIndex: 1 });
    expect(ranges[1].start).toMatchObject({ rowIndex: 3, colIndex: 0 });
    expect(ranges[1].end).toMatchObject({ rowIndex: 3, colIndex: 0 });
    expect(totalRangeCells(engine)).toBe(5);
  });

  it('supports maxSelectedCells: 0', () => {
    const engine = makeEngine({ maxSelectedCells: 0 });
    engine.setActiveCell({ rowIndex: 0, colIndex: 0 });
    expect(engine.getState().selectionRanges).toEqual([]);
    engine.setSelectionRanges([{ start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: 2, colIndex: 2 } }]);
    expect(engine.getState().selectionRanges).toEqual([]);
  });

  it('trims existing selectionRanges when setSelectionOptions lowers maxSelectedCells', () => {
    const engine = makeEngine();
    engine.setSelectionRanges([{ start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: 4, colIndex: 1 } }]);
    expect(totalRangeCells(engine)).toBe(10);

    engine.setSelectionOptions({ maxSelectedCells: 4 });
    expect(totalRangeCells(engine)).toBe(4);
    expect(engine.getState().selectionRanges[0].end).toMatchObject({ rowIndex: 1, colIndex: 1 });

    engine.setSelectionOptions({ maxSelectedCells: null });
    expect(engine.getMaxSelectedCells()).toBeNull();
    engine.setSelectionRanges([{ start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: 4, colIndex: 1 } }]);
    expect(totalRangeCells(engine)).toBe(10);
  });
});
