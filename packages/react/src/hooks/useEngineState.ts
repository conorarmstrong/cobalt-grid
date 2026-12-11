import { useSyncExternalStore } from 'react';
import type { GridEngine, GridState } from '@cobalt-grid/core';

/** The engine's state, read again whenever it changes. For components that sit beside the grid and are driven by `engine`. */
export function useEngineState<T>(engine: GridEngine<T>): GridState<T> {
  return useSyncExternalStore(
    (onChange) => engine.subscribe(() => onChange()),
    () => engine.getState(),
    () => engine.getState()
  );
}
