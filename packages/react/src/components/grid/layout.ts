import type React from 'react';
import { groupDepth, type CellRange, type ColumnDef, type GridState, type PinPosition } from '@cobalt-grid/core';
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

/** Width of the leading utility columns */
export const ROW_DRAG_WIDTH = 30;
export const ROW_SELECT_WIDTH = 38;
/** Width of the row number column when `rowNumbers` gives none */
export const ROW_NUMBER_WIDTH = 48;


export interface ColumnLayout<T = Record<string, unknown>> {
  columns: ColumnDef<T>[];
  widths: number[];
  pins: PinPosition[];
  /** Columns [0, leftCount) are pinned left */
  leftCount: number;
  /** Columns [centerEnd, columns.length) are pinned right */
  centerEnd: number;
  /** Sticky `left` for pinned-left columns (includes leading utility columns) */
  stickyLeft: number[];
  /** Sticky `right` for pinned-right columns */
  stickyRight: number[];
  /** Offset inside the center container for center columns */
  centerOffsets: number[];
  leading: number;
  /** The width the left pinned area takes. Less than its columns come to when `pinCaps` held it back. */
  leftWidth: number;
  centerWidth: number;
  /** The width the right pinned area takes. Less than its columns come to when `pinCaps` held it back. */
  rightWidth: number;
  totalWidth: number;
  hasRowDrag: boolean;
  /** Width of the row drag column */
  dragWidth: number;
  /** Width of the checkbox column */
  selectWidth: number;
  /** The checkbox column is drawn */
  hasRowSelect: boolean;
  /** The drag column sits at the end edge */
  dragRight: boolean;
  /** The checkbox column sits at the end edge */
  selectRight: boolean;
  /** Width of the utility columns at the end edge. They sit after the right pinned columns. */
  trailing: number;
  /** Width of the row number column, 0 when there is none. It sits after the drag and checkbox columns. */
  rowNumberWidth: number;
  /** Distance from the start edge to the row number column */
  rowNumberStart: number;
  /** Rows can be selected, by checkbox or by click. Rows then carry `aria-selected`. */
  selectsRows: boolean;
  /** Rows of group headers above the column names. 0 when no column is in a group. */
  bandRows: number;
}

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

/** The pinned class of a utility cell: at the start edge, or at the end edge after the right pinned columns. */
export function utilityCellClass<T>(kind: 'drag' | 'select', layout: ColumnLayout<T>): string {
  const right = kind === 'drag' ? layout.dragRight : layout.selectRight;
  if (!right) return ' cg-pinned-left';
  // The first cell of the end edge, which is the checkbox when it is there, takes the room before it when the row is wider
  const first = layout.centerEnd === layout.columns.length && (kind === 'select' || !layout.selectRight);
  return ` cg-pinned-right${first ? ' cg-pinned-right-first' : ''}`;
}

