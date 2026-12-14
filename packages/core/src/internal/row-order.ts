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
  // One pass: the rows to move in their current order, and where the target is
  const at: number[] = [];
  let target = -1;
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i];
    if (id === targetId) target = i;
    else if (set.has(id)) {
      at.push(i);
      set.delete(id); // a repeated id in `ids` counts once
    }
  }
  if (target < 0 || at.length === 0) return null;
  // Each row is taken out and put after the one before it, so its index when it is taken out is
  // known without a search: rows moved earlier are either behind it (the target is ahead) or
  // before it, as many as were taken from in front of it.
  const steps: RowMoveStep[] = [];
  let prevTo = 0;
  for (let j = 0; j < at.length; j++) {
    const from = at[j] < target ? at[j] - j : at[j];
    const to = j === 0 ? target - (at[0] < target ? 1 : 0) + (position === 'after' ? 1 : 0) : prevTo + (from < prevTo ? 0 : 1);
    if (from !== to) steps.push({ rowId: ids[at[j]], fromIndex: from, toIndex: to });
    prevTo = to;
  }
  // The order itself in one pass: the rows left in place, with the block beside the target
  const block = at.map((i) => ids[i]);
  const order: RowId[] = [];
  let k = 0;
  for (let i = 0; i < ids.length; i++) {
    if (k < at.length && at[k] === i) {
      k++;
      continue;
    }
    if (i === target && position === 'before') for (const id of block) order.push(id);
    order.push(ids[i]);
    if (i === target && position === 'after') for (const id of block) order.push(id);
  }
  return { order, steps };
}

/** One move to replay: the row, the index it should end at and the index it is expected to be at. */
export interface RowMoveReplay {
  rowId: RowId;
  to: number;
  hint: number;
}

/**
 * Replays single-row moves on an order, the way `moveRow` would one after another, but in one go.
 * The order is held in blocks, so each move costs about the square root of the row count and not
 * the row count. A row missing from the order is skipped. `hint` is where the row should be; when
 * it is not there the row is searched for. Returns the new order and the moves that really
 * happened, each with the indexes it had at that moment.
 */
export function replayRowMoves(
  ids: readonly RowId[],
  moves: readonly RowMoveReplay[]
): { order: RowId[]; steps: RowMoveStep[] } {
  const SIZE = 512;
  const blocks: RowId[][] = [];
  for (let i = 0; i < ids.length; i += SIZE) blocks.push(ids.slice(i, i + SIZE));
  const length = ids.length;
  const steps: RowMoveStep[] = [];
  // Finds the block of an index and the offset in it
  const locate = (index: number): [number, number] => {
    let b = 0;
    while (b < blocks.length - 1 && index >= blocks[b].length) index -= blocks[b++].length;
    return [b, index];
  };
  for (const m of moves) {
    let from = -1;
    if (m.hint >= 0 && m.hint < length) {
      const [b, o] = locate(m.hint);
      if (blocks[b][o] === m.rowId) from = m.hint;
    }
    if (from < 0) {
      let base = 0;
      for (const block of blocks) {
        const o = block.indexOf(m.rowId);
        if (o >= 0) {
          from = base + o;
          break;
        }
        base += block.length;
      }
      if (from < 0) continue;
    }
    const to = Math.min(m.to, length - 1);
    if (to === from) continue;
    const [fb, fo] = locate(from);
    blocks[fb].splice(fo, 1);
    const [tb, to2] = locate(to);
    const target = blocks[tb];
    target.splice(to2, 0, m.rowId);
    if (target.length > SIZE * 2) blocks.splice(tb, 1, target.slice(0, SIZE), target.slice(SIZE));
    steps.push({ rowId: m.rowId, fromIndex: from, toIndex: to });
  }
  const order: RowId[] = [];
  for (const block of blocks) for (const id of block) order.push(id);
  return { order, steps };
}
