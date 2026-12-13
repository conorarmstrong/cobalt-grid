// Touch and pen input for the element, and the code behind `swipeActions` and `onRefresh`: the gestures of the shared body, in
// `@cobalt-grid/dom/touch`, which React uses too. This is its own download. It loads on a device with a touch screen, with the first
// finger or pen, or when the app sets `swipeActions` or `onRefresh`.
import './locale-late.js';
import { attachTouchInput, mountTouchHandles, type SwipeActions, type TouchInputOptions } from '@cobalt-grid/dom/touch';
import { TOUCH_CSS } from '@cobalt-grid/dom/feature-css';
import type { ColumnLayout } from '@cobalt-grid/dom/layout';
import type { GridState, RowId } from '@cobalt-grid/core';
import type { GridContext } from './context.js';

export { TOUCH_CSS };

/** What the touch gestures take from the element */
export interface TouchHost<T extends Record<string, unknown>> {
  ctx: GridContext<T>;
  /** The column resize and autosize the header calls for a press on a resize handle */
  hooks: { startResize(e: MouseEvent, colIndex: number): void; autoSize(colKey: string): void };
  viewport: HTMLElement;
  root: HTMLElement;
  layout(): ColumnLayout<T> | null;
  /** The options the app set */
  opts: { swipeActions?: SwipeActions<T>; onRefresh?: () => void | Promise<unknown> };
  /** Whether an attribute is on the element */
  attr(name: string): boolean;
  /** Adds rules to the element's style sheet */
  addCss(css: string): void;
}

export interface TouchHandle {
  /** Reads the options again: `swipeActions` has changed */
  sync(): void;
  stop(): void;
}

const createRef = <V>(current: V): { current: V } => ({ current });

const NONE = { leading: 0, leftWidth: 0, rightWidth: 0, trailing: 0 };

/** Starts the gestures on the element's viewport. Returns what stops them. */
export function startTouch<T extends Record<string, unknown>>(h: TouchHost<T>): TouchHandle {
  const { ctx, viewport, root } = h;
  const { engine } = ctx;
  // The rules of the stylesheet are written for the class of the root of the React grid
  root.classList.add('cg-root');
  const handles = mountTouchHandles(() => viewport.querySelector<HTMLElement>('.cg-body'), viewport, engine, ctx.isRtl);
  const stateRef = { get current(): GridState<T> { return engine.getState(); } };
  const layoutRef = { get current() { return h.layout() ?? NONE; } };
  const grid: TouchInputOptions<T>['grid'] = {
    get swipeActions() {
      return h.opts.swipeActions;
    },
    get onRefresh() {
      const refresh = h.opts.onRefresh;
      if (!refresh && !h.attr('pull-to-refresh')) return undefined;
      // The app's function and the event both run. The busy mark stays until every promise they gave has settled.
      return () => {
        const waits: unknown[] = [refresh?.()];
        ctx.emit('cobalt-refresh', { waitUntil: (p: Promise<unknown>) => void waits.push(p) });
        return Promise.all(waits);
      };
    },
    onSwipeAction: (key, { row, rowIndex }) => ctx.emit('cobalt-swipe-action', { key, rowId: row.id, row: row.data, rowIndex }),
  };
  const options: TouchInputOptions<T> = {
    t: ctx.t,
    grid,
    viewportRef: createRef(viewport),
    rootRef: createRef(root),
    engine,
    stateRef,
    layoutRef,
    scaleRef: createRef({ scaleRatio: 1 }),
    headerCtx: h.hooks,
    get rtl() {
      return ctx.isRtl();
    },
    dragRowId: createRef<RowId | null>(null),
    setDragOverRowId: () => undefined,
  };
  const detach = attachTouchInput<T>(viewport, () => options, (on) => {
    root.classList.toggle('cg-touch', on);
    handles.setTouch(on);
  });
  const sync = () => root.classList.toggle('cg-swipe-on', !!h.opts.swipeActions);
  sync();
  return {
    sync,
    stop() {
      detach();
      handles.destroy();
      root.classList.remove('cg-root', 'cg-touch', 'cg-swipe-on');
    },
  };
}
