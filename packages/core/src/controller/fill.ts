import type { CellRange } from '../types.js';
import type { FillDirection } from '../smart-fill.js';

/** The edges of a block of cells, both ends included */
export interface FillRect {
  r0: number;
  r1: number;
  c0: number;
  c1: number;
}

/**
 * The block a fill drag covers when the pointer is over cell (`ri`, `ci`): the source block grown along the axis the pointer
 * is further from it, as a spreadsheet does. Over the block itself it is the block.
 */
export function fillDragRect(src: FillRect, ri: number, ci: number): FillRect {
  const dRow = ri < src.r0 ? src.r0 - ri : ri > src.r1 ? ri - src.r1 : 0;
  const dCol = ci < src.c0 ? src.c0 - ci : ci > src.c1 ? ci - src.c1 : 0;
  if (dRow >= dCol) return { r0: Math.min(src.r0, ri), r1: Math.max(src.r1, ri), c0: src.c0, c1: src.c1 };
  return { r0: src.r0, r1: src.r1, c0: Math.min(src.c0, ci), c1: Math.max(src.c1, ci) };
}

export const rectToRange = (r: FillRect): CellRange => ({ start: { rowIndex: r.r0, colIndex: r.c0 }, end: { rowIndex: r.r1, colIndex: r.c1 } });

export const sameRect = (a: FillRect, b: FillRect): boolean => a.r0 === b.r0 && a.r1 === b.r1 && a.c0 === b.c0 && a.c1 === b.c1;

/**
 * Ctrl+D fills a block down from its first row, and the fill entries of the cell menu do the same for every way: down from the
 * first row, up from the last, right from the first column and left from the last. Null when the block has only one row, or one
 * column, along that way.
 */
export function fillFromEdge(n: FillRect, direction: FillDirection): { source: CellRange; target: CellRange } | null {
  const cell = (rowIndex: number, colIndex: number) => ({ rowIndex, colIndex });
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
