import type React from 'react';
import type { ColumnLayout } from '@cobalt-grid/dom/layout';

// The styles of pinned and utility cells, and the half of a cell a pointer is on. The rows the framework draws and the column footers
// use them, which load after the first render, so they are not in `layout.ts`, which the first load holds.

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
  const style = utilityBox(kind, layout);
  // A column of no width shows no edge either
  return kind !== 'number' && style.width === 0 ? { ...style, borderInlineEndWidth: 0 } : style;
}

function utilityBox<T>(kind: 'drag' | 'select' | 'number', layout: ColumnLayout<T>): React.CSSProperties {
  if (kind === 'drag') return layout.dragRight ? { width: layout.dragWidth, insetInlineEnd: 0 } : { width: layout.dragWidth, insetInlineStart: 0 };
  if (kind === 'select') {
    if (layout.selectRight) return { width: layout.selectWidth, insetInlineEnd: layout.hasRowDrag && layout.dragRight ? layout.dragWidth : 0 };
    return { width: layout.selectWidth, insetInlineStart: layout.hasRowDrag && !layout.dragRight ? layout.dragWidth : 0 };
  }
  return { width: layout.rowNumberWidth, insetInlineStart: layout.rowNumberStart };
}

/**
 * Whether a pointer at `clientX` is on the start half of a cell with the given
 * box. That is the left half in left-to-right and the right half in right-to-left.
 */
export function isStartHalf(clientX: number, rect: { left: number; width: number }, rtl: boolean): boolean {
  const leftHalf = clientX < rect.left + rect.width / 2;
  return rtl ? !leftHalf : leftHalf;
}
