import { describe, expect, it, vi } from 'vitest';
import { GridEngine } from '../grid-engine.js';
import { AuditGovernanceManager } from '../audit-governance.js';
import { HistoryManager } from '../history.js';
import { RowKeyError } from '../types.js';
import type { ColumnDef, RowsChangedEvent, ServerDataSource } from '../types.js';

type Rec = Record<string, unknown>;

const cols: ColumnDef<Rec>[] = [
  { key: 'name', title: 'Name' },
  { key: 'score', title: 'Score', dataType: 'number' },
];
const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
const rawIds = (e: GridEngine<Rec>) => e.getState().rawRows.map((r) => r.id);

function keyed(): Rec[] {
  return [
    { id: 'a', name: 'ann', score: 3 },
    { id: 'b', name: 'bob', score: 1 },
    { id: 'c', name: 'cy', score: 2 },
  ];
}

function catchKeyError(fn: () => unknown): RowKeyError {
  try {
    fn();
  } catch (err) {
    expect(err).toBeInstanceOf(RowKeyError);
    return err as RowKeyError;
  }
  throw new Error('expected a RowKeyError');
}

describe('server-side row model honours getRowId', () => {
  const source = (rows: Rec[]): ServerDataSource<Rec> => ({
    getRows: async () => ({ rows, totalRows: rows.length }),
  });

  it('uses getRowId for loaded rows', async () => {
    const e = new GridEngine<Rec>({
      columns: cols,
      getRowId: (d) => `k-${String(d.code)}`,
      serverSide: source([{ code: 1, name: 'x' }, { code: 2, name: 'y' }]),
    });
    await flush();
    expect(e.getState().visibleRows.map((r) => r.id)).toEqual(['k-1', 'k-2']);
  });

  it('passes the position in the whole result set as the index', async () => {
    const seen: number[] = [];
    const e = new GridEngine<Rec>({
      columns: cols,
      getRowId: (d, i) => {
        seen.push(i);
        return `r${i}`;
      },
      serverSide: { ...source([{ name: 'x' }, { name: 'y' }]), blockSize: 2 },
    });
    await flush();
    expect(seen).toEqual([0, 1]);
    expect(e.getState().visibleRows.map((r) => r.id)).toEqual(['r0', 'r1']);
  });

  it('keeps data.id and the ssrm-N fallback when getRowId is absent', async () => {
    const e = new GridEngine<Rec>({
      columns: cols,
      serverSide: source([{ id: 7, name: 'x' }, { name: 'y' }]),
    });
    await flush();
    expect(e.getState().visibleRows.map((r) => r.id)).toEqual([7, 'ssrm-1']);
  });

  it('strict mode turns a block with a missing key into a load error', async () => {
    const e = new GridEngine<Rec>({
      columns: cols,
      strictRowKeys: true,
      serverSide: source([{ id: 1, name: 'x' }, { name: 'y' }]),
    });
    await flush();
    expect(e.getState().serverSide.error).toMatch(/no key/);
    expect(e.getState().totalRowCount).toBe(0);
  });

  it('strict mode rejects a repeated key inside one block', async () => {
    const e = new GridEngine<Rec>({
      columns: cols,
      strictRowKeys: true,
      serverSide: source([{ id: 1 }, { id: 1 }]),
    });
    await flush();
    expect(e.getState().serverSide.error).toMatch(/repeats the key 1/);
  });
});