export function computeColumnLayout<T>(
  state: GridState<T>,
  defaultWidth: number,
  hasRowDrag: boolean,
  hasRowSelect: boolean,
  rowNumberWidth = 0,
  selectsRows = hasRowSelect,
  dragWidth = ROW_DRAG_WIDTH,
  selectWidth = ROW_SELECT_WIDTH,
  pinCaps?: { left?: number; right?: number },
  dragRight = false,
  selectRight = false
): ColumnLayout<T> {
  const columns = state.visibleColumns;
  const n = columns.length;
  const widths: number[] = new Array(n);
  const pins: PinPosition[] = new Array(n);
  const stickyLeft: number[] = new Array(n).fill(0);
  const stickyRight: number[] = new Array(n).fill(0);
  const centerOffsets: number[] = new Array(n).fill(0);
  dragRight = dragRight && hasRowDrag;
  selectRight = selectRight && hasRowSelect;
  const rowNumberStart = (hasRowDrag && !dragRight ? dragWidth : 0) + (hasRowSelect && !selectRight ? selectWidth : 0);
  const trailing = (dragRight ? dragWidth : 0) + (selectRight ? selectWidth : 0);
  const leading = rowNumberStart + rowNumberWidth;

  let leftCount = 0;
  let centerEnd = n;
  let leftWidth = 0;
  let centerWidth = 0;
  let rightWidth = 0;

  for (let i = 0; i < n; i++) {
    const col = columns[i];
    const explicit = state.pinnedColumns[col.key];
    const pin = explicit !== undefined ? explicit : col.pinned ?? null;
    const w =
      state.resolvedWidths[col.key] ?? state.columnWidths[col.key] ?? col.width ?? defaultWidth;
    widths[i] = w;
    pins[i] = pin;
    if (pin === 'left') {
      stickyLeft[i] = leading + leftWidth;
      leftWidth += w;
      leftCount = i + 1;
    } else if (pin === 'right') {
      if (centerEnd === n) centerEnd = i;
      rightWidth += w;
    } else {
      centerOffsets[i] = centerWidth;
      centerWidth += w;
    }
  }

  let acc = trailing;
  for (let i = n - 1; i >= centerEnd; i--) {
    stickyRight[i] = acc;
    acc += widths[i];
  }

  // A pinned area wider than its cap takes the cap, and its columns scroll inside it
  if (pinCaps?.left !== undefined) leftWidth = Math.min(leftWidth, pinCaps.left);
  if (pinCaps?.right !== undefined) rightWidth = Math.min(rightWidth, pinCaps.right);

  return {
    columns,
    widths,
    pins,
    leftCount,
    centerEnd,
    stickyLeft,
    stickyRight,
    centerOffsets,
    leading,
    leftWidth,
    centerWidth,
    rightWidth,
    totalWidth: leading + leftWidth + centerWidth + rightWidth + trailing,
    hasRowDrag,
    dragWidth,
    selectWidth,
    hasRowSelect,
    dragRight,
    selectRight,
    trailing,
    rowNumberWidth,
    rowNumberStart,
    selectsRows,
    bandRows: groupDepth(columns),
  };
}

/** Half-open range [start, end) of center columns intersecting the viewport, with overscan. */
export function computeCenterColumnRange<T>(
  layout: ColumnLayout<T>,
  scrollLeft: number,
  viewportWidth: number,
  overscan = 2
): [number, number] {
  const first = layout.leftCount;
  const last = layout.centerEnd;
  if (last <= first) return [first, first];
  const visibleWidth = Math.max(
    0,
    viewportWidth - layout.leading - layout.leftWidth - layout.rightWidth
  );
  const from = scrollLeft;
  const to = scrollLeft + visibleWidth;

  // Binary search for the first column whose right edge passes `from`
  let lo = first;
  let hi = last - 1;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (layout.centerOffsets[mid] + layout.widths[mid] <= from) lo = mid + 1;
    else hi = mid;
  }
  let end = lo;
  while (end < last && layout.centerOffsets[end] < to) end++;
  return [Math.max(first, lo - overscan), Math.min(last, end + overscan)];
}

/**
 * The first centre column to draw in a row when cell spans are present. A cell that starts before `start` but
 * reaches into the range is drawn too, so column virtualisation stays on. `maxColSpan` bounds the look back.
 */
export function spanAwareStart(
  start: number,
  floor: number,
  rowIndex: number,
  maxColSpan: number,
  getSpan: (rowIndex: number, colIndex: number) => { colSpan: number; covered: boolean } | undefined
): number {
  for (let ci = Math.max(floor, start - maxColSpan + 1); ci < start; ci++) {
    const span = getSpan(rowIndex, ci);
    if (span && !span.covered && ci + span.colSpan > start) return ci;
  }
  return start;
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

/**
 * Compact description of how the selection crosses one row, for example
 * "2-5-10;7-7-11". Each segment is `c0-c1-flags` where flags mark the range's
 * top and bottom edge. Rows only re-render when this string changes.
 */
export function rowRangeKey(rects: NormalizedRect[], rowIndex: number): string {
  let key = '';
  for (let i = 0; i < rects.length; i++) {
    const r = rects[i];
    if (rowIndex < r.r0 || rowIndex > r.r1) continue;
    if (key) key += ';';
    key += `${r.c0}-${r.c1}-${rowIndex === r.r0 ? 1 : 0}${rowIndex === r.r1 ? 1 : 0}`;
  }
  return key;
}

export interface RowRangeSegment {
  c0: number;
  c1: number;
  top: boolean;
  bottom: boolean;
}

export function parseRowRangeKey(key: string): RowRangeSegment[] {
  if (!key) return [];
  return key.split(';').map((part) => {
    const [c0, c1, flags] = part.split('-');
    return { c0: Number(c0), c1: Number(c1), top: flags[0] === '1', bottom: flags[1] === '1' };
  });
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
