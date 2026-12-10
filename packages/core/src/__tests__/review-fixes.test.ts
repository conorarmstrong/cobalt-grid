import { describe, expect, it } from 'vitest';
import { GridEngine } from '../grid-engine.js';
const cols = [{ key: 'a', title: 'A', editable: true }, { key: 'b', title: 'B' }];
const mk = (o = {}) => new GridEngine({ columns: cols as any, rows: [{ id: 1, a: 3 }, { id: 2, a: 2 }, { id: 3, a: 1 }], getRowId: (d: any) => d.id, ...o });
describe('held rows that leave and come back', () => {
  it('shows a re-added row that passes the filter', () => {
    const e = mk({ deferReordering: true });
    e.setFilters([{ colKey: 'a', operator: 'gt', value: 1.5 }] as any);
    e.updateCell(1, 'a', 4);
    // row 3 (a = 1) is filtered out. Remove it, then add it back passing the filter.
    e.applyTransaction({ remove: [3] });
    e.applyTransaction({ add: [{ id: 3, a: 9 }] as any });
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
    await Promise.resolve(); await Promise.resolve();
    expect((e.getRowById(1)!.data as any).a).toBe(50);
  });
  it('releases the hold when the open editor row is removed', () => {
    const e = mk();
    e.setSortModel([{ colKey: 'a', direction: 'asc' }] as any);
    e.setEditingCell({ rowIndex: 0, colIndex: 0 });
    e.updateCell(e.getState().visibleRows[0].id, 'a', 100);
    expect(e.getState().reorderHeld).toBe(true);
    e.applyTransaction({ remove: [e.getState().visibleRows[0].id] });
    expect(e.getState().editingCell).toBe(null);
    expect(e.getState().reorderHeld).toBe(false);
  });
});
