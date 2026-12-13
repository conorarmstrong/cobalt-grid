import { canHideColumn, canPinColumn } from '@cobalt-grid/core/internal';
import type { ColumnDef, GridEngine } from '@cobalt-grid/core';

/** How close to the start or end edge of the grid a header must be dragged to pin, in pixels */
export const PIN_EDGE_ZONE = 40;

/** What a header drag can do for the app. Read when a drag starts and ends, so they may change between renders. */
export interface DragHooks {
  /** A picture to show under the pointer in place of the browser's. Text or an element. Nothing keeps the browser's. */
  dragImage?: (params: { column: ColumnDef<unknown> }) => HTMLElement | string | null | undefined;
  /** Called when a header is dropped outside the grid. */
  onOutside?: (event: { colKey: string; clientX: number; clientY: number }) => void;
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
}

/**
 * Starts the header drags that pin and hide, and returns the function that stops them. Works on the
 * browser's own drag of a header, so it needs no part of the header. A pinned column dropped on an
 * unpinned one already takes that zone, which unpins it.
 */
export function attachColumnDragActions<T>({ root, engine, dragToPin, dragToHide, rtl, hooks }: Options<T>): () => void {
  let key: string | null = null;
  let last: { x: number; y: number } | null = null;
  let outside = false;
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
    mark(null);
  };

  const onStart = (e: Event) => {
    const cell = e.target instanceof Element ? e.target.closest<HTMLElement>('.cg-header-cell[data-col-key]') : null;
    key = cell && root.contains(cell) ? (cell.dataset.colKey ?? null) : null;
    const col = key ? engine.getState().columns.find((c) => c.key === key) : undefined;
    const picture = col ? hooks?.current.dragImage?.({ column: col as ColumnDef<unknown> }) : undefined;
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
  const onEnd = (e: Event) => {
    const d = e as DragEvent;
    const wasKey = key;
    const nowhere = d.dataTransfer?.dropEffect === 'none';
    const r = root.getBoundingClientRect();
    // Firefox puts 0 in clientX on dragend and a position that is not the pointer's in clientY, so the last dragover stands in
    const at = typeof d.clientX === 'number' && d.clientX !== 0 && d.clientY !== 0 ? { x: d.clientX, y: d.clientY } : last;
    const away = outside || !at || at.x < r.left || at.x > r.right || at.y < r.top || at.y > r.bottom;
    reset();
    if (!wasKey || !nowhere || !away) return;
    hooks?.current.onOutside?.({ colKey: wasKey, clientX: at?.x ?? 0, clientY: at?.y ?? 0 });
    if (!dragToHide) return;
    const s = engine.getState();
    const col = s.columns.find((c) => c.key === wasKey);
    if (col && canHideColumn(col) && s.visibleColumns.length > 1 && !s.hiddenColumns.has(wasKey)) engine.setColumnHidden(wasKey, true);
  };

  const doc = root.ownerDocument;
  doc.addEventListener('dragstart', onStart, true);
  doc.addEventListener('dragover', onOver, true);
  doc.addEventListener('dragleave', onLeave, true);
  doc.addEventListener('dragend', onEnd, true);
  root.addEventListener('drop', onDrop, true);
  return () => {
    doc.removeEventListener('dragstart', onStart, true);
    doc.removeEventListener('dragover', onOver, true);
    doc.removeEventListener('dragleave', onLeave, true);
    doc.removeEventListener('dragend', onEnd, true);
    root.removeEventListener('drop', onDrop, true);
    reset();
  };
}
