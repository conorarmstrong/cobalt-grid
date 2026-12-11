import type { MouseEvent as ReactMouseEvent } from 'react';
import type { CellRange, GridEngine, GridState, RowId } from '@cobalt-grid/core';
import { createAutoScroller, type AutoScroller, type Insets } from './autoScroll.js';
import type { HeaderContext } from './Header.js';
import { isStartHalf, normalizeRect, type ColumnLayout } from './layout.js';
import { canGroupColumn, drawnScale } from '@cobalt-grid/core/internal';

type Ref<V> = { current: V };

export { TouchHandles } from './touchHandles.js';

export interface TouchInputOptions<T> {
  viewportRef: Ref<HTMLDivElement | null>;
  rootRef: Ref<HTMLDivElement | null>;
  engine: GridEngine<T>;
  stateRef: Ref<GridState<T>>;
  layoutRef: Ref<ColumnLayout<T>>;
  scaleRef: Ref<{ scaleRatio: number }>;
  headerCtx: HeaderContext<T>;
  rtl: boolean;
  dragRowId: Ref<RowId | null>;
  setDragOverRowId: (id: RowId | null) => void;
  onRowMoved?: (moved: RowId, target: RowId) => void;
  /** Takes the drop instead of `engine.moveRow`, so row drag rules apply */
  dropRow?: (moved: RowId, target: RowId) => void;
}

/** How long a finger rests before it counts as a long press, in milliseconds */
export const LONG_PRESS_MS = 450;
/** How far a finger may wander and still be at rest, in drawn pixels */
const SLOP = 9;
/** Two taps this close in time and place are a double tap */
const DOUBLE_TAP_MS = 350;
/** The touch zone at the end of a header that resizes the column, in drawn pixels. The grip is only 7px wide. */
const RESIZE_ZONE = 22;
/** How long the events a browser sends after a long press are held back, in milliseconds */
const AFTER_PRESS_MS = 500;

const FIELD = 'button, input, select, textarea, a, [contenteditable="true"]';

interface Gesture {
  id: number;
  move: (x: number, y: number) => void;
  up: (x: number, y: number) => void;
  cancel: () => void;
}

function fireMouse(type: string, target: Element, x: number, y: number, button = 0): void {
  target.dispatchEvent(
    new MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      composed: true,
      clientX: x,
      clientY: y,
      button,
      buttons: type === 'mouseup' ? 0 : button === 2 ? 2 : 1,
      view: window,
    })
  );
}

/** The body cell under a point, skipping the touch handles and anything that is not a cell */
function cellAt(x: number, y: number): { el: HTMLElement; ri: number; ci: number } | null {
  for (const el of document.elementsFromPoint(x, y)) {
    const cellEl = el.closest<HTMLElement>('[data-ci]');
    const rowEl = el.closest<HTMLElement>('[data-ri]');
    if (cellEl && rowEl && !el.closest('[data-touch-handle]')) {
      return { el: cellEl, ri: Number(rowEl.dataset.ri), ci: Number(cellEl.dataset.ci) };
    }
  }
  return null;
}

/**
 * The cell under a point, or the one in that column in the nearest row drawn. In a fast scroll the rows at the
 * edge may not be drawn yet, and a drag that found nothing there would leave the selection behind.
 */
function cellNear(body: Element, x: number, y: number): { el: HTMLElement; ri: number; ci: number } | null {
  const hit = cellAt(x, y);
  if (hit) return hit;
  let row: Element | null = null;
  let gap = Infinity;
  for (const el of body.querySelectorAll('.cg-row[data-ri]')) {
    const r = el.getBoundingClientRect();
    const d = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0;
    if (d < gap) {
      gap = d;
      row = el;
    }
  }
  if (!(row instanceof HTMLElement)) return null;
  for (const el of row.querySelectorAll<HTMLElement>('[data-ci]')) {
    const r = el.getBoundingClientRect();
    if (x >= r.left && x <= r.right) return { el, ri: Number(row.dataset.ri), ci: Number(el.dataset.ci) };
  }
  return null;
}

