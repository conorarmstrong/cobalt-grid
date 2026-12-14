import { canHideColumn, canPinColumn } from '@cobalt-grid/core/internal';
import type { GridEngine } from '@cobalt-grid/core';
import { COLUMN_DRAG_MIME } from './column-reorder.js';

/** How close to the start or end edge of the grid a header must be dragged to pin, in pixels */
export const PIN_EDGE_ZONE = 40;

/** What a header drag can do for the app. Read when a drag starts and ends, so they may change between renders. */
export interface DragHooks {
  /** A picture to show under the pointer in place of the browser's. Text or an element. Nothing keeps the browser's. */
  columnDragImage?: (params: { column: never }) => HTMLElement | string | null | undefined;
  /** Called when a header is dropped outside the grid. */
  onColumnDragOutside?: (event: { colKey: string; clientX: number; clientY: number }) => void;
}

interface Options<T> {
  root: HTMLElement;
  engine: GridEngine<T>;
  /** Dropping a dragged header at the start or end edge of the grid pins it there */
  dragToPin: boolean;
  /** Dropping a dragged header outside the grid hides it */
  dragToHide: boolean;
  rtl: boolean;
  hooks?: { current: DragHooks };
  /** Where the drag events are heard. The page's document by default. A grid inside a shadow root passes the root, where the events keep their targets. */
  listen?: EventTarget;
}

/**
 * Starts the header drags that pin and hide, and returns the function that stops them. Works on the
 * browser's own drag of a header, so it needs no part of the header. A pinned column dropped on an
 * unpinned one already takes that zone, which unpins it.
 */
