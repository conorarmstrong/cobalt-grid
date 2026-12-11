import { groupDepth, type CellRange, type ColumnDef, type GridState, type PinPosition } from '@cobalt-grid/core';

/** Width of the leading utility columns */
export const ROW_DRAG_WIDTH = 30;
export const ROW_SELECT_WIDTH = 38;
/** Width of the row number column when `rowNumbers` gives none */
export const ROW_NUMBER_WIDTH = 48;

/**
 * Browsers cap element height (Firefox near 17.8M px, Chrome and Safari near
 * 33.5M px). Past this size the grid keeps a fixed-height canvas and maps the
 * scrollbar position onto the full virtual height.
 */
export const MAX_CANVAS_HEIGHT = 10_000_000;

/**
 * The canvas limit at a zoom. Zooming in makes the canvas larger to the browser, so it gets fewer
 * pixels. In Firefox a sticky header in a zoomed element stops near 8.9M px.
 */
export function maxCanvasHeight(zoom: number): number {
  return zoom > 1 ? Math.round(8_000_000 / zoom) : MAX_CANVAS_HEIGHT;
}
/** Scaled mode re-bases row offsets in steps of this many pixels */
export const SCALE_REBASE_STEP = 200_000;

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
  leftWidth: number;
  centerWidth: number;
  rightWidth: number;
  totalWidth: number;
  hasRowDrag: boolean;
  /** The checkbox column is drawn */
  hasRowSelect: boolean;
  /** Width of the row number column, 0 when there is none. It sits after the drag and checkbox columns. */
  rowNumberWidth: number;
  /** Distance from the start edge to the row number column */
  rowNumberStart: number;
  /** Rows can be selected, by checkbox or by click. Rows then carry `aria-selected`. */
  selectsRows: boolean;
  /** Rows of group headers above the column names. 0 when no column is in a group. */
  bandRows: number;
}

export function computeColumnLayout<T>(
  state: GridState<T>,
  defaultWidth: number,
  hasRowDrag: boolean,
  hasRowSelect: boolean,
  rowNumberWidth = 0,
  selectsRows = hasRowSelect
): ColumnLayout<T> {
  const columns = state.visibleColumns;
  const n = columns.length;
  const widths: number[] = new Array(n);
  const pins: PinPosition[] = new Array(n);
  const stickyLeft: number[] = new Array(n).fill(0);
  const stickyRight: number[] = new Array(n).fill(0);
  const centerOffsets: number[] = new Array(n).fill(0);
  const rowNumberStart = (hasRowDrag ? ROW_DRAG_WIDTH : 0) + (hasRowSelect ? ROW_SELECT_WIDTH : 0);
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

  let acc = 0;
  for (let i = n - 1; i >= centerEnd; i--) {
    stickyRight[i] = acc;
    acc += widths[i];
  }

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
    totalWidth: leading + leftWidth + centerWidth + rightWidth,
    hasRowDrag,
    hasRowSelect,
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

export function isNumericColumn<T>(col: ColumnDef<T>): boolean {
  return col.dataType === 'number' || col.dataType === 'currency' || col.dataType === 'percent';
}

export function resolveFilterType<T>(col: ColumnDef<T>): 'text' | 'number' | 'date' | 'set' {
  if (col.filterType) return col.filterType;
  if (isNumericColumn(col) || col.dataType === 'rating' || col.dataType === 'progress') {
    return 'number';
  }
  if (col.dataType === 'date' || col.dataType === 'datetime' || col.dataType === 'time') return 'date';
  if (col.dataType === 'bigint') return 'number';
  if (col.dataType === 'badge' || col.dataType === 'select' || col.dataType === 'boolean') {
    return 'set';
  }
  return 'text';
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
 * How a browser reports `scrollLeft` in a right-to-left scroller.
 * `negative`: 0 at the start (right) edge, negative towards the end (the spec, all modern engines).
 * `positive-from-end`: 0 at the end (left) edge, growing towards the start (old Chrome).
 * `positive-from-start`: 0 at the start edge, growing towards the end (old Edge and IE).
 */
export type RtlScrollType = 'negative' | 'positive-from-end' | 'positive-from-start';

let cachedRtlScrollType: RtlScrollType | null = null;

/** Probes the browser once. Environments with no layout (jsdom) report the spec behaviour. */
export function detectRtlScrollType(): RtlScrollType {
  if (cachedRtlScrollType) return cachedRtlScrollType;
  let type: RtlScrollType = 'negative';
  if (typeof document !== 'undefined' && document.body) {
    const outer = document.createElement('div');
    outer.dir = 'rtl';
    outer.style.cssText = 'position:absolute;top:-9999px;width:4px;height:1px;overflow:scroll;visibility:hidden';
    const inner = document.createElement('div');
    inner.style.cssText = 'width:8px;height:1px';
    outer.appendChild(inner);
    document.body.appendChild(outer);
    if (outer.scrollWidth > outer.clientWidth) {
      if (outer.scrollLeft > 0) {
        type = 'positive-from-end';
      } else {
        outer.scrollLeft = 1;
        type = outer.scrollLeft === 0 ? 'negative' : 'positive-from-start';
      }
    }
    document.body.removeChild(outer);
  }
  cachedRtlScrollType = type;
  return type;
}

export interface ScrollMetrics {
  scrollWidth: number;
  clientWidth: number;
}

/**
 * Distance scrolled from the start edge, never negative. In left-to-right this
 * is `scrollLeft`. In right-to-left the browser differences are removed, so the
 * column maths treats both directions the same way.
 */
export function toLogicalScrollLeft(
  scrollLeft: number,
  rtl: boolean,
  metrics: ScrollMetrics,
  type: RtlScrollType = detectRtlScrollType()
): number {
  if (!rtl) return scrollLeft;
  let v: number;
  if (type === 'negative') v = -scrollLeft;
  else if (type === 'positive-from-end') v = metrics.scrollWidth - metrics.clientWidth - scrollLeft;
  else v = scrollLeft;
  return Math.max(0, v);
}

/** Inverse of `toLogicalScrollLeft`: the value to assign to `scrollLeft`. */
export function toNativeScrollLeft(
  logical: number,
  rtl: boolean,
  metrics: ScrollMetrics,
  type: RtlScrollType = detectRtlScrollType()
): number {
  if (!rtl) return logical;
  if (type === 'negative') return logical === 0 ? 0 : -logical;
  if (type === 'positive-from-end') return metrics.scrollWidth - metrics.clientWidth - logical;
  return logical;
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

/** Which way a physical arrow key moves along the column axis: 1 towards the end, -1 towards the start, 0 for other keys. */
export function columnStepForKey(key: string, rtl: boolean): 1 | -1 | 0 {
  if (key !== 'ArrowLeft' && key !== 'ArrowRight') return 0;
  return (key === 'ArrowRight') !== rtl ? 1 : -1;
}

/**
 * Whether a pointer at `clientX` is on the start half of a cell with the given
 * box. That is the left half in left-to-right and the right half in right-to-left.
 */
export function isStartHalf(clientX: number, rect: { left: number; width: number }, rtl: boolean): boolean {
  const leftHalf = clientX < rect.left + rect.width / 2;
  return rtl ? !leftHalf : leftHalf;
}
