import type { ColumnDef, ColumnKey, PinPosition } from '../types.js';

type Locks = Pick<ColumnDef, 'lockPinned' | 'pinnable' | 'lockVisible' | 'hideable' | 'groupable'>;

/** Where a column goes when it moves. The order after moving `from` next to `to`, as `moveColumn` does it. */
export function movedColumnOrder(order: ReadonlyArray<ColumnKey>, from: ColumnKey, to: ColumnKey, position?: 'before' | 'after'): ColumnKey[] | null {
  if (from === to) return null;
  const next = [...order];
  const fromIdx = next.indexOf(from);
  const toIdx = next.indexOf(to);
  if (fromIdx === -1 || toIdx === -1) return null;
  next.splice(fromIdx, 1);
  if (position) {
    const anchor = next.indexOf(to);
    next.splice(position === 'before' ? anchor : anchor + 1, 0, from);
  } else {
    next.splice(toIdx, 0, from);
  }
  return next;
}

/**
 * Whether a person may move a column there. Not when the moved column has `reorderable: false`
 * or `lockPosition`, when the move would put it in another pinned zone and it has `lockPinned`,
 * or when it would shift a column that has `lockPosition`.
 */
export function canMoveColumnTo<T>(
  order: ReadonlyArray<ColumnKey>,
  columns: ReadonlyArray<ColumnDef<T>>,
  pinOf: (col: ColumnDef<T>) => PinPosition,
  from: ColumnKey,
  to: ColumnKey,
  position?: 'before' | 'after'
): boolean {
  const moved = columns.find((c) => c.key === from);
  const target = columns.find((c) => c.key === to);
  if (!moved || !target || moved.reorderable === false || moved.lockPosition) return false;
  if (moved.lockPinned && pinOf(moved) !== pinOf(target)) return false;
  const next = movedColumnOrder(order, from, to, position);
  if (!next) return false;
  for (const c of columns) {
    if (c.lockPosition && next.indexOf(c.key) !== order.indexOf(c.key)) return false;
  }
  return true;
}

/** False when the column's pin may not be changed by a person: `lockPinned`, or `pinnable: false`. */
export function canPinColumn(col: Locks): boolean {
  return col.lockPinned !== true && col.pinnable !== false;
}

/** False when a person may not hide or show the column: `lockVisible`, or `hideable: false`. */
export function canHideColumn(col: Locks): boolean {
  return col.lockVisible !== true && col.hideable !== false;
}

/** False when a person may not group by the column: `groupable: false`. */
export function canGroupColumn(col: Locks): boolean {
  return col.groupable !== false;
}
