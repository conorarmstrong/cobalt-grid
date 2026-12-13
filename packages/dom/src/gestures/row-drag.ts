import type { GestureSpec } from '../contracts/gesture.js';

/**
 * Dragging rows with the browser's drag and drop, so rows can go to another grid or to a page target. A drag starts on a row's
 * handle, or on the row when the whole row is the handle. What a move or a drop does, the groups, the other grids and the
 * `canRowDrop` rule, belongs to the adapter and arrives as `callbacks.rowDrag`. This gesture finds the row, and forwards the events.
 */
export function rowDragGesture<T>(): GestureSpec<T> {
  /** Stops listening for the end of the drag that is under way */
  let stop: (() => void) | null = null;
  return {
    id: 'rowDrag',
    cssParts: [],
    priority: 80,
    pointerTypes: ['mouse', 'pen'],
    start: () => null,
    dragStart(e, hit, ctx) {
      const h = ctx.callbacks.rowDrag;
      if (!h || !hit || hit.zone !== 'body' || !(e.target instanceof Element)) return false;
      const handle = e.target.closest('.cg-drag-handle');
      if (!handle && !(ctx.options().dragWholeRow && hit.rowEl.getAttribute('draggable') === 'true')) return false;
      const row = ctx.engine.getRowById(hit.rowId);
      if (!row || !h.canDrag(row)) return false;
      h.start(row, e);
      // The drag ends on the element that started it, which the grid may have drawn again by then, so the document hears it. The row stays drawn until then.
      stop?.();
      const root = ctx.view.dom.viewport;
      const doc = root.ownerDocument;
      const release = ctx.view.keepAlive(row.id, 'drag');
      const done = (ev: Event) => {
        stop?.();
        // A grid that has left the page has nothing to finish
        if (root.isConnected) h.end(ev as DragEvent);
      };
      doc.addEventListener('dragend', done, { once: true, capture: true });
      stop = () => {
        doc.removeEventListener('dragend', done, true);
        release();
        stop = null;
      };
      return true;
    },
    dragOver(e, _hit, ctx) {
      ctx.callbacks.rowDrag?.over(e);
      return e.defaultPrevented;
    },
    drop(e, _hit, ctx) {
      ctx.callbacks.rowDrag?.drop(e);
      return e.defaultPrevented;
    },
  };
}
