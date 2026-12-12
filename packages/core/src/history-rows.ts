import type { GridRow, RowId, RowsChangedEvent } from './types.js';
import type { RowChange } from './history.js';

/**
 * True for a `RowsChangedEvent.source` that marks a change as coming from
 * elsewhere, such as `@cobalt-grid/sync` (`'cobalt-sync'`) or a source that
 * starts with `remote`. Such changes must never enter the undo stack.
 */
export function isRemoteRowSource(source: string): boolean {
  return source === 'cobalt-sync' || source === 'remote' || source.startsWith('remote:');
}

/**
 * The row changes of an event, with the keys of the rows beside each add and remove. Call it from
 * `onRowsChanged`, while `rawRows` is the state after the change.
 */
export function rowChangesFromEvent<T>(event: RowsChangedEvent<T>, rawRows: ReadonlyArray<GridRow<T>>): RowChange[] {
  const addedIds = new Set(event.added.map((a) => a.row.id));
  const removedIds = new Set(event.removed.map((r) => r.row.id));
  const around = (order: ReadonlyArray<RowId>, batch: Set<RowId>, index: number) => {
    let prev: RowId | null = null;
    for (let i = Math.min(index, order.length) - 1; i >= 0; i--) {
      if (!batch.has(order[i])) {
        prev = order[i];
        break;
      }
    }
    let next: RowId | null = null;
    for (let i = index + 1; i < order.length; i++) {
      if (!batch.has(order[i])) {
        next = order[i];
        break;
      }
    }
    return { prev, next };
  };
  const out: RowChange[] = [];
  if (event.removed.length > 0) {
    // Rebuild the order from before the change: the rows now there, minus any just added, plus the removed
    const before = rawRows.filter((r) => !addedIds.has(r.id)).map((r) => r.id);
    for (const r of event.removed.slice().sort((a, b) => a.index - b.index)) before.splice(Math.min(r.index, before.length), 0, r.row.id);
    for (const r of event.removed) out.push({ kind: 'remove', row: r.row, index: r.index, ...around(before, removedIds, r.index) });
  }
  if (event.added.length > 0) {
    const now = rawRows.map((r) => r.id);
    for (const a of event.added) out.push({ kind: 'add', row: a.row, index: a.index, ...around(now, addedIds, a.index) });
  }
  return [...out, ...event.moved.map((m) => ({ kind: 'move' as const, ...m }))];
}
