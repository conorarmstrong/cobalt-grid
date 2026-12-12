'use client';

import { useCallback, useMemo, useSyncExternalStore } from 'react';
import type {
  GridEngine,
  GridSelectorEqualityFn,
  GridStateSelector,
} from '@cobalt-grid/core';

/**
 * Subscribe to a selected slice of a `GridEngine`'s state. The component re-renders only when
 * `equalityFn(next, prev)` returns `false` (`Object.is` by default).
 */
export function useGridSelector<T, R>(
  engine: GridEngine<T>,
  selector: GridStateSelector<T, R>,
  equalityFn: GridSelectorEqualityFn<R> = Object.is
): R {
  // The memo lives in the closure, so a render that is abandoned leaves nothing behind
  const getSnapshot = useMemo(() => {
    let hasMemo = false;
    let memoState: unknown;
    let memoValue: R;
    return (): R => {
      const state = engine.getState();
      if (hasMemo && Object.is(state, memoState)) return memoValue;
      const next = selector(state);
      if (hasMemo && equalityFn(next, memoValue)) {
        memoState = state;
        return memoValue;
      }
      hasMemo = true;
      memoState = state;
      memoValue = next;
      return next;
    };
  }, [engine, selector, equalityFn]);

  const subscribe = useCallback((onStoreChange: () => void) => engine.subscribe(() => onStoreChange()), [engine]);

  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
