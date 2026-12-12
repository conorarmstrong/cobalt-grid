import { describe, expect, it } from 'vitest';
import { GridEngine } from '../grid-engine.js';
import { HistoryManager, placeRows } from '../history.js';
import { isRemoteRowSource, rowChangesFromEvent } from '../history-rows.js';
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

describe('placing rows beside their old neighbours', () => {
  const five = () =>
    new GridEngine<Rec>({
      columns: cols,
      rows: ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id, name: id })),
    });
  const record = (e: GridEngine<Rec>, act: () => void) => {
    let changes: ReturnType<typeof rowChangesFromEvent<Rec>> = [];
    e.onRowsChanged((ev) => {
      if (ev.source === 'ui') changes = rowChangesFromEvent(ev, e.getState().rawRows);
    });
    act();
    return changes;
  };
  const undoRemove = (e: GridEngine<Rec>, changes: ReturnType<typeof rowChangesFromEvent<Rec>>) =>
    e.insertRows(placeRows(e.getState().rawRows, changes.filter((c) => c.kind === 'remove') as never), 'undo');

  it('records the neighbours at delete time', () => {
    const e = five();
    const changes = record(e, () => e.removeRows(['c'], 'ui'));
    expect(changes[0]).toMatchObject({ kind: 'remove', index: 2, prev: 'b', next: 'd' });
  });
  it('puts a deleted row back after rows were added in front', () => {
    const e = five();
    const changes = record(e, () => e.removeRows(['c'], 'ui'));
    e.addRow({ name: 'x' }, 0, 'remote');
    e.addRow({ name: 'y' }, 0, 'remote');
    undoRemove(e, changes);
    const order = ids(e);
    expect(order.indexOf('c')).toBe(order.indexOf('b') + 1);
    expect(order.indexOf('d')).toBe(order.indexOf('c') + 1);
  });
  it('uses the next row when the previous one is gone, and the index when both are', () => {
    const e = five();
    const changes = record(e, () => e.removeRows(['c'], 'ui'));
    e.removeRows(['b'], 'remote');
    undoRemove(e, changes);
    expect(ids(e)).toEqual(['a', 'c', 'd', 'e']);
    const e2 = five();
    const c2 = record(e2, () => e2.removeRows(['c'], 'ui'));
    e2.removeRows(['b', 'd'], 'remote');
    undoRemove(e2, c2);
    expect(ids(e2)).toEqual(['a', 'e', 'c']);
  });
  it('keeps several deleted rows in order beside their neighbours', () => {
    const e = five();
    const changes = record(e, () => e.removeRows(['b', 'c'], 'ui'));
    e.moveRow('e', 'a', 'remote');
    undoRemove(e, changes);
    expect(ids(e)).toEqual(['e', 'a', 'b', 'c', 'd']);
  });
  it('places a redone add beside its neighbours', () => {
    const e = five();
    const changes = record(e, () => e.addRow({ name: 'n' }, 2, 'ui'));
    const added = changes.filter((c) => c.kind === 'add');
    const id = (added[0] as { row: GridRow<Rec> }).row.id;
    e.removeRows([id], 'undo');
    e.addRow({ name: 'z' }, 0, 'remote');
    e.insertRows(placeRows(e.getState().rawRows, added as never), 'redo');
    const order = ids(e);
    expect(order.indexOf(id)).toBe(order.indexOf('b') + 1);
  });
  it('replaceRowId rewrites neighbour keys', () => {
    const h = new HistoryManager();
    h.pushRows('d', [{ kind: 'remove', row: { id: 'x', data: {} }, index: 1, prev: 'tmp', next: 'tmp' }]);
    h.replaceRowId('tmp', 'real');
    expect(h.undo()?.rowChanges?.[0]).toMatchObject({ prev: 'real', next: 'real' });
  });
});

describe('HistoryManager.pushAction', () => {
  it('runs through undo and redo and is not dropped as empty', () => {
    const h = new HistoryManager();
    const calls: string[] = [];
    h.pushAction('Merge Cells', { undo: () => calls.push('u'), redo: () => calls.push('r') });
    const e = h.undo(() => true);
    expect(e?.label).toBe('Merge Cells');
    e?.action?.undo();
    expect(h.canRedo()).toBe(true);
    h.redo()?.action?.redo();
    expect(calls).toEqual(['u', 'r']);
  });
});
