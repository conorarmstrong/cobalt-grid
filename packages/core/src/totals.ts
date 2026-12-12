import type { GridRow, TotalsPosition } from './types.js';

/**
 * Put the grand totals row into a list of pinned rows, or take it out. A row already there
 * from an earlier pass is replaced. Returns the same array when nothing changes.
 */
export function withGrandTotal<T>(rows: GridRow<T>[], total: GridRow<T> | null, at: TotalsPosition): GridRow<T>[] {
  const had = rows.find((r) => r.total === 'grand') ?? null;
  if (had === total) return rows;
  const rest = rows.filter((r) => r.total !== 'grand');
  if (!total) return rest;
  return at === 'top' ? [total, ...rest] : [...rest, total];
}
