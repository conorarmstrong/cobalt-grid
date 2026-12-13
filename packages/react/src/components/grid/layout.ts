import type React from 'react';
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

/**
 * Sets the inline offset in `style` for a cell in the left, centre or right zone, as the data rows and the
 * column footer draw it, and returns the classes to add. `index` is the column index.
 */
export function pinnedCellStyle<T>(zone: 'left' | 'center' | 'right', layout: ColumnLayout<T>, index: number, style: React.CSSProperties): string {
  if (zone === 'left') {
    style.insetInlineStart = layout.stickyLeft[index];
    return ' cg-pinned-left' + (index === layout.leftCount - 1 ? ' cg-pinned-left-last' : '');
  }
  if (zone === 'right') {
    style.insetInlineEnd = layout.stickyRight[index];
    return ' cg-pinned-right' + (index === layout.centerEnd ? ' cg-pinned-right-first' : '');
  }
  style.insetInlineStart = layout.centerOffsets[index];
  return ' cg-cell-center-zone';
}

/** The width and inline offset of a leading utility cell: the row drag handle, the row checkbox or the row number. */
export function utilityCellStyle<T>(kind: 'drag' | 'select' | 'number', layout: ColumnLayout<T>): React.CSSProperties {
  if (kind === 'drag') return layout.dragRight ? { width: layout.dragWidth, insetInlineEnd: 0 } : { width: layout.dragWidth, insetInlineStart: 0 };
  if (kind === 'select') {
    if (layout.selectRight) return { width: layout.selectWidth, insetInlineEnd: layout.hasRowDrag && layout.dragRight ? layout.dragWidth : 0 };
    return { width: layout.selectWidth, insetInlineStart: layout.hasRowDrag && !layout.dragRight ? layout.dragWidth : 0 };
  }
  return { width: layout.rowNumberWidth, insetInlineStart: layout.rowNumberStart };
}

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

/**
 * Whether a pointer at `clientX` is on the start half of a cell with the given
 * box. That is the left half in left-to-right and the right half in right-to-left.
 */
export function isStartHalf(clientX: number, rect: { left: number; width: number }, rtl: boolean): boolean {
  const leftHalf = clientX < rect.left + rect.width / 2;
  return rtl ? !leftHalf : leftHalf;
}
