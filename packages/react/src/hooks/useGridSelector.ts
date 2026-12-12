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
  // One memo per engine. It keeps the last value across inline selectors, so an equal result
  // keeps its identity. Only getSnapshot writes it, as React's own selector shim does.
  const memo = useMemo<{ engine: unknown; has: boolean; state: unknown; value: R | undefined; selector: unknown }>(
    () => ({ engine, has: false, state: undefined, value: undefined, selector: undefined }),
    [engine]
  );

  const getSnapshot = (): R => {
    const state = engine.getState();
    if (memo.has && Object.is(state, memo.state) && memo.selector === selector) return memo.value as R;
    const next = selector(state);
    const same = memo.has && equalityFn(next, memo.value as R);
    memo.has = true;
    memo.state = state;
    memo.selector = selector;
    if (same) return memo.value as R;
    memo.value = next;
    return next;
  };

  const subscribe = useCallback(
    (onStoreChange: () => void) => engine.subscribe(() => onStoreChange()),
    [engine]
  );

  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
