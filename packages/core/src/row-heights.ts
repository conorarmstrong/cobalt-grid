import type { ColumnDef } from './types.js';

// The rules that tell whether a column takes part. What measures and keeps the heights is in `row-heights-measure.ts`, which a grid
// loads only when it measures, so the rules the first draw reads stay small.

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

