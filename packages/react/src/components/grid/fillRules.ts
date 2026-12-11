import type { CellRange, ColumnDef, FillDirection, GridRow } from '@cobalt-grid/core';
import type { NormalizedRect } from './layout.js';

/** What `fillOperation` is given for each cell the fill may write. */
export interface FillOperationParams<T = Record<string, unknown>> {
  /** The raw values of the source cells in the line of this cell, from the first to the last. Formulas are text starting with `=`. */
  values: unknown[];
  /** The place of this cell along the fill, counted from the first source cell: `-1` is the cell before it, `values.length` the one after the last */
  index: number;
  direction: FillDirection;
  /** The row the cell is in, as it is now */
  row: GridRow<T>;
  column: ColumnDef<T>;
  rowIndex: number;
  colIndex: number;
}

const cell = (rowIndex: number, colIndex: number) => ({ rowIndex, colIndex });

/**
 * Ctrl+D fills the selected block down from its first row, Ctrl+R right from its first column.
 * With Shift they fill up from the last row and left from the last column. Null when the block
 * has only one row, or one column, along that way.
 */
export function fillFromEdge(n: NormalizedRect, direction: FillDirection): { source: CellRange; target: CellRange } | null {
  const target: CellRange = { start: cell(n.r0, n.c0), end: cell(n.r1, n.c1) };
  switch (direction) {
    case 'down':
      return n.r1 > n.r0 ? { source: { start: cell(n.r0, n.c0), end: cell(n.r0, n.c1) }, target } : null;
    case 'up':
      return n.r1 > n.r0 ? { source: { start: cell(n.r1, n.c0), end: cell(n.r1, n.c1) }, target } : null;
    case 'right':
      return n.c1 > n.c0 ? { source: { start: cell(n.r0, n.c0), end: cell(n.r1, n.c0) }, target } : null;
    case 'left':
      return n.c1 > n.c0 ? { source: { start: cell(n.r0, n.c1), end: cell(n.r1, n.c1) }, target } : null;
  }
}

const blank = (v: unknown) => v === null || v === undefined || v === '';

/**
 * Double-clicking the fill handle fills down as far as the data beside the block goes: the run of
 * filled cells in the column to its left, else the one to its right, that starts on the row below it.
 * Null when there is no such run. `at` returns what a cell holds, or `undefined` outside the rows.
 */
export function fillDownExtent(
  n: NormalizedRect,
  columnCount: number,
  at: (rowIndex: number, colIndex: number) => unknown
): { source: CellRange; target: CellRange } | null {
  for (const c of [n.c0 - 1, n.c1 + 1]) {
    if (c < 0 || c >= columnCount || blank(at(n.r1 + 1, c))) continue;
    let end = n.r1 + 1;
    while (!blank(at(end + 1, c))) end++;
    return {
      source: { start: cell(n.r0, n.c0), end: cell(n.r1, n.c1) },
      target: { start: cell(n.r0, n.c0), end: cell(end, n.c1) },
    };
  }
  return null;
}
