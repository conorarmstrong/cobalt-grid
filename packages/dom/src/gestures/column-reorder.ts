import type { ColumnDef, GridEngine } from '@cobalt-grid/core';

/** The type a dragged column carries, which the drop zones of the grid read */
export const COLUMN_DRAG_MIME = 'application/x-cg-column';

/**
 * Whether a pointer at `clientX` is on the start half of a cell with the given
 * box. That is the left half in left-to-right and the right half in right-to-left.
 */
export function isStartHalf(clientX: number, rect: { left: number; width: number }, rtl: boolean): boolean {
  const leftHalf = clientX < rect.left + rect.width / 2;
  return rtl ? !leftHalf : leftHalf;
}

export type DropMark = { key: string; side: 'before' | 'after' } | null;

export interface ReorderDeps<T> {
  engine: GridEngine<T>;
  rtl: boolean;
  /** Key of the column being dragged. Shared with the places a column can be dropped on. */
  dragging: { current: string | null };
  /** Where the drop would land, drawn as a mark on the cell */
  mark(drop: DropMark): void;
  current(): DropMark;
}

/** Starts dragging a header cell. */
export function dragStart<T>(e: DragEvent, col: ColumnDef<T>, deps: ReorderDeps<T>): void {
  deps.dragging.current = col.key;
  if (!e.dataTransfer) return;
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData(COLUMN_DRAG_MIME, col.key);
  e.dataTransfer.setData('text/plain', col.title);
}

export function dragEnd<T>(deps: ReorderDeps<T>): void {
  deps.dragging.current = null;
  deps.mark(null);
}

/** Over another header cell: marks the side the column would land on. */
export function dragOver<T>(e: DragEvent, col: ColumnDef<T>, cell: HTMLElement, deps: ReorderDeps<T>): void {
  const from = deps.dragging.current;
  if (!from || from === col.key) return;
  e.preventDefault();
  const side = isStartHalf(e.clientX, cell.getBoundingClientRect(), deps.rtl) ? 'before' : 'after';
  const now = deps.current();
  if (now?.key !== col.key || now.side !== side) deps.mark({ key: col.key, side });
}

export function dragLeave<T>(col: ColumnDef<T>, deps: ReorderDeps<T>): void {
  if (deps.current()?.key === col.key) deps.mark(null);
}

/** Drops on a header cell: moves the dragged column to the marked side when the grid allows it. */
export function drop<T>(e: DragEvent, col: ColumnDef<T>, cell: HTMLElement, deps: ReorderDeps<T>): void {
  e.preventDefault();
  const from = deps.dragging.current;
  if (from && from !== col.key) {
    const side = isStartHalf(e.clientX, cell.getBoundingClientRect(), deps.rtl) ? 'before' : 'after';
    if (deps.engine.canMoveColumn(from, col.key, side)) deps.engine.moveColumn(from, col.key, side);
  }
  deps.dragging.current = null;
  deps.mark(null);
}
