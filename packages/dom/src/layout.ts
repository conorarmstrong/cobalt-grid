import { groupDepth, type ColumnDef, type GridState, type PinPosition } from '@cobalt-grid/core';
import { maxCanvasHeight, SCALE_REBASE_STEP } from '@cobalt-grid/core/internal';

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

/** Where a column is pinned: the grid's own setting first, then the column's. */
export function columnPin<T>(state: GridState<T>, col: ColumnDef<T>): PinPosition {
  const explicit = state.pinnedColumns[col.key];
  return explicit !== undefined ? explicit : col.pinned ?? null;
}

/** The width a column draws at: a resolved width, then a dragged one, then its own, then the default. */
export function columnWidth<T>(state: GridState<T>, col: ColumnDef<T>, defaultWidth: number): number {
  return state.resolvedWidths[col.key] ?? state.columnWidths[col.key] ?? col.width ?? defaultWidth;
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
    const pin = columnPin(state, col);
    const w = columnWidth(state, col, defaultWidth);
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

export interface RowScale {
  scaled: boolean;
  canvasHeight: number;
  /** Virtual scroll offset the row virtualiser should use */
  virtualTop: number;
  /** Row offsets are drawn relative to this */
  rebase: number;
  /** translateY applied to the row container */
  shift: number;
  /** Virtual pixels per real scroll pixel */
  ratio: number;
}

/** Maps the real scrollTop onto the virtual row space, scaling when the grid is taller than a browser allows. */
export function computeRowScale(totalRowsHeight: number, bodyHeight: number, scrollTop: number, zoom = 1): RowScale {
  const maxCanvas = maxCanvasHeight(zoom);
  const scaled = totalRowsHeight > maxCanvas;
  const canvasHeight = scaled ? maxCanvas : totalRowsHeight;
  const maxScrollTop = Math.max(1, canvasHeight - bodyHeight);
  const ratio = scaled ? (totalRowsHeight - bodyHeight) / maxScrollTop : 1;
  const clamped = Math.min(scrollTop, maxScrollTop);
  const virtualTop = scaled ? clamped * ratio : scrollTop;
  const rebase = scaled ? Math.floor(virtualTop / SCALE_REBASE_STEP) * SCALE_REBASE_STEP : 0;
  const shift = scaled ? rebase - virtualTop + clamped : 0;
  return { scaled, canvasHeight, virtualTop, rebase, shift, ratio };
}

/** A column with its place in the zone it is pinned to, for renderers that draw each zone apart. */
export interface ColInfo<T> {
  col: ColumnDef<T>;
  /** Index in `visibleColumns` */
  ci: number;
  width: number;
  pin: PinPosition;
  /** Offset inside its own zone */
  offset: number;
}

export interface GridLayout<T> {
  cols: ColInfo<T>[];
  left: ColInfo<T>[];
  center: ColInfo<T>[];
  right: ColInfo<T>[];
  leftWidth: number;
  centerWidth: number;
  rightWidth: number;
  totalWidth: number;
}

/** The columns of each zone with their offset inside it. It resolves widths and pins as `computeColumnLayout` does. */
export function computeZoneLayout<T>(state: GridState<T>, defaultWidth: number): GridLayout<T> {
  const cols: ColInfo<T>[] = [];
  const left: ColInfo<T>[] = [];
  const center: ColInfo<T>[] = [];
  const right: ColInfo<T>[] = [];
  let leftWidth = 0;
  let centerWidth = 0;
  let rightWidth = 0;
  state.visibleColumns.forEach((col, ci) => {
    const pin = columnPin(state, col);
    const width = columnWidth(state, col, defaultWidth);
    const info: ColInfo<T> = { col, ci, width, pin, offset: 0 };
    if (pin === 'left') {
      info.offset = leftWidth;
      leftWidth += width;
      left.push(info);
    } else if (pin === 'right') {
      info.offset = rightWidth;
      rightWidth += width;
      right.push(info);
    } else {
      info.offset = centerWidth;
      centerWidth += width;
      center.push(info);
    }
    cols.push(info);
  });
  return { cols, left, center, right, leftWidth, centerWidth, rightWidth, totalWidth: leftWidth + centerWidth + rightWidth };
}
