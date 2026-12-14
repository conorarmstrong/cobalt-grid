// The touch gestures are shared with the element and live in `@cobalt-grid/dom/touch`. This is the part React loads for them. It gives them
// the column rules and the header context of the React grid.
import type { MouseEvent as ReactMouseEvent } from 'react';
import { attachTouchInput as attachShared, type TouchInputOptions } from '@cobalt-grid/dom/touch';
import { canGroupColumn, canHideColumn, canPinColumn } from '@cobalt-grid/core/internal';
import type { HeaderContext } from './Header.js';

export { LONG_PRESS_MS } from '@cobalt-grid/dom/touch';
export type { SwipeAction, SwipeActions, SwipeActionParams } from '@cobalt-grid/dom/touch';
export { TouchHandles } from './touchHandles.js';

/** What React gives the shared touch gestures. Its header context takes a React mouse event, which the gestures send in the same shape. */
export type ReactTouchOptions<T> = Omit<TouchInputOptions<T>, 'headerCtx' | 'locks'> & { headerCtx: HeaderContext<T> };

const locks = { canPin: canPinColumn, canHide: canHideColumn, canGroup: canGroupColumn };

/** Starts the touch gestures on a viewport. Returns a function that detaches them. */
export function attachTouchInput<T>(viewport: HTMLElement, o: () => ReactTouchOptions<T>, setTouch: (touch: boolean) => void): () => void {
  let from: ReactTouchOptions<T> | null = null;
  let to: TouchInputOptions<T>;
  return attachShared<T>(
    viewport,
    () => {
      const now = o();
      if (from !== now) {
        from = now;
        const ctx = now.headerCtx;
        to = {
          ...now,
          locks: locks as TouchInputOptions<T>['locks'],
          headerCtx: { startResize: (e, ci) => ctx.startResize(e as unknown as ReactMouseEvent, ci), autoSize: (key) => ctx.autoSize(key) },
        };
      }
      return to;
    },
    setTouch
  );
}
