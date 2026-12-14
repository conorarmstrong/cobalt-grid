import type { CellRange, ColumnDef, GridEngine, GridRow, GridState, RowId } from '@cobalt-grid/core';
import { drawnScale } from '@cobalt-grid/core/internal';
import { createAutoScroller, type AutoScroller, type Insets } from './auto-scroll.js';

type Ref<V> = { current: V };

/** The text touch shows. The adapter's translator has these keys. */
export type TouchTextKey = 'releaseToRefresh' | 'pullToRefresh' | 'refreshing' | 'swipeActionsLabel';

function normalizeRect(range: CellRange): { r0: number; r1: number; c0: number; c1: number } {
  return {
    r0: Math.min(range.start.rowIndex, range.end.rowIndex),
    r1: Math.max(range.start.rowIndex, range.end.rowIndex),
    c0: Math.min(range.start.colIndex, range.end.colIndex),
    c1: Math.max(range.start.colIndex, range.end.colIndex),
  };
}

/** Whether a pointer is on the start half of a box: the left half in left to right, the right half in right to left */
function isStartHalf(clientX: number, rect: { left: number; width: number }, rtl: boolean): boolean {
  const leftHalf = clientX < rect.left + rect.width / 2;
  return rtl ? !leftHalf : leftHalf;
}

/** What a swipe action is told when its button is pressed. */
export interface SwipeActionParams<T = Record<string, unknown>> {
  row: GridRow<T>;
  rowIndex: number;
}

/** A button revealed by swiping a row. See `swipeActions`. */
export interface SwipeAction<T = Record<string, unknown>> {
  /** Names the button, in its `data-swipe-action` attribute */
  key: string;
  /** The button's text, and its accessible name */
  label: string;
  /** `'danger'` for a destructive action, `'primary'` for the main one. Default `'default'`. */
  tone?: 'default' | 'danger' | 'primary';
  /** Return `false` to leave the button out for a row */
  visible?: (params: SwipeActionParams<T>) => boolean;
  /** Runs when the button is pressed. The row closes after it. The element may leave it out and listen for `cobalt-swipe-action`. */
  onAction?: (params: SwipeActionParams<T>) => void;
}

/** The buttons a row shows when swiped. The names are the direction of the swipe, not the side of the grid they appear on. */
export interface SwipeActions<T = Record<string, unknown>> {
  /** Shown at the right edge when a row is swiped to the left */
  left?: SwipeAction<T>[];
  /** Shown at the left edge when a row is swiped to the right */
  right?: SwipeAction<T>[];
}

export interface TouchInputOptions<T> {
  t: (key: TouchTextKey) => string;
  /** The grid's props that touch reads: `swipeActions`, `onRefresh`, `dragToPin`, `dragToHide`, `enableRowDrag` and `rowDragEntireRow` */
  grid: {
    swipeActions?: SwipeActions<T>;
    onRefresh?: () => void | Promise<unknown>;
    dragToPin?: boolean;
    dragToHide?: boolean;
    enableRowDrag?: boolean;
    rowDragEntireRow?: boolean;
    isRowLocked?: (row: GridRow<T>) => boolean;
    /** Told when a swipe action button is pressed, as well as the action's own `onAction` */
    onSwipeAction?: (key: string, params: SwipeActionParams<T>) => void;
  };

  /**
   * Which columns a header drag may pin, hide or group. The rules live in core. The adapter that offers those drags passes them, so an
   * adapter that does not leaves them out of its download. Without it a header drag only moves the column.
   */
  locks?: { canPin(col: ColumnDef<T>): boolean; canHide(col: ColumnDef<T>): boolean; canGroup(col: ColumnDef<T>): boolean };

