'use client';

import { useEffect } from 'react';
import type { GridEngine, GridState } from '@cobalt-grid/core';

/** How many rows of `rowHeight` fit in `bodyHeight`. At least one. */
export function rowsThatFit(bodyHeight: number, rowHeight: number): number {
  return Math.max(1, Math.floor(bodyHeight / Math.max(1, rowHeight)));
}

/**
 * With `autoPageSize`, sets the page size to the rows that fit and follows the size of the grid.
 * The page that holds the first row on show stays in view. Scrolling does not change the size.
 */
export function usePagerSize<T>(
  engine: GridEngine<T>,
  state: GridState<T>,
  autoPageSize: boolean | undefined,
  bodyHeight: number,
  rowHeight: number
): void {
  const { enabled, pageSize, pageIndex } = state.pagination;
  const fit = rowsThatFit(bodyHeight, rowHeight);
  useEffect(() => {
    if (!autoPageSize || !enabled || bodyHeight <= 0 || fit === pageSize) return;
    engine.setPagination({ pageSize: fit, pageIndex: Math.floor((pageIndex * pageSize) / fit) });
  }, [autoPageSize, enabled, bodyHeight, fit, pageSize, pageIndex, engine]);
}