describe('strict row keys', () => {
  it('is off by default: fallback keys and duplicates still work', () => {
    const e = new GridEngine<Rec>({ columns: cols, rows: [{ name: 'x' }, { id: 1 }, { id: 1 }] });
    expect(rawIds(e)).toEqual(['row-0', 1, 1]);
  });

  it('rejects a plain record with no id in the constructor', () => {
    const err = catchKeyError(
      () => new GridEngine<Rec>({ columns: cols, strictRowKeys: true, rows: [{ id: 1 }, { name: 'x' }] })
    );
    expect(err.code).toBe('missing-key');
    expect(err.index).toBe(1);
    expect(err.message).toMatch(/position 1/);
  });

  it('accepts rows keyed by id field, getRowId or GridRow id', () => {
    expect(() => new GridEngine<Rec>({ columns: cols, strictRowKeys: true, rows: keyed() })).not.toThrow();
    expect(
      () =>
        new GridEngine<Rec>({
          columns: cols,
          strictRowKeys: true,
          getRowId: (d) => String(d.name),
          rows: [{ name: 'x' }],
        })
    ).not.toThrow();
    expect(
      () => new GridEngine<Rec>({ columns: cols, strictRowKeys: true, rows: [{ id: 'g', data: { name: 'x' } }] })
    ).not.toThrow();
  });

  it('treats a null, undefined or empty key from getRowId as missing', () => {
    for (const bad of [undefined, null, '']) {
      const err = catchKeyError(
        () =>
          new GridEngine<Rec>({
            columns: cols,
            strictRowKeys: true,
            getRowId: () => bad as unknown as string,
            rows: [{ name: 'x' }],
          })
      );
      expect(err.code).toBe('missing-key');
    }
  });

  it('rejects duplicate keys in the constructor and setRows', () => {
    const err = catchKeyError(
      () => new GridEngine<Rec>({ columns: cols, strictRowKeys: true, rows: [{ id: 1 }, { id: 2 }, { id: 1 }] })
    );
    expect(err.code).toBe('duplicate-key');
    expect(err.rowId).toBe(1);

    const e = new GridEngine<Rec>({ columns: cols, strictRowKeys: true, rows: keyed() });
    catchKeyError(() => e.setRows([{ id: 'x' }, { id: 'x' }]));
    expect(rawIds(e)).toEqual(['a', 'b', 'c']);
    catchKeyError(() => e.setRows([{ name: 'no key' }]));
    expect(rawIds(e)).toEqual(['a', 'b', 'c']);
  });

  it('addRow rejects an existing key and a missing key without changing anything', () => {
    const e = new GridEngine<Rec>({ columns: cols, strictRowKeys: true, rows: keyed() });
    const version = e.getState().dataVersion;
    expect(catchKeyError(() => e.addRow({ id: 'a' })).code).toBe('duplicate-key');
    expect(catchKeyError(() => e.addRow({ name: 'x' })).code).toBe('missing-key');
    expect(rawIds(e)).toEqual(['a', 'b', 'c']);
    expect(e.getState().dataVersion).toBe(version);
    e.addRow({ id: 'd' });
    expect(rawIds(e)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('a transaction with a bad key changes nothing, including selection', () => {
    const e = new GridEngine<Rec>({ columns: cols, strictRowKeys: true, rows: keyed() });
    e.setSelectedRowIds(['b']);
    const before = e.getState().rawRows;
    catchKeyError(() => e.applyTransaction({ remove: ['b'], update: [{ id: 'a', score: 9 }], add: [{ id: 'c' }] }));
    expect(e.getState().rawRows).toBe(before);
    expect(e.getState().selectedRowIds.has('b')).toBe(true);
    catchKeyError(() => e.applyTransaction({ add: [{ id: 'n' }, { id: 'n' }] }));
    catchKeyError(() => e.applyTransaction({ add: [{ name: 'no key' }] }));
    catchKeyError(() => e.applyTransaction({ update: [{ name: 'no key' }] }));
    expect(e.getState().rawRows).toBe(before);
  });

  it('allows adding a key that the same transaction removes', () => {
    const e = new GridEngine<Rec>({ columns: cols, strictRowKeys: true, rows: keyed() });
    e.applyTransaction({ remove: ['a'], add: [{ id: 'a', name: 'new' }] });
    expect(e.getRowById('a')?.data.name).toBe('new');
  });

  it('does not check pinned rows', () => {
    expect(
      () =>
        new GridEngine<Rec>({
          columns: cols,
          strictRowKeys: true,
          rows: keyed(),
          pinnedBottomRows: [{ name: 'total' }],
        })
    ).not.toThrow();
  });

  it('replaceRowId rejects a key that is taken, in any mode', () => {
    const e = new GridEngine<Rec>({ columns: cols, rows: keyed() });
    expect(catchKeyError(() => e.replaceRowId('a', 'b')).code).toBe('duplicate-key');
    expect(rawIds(e)).toEqual(['a', 'b', 'c']);
  });
});

describe('applyTransaction upsert and unmatched reporting', () => {
  it('reports updates and removes that matched no row', () => {
    const e = new GridEngine<Rec>({ columns: cols, rows: keyed() });
    const res = e.applyTransaction({
      update: [{ id: 'a', score: 9 }, { id: 'zz', score: 1 }],
      remove: ['b', 'nope', 'also-nope'],
    });
    expect(res.updated.map((r) => r.id)).toEqual(['a']);
    expect(res.unmatchedUpdates).toEqual(['zz']);
    expect(res.removed.map((r) => r.id)).toEqual(['b']);
    expect(res.unmatchedRemoves).toEqual(['nope', 'also-nope']);
  });

  it('returns empty unmatched lists for a clean transaction', () => {
    const e = new GridEngine<Rec>({ columns: cols, rows: keyed() });
    const res = e.applyTransaction({ add: [{ id: 'd' }] });
    expect(res.unmatchedUpdates).toEqual([]);
    expect(res.unmatchedRemoves).toEqual([]);
  });

  it('without upsert an existing key still creates a duplicate row', () => {
    const e = new GridEngine<Rec>({ columns: cols, rows: keyed() });
    e.applyTransaction({ add: [{ id: 'a', name: 'again' }] });
    expect(rawIds(e)).toEqual(['a', 'b', 'c', 'a']);
  });

  it('upsert turns an add with an existing key into an update', () => {
    const e = new GridEngine<Rec>({ columns: cols, rows: keyed() });
    const res = e.applyTransaction({
      upsert: true,
      add: [{ id: 'a', name: 'ann2', score: 5 }, { id: 'd', name: 'dee', score: 4 }],
    });
    expect(rawIds(e)).toEqual(['a', 'b', 'c', 'd']);
    expect(e.getRowById('a')?.data).toEqual({ id: 'a', name: 'ann2', score: 5 });
    expect(res.added.map((r) => r.id)).toEqual(['d']);
    expect(res.updated.map((r) => r.id)).toEqual(['a']);
  });

  it('upsert honours merge', () => {
    const e = new GridEngine<Rec>({ columns: cols, rows: keyed() });
    e.applyTransaction({ upsert: true, merge: true, add: [{ id: 'a', score: 8 }] });
    expect(e.getRowById('a')?.data).toEqual({ id: 'a', name: 'ann', score: 8 });
  });

  it('replaying the same upsert is harmless', () => {
    const e = new GridEngine<Rec>({ columns: cols, rows: keyed() });
    const tx = { upsert: true, add: [{ id: 'd', name: 'dee', score: 4 }, { id: 'a', score: 7 }] };
    e.applyTransaction(tx);
    const once = e.getState().rawRows.map((r) => [r.id, r.data]);
    e.applyTransaction(tx);
    expect(e.getState().rawRows.map((r) => [r.id, r.data])).toEqual(once);
  });

  it('upsert folds a key repeated inside add into one row', () => {
    const e = new GridEngine<Rec>({ columns: cols, rows: keyed() });
    e.applyTransaction({ upsert: true, add: [{ id: 'd', name: 'first' }, { id: 'd', name: 'second' }] });
    expect(rawIds(e)).toEqual(['a', 'b', 'c', 'd']);
    expect(e.getRowById('d')?.data.name).toBe('second');
  });

  it('upsert adds a key that the same transaction removes', () => {
    const e = new GridEngine<Rec>({ columns: cols, rows: keyed() });
    const res = e.applyTransaction({ upsert: true, remove: ['a'], add: [{ id: 'a', name: 'back' }] });
    expect(res.added.map((r) => r.id)).toEqual(['a']);
    expect(res.updated).toEqual([]);
    expect(rawIds(e)).toEqual(['b', 'c', 'a']);
  });

  it('upsert in strict mode never throws a duplicate', () => {
    const e = new GridEngine<Rec>({ columns: cols, strictRowKeys: true, rows: keyed() });
    expect(() => e.applyTransaction({ upsert: true, add: [{ id: 'a', score: 1 }] })).not.toThrow();
    catchKeyError(() => e.applyTransaction({ upsert: true, add: [{ name: 'no key' }] }));
  });

  it('an upsert that only updates keeps the sort and filter results correct', () => {
    const e = new GridEngine<Rec>({
      columns: cols,
      rows: keyed(),
      sortModel: [{ colKey: 'score', direction: 'asc' }],
    });
    expect(e.getState().visibleRows.map((r) => r.id)).toEqual(['b', 'c', 'a']);
    e.applyTransaction({ upsert: true, merge: true, add: [{ id: 'a', score: 0 }] });
    expect(e.getState().visibleRows.map((r) => r.id)).toEqual(['a', 'b', 'c']);
  });
});

describe('replaceRowId', () => {
  it('swaps the key in place and keeps position and data', () => {
    const e = new GridEngine<Rec>({ columns: cols, rows: keyed() });
    expect(e.replaceRowId('b', 'srv-9')).toBe(true);
    expect(rawIds(e)).toEqual(['a', 'srv-9', 'c']);
    expect(e.getRowById('srv-9')?.data).toEqual({ id: 'b', name: 'bob', score: 1 });
    expect(e.getRowById('b')).toBeUndefined();
  });

  it('returns false for an unknown key or the same key', () => {
    const e = new GridEngine<Rec>({ columns: cols, rows: keyed() });
    const version = e.getState().dataVersion;
    expect(e.replaceRowId('nope', 'x')).toBe(false);
    expect(e.replaceRowId('a', 'a')).toBe(false);
    expect(e.getState().dataVersion).toBe(version);
  });

  it('carries selection, expanded master rows, active cell, editor and ranges', () => {
    const e = new GridEngine<Rec>({ columns: cols, rows: keyed() });
    e.setSelectedRowIds(['a', 'b']);
    e.toggleMasterRowExpanded('b');
    const addr = { rowIndex: 1, colIndex: 0, rowId: 'b', colKey: 'name' };
    e.setActiveCell(addr);
    e.setEditingCell(addr);
    e.setSelectionRanges([{ start: addr, end: { ...addr, rowIndex: 2, rowId: 'c' } }]);
    e.replaceRowId('b', 'n1');
    const s = e.getState();
    expect(Array.from(s.selectedRowIds).sort()).toEqual(['a', 'n1']);
    expect(Array.from(s.expandedMasterRows)).toEqual(['n1']);
    expect(s.activeCell?.rowId).toBe('n1');
    expect(s.editingCell?.rowId).toBe('n1');
    expect(s.selectionRanges[0].start.rowId).toBe('n1');
    expect(s.selectionRanges[0].end.rowId).toBe('c');
    expect(s.activeCell?.rowIndex).toBe(1);
  });

  it('does not touch selection of other rows', () => {
    const e = new GridEngine<Rec>({ columns: cols, rows: keyed() });
    e.setSelectedRowIds(['a']);
    const before = e.getState().selectedRowIds;
    e.replaceRowId('b', 'n1');
    expect(e.getState().selectedRowIds).toBe(before);
  });

  it('carries validation errors keyed by row and column', () => {
    const e = new GridEngine<Rec>({ columns: cols, rows: keyed() });
    e.setValidationErrors({
      'b::name': { valid: false, message: 'bad' },
      'a::name': { valid: false, message: 'other' },
    });
    e.replaceRowId('b', 'n1');
    expect(Object.keys(e.getState().validationErrors).sort()).toEqual(['a::name', 'n1::name']);
    expect(e.getState().validationErrors['n1::name'].message).toBe('bad');
  });

  it('carries tree expansion keyed by row id and rewrites parent references', () => {
    const e = new GridEngine<Rec>({
      columns: cols,
      rows: [
        { id: 'p', name: 'parent' },
        { id: 'k', name: 'kid', parentId: 'p' },
      ],
      treeData: { enabled: true, parentIdField: 'parentId', expandedIds: { p: false } },
    });
    e.replaceRowId('p', 'P2');
    const s = e.getState();
    expect(s.treeData.expandedIds).toEqual({ P2: false });
    expect(e.getRowById('k')?.data.parentId).toBe('P2');
  });

  it('leaves tree expansion alone when nodes are keyed by an idField', () => {
    const e = new GridEngine<Rec>({
      columns: cols,
      rows: [{ id: 'p', code: 'x', name: 'parent' }],
      treeData: { enabled: true, idField: 'code', parentIdField: 'parentId', expandedIds: { x: false, p: true } },
    });
    e.replaceRowId('p', 'P2');
    expect(e.getState().treeData.expandedIds).toEqual({ x: false, p: true });
  });

  it('keeps the single-cell fast path and sorted output correct afterwards', () => {
    const e = new GridEngine<Rec>({
      columns: cols,
      rows: keyed(),
      sortModel: [{ colKey: 'score', direction: 'asc' }],
    });
    expect(e.getState().visibleRows.map((r) => r.id)).toEqual(['b', 'c', 'a']);
    e.replaceRowId('c', 'n1');
    expect(e.getState().visibleRows.map((r) => r.id)).toEqual(['b', 'n1', 'a']);
    e.updateCell('n1', 'name', 'cyrus');
    expect(e.getState().visibleRows.map((r) => r.id)).toEqual(['b', 'n1', 'a']);
    expect(e.getState().visibleRows[1].data.name).toBe('cyrus');
    expect(e.updateCell('c', 'name', 'ghost')).toBe(false);
    e.updateCell('n1', 'score', 10);
    expect(e.getState().visibleRows.map((r) => r.id)).toEqual(['b', 'a', 'n1']);
    const byId = new Map(e.getState().rawRows.map((r) => [r.id, r]));
    for (const r of e.getState().visibleRows) expect(byId.get(r.id)).toBe(r);
  });

  it('works inside a batch and defers the event to the end', () => {
    const e = new GridEngine<Rec>({ columns: cols, rows: keyed() });
    const seen: string[] = [];
    e.onRowsChanged((ev) => seen.push(ev.replaced.map((r) => `${r.oldId}>${r.newId}`).join()));
    e.batch(() => {
      e.replaceRowId('a', 'x');
      e.replaceRowId('x', 'y');
      expect(seen).toEqual([]);
    });
    expect(seen).toEqual(['a>x', 'x>y']);
    expect(rawIds(e)).toEqual(['y', 'b', 'c']);
  });
});

describe('onRowsChanged', () => {
  function watch(e: GridEngine<Rec>): RowsChangedEvent<Rec>[] {
    const events: RowsChangedEvent<Rec>[] = [];
    e.onRowsChanged((ev) => events.push(ev));
    return events;
  }

  it('reports addRow with its position and source', () => {
    const e = new GridEngine<Rec>({ columns: cols, rows: keyed() });
    const events = watch(e);
    e.addRow({ id: 'd' });
    e.addRow({ id: 'e' }, 1, 'server');
    expect(events).toHaveLength(2);
    expect(events[0].source).toBe('api');
    expect(events[0].added.map((a) => [a.row.id, a.index])).toEqual([['d', 3]]);
    expect(events[1].source).toBe('server');
    expect(events[1].added.map((a) => [a.row.id, a.index])).toEqual([['e', 1]]);
  });

  it('reports removeRows with the positions the rows had', () => {
    const e = new GridEngine<Rec>({ columns: cols, rows: keyed() });
    const events = watch(e);
    e.removeRows(['c', 'a', 'ghost']);
    expect(events).toHaveLength(1);
    expect(events[0].removed.map((r) => [r.row.id, r.index])).toEqual([['a', 0], ['c', 2]]);
    e.removeRows(['ghost']);
    expect(events).toHaveLength(1);
  });

  it('reports moveRow and nothing when the move is refused', () => {
    const e = new GridEngine<Rec>({ columns: cols, rows: keyed() });
    const events = watch(e);
    expect(e.moveRow('a', 'c', 'drag')).toBe(true);
    expect(e.moveRow('a', 'ghost')).toBe(false);
    expect(events).toHaveLength(1);
    expect(events[0].source).toBe('drag');
    expect(events[0].moved).toEqual([{ rowId: 'a', fromIndex: 0, toIndex: 2 }]);
    expect(rawIds(e)).toEqual(['b', 'c', 'a']);
  });

  it('reports one transaction as one event', () => {
    const e = new GridEngine<Rec>({ columns: cols, rows: keyed() });
    const events = watch(e);
    e.applyTransaction({ remove: ['b'], add: [{ id: 'x' }, { id: 'y' }], addIndex: 0, source: 'push' });
    expect(events).toHaveLength(1);
    expect(events[0].source).toBe('push');
    expect(events[0].removed.map((r) => [r.row.id, r.index])).toEqual([['b', 1]]);
    expect(events[0].added.map((r) => [r.row.id, r.index])).toEqual([['x', 0], ['y', 1]]);
    expect(rawIds(e)).toEqual(['x', 'y', 'a', 'c']);
  });

  it('defaults the transaction source and stays quiet for updates only', () => {
    const e = new GridEngine<Rec>({ columns: cols, rows: keyed() });
    const events = watch(e);
    e.applyTransaction({ update: [{ id: 'a', score: 1 }] });
    e.updateCell('b', 'score', 5);
    expect(events).toHaveLength(0);
    e.applyTransaction({ add: [{ id: 'z' }] });
    expect(events[0].source).toBe('transaction');
  });

  it('reports replaceRowId', () => {
    const e = new GridEngine<Rec>({ columns: cols, rows: keyed() });
    const events = watch(e);
    e.replaceRowId('a', 'z', 'server');
    expect(events).toEqual([
      { source: 'server', added: [], removed: [], moved: [], replaced: [{ oldId: 'a', newId: 'z' }] },
    ]);
  });

  it('holds events until the outermost batch has been applied', () => {
    const e = new GridEngine<Rec>({ columns: cols, rows: keyed() });
    const states: number[] = [];
    e.onRowsChanged(() => states.push(e.getState().visibleRows.length));
    e.batch(() => {
      e.addRow({ id: 'd' });
      e.batch(() => e.removeRows(['a', 'b']));
      expect(states).toEqual([]);
    });
    expect(states).toEqual([2, 2]);
  });

  it('fires after the state is current', () => {
    const e = new GridEngine<Rec>({ columns: cols, rows: keyed() });
    let count = -1;
    e.onRowsChanged(() => {
      count = e.getState().visibleRows.length;
    });
    e.addRow({ id: 'd' });
    expect(count).toBe(4);
  });

  it('unsubscribe stops delivery and destroy clears listeners', () => {
    const e = new GridEngine<Rec>({ columns: cols, rows: keyed() });
    const a = vi.fn();
    const b = vi.fn();
    const off = e.onRowsChanged(a);
    e.onRowsChanged(b);
    off();
    e.addRow({ id: 'd' });
    expect(a).not.toHaveBeenCalled();
    expect(b).toHaveBeenCalledTimes(1);
    e.destroy();
    e.addRow({ id: 'e' });
    expect(b).toHaveBeenCalledTimes(1);
  });

  it('setRows does not fire', () => {
    const e = new GridEngine<Rec>({ columns: cols, rows: keyed() });
    const fn = vi.fn();
    e.onRowsChanged(fn);
    e.setRows([{ id: 'q' }]);
    expect(fn).not.toHaveBeenCalled();
  });
});

describe('history and audit follow a key swap', () => {
  it('HistoryManager rewrites undo and redo steps', () => {
    const h = new HistoryManager();
    h.push('one', [{ rowId: 'tmp', colKey: 'name', before: 'a', after: 'b' }, { rowId: 'x', colKey: 'name', before: 1, after: 2 }]);
    h.push('two', [{ rowId: 'tmp', colKey: 'score', before: 1, after: 2 }]);
    h.undo();
    expect(h.replaceRowId('tmp', 'srv')).toBe(2);
    expect(h.undo()?.mutations.map((m) => m.rowId)).toEqual(['srv', 'x']);
    expect(h.redo()?.mutations[0].rowId).toBe('srv');
    expect(h.redo()?.mutations[0].rowId).toBe('srv');
  });

  it('HistoryManager points held children at the new parent', () => {
    const h = new HistoryManager();
    h.pushRows('add', [
      { kind: 'add', row: { id: 'c', parentId: 'p', data: { pid: 'p' } }, index: 1 },
      { kind: 'add', row: { id: 'd', parentId: 'q', data: { pid: 'q' } }, index: 2 },
    ]);
    h.replaceRowId('p', 'srv', 'pid');
    const rows = (h.undo()?.rowChanges ?? []).map((c) => (c.kind === 'move' ? null : c.row));
    expect(rows[0]).toMatchObject({ id: 'c', parentId: 'srv', data: { pid: 'srv' } });
    expect(rows[1]).toMatchObject({ id: 'd', parentId: 'q', data: { pid: 'q' } });
  });

  it('AuditGovernanceManager rewrites the log and pending proposals', () => {
    const a = new AuditGovernanceManager();
    a.record({
      actor: 'user',
      action: 'cell-edit',
      summary: 'edit',
      changes: [{ rowId: 'tmp', colKey: 'name', before: 'a', after: 'b' }],
    });
    const prop = a.createAIProposal('bot', 'fix', [{ rowId: 'tmp', colKey: 'name', before: 'a', after: 'c' }]);
    expect(a.replaceRowId('tmp', 'srv')).toBe(3);
    expect(a.getLog().every((e) => e.changes.every((c) => c.rowId === 'srv'))).toBe(true);
    const applied: string[] = [];
    a.approveProposal(prop.id, (rowId) => applied.push(String(rowId)));
    expect(applied).toEqual(['srv']);
  });
});

describe('auto row ids and tree data', () => {
  type Rec = Record<string, unknown>;
  const cols = [{ key: 'name', title: 'name' }];

  describe('auto row ids', () => {
    it('never collide after a repeated object in a nested tree', () => {
      const dup = { name: 'x' };
      const e = new GridEngine<Rec>({
        columns: cols,
        rows: [{ name: 'a', children: [dup, dup] }, { name: 'b' }],
        treeData: { enabled: true, childrenField: 'children' },
      });
      e.addRow({ name: 'c' });
      const all = e.getState().rawRows.map((r) => r.id);
      expect(new Set(all).size).toBe(all.length);
    });

    it('skip explicit ids already taken', () => {
      const e = new GridEngine<Rec>({
        columns: cols,
        rows: [{ id: 'row-1', name: 'p', children: [{ name: 'kid' }] }],
        treeData: { enabled: true, childrenField: 'children' },
      });
      const all = e.getState().rawRows.map((r) => r.id);
      expect(new Set(all).size).toBe(all.length);
    });

    it('addRow skips an explicit id that matches the next auto id', () => {
      const e = new GridEngine<Rec>({ columns: cols, rows: [{ id: 'row-1', name: 'a' }] });
      e.addRow({ name: 'b' });
      const all = e.getState().rawRows.map((r) => r.id);
      expect(new Set(all).size).toBe(2);
    });
  });

  describe('setTreeData atomicity', () => {
    it('restores state when a strict duplicate throws, so a retry works', () => {
      const e = new GridEngine<Rec>({
        columns: cols,
        rows: [{ id: 'p', name: 'p', children: [{ id: 'a', name: '1' }, { id: 'a', name: '2' }] }],
        strictRowKeys: true,
      });
      const cfg = { enabled: true, childrenField: 'children' };
      expect(() => e.setTreeData(cfg)).toThrow();
      expect(e.getState().treeData.enabled).toBe(false);
      expect(e.getState().rawRows.length).toBe(1);
      expect(() => e.setTreeData(cfg)).toThrow();
    });
  });

  describe('setRows selection', () => {
    it('drops selected ids that no longer exist', () => {
      const e = new GridEngine<Rec>({
        columns: cols,
        rows: [{ id: 'a', name: 'a' }, { id: 'b', name: 'b' }],
        maxSelectedRows: 1,
      });
      e.toggleRowSelection('a', true);
      let notified = 0;
      e.subscribe(() => notified++);
      e.setRows([{ id: 'c', name: 'c' }]);
      expect(e.getState().selectedRowIds.size).toBe(0);
      expect(notified).toBeGreaterThan(0);
      e.toggleRowSelection('c', true);
      expect(e.getState().selectedRowIds.has('c')).toBe(true);
    });

    it('keeps selected ids that survive', () => {
      const e = new GridEngine<Rec>({ columns: cols, rows: [{ id: 'a', name: 'a' }, { id: 'b', name: 'b' }] });
      e.toggleRowSelection('a', true);
      e.setRows([{ id: 'a', name: 'a2' }]);
      expect(e.getState().selectedRowIds.has('a')).toBe(true);
    });
  });

  describe('auto ids skip explicit keys later in the same batch', () => {
    it('flat rows', () => {
      const e = new GridEngine<Record<string, unknown>>({
        rows: [{ name: 'auto' }, { id: 'row-0', name: 'explicit' }],
        columns: [{ key: 'name', title: 'Name' }],
      });
      const ids = e.getState().rawRows.map((r) => r.id);
      expect(new Set(ids).size).toBe(2);
      expect(ids).toContain('row-0');
    });

    it('nested tree rows', () => {
      const e = new GridEngine<Record<string, unknown>>({
        rows: [{ name: 'p', children: [{ name: 'auto' }] }, { id: 'row-1', name: 'explicit' }],
        columns: [{ key: 'name', title: 'Name' }],
        treeData: { enabled: true, childrenField: 'children' },
      });
      const ids = e.getState().rawRows.map((r) => r.id);
      expect(new Set(ids).size).toBe(ids.length);
    });
  });

  describe('review fix: nested expansion skips explicit keys later in the walk', () => {
    it('setTreeData on keyless and explicit children gives unique ids', () => {
      const e = new GridEngine<Record<string, unknown>>({
        rows: [{ id: 'p', name: 'p', children: [{ name: 'auto' }, { id: 'row-1', name: 'explicit' }] }],
        columns: [{ key: 'name', title: 'Name' }],
      });
      e.setTreeData({ enabled: true, childrenField: 'children' });
      const ids = e.getState().rawRows.map((r) => r.id);
      expect(new Set(ids).size).toBe(ids.length);
    });
  });

  describe('core index still exports startExport', () => {
    it('is exported', async () => {
      const core = await import('../index.js');
      expect(typeof (core as Record<string, unknown>).startExport).toBe('function');
    });
  });
});