  viewportRef: Ref<HTMLElement | null>;
  rootRef: Ref<HTMLElement | null>;
  engine: GridEngine<T>;
  stateRef: Ref<GridState<T>>;
  layoutRef: Ref<{ leading: number; leftWidth: number; rightWidth: number; trailing: number }>;
  scaleRef: Ref<{ scaleRatio: number }>;
  /** What a press on the end of a header asks of the grid: the same two calls the mouse makes */
  headerCtx: { startResize(e: MouseEvent, colIndex: number): void; autoSize(colKey: string): void };
  rtl: boolean;
  dragRowId: Ref<RowId | null>;
  setDragOverRowId: (id: RowId | null) => void;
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
/** How close to the start or end edge a dragged header must be to pin, in drawn pixels. More than the mouse needs, for a finger. */
const PIN_EDGE = 48;
/** How far the grid is pulled down before a release refreshes, in drawn pixels */
const PULL_AT = 64;
/** How long a pull to refresh waits for `onRefresh` to settle before it lets go, in milliseconds */
const REFRESH_TIMEOUT_MS = 30_000;
/** The widest a swipe action button is, in drawn pixels */
const SWIPE_BTN = 84;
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

/** What finds the elements under a point: the document, or the shadow root a grid is drawn in, which the document cannot see into */
type Under = Pick<Document, 'elementsFromPoint'>;

/** The body cell under a point, skipping the touch handles and anything that is not a cell */
function cellAt(from: Under, x: number, y: number): { el: HTMLElement; ri: number; ci: number } | null {
  for (const el of from.elementsFromPoint(x, y)) {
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
function cellNear(from: Under, body: Element, x: number, y: number): { el: HTMLElement; ri: number; ci: number } | null {
  const hit = cellAt(from, x, y);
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
    /** The document, or the shadow root the grid is in */
    const under = (): Under => {
      const root = viewport.getRootNode();
      return 'elementsFromPoint' in root ? (root as Document | ShadowRoot) : document;
    };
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
      const trail = (lay.rightWidth + lay.trailing) * scale;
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

    // Rows keep horizontal drags for themselves while swipe actions are on
    o().rootRef.current?.classList.toggle('cg-swipe-on', !!o().grid.swipeActions);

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

    // ---------- Pull down at the top to refresh ----------
    // Touch events, not pointer events: at the top of the sheet the browser takes a downward drag for its own
    // overscroll and cancels the pointer, but a touch move can still be claimed while nothing has scrolled.
    let pull: { y0: number; dist: number; bar: HTMLElement | null } | null = null;
    let refreshing = false;
    const placeBar = (bar: HTMLElement, lift: number) => {
      const root = o().rootRef.current;
      if (!root) return;
      const vr = viewport.getBoundingClientRect();
      const r = root.getBoundingClientRect();
      bar.style.top = `${vr.top - r.top - root.clientTop}px`;
      bar.style.left = `${vr.left - r.left - root.clientLeft}px`;
      bar.style.width = `${vr.width}px`;
      bar.style.transform = `translateY(${lift - 100}%)`;
    };
    const makeBar = (): HTMLElement | null => {
      const root = o().rootRef.current;
      if (!root) return null;
      const bar = document.createElement('div');
      bar.className = 'cg-pull-refresh';
      bar.setAttribute('role', 'status');
      root.appendChild(bar);
      return bar;
    };
    const onTouchStart = (e: TouchEvent) => {
      if (!o().grid.onRefresh || refreshing || e.touches.length !== 1 || viewport.scrollTop > 0) {
        pull = null;
        return;
      }
      pull = { y0: e.touches[0]!.clientY, dist: 0, bar: null };
    };
    const onTouchMove = (e: TouchEvent) => {
      if (!pull || e.touches.length !== 1) return;
      const dy = e.touches[0]!.clientY - pull.y0;
      if (viewport.scrollTop > 0 || dy < -SLOP) {
        // The sheet scrolls: this is not a pull
        pull.bar?.remove();
        pull = null;
        return;
      }
      if (dy <= SLOP) return;
      if (e.cancelable) e.preventDefault();
      pull.dist = Math.min((dy - SLOP) * 0.5, PULL_AT * 1.6);
      pull.bar ??= makeBar();
      if (!pull.bar) return;
      const ready = pull.dist >= PULL_AT * drawnScale(viewport);
      pull.bar.textContent = o().t(ready ? 'releaseToRefresh' : 'pullToRefresh');
      pull.bar.classList.toggle('cg-pull-ready', ready);
      placeBar(pull.bar, Math.min(100, (pull.dist / PULL_AT) * 100));
    };
    const onTouchEnd = () => {
      const p = pull;
      pull = null;
      if (!p?.bar) return;
      const { bar } = p;
      if (p.dist < PULL_AT * drawnScale(viewport) || refreshing) {
        bar.remove();
        return;
      }
      refreshing = true;
      bar.textContent = o().t('refreshing');
      bar.classList.add('cg-pull-busy');
      bar.setAttribute('aria-busy', 'true');
      placeBar(bar, 100);
      let over = false;
      let giveUp = 0;
      const done = () => {
        if (over) return;
        over = true;
        window.clearTimeout(giveUp);
        refreshing = false;
        bar.remove();
      };
      let result: void | Promise<unknown>;
      try {
        result = o().grid.onRefresh?.();
      } catch {
        return done();
      }
      // A refresh that never settles must not leave the grid busy for good
      giveUp = window.setTimeout(done, REFRESH_TIMEOUT_MS);
      Promise.resolve(result).then(done, done);
    };
    viewport.addEventListener('touchstart', onTouchStart, { passive: true });
    viewport.addEventListener('touchmove', onTouchMove, { passive: false });
    viewport.addEventListener('touchend', onTouchEnd, { passive: true });
    const onTouchCancel = () => {
      pull?.bar?.remove();
      pull = null;
    };
    viewport.addEventListener('touchcancel', onTouchCancel, { passive: true });
    cleanups.push(() => {
      viewport.removeEventListener('touchstart', onTouchStart);
      viewport.removeEventListener('touchmove', onTouchMove);
      viewport.removeEventListener('touchend', onTouchEnd);
      viewport.removeEventListener('touchcancel', onTouchCancel);
      pull?.bar?.remove();
    });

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
    const makeGhost = (label: string): { move: (x: number, y: number) => void; remove: () => void; fade: (on: boolean) => void } => {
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
        fade: (on) => ghost.classList.toggle('cg-touch-ghost-out', on),
      };
    };

    // ---------- Swipe a row sideways to show its action buttons ----------
    let openSwipe: { el: HTMLElement; close: () => void } | null = null;
    const closeSwipe = () => {
      openSwipe?.close();
      openSwipe = null;
    };
    const onAnyPress = (e: Event) => {
      // The target is the shadow host for a press inside a shadow root, so the path says what was pressed
      const pressed = e.composedPath()[0];
      if (openSwipe && !(pressed instanceof Node && openSwipe.el.contains(pressed))) closeSwipe();
    };
    document.addEventListener('pointerdown', onAnyPress, { capture: true, passive: true });
    viewport.addEventListener('scroll', closeSwipe, { passive: true });
    cleanups.push(() => {
      document.removeEventListener('pointerdown', onAnyPress, true);
      viewport.removeEventListener('scroll', closeSwipe);
      closeSwipe();
    });

    /** Draws the buttons under the finger. Returns the controls of the swipe, or null when this row has none on that side. */
    const makeSwipe = (rowEl: HTMLElement, row: GridRow<T>, ri: number, dir: 'left' | 'right') => {
      const root = o().rootRef.current;
      const all = o().grid.swipeActions?.[dir] ?? [];
      const params = { row: row as GridRow<T>, rowIndex: ri };
      const actions = all.filter((a) => a.visible?.(params) !== false);
      if (!root || actions.length === 0) return null;
      const scale = drawnScale(viewport);
      const full = Math.min(actions.length * SWIPE_BTN * scale, viewport.getBoundingClientRect().width * 0.8);
      const panel = document.createElement('div');
      panel.className = `cg-swipe-actions cg-swipe-${dir}`;
      panel.setAttribute('role', 'group');
      panel.setAttribute('aria-label', o().t('swipeActionsLabel'));
      for (const a of actions) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `cg-swipe-btn cg-swipe-btn-${a.tone ?? 'default'}`;
        btn.dataset.swipeAction = a.key;
        btn.textContent = a.label;
        btn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          closeSwipe();
          a.onAction?.(params);
          o().grid.onSwipeAction?.(a.key, params);
        });
        panel.appendChild(btn);
      }
      root.appendChild(panel);
      let shown = 0;
      const place = (reveal: number) => {
        const vr = viewport.getBoundingClientRect();
        const rr = rowEl.getBoundingClientRect();
        const r = root.getBoundingClientRect();
        const width = Math.max(0, Math.min(full, reveal));
        shown = width;
        panel.style.top = `${rr.top - r.top - root.clientTop}px`;
        panel.style.height = `${rr.height}px`;
        panel.style.width = `${width}px`;
        panel.style.left = `${(dir === 'left' ? vr.right - width : vr.left) - r.left - root.clientLeft}px`;
        return width;
      };
      place(0);
      const close = () => panel.remove();
      return {
        move: (dx: number) => place(dir === 'left' ? -dx : dx),
        /** Opens fully past 40 percent of the way, or closes */
        settle: () => {
          if (full > 0 && shown >= full * 0.4) {
            place(full);
            openSwipe = { el: panel, close };
          } else close();
        },
        cancel: close,
      };
    };

    // ---------- Long press on a cell: the context menu, or lifting the row to drag it ----------
    const startCellPress = (e: PointerEvent, cell: HTMLElement) => {
      const x0 = e.clientX;
      const y0 = e.clientY;
      let x = x0;
      let y = y0;
      let fired = false;
      const rowEl = cell.closest<HTMLElement>('[data-ri]');
      const ri = rowEl ? Number(rowEl.dataset.ri) : -1;
      const row = ri >= 0 ? o().stateRef.current.visibleRows[ri] : undefined;
      const plain = !!row && row.kind !== 'group' && row.kind !== 'detail' && !row.total && !rowEl?.classList.contains('cg-row-pinned');
      const lifts = plain && !!(o().grid.enableRowDrag && o().grid.rowDragEntireRow) && o().grid.isRowLocked?.(row) !== true && !o().stateRef.current.readOnly;
      let swipe: ReturnType<typeof makeSwipe> = null;
      let swiping = false;
      const timer = window.setTimeout(() => {
        fired = true;
        hold();
        if (lifts && rowEl && row) {
          // Held, then dragged: the row moves. Held and let go: the cell menu, as before.
          carryRow(e, rowEl, row, x, y, () => {
            fireMouse('mousedown', cell, x, y, 2);
            fireMouse('contextmenu', cell, x, y, 2);
          });
          return;
        }
        // The right button first, so the cell under the finger is chosen as it is for a right click
        fireMouse('mousedown', cell, x, y, 2);
        fireMouse('contextmenu', cell, x, y, 2);
      }, LONG_PRESS_MS);
      const end = () => {
        window.clearTimeout(timer);
        if (swiping) {
          swipe?.settle();
          release();
        } else if (fired) release();
      };
      begin(e, {
        move(nx, ny) {
          x = nx;
          y = ny;
          if (swiping) {
            swipe?.move(nx - x0);
            return;
          }
          const dx = nx - x0;
          const dy = ny - y0;
          if (plain && rowEl && row && o().grid.swipeActions && Math.abs(dx) > SLOP && Math.abs(dx) > Math.abs(dy) * 1.5) {
            window.clearTimeout(timer);
            closeSwipe();
            swipe = makeSwipe(rowEl, row, ri, dx < 0 ? 'left' : 'right');
            swiping = true;
            hold();
            swipe?.move(dx);
            return;
          }
          if (Math.hypot(dx, dy) > SLOP) window.clearTimeout(timer);
        },
        up: end,
        cancel() {
          window.clearTimeout(timer);
          if (swiping) {
            swipe?.cancel();
            release();
          } else if (fired) release();
        },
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
        const hit = cellAt(under(), x - gx, y - gy);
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
      // What was selected before the drag stretched it, for a drag that is cancelled
      const before = o().stateRef.current.selectionRanges.slice();
      fireMouse('mousedown', handle, e.clientX, e.clientY);
      let px = e.clientX;
      let py = e.clientY;
      const over = (x: number, y: number) => {
        const hit = cellNear(under(), viewport, x, y);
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
        cancel() {
          // The mouse path fills when the button lifts and the selection is not the source. A cancelled touch puts the source back first.
          o().engine.setSelectionRanges(before);
          finish(px, py);
        },
      });
    };

    // ---------- Move a row by its handle, or by holding it ----------
    /**
     * Carries a row: a label follows the finger and the row under it takes the drop. `still` runs when the
     * finger lets go without having moved, which is how a held row asks for its menu.
     */
    const carryRow = (e: PointerEvent, rowEl: HTMLElement, row: GridRow<T>, x0: number, y0: number, still?: () => void) => {
      o().dragRowId.current = row.id;
      const label = rowEl.querySelector('[data-ci]')?.textContent?.trim() || String(row.id);
      const ghost = makeGhost(label);
      ghost.move(x0, y0);
      let over: RowId | null = null;
      let px = x0;
      let py = y0;
      let travelled = false;
      const hover = (x: number, y: number) => {
        let id: RowId | null = null;
        for (const el of under().elementsFromPoint(x, y)) {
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
        const { engine, dragRowId, setDragOverRowId, dropRow } = o();
        const moved = dragRowId.current;
        if (drop && moved !== null && over !== null && over !== moved) {
          if (dropRow) dropRow(moved, over);
          else engine.moveRow(moved, over, 'drag');
        }
        dragRowId.current = null;
        setDragOverRowId(null);
        release();
        if (drop && still && !travelled) still();
      };
      begin(e, {
        move(x, y) {
          px = x;
          py = y;
          if (Math.hypot(x - x0, y - y0) > SLOP) travelled = true;
          ghost.move(x, y);
          auto.move(x, y);
          hover(x, y);
        },
        up: () => end(true),
        cancel: () => end(false),
      });
      // After `begin`, which ends a press that was held before this carried the row
      hold();
    };
    const startRowDrag = (e: PointerEvent, grip: Element) => {
      const rowEl = grip.closest<HTMLElement>('[data-ri]');
      const row = rowEl ? o().stateRef.current.visibleRows[Number(rowEl.dataset.ri)] : undefined;
      if (!rowEl || !row || row.kind === 'group' || row.kind === 'detail') return;
      e.preventDefault();
      carryRow(e, rowEl, row, e.clientX, e.clientY);
    };

    // ---------- Headers: resize at the edge, long press to move or open the menu, drag to scroll ----------
    const startHeader = (e: PointerEvent, head: HTMLElement) => {
      const key = head.dataset.colKey ?? '';
      const ci = Number(head.getAttribute('aria-colindex')) - 1;
      const { stateRef, headerCtx, rtl, locks } = o();
      const col = stateRef.current.visibleColumns[ci];
      if (!col) return;
      const rect = head.getBoundingClientRect();
      const fromEnd = rtl ? e.clientX - rect.left : rect.right - e.clientX;

      if (col.resizable !== false && fromEnd <= Math.min(RESIZE_ZONE, rect.width * 0.3)) {
        e.preventDefault();
        headerCtx.startResize({ clientX: e.clientX, stopPropagation() {}, preventDefault() {} } as unknown as MouseEvent, ci);
        let moved = false;
        const x0 = e.clientX;
        const stop = (x: number, y: number) => {
          // On the document, bubbling to the window: the grids listen on one or the other
          document.dispatchEvent(new MouseEvent('mouseup', { clientX: x, clientY: y, bubbles: true }));
        };
        begin(e, {
          move(x, y) {
            if (Math.abs(x - x0) > SLOP) moved = true;
            document.dispatchEvent(new MouseEvent('mousemove', { clientX: x, clientY: y, bubbles: true }));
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
      let edge: 'start' | 'end' | null = null;
      let away = false;
      let auto: AutoScroller | null = null;
      const clearMarks = () => {
        dropCell?.classList.remove('cg-touch-drop-before', 'cg-touch-drop-after');
        dropPanel?.classList.remove('cg-group-panel-over');
        dropCell = null;
        dropPanel = null;
        o().rootRef.current?.classList.remove('cg-drag-pin-start', 'cg-drag-pin-end');
      };
      /** The edge of the grid a point is near, for pinning, and whether it is outside the grid, for hiding */
      const place = (x: number, y: number) => {
        const r = o().rootRef.current?.getBoundingClientRect();
        const vr = viewport.getBoundingClientRect();
        const { grid: { dragToPin, dragToHide }, rtl: dir } = o();
        away = !!dragToHide && !!r && (x < r.left || x > r.right || y < r.top || y > r.bottom);
        ghost?.fade(away && !!locks?.canHide(col));
        edge = null;
        if (!dragToPin || !locks?.canPin(col) || y < vr.top - 80 || y > vr.bottom || x < vr.left || x > vr.right) return;
        const reach = PIN_EDGE * drawnScale(viewport);
        const fromStart = dir ? vr.right - x : x - vr.left;
        const fromEnd = dir ? x - vr.left : vr.right - x;
        edge = fromStart <= reach ? 'start' : fromEnd <= reach ? 'end' : null;
      };
      const probe = (x: number, y: number) => {
        clearMarks();
        target = null;
        toPanel = false;
        place(x, y);
        if (edge) {
          o().rootRef.current?.classList.add(edge === 'start' ? 'cg-drag-pin-start' : 'cg-drag-pin-end');
          return;
        }
        for (const el of under().elementsFromPoint(x, y)) {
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
          const pinAt = edge;
          const hideIt = away;
          finish();
          // Only a press that became a long press has events to swallow after it. A tap needs its click.
          if (!wasLifted) return;
          release();
          const { engine, stateRef: sr } = o();
          if (!travelled) {
            // Held and let go: the column menu, as a right click would give
            fireMouse('contextmenu', head, x, y, 2);
          } else if (pinAt && locks?.canPin(col)) {
            engine.setColumnPinned(key, pinAt === 'start' ? 'left' : 'right');
          } else if (hideIt && locks?.canHide(col) && sr.current.visibleColumns.length > 1 && !sr.current.hiddenColumns.has(key)) {
            engine.setColumnHidden(key, true);
          } else if (movable && panel) {
            const grouped = sr.current.grouping.columns;
            if (!grouped.includes(key) && locks?.canGroup(col)) engine.setGrouping({ columns: [...grouped, key] });
          } else if (movable && hit) {
            if (engine.canMoveColumn(key, hit.key, hit.side)) engine.moveColumn(key, hit.key, hit.side);
          }
        },
        cancel() {
          const wasLifted = lifted;
          finish();
          if (wasLifted) release();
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
      const hit = cellNear(under(), viewport, x, y);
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
      o().rootRef.current?.classList.remove('cg-swipe-on');
      for (const fn of cleanups) fn();
    };
}

/** How far the middle of a handle sits outside the corner of the selection, in screen pixels */
const HANDLE_OUT = 6;

/**
 * Puts the two round handles of a selection by its corners. `host` is the box that holds them, inside the body, and the cells
 * are found in the body. Each handle keeps the same size on screen at every zoom.
 */
export function placeTouchHandles(host: HTMLElement, start: HTMLElement | null, end: HTMLElement | null, range: CellRange, rtl: boolean): void {
  const body = host.parentElement;
  if (!body) return;
  const scale = drawnScale(host);
  const frame = host.getBoundingClientRect();
  const dir = rtl ? -1 : 1;
  const place = (el: HTMLElement | null, ri: number, ci: number, edge: 'start' | 'end') => {
    if (!el) return;
    const cell = body.querySelector<HTMLElement>(`[data-ri="${ri}"] [data-ci="${ci}"]`);
    if (!cell) {
      el.style.display = 'none';
      return;
    }
    const r = cell.getBoundingClientRect();
    const left = edge === 'start' ? (rtl ? r.right : r.left) : rtl ? r.left : r.right;
    const top = edge === 'start' ? r.top : r.bottom;
    const outward = (edge === 'start' ? -1 : 1) * dir;
    el.style.display = '';
    el.style.left = `${(left - frame.left + outward * HANDLE_OUT) / scale}px`;
    el.style.top = `${(top - frame.top + (edge === 'start' ? -HANDLE_OUT : HANDLE_OUT)) / scale}px`;
    el.style.transform = `translate(-50%, -50%) scale(${1 / scale})`;
  };
  const n = normalizeRect(range);
  place(start, n.r0, n.c0, 'start');
  place(end, n.r1, n.c1, 'end');
}

/**
 * Draws the selection handles in the body that `bodyOf` gives, for a grid that is not drawn by a framework. They show while `setTouch(true)` holds and
 * a range is selected and no cell is being edited, and follow the range and the scroll. `destroy` takes them out.
 */
export function mountTouchHandles<T>(bodyOf: () => HTMLElement | null, viewport: HTMLElement, engine: GridEngine<T>, rtl: () => boolean): { setTouch(on: boolean): void; destroy(): void } {
  const doc = viewport.ownerDocument;
  const box = doc.createElement('div');
  box.className = 'cg-touch-handles';
  box.setAttribute('aria-hidden', 'true');
  const start = doc.createElement('span');
  const end = doc.createElement('span');
  for (const [el, which] of [[start, 'start'], [end, 'end']] as const) {
    el.className = 'cg-touch-handle';
    el.dataset.touchHandle = which;
    box.appendChild(el);
  }
  let on = false;
  const draw = () => {
    const s = engine.getState();
    const range = s.selectionRanges[s.selectionRanges.length - 1];
    const body = bodyOf();
    if (!on || !range || s.editingCell || !body) {
      box.remove();
      return;
    }
    if (box.parentNode !== body) body.appendChild(box);
    placeTouchHandles(box, start, end, range, rtl());
  };
  const off = engine.subscribe(draw);
  viewport.addEventListener('scroll', draw, { passive: true });
  return {
    setTouch(value) {
      if (value === on) return;
      on = value;
      draw();
    },
    destroy() {
      off();
      viewport.removeEventListener('scroll', draw);
      box.remove();
    },
  };
}
