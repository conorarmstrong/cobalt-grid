import { normalizeRange } from './spreadsheet-engine.js';
import type { CellRange } from './types.js';

export interface ExtractRangeValuesOptions {
  /** Optional column header labels to prepend as the first row. */
  headers?: string[];
  /** Total available rows; when provided, row indices are clamped to `[0, rowCount - 1]`. */
  rowCount?: number;
  /** Total available columns; when provided, column indices are clamped to `[0, colCount - 1]`. */
  colCount?: number;
}

/**
 * Extracts a rectangular range of cell values as a 2D array (`rows x cols`).
 * Normalizes reversed ranges and clamps to `[0, rowCount - 1]` / `[0, colCount - 1]` when bounds
 * are provided, returning `[]` if the range falls completely outside the bounds.
 */
export function extractRangeValues(
  range: CellRange,
  getValue: (rowIndex: number, colIndex: number) => unknown,
  options?: ExtractRangeValuesOptions
): unknown[][] {
  const { start, end } = range;
  if (![start.rowIndex, start.colIndex, end.rowIndex, end.colIndex].every(Number.isFinite)) return [];
  const n = normalizeRange(range);
  const rowCount = options?.rowCount;
  const colCount = options?.colCount;
  let minRow = n.minRow;
  let maxRow = n.maxRow;
  let minCol = n.minCol;
  let maxCol = n.maxCol;

  if (rowCount !== undefined) {
    if (rowCount <= 0 || maxRow < 0 || minRow >= rowCount) return [];
    minRow = Math.max(0, minRow);
    maxRow = Math.min(rowCount - 1, maxRow);
  }
  if (colCount !== undefined) {
    if (colCount <= 0 || maxCol < 0 || minCol >= colCount) return [];
    minCol = Math.max(0, minCol);
    maxCol = Math.min(colCount - 1, maxCol);
  }

  const out: unknown[][] = [];
  if (options?.headers) {
    out.push(options.headers.slice(minCol, maxCol + 1));
  }
  for (let r = minRow; r <= maxRow; r++) {
    const row: unknown[] = [];
    for (let c = minCol; c <= maxCol; c++) {
      row.push(getValue(r, c));
    }
    out.push(row);
  }
  return out;
}
