import { useRef } from 'react';
import type { GridEngine } from '@cobalt-grid/core';
import { useIsomorphicLayoutEffect } from '../../hooks/useIsomorphicLayoutEffect.js';

/** Hands the `rowOverscan` prop to the engine. A grid that never sets it leaves the engine alone. */
export function useRowOverscan<T>(engine: GridEngine<T>, rowOverscan: number | 'all' | undefined): void {
  const used = useRef(false);
  if (rowOverscan !== undefined) used.current = true;
  useIsomorphicLayoutEffect(() => {
    if (used.current) engine.setRowOverscan(rowOverscan ?? 6);
  }, [engine, rowOverscan]);
}
