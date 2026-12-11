import type { RowDropPosition, RowId } from '../types.js';

/** One single-row move, as `RowsChangedEvent.moved` holds it. */
export interface RowMoveStep {
  rowId: RowId;
  fromIndex: number;
  toIndex: number;
}

/**
 * Works out how to put rows next to a target row. The rows keep the order they have now and
 * land together. `ids` is the order of every row. The result is the new order and the moves
 * that lead to it one at a time, so undo and redo can replay them. Returns null when nothing
 * can move: the target is missing, or is one of the rows.
 */
export function planRowMoves(
  ids: readonly RowId[],
  moving: readonly RowId[],
  targetId: RowId,
  position: RowDropPosition
): { order: RowId[]; steps: RowMoveStep[] } | null {
  const set = new Set(moving);
  if (set.size === 0 || set.has(targetId)) return null;
  const at = new Map<RowId, number>();
  ids.forEach((id, i) => at.set(id, i));
  if (!at.has(targetId)) return null;
  const rows = [...set].filter((id) => at.has(id)).sort((a, b) => at.get(a)! - at.get(b)!);
  if (rows.length === 0) return null;
  const cur = ids.slice();
  const steps: RowMoveStep[] = [];
  let prev: RowId | undefined;
  for (const id of rows) {
    const from = cur.indexOf(id);
    cur.splice(from, 1);
    const to = prev === undefined ? cur.indexOf(targetId) + (position === 'after' ? 1 : 0) : cur.indexOf(prev) + 1;
    cur.splice(to, 0, id);
    if (from !== to) steps.push({ rowId: id, fromIndex: from, toIndex: to });
    prev = id;
  }
  return { order: cur, steps };
}

/** An id that is not in `taken`: the id itself when free, else `id-copy`, `id-copy-2` and so on. */
export function freeRowId(id: RowId, taken: { has(id: RowId): boolean }): RowId {
  if (!taken.has(id)) return id;
  let n = 1;
  for (;;) {
    const next = `${String(id)}-copy${n > 1 ? `-${n}` : ''}`;
    if (!taken.has(next)) return next;
    n++;
  }
}
