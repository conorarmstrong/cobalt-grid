import { describe, expect, it } from 'vitest';
import { GridEngine } from '../grid-engine.js';
import { HistoryManager } from '../spreadsheet-engine.js';

type Rec = Record<string, unknown>;

function make() {
  return new GridEngine<Rec>({
    columns: [
      { key: 'id', title: 'id' },
      { key: 'name', title: 'name', editable: true },
      { key: 'qty', title: 'qty', editable: true },
    ],
    rows: [
      { id: 1, name: 'a', qty: 1 },
      { id: 2, name: 'b', qty: 2 },
    ],
    getRowId: (d) => d.id as number,
  });
}

const name = (e: GridEngine<Rec>, id: number, col = 'name') => (e.getRowById(id)?.data as Rec)[col];

describe('applyExternalUpdate', () => {
  it('writes the fields when no editor is open', () => {
    const e = make();
    expect(e.applyExternalUpdate(1, { name: 'x', qty: 5 }, { version: 2 })).toBe(true);
    expect(name(e, 1)).toBe('x');
    expect(name(e, 1, 'qty')).toBe(5);
    expect(e.getState().pendingChanges.elsewhere).toEqual({});
  });

  it('returns false for a row it does not hold', () => {
    expect(make().applyExternalUpdate(9, { name: 'x' })).toBe(false);
  });

  it('holds the value for the cell being edited and writes the others', () => {
    const e = make();
    e.setEditingCell({ rowIndex: 0, colIndex: 1, rowId: 1, colKey: 'name' });
    e.applyExternalUpdate(1, { name: 'x', qty: 5 }, { version: 4 });
    expect(name(e, 1)).toBe('a');
    expect(name(e, 1, 'qty')).toBe(5);
    expect(e.getChangedElsewhere({ rowId: 1, colKey: 'name' })).toMatchObject({ value: 'x', version: 4 });
    expect(e.getState().pendingChanges.elsewhere['1::name']).toBeDefined();
  });

  it('keeps only the newest held value', () => {
    const e = make();
    e.setEditingCell({ rowIndex: 0, colIndex: 1, rowId: 1, colKey: 'name' });
    e.applyExternalUpdate(1, { name: 'x' }, { version: 2 });
    e.applyExternalUpdate(1, { name: 'y' }, { version: 3 });
    expect(e.getChangedElsewhere({ rowId: 1, colKey: 'name' })).toMatchObject({ value: 'y', version: 3 });
  });

  it('takeChangedElsewhere hands over the value once', () => {
    const e = make();
    e.setEditingCell({ rowIndex: 0, colIndex: 1, rowId: 1, colKey: 'name' });
    e.applyExternalUpdate(1, { name: 'x' }, { version: 2 });
    expect(e.takeChangedElsewhere({ rowId: 1, colKey: 'name' })?.value).toBe('x');
    expect(e.takeChangedElsewhere({ rowId: 1, colKey: 'name' })).toBeUndefined();
  });

  it('shows the held value after the editor closes with no commit', async () => {
    const e = make();
    e.setEditingCell({ rowIndex: 0, colIndex: 1, rowId: 1, colKey: 'name' });
    e.applyExternalUpdate(1, { name: 'x' }, { version: 2 });
    e.setEditingCell(null);
    await Promise.resolve();
    expect(name(e, 1)).toBe('x');
    expect(e.getState().pendingChanges.elsewhere).toEqual({});
  });

  it('leaves the cell alone when a commit took the held value', async () => {
    const e = make();
    e.setEditingCell({ rowIndex: 0, colIndex: 1, rowId: 1, colKey: 'name' });
    e.applyExternalUpdate(1, { name: 'x' }, { version: 2 });
    e.setEditingCell(null);
    e.updateCell(1, 'name', 'mine');
    e.takeChangedElsewhere({ rowId: 1, colKey: 'name' });
    await Promise.resolve();
    expect(name(e, 1)).toBe('mine');
  });

  it('moves the held value with the row when its key changes', () => {
    const e = make();
    e.setEditingCell({ rowIndex: 0, colIndex: 1, rowId: 1, colKey: 'name' });
    e.applyExternalUpdate(1, { name: 'x' }, { version: 2 });
    e.replaceRowId(1, 10);
    expect(e.getChangedElsewhere({ rowId: 10, colKey: 'name' })?.value).toBe('x');
  });
});

describe('tracking external changes', () => {
  it('reports a tracked cell changed after the stamp, and no other', () => {
    const e = make();
    const stamp = e.trackExternalChanges([{ rowId: 1, colKey: 'name' }]);
    expect(e.changedExternallySince(1, 'name', stamp)).toBe(false);
    e.applyExternalUpdate(1, { name: 'x', qty: 3 });
    expect(e.changedExternallySince(1, 'name', stamp)).toBe(true);
    expect(e.changedExternallySince(1, 'qty', stamp)).toBe(false);
    const later = e.trackExternalChanges([{ rowId: 1, colKey: 'name' }]);
    expect(e.changedExternallySince(1, 'name', later)).toBe(false);
  });
});

describe('history with a stale check', () => {
  const m = (rowId: number, colKey: string) => ({ rowId, colKey, before: 1, after: 2 });

  it('leaves out stale mutations and lists them as dropped', () => {
    const h = new HistoryManager();
    h.push('x', [m(1, 'name'), m(1, 'qty')]);
    const entry = h.undo((mut) => mut.colKey === 'name')!;
    expect(entry.mutations.map((x) => x.colKey)).toEqual(['qty']);
    expect(entry.dropped?.map((x) => x.colKey)).toEqual(['name']);
    expect(h.canRedo()).toBe(true);
  });

  it('drops a step with nothing left and does not offer it for redo', () => {
    const h = new HistoryManager();
    h.push('x', [m(1, 'name')]);
    const entry = h.undo(() => true)!;
    expect(entry.mutations).toEqual([]);
    expect(h.canUndo()).toBe(false);
    expect(h.canRedo()).toBe(false);
  });

  it('behaves as before without a check', () => {
    const h = new HistoryManager();
    h.push('x', [m(1, 'name')]);
    expect(h.undo()?.mutations).toHaveLength(1);
    expect(h.redo()?.mutations).toHaveLength(1);
  });
});
