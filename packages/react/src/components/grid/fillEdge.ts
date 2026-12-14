import type { CellRange, FillDirection } from '@cobalt-grid/core';
import type { NormalizedRect } from './layout.js';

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
