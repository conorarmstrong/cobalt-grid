import type { ColumnDef, GridState, PinPosition } from '@cobalt-grid/core';

/**
 * Browsers cap element height (Firefox near 17.8M px, Chrome and Safari near 33.5M px).
 * Past this size the body keeps a fixed-height canvas and maps the scrollbar onto the
 * full virtual height. Same limits as the React grid.
 */
export const MAX_CANVAS_HEIGHT = 10_000_000;
/** Scaled mode re-bases row offsets in steps of this many pixels. */
export const SCALE_REBASE_STEP = 200_000;
/** A viewport is never measured larger than this, so a missing height cannot render every row. */
export const MAX_VIEWPORT_PX = 8192;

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

export function computeLayout<T>(state: GridState<T>, defaultWidth: number): GridLayout<T> {
  const cols: ColInfo<T>[] = [];
  const left: ColInfo<T>[] = [];
  const center: ColInfo<T>[] = [];
  const right: ColInfo<T>[] = [];
  let leftWidth = 0;
  let centerWidth = 0;
  let rightWidth = 0;
  state.visibleColumns.forEach((col, ci) => {
    const explicit = state.pinnedColumns[col.key];
    const pin = explicit !== undefined ? explicit : col.pinned ?? null;
    const width = state.resolvedWidths[col.key] ?? state.columnWidths[col.key] ?? col.width ?? defaultWidth;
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
export function computeRowScale(totalRowsHeight: number, bodyHeight: number, scrollTop: number): RowScale {
  const scaled = totalRowsHeight > MAX_CANVAS_HEIGHT;
  const canvasHeight = scaled ? MAX_CANVAS_HEIGHT : totalRowsHeight;
  const maxScrollTop = Math.max(1, canvasHeight - bodyHeight);
  const ratio = scaled ? (totalRowsHeight - bodyHeight) / maxScrollTop : 1;
  const clamped = Math.min(scrollTop, maxScrollTop);
  const virtualTop = scaled ? clamped * ratio : scrollTop;
  const rebase = scaled ? Math.floor(virtualTop / SCALE_REBASE_STEP) * SCALE_REBASE_STEP : 0;
  const shift = scaled ? rebase - virtualTop + clamped : 0;
  return { scaled, canvasHeight, virtualTop, rebase, shift, ratio };
}

export function isNumericColumn<T>(col: ColumnDef<T>): boolean {
  return col.dataType === 'number' || col.dataType === 'currency' || col.dataType === 'percent';
}

export function resolveFilterType<T>(col: ColumnDef<T>): 'text' | 'number' | 'date' | 'set' {
  if (col.filterType) return col.filterType;
  if (isNumericColumn(col) || col.dataType === 'rating' || col.dataType === 'progress') return 'number';
  if (col.dataType === 'date') return 'date';
  if (col.dataType === 'badge' || col.dataType === 'select' || col.dataType === 'boolean') return 'set';
  return 'text';
}

export interface Rect {
  r0: number;
  r1: number;
  c0: number;
  c1: number;
}
