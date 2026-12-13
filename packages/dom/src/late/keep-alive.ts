import type { GridRow, GridState, RowId } from '@cobalt-grid/core';
import { late } from '../late.js';

function indexOfRow<T>(rows: GridRow<T>[], id: RowId): number {
  for (let i = 0; i < rows.length; i++) if (rows[i].id === id) return i;
  return -1;
}

/** The rows that stay drawn outside the window: the active row, the edited row and the rows a feature holds */
function keepers<T>(state: GridState<T>, rowCount: number, held: ReadonlyMap<RowId, ReadonlyMap<string, number>>): Set<number> {
  const out = new Set<number>();
  if (state.activeCell && state.activeCell.rowIndex < rowCount) out.add(state.activeCell.rowIndex);
  if (state.editingCell && state.editingCell.rowIndex < rowCount) out.add(state.editingCell.rowIndex);
  if (held.size > 0) for (const id of held.keys()) { const i = indexOfRow(state.visibleRows, id); if (i >= 0) out.add(i); }
  return out;
}

/** Holds a row for a reason. Returns the release. `changed` runs when a hold comes or goes. */
function hold(held: Map<RowId, Map<string, number>>, rowId: RowId, reason: string, changed: () => void): () => void {
  let reasons = held.get(rowId);
  if (!reasons) held.set(rowId, (reasons = new Map()));
  reasons.set(reason, (reasons.get(reason) ?? 0) + 1);
  changed();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const s = held.get(rowId);
    if (!s) return;
    const n = (s.get(reason) ?? 1) - 1;
    if (n > 0) s.set(reason, n);
    else s.delete(reason);
    if (s.size === 0) held.delete(rowId);
    changed();
  };
}

/** Keeping rows drawn outside the window, so a focused cell or an open editor survives a scroll */
export const keepAlive = { keepers, hold };
export type KeepAlivePath = typeof keepAlive;

late.keepAlive = keepAlive;
