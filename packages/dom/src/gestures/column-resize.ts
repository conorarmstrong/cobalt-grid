import type { ColumnDef, GridEngine } from '@cobalt-grid/core';
import { drawnScale } from '@cobalt-grid/core/internal';

export interface ResizeOptions<T> {
  engine: GridEngine<T>;
  col: ColumnDef<T>;
  /** Width of the column when the drag starts */
  width: number;
  /** The column is pinned at the end edge, so dragging toward the start makes it wider */
  rightPinned?: boolean;
  rtl: boolean;
  /** The scrolling element, whose scale the pointer distance is divided by */
  viewport: HTMLElement;
  /** Move and release listeners go here. Capture is used, so a cell cannot swallow them. */
  doc?: Document;
  /** Called with the final width. Return false from `start` to cancel. */
  start?(): boolean | void;
  end?(): void;
}

/**
 * A drag on a column's resize handle. The width follows the pointer and goes to the engine on each move.
 * Returns a function that ends the drag early.
 */
export function startColumnResize<T>(e: MouseEvent, o: ResizeOptions<T>): () => void {
  e.stopPropagation();
  e.preventDefault();
  if (o.start?.() === false) return () => undefined;
  const doc = o.doc ?? document;
  const startX = e.clientX;
  const scale = drawnScale(o.viewport);
  const move = (ev: MouseEvent) => {
    const delta = ((ev.clientX - startX) / scale) * (o.rtl ? -1 : 1);
    o.engine.setColumnWidth(o.col.key, o.width + (o.rightPinned ? -delta : delta));
  };
  const up = () => {
    doc.removeEventListener('mousemove', move, true);
    doc.removeEventListener('mouseup', up, true);
    o.end?.();
  };
  doc.addEventListener('mousemove', move, true);
  doc.addEventListener('mouseup', up, true);
  return up;
}
