'use client';

import { useCallback, useRef, useSyncExternalStore } from 'react';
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
  const selectorRef = useRef(selector);
  selectorRef.current = selector;
  const equalityRef = useRef(equalityFn);
  equalityRef.current = equalityFn;

  const cacheRef = useRef<{ engine: GridEngine<T>; hasValue: boolean; value: R }>({
    engine,
    hasValue: false,
    value: undefined as R,
  });

  const getSnapshot = useCallback((): R => {
    const next = selectorRef.current(engine.getState());
    const cache = cacheRef.current;
    if (cache.hasValue && cache.engine === engine && equalityRef.current(next, cache.value)) {
      return cache.value;
    }
    cache.engine = engine;
    cache.hasValue = true;
    cache.value = next;
    return next;
  }, [engine]);

  const subscribe = useCallback(
    (onStoreChange: () => void) =>
      engine.subscribe((state) => {
        const next = selectorRef.current(state);
        const cache = cacheRef.current;
        if (!cache.hasValue || cache.engine !== engine || !equalityRef.current(next, cache.value)) {
          cache.engine = engine;
          cache.hasValue = true;
          cache.value = next;
          onStoreChange();
        }
      }),
    [engine]
  );

  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
