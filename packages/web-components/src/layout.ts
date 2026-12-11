import type { ColumnDef, GridState, PinPosition } from '@cobalt-grid/core';
import { maxCanvasHeight, SCALE_REBASE_STEP } from '@cobalt-grid/core/internal';

export {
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

export interface Rect {
  r0: number;
  r1: number;
  c0: number;
  c1: number;
}

// ==================== Right-to-left ====================
export type GridDirection = 'ltr' | 'rtl';

/** Resolves a `dir` value against the direction found in the surroundings. */
export function resolveDirection(value: string | null | undefined, inherited: string | null | undefined): GridDirection {
  if (value === 'rtl' || value === 'ltr') return value;
  return inherited === 'rtl' ? 'rtl' : 'ltr';
}

/** Which way a physical arrow key moves along the column axis: 1 towards the end, -1 towards the start, 0 for other keys. */
export function columnStepForKey(key: string, rtl: boolean): 1 | -1 | 0 {
  if (key !== 'ArrowLeft' && key !== 'ArrowRight') return 0;
  return (key === 'ArrowRight') !== rtl ? 1 : -1;
}
