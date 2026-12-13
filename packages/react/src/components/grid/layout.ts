import type { CellRange } from '@cobalt-grid/core';
import type { ColumnLayout } from '@cobalt-grid/dom/layout';
export {
  computeCenterColumnRange,
  computeColumnLayout,
  computeRowScale,
  ROW_DRAG_WIDTH,
  ROW_NUMBER_WIDTH,
  ROW_SELECT_WIDTH,
  spanAwareStart,
  type ColumnLayout,
  type RowScale,
} from '@cobalt-grid/dom/layout';
export {
  columnStepForKey,
  detectRtlScrollType,
  isNumericColumn,
  MAX_CANVAS_HEIGHT,
  maxCanvasHeight,
  resolveFilterType,
  SCALE_REBASE_STEP,
  toLogicalScrollLeft,
  toNativeScrollLeft,
  type RtlScrollType,
  type ScrollMetrics,
} from '@cobalt-grid/core/internal';

export interface NormalizedRect {
  r0: number;
  r1: number;
  c0: number;
  c1: number;
}

export function normalizeRect(range: CellRange): NormalizedRect {
  return {
    r0: Math.min(range.start.rowIndex, range.end.rowIndex),
    r1: Math.max(range.start.rowIndex, range.end.rowIndex),
    c0: Math.min(range.start.colIndex, range.end.colIndex),
    c1: Math.max(range.start.colIndex, range.end.colIndex),
  };
}

// ==================== Right-to-left ====================

export type GridDirection = 'ltr' | 'rtl';

/** `auto` follows the document direction */
export type GridDirectionProp = GridDirection | 'auto';

/** Resolves the `dir` prop against the direction of the surrounding document. */
export function resolveDirection(
  prop: GridDirectionProp | undefined,
  documentDir: string | null | undefined
): GridDirection {
  if (prop === 'rtl' || prop === 'ltr') return prop;
  return documentDir === 'rtl' ? 'rtl' : 'ltr';
}


/**
 * New logical scroll position that brings the span [x0, x1) of the center zone
 * into view, or null if it already is. `visible` is the center zone's visible width.
 */
export function scrollOffsetToReveal(x0: number, x1: number, current: number, visible: number): number | null {
  if (x0 < current) return x0;
  if (x1 > current + visible) return x1 - visible;
  return null;
}
