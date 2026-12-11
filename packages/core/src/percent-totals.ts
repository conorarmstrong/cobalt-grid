import type { ColumnDef } from './types.js';

/**
 * A group's total as text in percent of a whole, for a column with `totalAs`. `own` and `whole` are
 * the group's aggregate and the aggregate of the whole it is compared to, worked out with the same
 * function. Null when either is not a number or the whole is zero.
 */
export function percentOfWhole<T>(own: unknown, whole: unknown, column: ColumnDef<T>): string | null {
  const a = typeof own === 'number' ? own : Number.NaN;
  const b = typeof whole === 'number' ? whole : Number.NaN;
  if (!Number.isFinite(a) || !Number.isFinite(b) || b === 0) return null;
  try {
    return new Intl.NumberFormat(column.locale, { style: 'percent', maximumFractionDigits: column.decimals ?? 1 }).format(a / b);
  } catch {
    return `${((a / b) * 100).toFixed(column.decimals ?? 1)}%`;
  }
}
