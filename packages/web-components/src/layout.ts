import type { ColumnDef, GridState, PinPosition } from '@cobalt-grid/core';

/**
 * Browsers cap element height (Firefox near 17.8M px, Chrome and Safari near 33.5M px).
 * Past this size the body keeps a fixed-height canvas and maps the scrollbar onto the
 * full virtual height. Same limits as the React grid.
 */
export const MAX_CANVAS_HEIGHT = 10_000_000;

/**
 * The canvas limit at a zoom. Zooming in makes the canvas larger to the browser, so it gets fewer
 * pixels. In Firefox a sticky header in a zoomed element stops near 8.9M px.
 */
export function maxCanvasHeight(zoom: number): number {
  return zoom > 1 ? Math.round(8_000_000 / zoom) : MAX_CANVAS_HEIGHT;
}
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

// ==================== Right-to-left ====================
// The same rules as the React grid's layout.ts. Core has no DOM, so these stay with the element.

export type GridDirection = 'ltr' | 'rtl';

/** How a browser reports `scrollLeft` in a right-to-left scroller. `negative` is the specification. */
export type RtlScrollType = 'negative' | 'positive-from-end' | 'positive-from-start';

let cachedRtlScrollType: RtlScrollType | null = null;

/** Probes the browser once. Environments with no layout report the specified behaviour. */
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

/** Distance scrolled from the start edge, never negative, whichever way the browser reports it. */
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