/**
 * Touch and pen input for the grid, and edge scrolling for every kind of drag.
 *
 * Mouse input stays with the handlers in `CobaltGrid` and `Header`. Pointer Events for touch and pen start the
 * same things: resizing, moving columns and rows, extending the selection and filling. Where the grid already
 * has a mouse path (resize, fill, the context menu, the double click), this reuses it by sending the same
 * event, so the two cannot drift apart. One finger drag on the body is left to the browser to scroll.
 *
 * Calls `setTouch` with true once the last pointer to press was a finger or a pen. Returns a function that detaches it.
 */
export function attachTouchInput<T>(viewport: HTMLElement, o: () => TouchInputOptions<T>, setTouch: (touch: boolean) => void): () => void {
    let lastType = 'mouse';
    let gesture: Gesture | null = null;
    // Events the browser sends after a long press or a lift are held back until this time
    let holdUntil = 0;
    let tap: { ri: number; ci: number; at: number } | null = null;
    let resizeTap: { key: string; at: number } | null = null;
    const cleanups: Array<() => void> = [];

    const insets = (): Insets => {
      const { layoutRef, rtl } = o();
      const lay = layoutRef.current;
      const scale = drawnScale(viewport);
      const vr = viewport.getBoundingClientRect();
      const head = viewport.querySelector<HTMLElement>('.cg-header');
      const foot = viewport.querySelector<HTMLElement>('.cg-pinned-rows-bottom');
      const lead = (lay.leading + lay.leftWidth) * scale;
      const trail = lay.rightWidth * scale;
      return {
        top: head ? Math.max(0, head.getBoundingClientRect().bottom - vr.top) : 0,
        bottom: foot ? foot.getBoundingClientRect().height : 0,
        left: rtl ? trail : lead,
        right: rtl ? lead : trail,
      };
    };

    /** Scrolls while a drag is at an edge. `onFrame` runs each frame with the pointer held inside. */
    const scroller = (axes: 'x' | 'y' | 'both', onFrame: (x: number, y: number, scrolled: boolean) => void): AutoScroller =>
      createAutoScroller({
        el: viewport,
        axes,
        insets,
        scale: () => drawnScale(viewport),
        rowRatio: () => o().scaleRef.current.scaleRatio,
        onFrame,
      });

    // ---------- Pointer type ----------
    const onAnyDown = (e: PointerEvent) => {
      lastType = e.pointerType || 'mouse';
      setTouch(lastType !== 'mouse');
    };
    document.addEventListener('pointerdown', onAnyDown, { capture: true, passive: true });
    cleanups.push(() => document.removeEventListener('pointerdown', onAnyDown, true));

    // ---------- Events that follow a long press ----------
    let held = false;
    const swallow = (e: Event) => {
      if (!e.isTrusted || lastType === 'mouse') return;
      if (held || performance.now() < holdUntil) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    };
    for (const type of ['mousedown', 'mouseup', 'click']) {
      document.addEventListener(type, swallow, true);
      cleanups.push(() => document.removeEventListener(type, swallow, true));
    }
    const hold = () => {
      held = true;
      holdUntil = Infinity;
    };
    const release = () => {
      held = false;
      holdUntil = performance.now() + AFTER_PRESS_MS;
    };

    // A finger held on a page makes the browser open its own menu, and a double tap makes it send a double click.
    // The grid sends its own, so those are dropped.
    const dropNative = (e: Event) => {
      if (e.isTrusted && lastType === 'touch') {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    };
    viewport.addEventListener('contextmenu', dropNative, true);
    viewport.addEventListener('dblclick', dropNative, true);
    cleanups.push(() => {
      viewport.removeEventListener('contextmenu', dropNative, true);
      viewport.removeEventListener('dblclick', dropNative, true);
    });

    // A finger or pen drags with its own events. The browser would start a drag and drop that the grid cannot follow.
    const dropNativeDrag = (e: Event) => {
      if (lastType !== 'mouse') e.preventDefault();
    };
    viewport.addEventListener('dragstart', dropNativeDrag, true);
    cleanups.push(() => viewport.removeEventListener('dragstart', dropNativeDrag, true));

    // ---------- Double tap ----------
    const onClick = (e: MouseEvent) => {
      if (!e.isTrusted || lastType === 'mouse' || !(e.target instanceof Element)) return;
      const cellEl = e.target.closest<HTMLElement>('[data-ci]');
      const rowEl = e.target.closest<HTMLElement>('[data-ri]');
      if (!cellEl || !rowEl || e.target.closest(FIELD)) {
        tap = null;
        return;
      }
      const ri = Number(rowEl.dataset.ri);
      const ci = Number(cellEl.dataset.ci);
      const now = performance.now();
      if (tap && tap.ri === ri && tap.ci === ci && now - tap.at < DOUBLE_TAP_MS) {
        tap = null;
        const { clientX, clientY } = e;
        // After the browser's own events for this tap, which would otherwise end the edit
        setTimeout(() => fireMouse('dblclick', cellEl, clientX, clientY), 0);
        return;
      }
      tap = { ri, ci, at: now };
    };
    viewport.addEventListener('click', onClick, true);
    cleanups.push(() => viewport.removeEventListener('click', onClick, true));

    // ---------- Gestures ----------
    const begin = (e: PointerEvent, g: Omit<Gesture, 'id'>) => {
      gesture?.cancel();
      gesture = { id: e.pointerId, ...g };
      // The finger stays with the element it landed on, which may scroll away. The window follows it instead.
      try {
        (e.target as Element).releasePointerCapture(e.pointerId);
      } catch {
        // Not captured
      }
    };
    const onMove = (e: PointerEvent) => {
      if (gesture && e.pointerId === gesture.id) gesture.move(e.clientX, e.clientY);
    };
    const onUp = (e: PointerEvent) => {
      if (!gesture || e.pointerId !== gesture.id) return;
      const g = gesture;
      gesture = null;
      g.up(e.clientX, e.clientY);
    };
    const onCancel = (e: PointerEvent) => {
      if (!gesture || e.pointerId !== gesture.id) return;
      const g = gesture;
      gesture = null;
      g.cancel();
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    cleanups.push(() => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      gesture?.cancel();
      gesture = null;
    });

    /** A floating label that follows the finger while a column or row is carried */
    const makeGhost = (label: string): { move: (x: number, y: number) => void; remove: () => void } => {
      const root = o().rootRef.current;
      const ghost = document.createElement('div');
      ghost.className = 'cg-touch-ghost';
      ghost.setAttribute('aria-hidden', 'true');
      ghost.textContent = label.length > 40 ? `${label.slice(0, 39)}…` : label;
      root?.appendChild(ghost);
      return {
        move(x, y) {
          if (!root) return;
          const r = root.getBoundingClientRect();
          ghost.style.left = `${x - r.left - root.clientLeft}px`;
          ghost.style.top = `${y - r.top - root.clientTop}px`;
        },
        remove: () => ghost.remove(),
      };
    };

    // ---------- Long press on a cell: the context menu ----------
    const startCellPress = (e: PointerEvent, cell: HTMLElement) => {
      const x0 = e.clientX;
      const y0 = e.clientY;
      let x = x0;
      let y = y0;
      let fired = false;
      const timer = window.setTimeout(() => {
        fired = true;
        hold();
        // The right button first, so the cell under the finger is chosen as it is for a right click
        fireMouse('mousedown', cell, x, y, 2);
        fireMouse('contextmenu', cell, x, y, 2);
      }, LONG_PRESS_MS);
      const end = () => {
        window.clearTimeout(timer);
        if (fired) release();
      };
      begin(e, {
        move(nx, ny) {
          x = nx;
          y = ny;
          if (Math.hypot(nx - x0, ny - y0) > SLOP) window.clearTimeout(timer);
        },
        up: end,
        cancel: end,
      });
    };

    // ---------- Drag the corners of the selection ----------
    const startHandle = (e: PointerEvent, which: 'start' | 'end') => {
      const s = o().stateRef.current;
      const last = s.selectionRanges[s.selectionRanges.length - 1];
      if (!last) return;
      e.preventDefault();
      const n = normalizeRect(last);
      // The corner that stays put, and the cell the dragged corner is in
      const anchor = which === 'end' ? { rowIndex: n.r0, colIndex: n.c0 } : { rowIndex: n.r1, colIndex: n.c1 };
      const moving = which === 'end' ? { rowIndex: n.r1, colIndex: n.c1 } : { rowIndex: n.r0, colIndex: n.c0 };
      const cell = viewport.querySelector<HTMLElement>(`[data-ri="${moving.rowIndex}"] [data-ci="${moving.colIndex}"]`);
      const cr = cell?.getBoundingClientRect();
      // Keeps the finger where it took hold of the handle, relative to the cell the handle marks
      const gx = cr ? e.clientX - (cr.left + cr.width / 2) : 0;
      const gy = cr ? e.clientY - (cr.top + cr.height / 2) : 0;
      let px = e.clientX;
      let py = e.clientY;
      const apply = (x: number, y: number) => {
        const hit = cellAt(x - gx, y - gy);
        if (!hit) return;
        const state = o().stateRef.current;
        const prior = state.selectionRanges.slice(0, -1);
        const cur = state.selectionRanges[state.selectionRanges.length - 1];
        if (cur && cur.end.rowIndex === hit.ri && cur.end.colIndex === hit.ci && cur.start.rowIndex === anchor.rowIndex && cur.start.colIndex === anchor.colIndex) return;
        o().engine.setSelectionRanges([...prior, { start: anchor, end: { rowIndex: hit.ri, colIndex: hit.ci } } as CellRange]);
      };
      const auto = scroller('both', (x, y, scrolled) => {
        if (scrolled || x !== px || y !== py) apply(x, y);
      });
      auto.start(px, py);
      begin(e, {
        move(x, y) {
          px = x;
          py = y;
          auto.move(x, y);
          apply(x, y);
        },
        up() {
          auto.stop();
        },
        cancel() {
          auto.stop();
        },
      });
    };

    // ---------- Fill handle: the grid's mouse path, driven by the finger ----------
    const startFill = (e: PointerEvent, handle: Element) => {
      e.preventDefault();
      fireMouse('mousedown', handle, e.clientX, e.clientY);
      let px = e.clientX;
      let py = e.clientY;
      const over = (x: number, y: number) => {
        const hit = cellNear(viewport, x, y);
        if (hit) fireMouse('mouseover', hit.el, x, y);
      };
      const auto = scroller('both', (x, y, scrolled) => {
        if (scrolled || x !== px || y !== py) over(x, y);
      });
      auto.start(px, py);
      const finish = (x: number, y: number) => {
        auto.stop();
        fireMouse('mouseup', document.body, x, y);
      };
      begin(e, {
        move(x, y) {
          px = x;
          py = y;
          auto.move(x, y);
          over(x, y);
        },
        up: finish,
        cancel: () => finish(px, py),
      });
    };

    // ---------- Move a row by its handle ----------
    const startRowDrag = (e: PointerEvent, grip: Element) => {
      const rowEl = grip.closest<HTMLElement>('[data-ri]');
      const row = rowEl ? o().stateRef.current.visibleRows[Number(rowEl.dataset.ri)] : undefined;
      if (!rowEl || !row || row.kind === 'group' || row.kind === 'detail') return;
      e.preventDefault();
      o().dragRowId.current = row.id;
      const label = rowEl.querySelector('[data-ci]')?.textContent?.trim() || String(row.id);
      const ghost = makeGhost(label);
      ghost.move(e.clientX, e.clientY);
      let over: RowId | null = null;
      let px = e.clientX;
      let py = e.clientY;
      const hover = (x: number, y: number) => {
        let id: RowId | null = null;
        for (const el of document.elementsFromPoint(x, y)) {
          const r = el.closest<HTMLElement>('[data-ri]');
          if (!r) continue;
          const target = o().stateRef.current.visibleRows[Number(r.dataset.ri)];
          if (target && target.kind !== 'group' && target.kind !== 'detail') id = target.id;
          break;
        }
        if (id !== over) {
          over = id;
          o().setDragOverRowId(id);
        }
      };
      const auto = scroller('y', (x, y, scrolled) => {
        if (scrolled || x !== px || y !== py) hover(x, y);
      });
      auto.start(px, py);
      const end = (drop: boolean) => {
        auto.stop();
        ghost.remove();
        const { engine, dragRowId, setDragOverRowId, onRowMoved, dropRow } = o();
        const moved = dragRowId.current;
        if (drop && moved !== null && over !== null && over !== moved) {
          if (dropRow) dropRow(moved, over);
          else if (engine.moveRow(moved, over, 'drag')) onRowMoved?.(moved, over);
        }
        dragRowId.current = null;
        setDragOverRowId(null);
        release();
      };
      hold();
      begin(e, {
        move(x, y) {
          px = x;
          py = y;
          ghost.move(x, y);
          auto.move(x, y);
          hover(x, y);
        },
        up: () => end(true),
        cancel: () => end(false),
      });
    };

    // ---------- Headers: resize at the edge, long press to move or open the menu, drag to scroll ----------
    const startHeader = (e: PointerEvent, head: HTMLElement) => {
      const key = head.dataset.colKey ?? '';
      const ci = Number(head.getAttribute('aria-colindex')) - 1;
      const { stateRef, headerCtx, rtl } = o();
      const col = stateRef.current.visibleColumns[ci];
      if (!col) return;
      const rect = head.getBoundingClientRect();
      const fromEnd = rtl ? e.clientX - rect.left : rect.right - e.clientX;

      if (col.resizable !== false && fromEnd <= Math.min(RESIZE_ZONE, rect.width * 0.3)) {
        e.preventDefault();
        headerCtx.startResize(
          { clientX: e.clientX, stopPropagation() {}, preventDefault() {} } as unknown as ReactMouseEvent,
          ci
        );
        let moved = false;
        const x0 = e.clientX;
        const stop = (x: number, y: number) => {
          window.dispatchEvent(new MouseEvent('mouseup', { clientX: x, clientY: y }));
        };
        begin(e, {
          move(x, y) {
            if (Math.abs(x - x0) > SLOP) moved = true;
            window.dispatchEvent(new MouseEvent('mousemove', { clientX: x, clientY: y }));
          },
          up(x, y) {
            stop(x, y);
            const now = performance.now();
            if (!moved && resizeTap && resizeTap.key === key && now - resizeTap.at < DOUBLE_TAP_MS) {
              resizeTap = null;
              o().headerCtx.autoSize(key);
            } else if (!moved) resizeTap = { key, at: now };
          },
          cancel: () => stop(x0, e.clientY),
        });
        return;
      }

      const movable = col.reorderable !== false && !col.lockPosition;
      const x0 = e.clientX;
      const y0 = e.clientY;
      let lx = x0;
      let ly = y0;
      let lifted = false;
      let panning = false;
      let travelled = false;
      let ghost: ReturnType<typeof makeGhost> | null = null;
      let dropCell: HTMLElement | null = null;
      let dropPanel: Element | null = null;
      let target: { key: string; side: 'before' | 'after' } | null = null;
      let toPanel = false;
      let auto: AutoScroller | null = null;
      const clearMarks = () => {
        dropCell?.classList.remove('cg-touch-drop-before', 'cg-touch-drop-after');
        dropPanel?.classList.remove('cg-group-panel-over');
        dropCell = null;
        dropPanel = null;
      };
      const probe = (x: number, y: number) => {
        clearMarks();
        target = null;
        toPanel = false;
        for (const el of document.elementsFromPoint(x, y)) {
          const panel = el.closest('.cg-group-panel');
          if (panel) {
            toPanel = true;
            dropPanel = panel;
            panel.classList.add('cg-group-panel-over');
            return;
          }
          const h = el.closest<HTMLElement>('.cg-header-cell[data-col-key]');
          if (h) {
            if (h.dataset.colKey === key) return;
            const side = isStartHalf(x, h.getBoundingClientRect(), o().rtl) ? 'before' : 'after';
            h.classList.add(side === 'before' ? 'cg-touch-drop-before' : 'cg-touch-drop-after');
            dropCell = h;
            target = { key: h.dataset.colKey ?? '', side };
            return;
          }
        }
      };
      const timer = window.setTimeout(() => {
        lifted = true;
        hold();
        head.classList.add('cg-touch-lift');
        if (movable) {
          ghost = makeGhost(col.title);
          ghost.move(lx, ly);
          // The header is above the scroll area, so only the side is held inside it
          auto = scroller('x', (x, _y, scrolled) => {
            if (scrolled || x !== lx) probe(x, ly);
          });
          auto.start(lx, ly);
        }
      }, LONG_PRESS_MS);
      const finish = () => {
        window.clearTimeout(timer);
        auto?.stop();
        ghost?.remove();
        clearMarks();
        head.classList.remove('cg-touch-lift');
      };
      begin(e, {
        move(x, y) {
          const dx = x - lx;
          const dy = y - ly;
          lx = x;
          ly = y;
          if (!lifted) {
            if (!panning && Math.hypot(x - x0, y - y0) > SLOP) {
              window.clearTimeout(timer);
              panning = true;
            }
            if (panning) {
              // The header takes every touch, so the sheet is scrolled by hand
              const scale = drawnScale(viewport);
              viewport.scrollLeft -= dx / scale;
              viewport.scrollTop -= dy / scale;
            }
            return;
          }
          if (Math.hypot(x - x0, y - y0) > SLOP) travelled = true;
          ghost?.move(x, y);
          auto?.move(x, y);
          if (movable) probe(x, y);
        },
        up(x, y) {
          const wasLifted = lifted;
          const hit = target;
          const panel = toPanel;
          finish();
          release();
          if (!wasLifted) return;
          const { engine, stateRef: sr } = o();
          if (!travelled) {
            // Held and let go: the column menu, as a right click would give
            fireMouse('contextmenu', head, x, y, 2);
          } else if (movable && panel) {
            const grouped = sr.current.grouping.columns;
            if (!grouped.includes(key) && canGroupColumn(col)) engine.setGrouping({ columns: [...grouped, key] });
          } else if (movable && hit) {
            if (engine.canMoveColumn(key, hit.key, hit.side)) engine.moveColumn(key, hit.key, hit.side);
          }
        },
        cancel() {
          finish();
          release();
        },
      });
    };

    // ---------- Mouse: scroll at the edge of a selection drag, and of an HTML5 drag ----------
    let mouseDown = false;
    let dragging = false;
    /** Where the pointer was held when the last frame scrolled */
    let scrolledTo: { x: number; y: number } | null = null;
    let mx = 0;
    let my = 0;
    const mouseScroll = scroller('both', (x, y, scrolled) => {
      if (!mouseDown) return;
      scrolledTo = scrolled ? { x, y } : null;
      if (scrolled || x !== mx || y !== my) overCell(x, y);
    });
    const overCell = (x: number, y: number) => {
      const hit = cellNear(viewport, x, y);
      if (hit) fireMouse('mouseover', hit.el, x, y);
    };
    const mouseMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      // Let go where the page could not see it, such as outside the window
      if (e.buttons === 0) return mouseUp();
      // A press that has not moved is a click, which must not scroll a row at the edge away from under it
      if (!dragging && Math.hypot(e.clientX - mx, e.clientY - my) < 4) return;
      mx = e.clientX;
      my = e.clientY;
      if (!dragging) {
        dragging = true;
        mouseScroll.start(mx, my);
      } else mouseScroll.move(mx, my);
    };
    const mouseUp = () => {
      // Rows may have been drawn since the last frame
      if (mouseDown && scrolledTo) overCell(scrolledTo.x, scrolledTo.y);
      scrolledTo = null;
      mouseDown = false;
      dragging = false;
      mouseScroll.stop();
      window.removeEventListener('pointermove', mouseMove);
      window.removeEventListener('pointerup', mouseUp);
      window.removeEventListener('pointercancel', mouseUp);
      window.removeEventListener('blur', mouseUp);
    };
    cleanups.push(mouseUp);

    let dragScroll: AutoScroller | null = null;
    let dx = 0;
    let dy = 0;
    const dragOver = (e: DragEvent) => {
      dx = e.clientX;
      dy = e.clientY;
      dragScroll?.move(dx, dy);
    };
    const dragEnd = () => {
      dragScroll?.stop();
      dragScroll = null;
      document.removeEventListener('dragover', dragOver, true);
      document.removeEventListener('dragend', dragEnd, true);
      document.removeEventListener('drop', dragEnd, true);
    };
    const dragStart = (e: DragEvent) => {
      if (lastType !== 'mouse' || !(e.target instanceof Element)) return;
      const axes = e.target.closest('.cg-header-cell') ? 'x' : e.target.closest('.cg-drag-handle') ? 'y' : null;
      if (!axes) return;
      dragEnd();
      dx = e.clientX;
      dy = e.clientY;
      dragScroll = scroller(axes, () => {});
      dragScroll.start(dx, dy);
      document.addEventListener('dragover', dragOver, true);
      document.addEventListener('dragend', dragEnd, true);
      document.addEventListener('drop', dragEnd, true);
    };
    viewport.addEventListener('dragstart', dragStart);
    cleanups.push(() => {
      viewport.removeEventListener('dragstart', dragStart);
      dragEnd();
    });

    // ---------- Pointer down on the grid ----------
    const onDown = (e: PointerEvent) => {
      const target = e.target;
      if (!(target instanceof Element)) return;
      if (e.pointerType === 'mouse') {
        if (e.button !== 0 || !target.closest('.cg-body') || target.closest(FIELD) || !target.closest('[data-ci]')) return;
        mouseUp();
        mouseDown = true;
        mx = e.clientX;
        my = e.clientY;
        window.addEventListener('pointermove', mouseMove);
        window.addEventListener('pointerup', mouseUp);
        window.addEventListener('pointercancel', mouseUp);
        window.addEventListener('blur', mouseUp);
        return;
      }
      if (!e.isPrimary) return;
      const handle = target.closest<HTMLElement>('[data-touch-handle]');
      if (handle) return startHandle(e, handle.dataset.touchHandle === 'start' ? 'start' : 'end');
      const fill = target.closest('[data-fill]');
      if (fill) return startFill(e, fill);
      const grip = target.closest('.cg-drag-handle');
      if (grip) return startRowDrag(e, grip);
      const head = target.closest<HTMLElement>('.cg-header-cell[data-col-key]');
      if (head && !target.closest(FIELD)) return startHeader(e, head);
      const cell = target.closest<HTMLElement>('[data-ci]');
      if (cell && target.closest('.cg-body') && !target.closest(FIELD)) startCellPress(e, cell);
    };
    viewport.addEventListener('pointerdown', onDown, true);
    cleanups.push(() => viewport.removeEventListener('pointerdown', onDown, true));

    return () => {
      for (const fn of cleanups) fn();
    };
}
