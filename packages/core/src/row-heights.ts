import type { ColumnDef, ColumnKey, GridRow, RowId } from './types.js';
import { getCellValue } from './data-pipeline.js';

/**
 * A column takes part in automatic row height when it opts in with `autoHeight`, or when
 * the grid-level `autoHeight` option is on and the column wraps its text. A column that sets
 * `wrapText: false` never takes part.
 */
export function isAutoHeightColumn<T>(column: ColumnDef<T>, gridAutoHeight = false): boolean {
  if (column.wrapText === false) return false;
  if (column.autoHeight !== undefined) return column.autoHeight;
  return gridAutoHeight && column.wrapText === true;
}

/** A column wraps its text when `wrapText` is set, or when it is an auto-height column. */
export function isWrapColumn<T>(column: ColumnDef<T>): boolean {
  return column.wrapText === undefined ? column.autoHeight === true : column.wrapText;
}

/** The text that decides a row's measured height: the values of its auto-height columns. */
export function rowValueSignature<T>(row: GridRow<T>, columns: ColumnDef<T>[]): string {
  let out = '';
  for (let i = 0; i < columns.length; i++) {
    const v = getCellValue(row, columns[i]);
    out += (i > 0 ? '\u0001' : '') + (v === null || v === undefined ? '' : String(v));
  }
  return out;
}

interface HeightEntry {
  layout: string;
  values: string;
  columns: Map<ColumnKey, number>;
  height: number;
}

/**
 * Measured row heights, keyed by row id. An entry is fresh while the layout signature (column
 * widths, font) and the row's value signature both match. A stale entry still answers `get`,
 * so it serves as the estimate until the row is measured again.
 */
export class RowHeightCache {
  #entries = new Map<RowId, HeightEntry>();
  #layout = '';

  readonly #maxEntries;

  constructor(maxEntries = 100_000) {
    this.#maxEntries = maxEntries;
  }

  /** Set what the current layout looks like. Entries measured under another one go stale. */
  public setLayoutSignature(signature: string): void {
    this.#layout = signature;
  }

  public getLayoutSignature(): string {
    return this.#layout;
  }

  /** The cached height, fresh or stale. */
  public get(rowId: RowId): number | undefined {
    return this.#entries.get(rowId)?.height;
  }

  /** True when the row was measured under the current layout with these values. */
  public isFresh(rowId: RowId, valueSignature: string): boolean {
    const e = this.#entries.get(rowId);
    return e !== undefined && e.layout === this.#layout && e.values === valueSignature;
  }

  /**
   * Record measured heights for some of a row's columns. A fresh entry keeps the columns it
   * already has, so columns measured as they scroll into view add up. The row height is the
   * tallest column, never below `minHeight`. Returns true when the row height changed.
   */
  public record(
    rowId: RowId,
    heights: ReadonlyMap<ColumnKey, number>,
    valueSignature: string,
    minHeight: number
  ): boolean {
    const prev = this.#entries.get(rowId);
    const keep = prev !== undefined && prev.layout === this.#layout && prev.values === valueSignature;
    const columns = keep ? new Map(prev.columns) : new Map<ColumnKey, number>();
    for (const [k, h] of heights) columns.set(k, h);
    let height = minHeight;
    for (const h of columns.values()) if (h > height) height = h;
    height = Math.ceil(height);
    this.#entries.delete(rowId);
    this.#entries.set(rowId, { layout: this.#layout, values: valueSignature, columns, height });
    if (this.#entries.size > this.#maxEntries) {
      const oldest = this.#entries.keys().next().value;
      if (oldest !== undefined) this.#entries.delete(oldest);
    }
    return prev?.height !== height;
  }

  public delete(rowId: RowId): void {
    this.#entries.delete(rowId);
  }

  public clear(): void {
    this.#entries.clear();
  }

  public get size(): number {
    return this.#entries.size;
  }
}

/**
 * Map a virtual scroll position to a real `scrollTop`. Past `maxCanvas` the grid uses a
 * fixed-height canvas, and the scrollbar position maps onto the whole virtual height.
 */
export function virtualToScrollTop(
  virtualTop: number,
  totalHeight: number,
  bodyHeight: number,
  maxCanvas: number
): number {
  if (totalHeight <= maxCanvas) return virtualTop;
  const maxScroll = Math.max(1, maxCanvas - bodyHeight);
  const ratio = (totalHeight - bodyHeight) / maxScroll;
  return Math.min(virtualTop / ratio, maxScroll);
}

/** The inverse of `virtualToScrollTop`. */
export function scrollTopToVirtual(
  scrollTop: number,
  totalHeight: number,
  bodyHeight: number,
  maxCanvas: number
): number {
  if (totalHeight <= maxCanvas) return scrollTop;
  const maxScroll = Math.max(1, maxCanvas - bodyHeight);
  const ratio = (totalHeight - bodyHeight) / maxScroll;
  return Math.min(scrollTop, maxScroll) * ratio;
}
