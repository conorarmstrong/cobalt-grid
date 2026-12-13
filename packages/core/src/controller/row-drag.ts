import type { RowDropPosition } from '../types.js';

/**
 * Where a drop lands in a row, from how far down the row the pointer is (0 at the top edge, 1 at the bottom).
 * `inside` is true when the row can take the dropped rows as children, which makes the middle half of the row a drop into it.
 */
export function rowDropPosition(frac: number, inside: boolean): RowDropPosition | 'inside' {
  if (inside) return frac < 0.25 ? 'before' : frac > 0.75 ? 'after' : 'inside';
  return frac < 0.5 ? 'before' : 'after';
}

/** How far down a row of `height` a pointer at `offset` from its top is. Past either edge counts as that edge. */
export function rowFraction(offset: number, height: number): number {
  return height > 0 ? Math.min(1, Math.max(0, offset / height)) : offset < 0 ? 0 : 1;
}
