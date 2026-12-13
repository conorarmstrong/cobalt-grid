import type { GridEngine } from '@cobalt-grid/core';
import type { EditSessionDeps } from '@cobalt-grid/core/internal';
import type { GestureContext, GestureSession, GestureSpec } from '../contracts/gesture.js';
import type { CellHit, GridView, GridViewCallbacks, ViewOptions } from '../contracts/view.js';
import { scrollStep, type ScrollArea } from './auto-scroll.js';

export interface GestureHostDeps<T> {
  root: HTMLElement;
  engine: GridEngine<T>;
  view: () => GridView<T>;
  options: () => ViewOptions<T>;
  callbacks: () => GridViewCallbacks<T>;
  /** The gestures that are loaded, highest priority first */
  specs: () => ReadonlyArray<GestureSpec<T>>;
  raf: (cb: () => void) => number;
  caf: (id: number) => void;
  now: () => number;
}

/** A press on a control a framework drew inside a cell belongs to that control */
const INTERACTIVE = 'button, input, select, textarea, a, [contenteditable], [data-cg-no-gesture]';

export interface GestureHost {
  /** A primary press. Returns true when a gesture took it and the adapter's own press handling should stand down. */
  press(e: PointerEvent, hit: CellHit | null): boolean;
  dragStart(e: DragEvent, hit: CellHit | null): boolean;
  dragOver(e: DragEvent, hit: CellHit | null): boolean;
  drop(e: DragEvent, hit: CellHit | null): boolean;
  /** True while a gesture holds the pointer */
  active(): boolean;
  /** Ends the gesture that holds the pointer as cancelled */
  cancel(): void;
  destroy(): void;
}

/**
 * Runs the gestures. On a press the specs are asked in priority order, and the first to return a session owns the pointer: the
 * host captures it, listens to the viewport for the moves and the release, scrolls the body while the pointer is near or past its
 * edge, and removes every listener when the gesture ends or is cancelled.
 */
export function createGestureHost<T>(deps: GestureHostDeps<T>): GestureHost {
  const { root, engine } = deps;
  let session: GestureSession | null = null;
  let stop: (() => void) | null = null;

  const context = (): GestureContext<T> => ({
    engine,
    view: deps.view(),
    options: deps.options,
    get layer() {
      return deps.view().dom.bodyLayer;
    },
    edit: { engine, ...deps.callbacks().editDeps() } as EditSessionDeps<T>,
    callbacks: deps.callbacks(),
    now: deps.now,
  });

  const end = (): void => {
    const off = stop;
    stop = null;
    session = null;
    off?.();
  };

  const press = (e: PointerEvent, hit: CellHit | null): boolean => {
    if (session) return false;
    if (hit && hit.part === 'slotContent' && e.target instanceof Element && e.target.closest(INTERACTIVE)) return false;
    const type = (e.pointerType || 'mouse') as 'mouse' | 'pen' | 'touch';
    const ctx = context();
    let taken: GestureSession | null = null;
    for (const spec of deps.specs()) {
      if (!spec.pointerTypes.includes(type)) continue;
      taken = spec.start(e, hit, ctx);
      if (taken) break;
    }
    if (!taken) return false;
    const s = taken;
    session = s;
    const id = e.pointerId;
    let last = { x: e.clientX, y: e.clientY };
    let raf = 0;
    let at = deps.now();
    const hitAt = () => deps.view().pointToCell(last.x, last.y, { clamp: true });
    // The pointer is captured by the element that was pressed, not by the viewport: a capture on the viewport would send the click and
    // the double click that follow to the viewport, and not to the edge, the handle or the cell. A press the page handles too is not
    // captured at all, so it follows the pointer on the document.
    const pressed = e.target instanceof Element ? e.target : null;
    const captured = s.passThrough === true ? null : (pressed ?? root);
    const listen: EventTarget = captured ? root : root.ownerDocument;
    if (captured) {
      try {
        captured.setPointerCapture?.(id);
      } catch {
        // A pointer that is gone cannot be captured. The gesture still follows the pointer on the document.
      }
    }
    const area = (): ScrollArea => {
      const r = root.getBoundingClientRect();
      const v = deps.view().viewport();
      const z = v.zoom || 1;
      return { left: r.left, right: r.right, top: r.top + v.headerHeight * z, bottom: r.bottom - v.bottomHeight * z };
    };
    const frame = () => {
      raf = 0;
      if (session !== s || !s.autoScroll) return;
      const now = deps.now();
      const step = scrollStep(last.x, last.y, area(), Math.min(100, now - at), deps.view().viewport().zoom);
      at = now;
      if (step.dx !== 0 || step.dy !== 0) {
        deps.view().scrollBy(step.dx, step.dy);
        deps.view().flush();
        s.scrolled?.(hitAt());
      }
      raf = deps.raf(frame);
    };
    const move = (ev: Event) => {
      const pe = ev as PointerEvent;
      if (pe.pointerId !== id) return;
      last = { x: pe.clientX, y: pe.clientY };
      s.move(pe, hitAt());
      if (s.autoScroll && !raf) {
        at = deps.now();
        raf = deps.raf(frame);
      }
      deps.view().flush();
    };
    const up = (ev: Event) => {
      const pe = ev as PointerEvent;
      if (pe.pointerId !== id) return;
      const h = hitAt();
      end();
      s.end(pe, h);
      deps.view().flush();
    };
    const cancel = (ev: Event) => {
      if ((ev as PointerEvent).pointerId !== id) return;
      end();
      s.cancel();
      deps.view().flush();
    };
    // The element that holds the pointer may be taken out of the grid when its row is recycled, and then no release arrives
    const lost = (ev: Event) => {
      if ((ev as PointerEvent).pointerId !== id || session !== s) return;
      end();
      s.cancel();
      deps.view().flush();
    };
    const key = (ev: Event) => {
      if ((ev as KeyboardEvent).key !== 'Escape') return;
      end();
      s.cancel();
      deps.view().flush();
    };
    listen.addEventListener('pointermove', move);
    listen.addEventListener('pointerup', up);
    listen.addEventListener('pointercancel', cancel);
    root.ownerDocument.addEventListener('keydown', key, true);
    const watched = captured !== root ? captured : null;
    watched?.addEventListener('lostpointercapture', lost);
    stop = () => {
      watched?.removeEventListener('lostpointercapture', lost);
      if (raf) deps.caf(raf);
      listen.removeEventListener('pointermove', move);
      listen.removeEventListener('pointerup', up);
      listen.removeEventListener('pointercancel', cancel);
      root.ownerDocument.removeEventListener('keydown', key, true);
      try {
        if (captured?.hasPointerCapture?.(id)) captured.releasePointerCapture(id);
      } catch {
        // Already released
      }
    };
    if (s.cursor) root.style.cursor = s.cursor;
    const reset = stop;
    stop = () => {
      reset();
      if (s.cursor) root.style.cursor = '';
    };
    return s.passThrough !== true;
  };

  const drag = (type: 'dragStart' | 'dragOver' | 'drop') => (e: DragEvent, hit: CellHit | null): boolean => {
    const ctx = context();
    for (const spec of deps.specs()) {
      const fn = spec[type];
      if (fn && fn.call(spec, e, hit, ctx)) return true;
    }
    return false;
  };

  return {
    press,
    dragStart: drag('dragStart'),
    dragOver: drag('dragOver'),
    drop: drag('drop'),
    active: () => session !== null,
    cancel() {
      const s = session;
      end();
      s?.cancel();
    },
    destroy() {
      this.cancel();
    },
  };
}
