import { describe, expect, it } from 'vitest';
import { GridEngine } from '../grid-engine.js';
import { HistoryManager, isRemoteRowSource } from '../spreadsheet-engine.js';
import type { ColumnDef, GridRow, RowsChangedEvent } from '../types.js';

type Rec = Record<string, unknown>;
const cols: ColumnDef<Rec>[] = [{ key: 'name', title: 'Name' }];
const ids = (e: GridEngine<Rec>) => e.getState().rawRows.map((r) => r.id);

function make(): GridEngine<Rec> {
  return new GridEngine<Rec>({
    columns: cols,
    rows: [
      { id: 'a', name: 'ann' },
      { id: 'b', name: 'bob' },
      { id: 'c', name: 'cy' },
    ],
  });
}

describe('HistoryManager row steps', () => {
  it('pushRows records a step and undo and redo return it', () => {
    const h = new HistoryManager();
    const row: GridRow<Rec> = { id: 'x', data: { name: 'x' }, formulas: { name: '=1' } };
    h.pushRows('Add Rows', [{ kind: 'add', row, index: 1 }]);
    expect(h.canUndo()).toBe(true);
    const undone = h.undo();
    expect(undone?.rowChanges?.[0]).toMatchObject({ kind: 'add', index: 1 });
    expect(h.redo()?.label).toBe('Add Rows');
  });

  it('ignores an empty row step', () => {
    expect(new HistoryManager().pushRows('x', [])).toBeNull();
  });

  it('replaceRowId rewrites rows held in steps', () => {
    const h = new HistoryManager();
    h.pushRows('a', [
      { kind: 'remove', row: { id: 'tmp', data: {} }, index: 0 },
      { kind: 'move', rowId: 'tmp', fromIndex: 0, toIndex: 1 },
    ]);
    expect(h.replaceRowId('tmp', 'real')).toBe(2);
    const e = h.undo();
    expect((e?.rowChanges?.[0] as { row: GridRow }).row.id).toBe('real');
    expect((e?.rowChanges?.[1] as { rowId: string }).rowId).toBe('real');
  });
});

describe('isRemoteRowSource', () => {
  it('marks sync and remote sources', () => {
    expect(isRemoteRowSource('cobalt-sync')).toBe(true);
    expect(isRemoteRowSource('remote')).toBe(true);
    expect(isRemoteRowSource('remote:peer')).toBe(true);
    expect(isRemoteRowSource('api')).toBe(false);
    expect(isRemoteRowSource('drag')).toBe(false);
  });
});

describe('GridEngine.insertRows', () => {
  it('restores rows at their positions with one event', () => {
    const e = make();
    const removed = e.getState().rawRows.filter((r) => r.id !== 'b');
    const events: RowsChangedEvent<Rec>[] = [];
    e.onRowsChanged((ev) => events.push(ev));
    e.removeRows(['a', 'c'], 'api');
    e.insertRows(
      removed.map((r, i) => ({ row: r, index: i === 0 ? 0 : 2 })),
      'undo'
    );
    expect(ids(e)).toEqual(['a', 'b', 'c']);
    expect(events).toHaveLength(2);
    expect(events[1].source).toBe('undo');
    expect(events[1].added.map((a) => a.index)).toEqual([0, 2]);
  });
});