export function attachColumnDragActions<T>({ root, engine, dragToPin, dragToHide, rtl, hooks, listen }: Options<T>): () => void {
  let key: string | null = null;
  let last: { x: number; y: number } | null = null;
  let outside = false;
  let escaped = false;
  // The page is taking the dragged header, so a drop gives a drop event and Escape gives none
  let taking = false;
  let dropped = false;
  let shown: 'start' | 'end' | null = null;

  const viewport = () => root.querySelector<HTMLElement>('.cg-viewport') ?? root;
  const mark = (edge: 'start' | 'end' | null) => {
    if (edge === shown) return;
    shown = edge;
    root.classList.toggle('cg-drag-pin-start', edge === 'start');
    root.classList.toggle('cg-drag-pin-end', edge === 'end');
  };
  const edgeOf = (x: number, y: number): 'start' | 'end' | null => {
    const r = viewport().getBoundingClientRect();
    if (y < r.top || y > r.bottom || x < r.left || x > r.right) return null;
    const fromStart = rtl ? r.right - x : x - r.left;
    const fromEnd = rtl ? x - r.left : r.right - x;
    return fromStart <= PIN_EDGE_ZONE ? 'start' : fromEnd <= PIN_EDGE_ZONE ? 'end' : null;
  };
  const reset = () => {
    key = null;
    last = null;
    outside = false;
    escaped = false;
    taking = false;
    dropped = false;
    mark(null);
  };

  const onStart = (e: Event) => {
    escaped = false;
    taking = false;
    dropped = false;
    const cell = e.target instanceof Element ? e.target.closest<HTMLElement>('.cg-header-cell[data-col-key]') : null;
    key = cell && root.contains(cell) ? (cell.dataset.colKey ?? null) : null;
    const col = key ? engine.getState().columns.find((c) => c.key === key) : undefined;
    const picture = col ? hooks?.current.columnDragImage?.({ column: col as never }) : undefined;
    const dt = (e as DragEvent).dataTransfer;
    if (picture && dt?.setDragImage) {
      let node: HTMLElement;
      if (typeof picture === 'string') {
        node = doc.createElement('div');
        node.style.cssText = 'padding:4px 10px;border:1px solid #888;border-radius:4px;background:#fff;color:#222;font:600 12px system-ui,sans-serif;white-space:nowrap';
        node.textContent = picture;
      } else node = picture;
      // The browser takes the picture when the drag starts, so it only has to be in the page until then
      const placed = !node.isConnected;
      if (placed) {
        node.style.position = 'fixed';
        node.style.insetBlockStart = '-1000px';
        node.style.insetInlineStart = '0';
        doc.body.appendChild(node);
      }
      dt.setDragImage(node, 12, 12);
      if (placed) setTimeout(() => node.remove(), 0);
    }
  };
  const onOver = (e: Event) => {
    const d = e as DragEvent;
    last = { x: d.clientX, y: d.clientY };
    outside = false;
    taking = false;
    if (!key || !dragToPin || !root.contains(e.target as Node)) {
      mark(null);
      return;
    }
    const col = engine.getState().columns.find((c) => c.key === key);
    const edge = col && canPinColumn(col) ? edgeOf(d.clientX, d.clientY) : null;
    mark(edge);
    if (edge) {
      // A header under the pointer must not also show its own drop mark
      e.preventDefault();
      e.stopPropagation();
      if (d.dataTransfer) d.dataTransfer.dropEffect = 'move';
    }
  };
  // Browsers give a drag no key event, and a drag dropped on nothing and one cancelled with Escape both end with the effect 'none'.
  // So a header held outside the grid is taken by the page: a drop then gives a drop event, and an end with none and no drop was a cancel.
  const outsideRoot = (e: Event) => !e.composedPath().includes(root);
  // Only a header drag counts: a file or text dragged in from outside, or a stale key, must not be taken
  const isHeaderDrag = (e: Event) => !!(e as DragEvent).dataTransfer?.types?.includes(COLUMN_DRAG_MIME);
  const onPageOver = (e: Event) => {
    if (!key || !(dragToHide || hooks?.current.onColumnDragOutside) || e.defaultPrevented || !outsideRoot(e) || !isHeaderDrag(e)) return;
    e.preventDefault();
    taking = true;
    const dt = (e as DragEvent).dataTransfer;
    if (dt) dt.dropEffect = 'move';
  };
  const onPageDrop = (e: Event) => {
    if (!key || !taking || e.defaultPrevented || !outsideRoot(e) || !isHeaderDrag(e)) {
      // A drop that is not ours ends the drag, so a key whose dragend never came cannot take the next one
      if (key && !taking) reset();
      return;
    }
    e.preventDefault();
    dropped = true;
  };
  const onDrop = (e: Event) => {
    const d = e as DragEvent;
    const edge = key && dragToPin ? edgeOf(d.clientX, d.clientY) : null;
    const col = engine.getState().columns.find((c) => c.key === key);
    mark(null);
    if (!key || !edge || !col || !canPinColumn(col)) return;
    e.preventDefault();
    e.stopPropagation();
    engine.setColumnPinned(key, edge === 'start' ? 'left' : 'right');
  };
  const onLeave = (e: Event) => {
    // Chrome gives no relatedTarget on any dragleave, so only a leave at the window's edge counts
    const d = e as DragEvent;
    const win = doc.defaultView;
    if (d.relatedTarget === null && win && (d.clientX <= 0 || d.clientY <= 0 || d.clientX >= win.innerWidth - 1 || d.clientY >= win.innerHeight - 1)) outside = true;
  };
  // Escape ends a drag with no drop effect, as a drop on nothing does, and it is not a wish to hide the column
  const onKey = (e: Event) => {
    if ((e as KeyboardEvent).key === 'Escape') escaped = true;
  };
  const onEnd = (e: Event) => {
    const d = e as DragEvent;
    const wasKey = key;
    // Leaving the window ends the page's taking, so a cancel there cannot be told from a drop on the desktop and counts as a drop
    const cancelled = escaped || (taking && !dropped && !outside);
    const nowhere = d.dataTransfer?.dropEffect === 'none' || dropped;
    const r = root.getBoundingClientRect();
    // Firefox puts 0 in clientX on dragend and a position that is not the pointer's in clientY, so the last dragover stands in
    const at = typeof d.clientX === 'number' && d.clientX !== 0 && d.clientY !== 0 ? { x: d.clientX, y: d.clientY } : last;
    const away = outside || !at || at.x < r.left || at.x > r.right || at.y < r.top || at.y > r.bottom;
    reset();
    if (!wasKey || !nowhere || !away || cancelled) return;
    hooks?.current.onColumnDragOutside?.({ colKey: wasKey, clientX: at?.x ?? 0, clientY: at?.y ?? 0 });
    if (!dragToHide) return;
    const s = engine.getState();
    const col = s.columns.find((c) => c.key === wasKey);
    if (col && canHideColumn(col) && s.visibleColumns.length > 1 && !s.hiddenColumns.has(wasKey)) engine.setColumnHidden(wasKey, true);
  };

  const doc = root.ownerDocument;
  const on = listen ?? doc;
  on.addEventListener('dragstart', onStart, true);
  on.addEventListener('dragover', onOver, true);
  on.addEventListener('dragleave', onLeave, true);
  on.addEventListener('dragend', onEnd, true);
  on.addEventListener('keydown', onKey, true);
  root.addEventListener('drop', onDrop, true);
  doc.addEventListener('dragover', onPageOver);
  doc.addEventListener('drop', onPageDrop);
  return () => {
    on.removeEventListener('dragstart', onStart, true);
    on.removeEventListener('dragover', onOver, true);
    on.removeEventListener('dragleave', onLeave, true);
    on.removeEventListener('dragend', onEnd, true);
    on.removeEventListener('keydown', onKey, true);
    root.removeEventListener('drop', onDrop, true);
    doc.removeEventListener('dragover', onPageOver);
    doc.removeEventListener('drop', onPageDrop);
    reset();
  };
}
