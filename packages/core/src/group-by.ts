import { toWallClockMs } from './dates.js';
import type { ColumnDef, GridRow } from './types.js';

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * The value a row is grouped by when its column has `groupBy`. A function is called with the cell
 * value and the row. `'year'`, `'quarter'` and `'month'` read a date and give `2024`, `2024 Q1`
 * and `2024-03`, which sort in time order as text. A value that is not a date gives `null`, the blank group.
 */
export function groupByValue<T>(groupBy: NonNullable<ColumnDef<T>['groupBy']>, value: unknown, row: GridRow<T>): unknown {
  if (typeof groupBy === 'function') return groupBy(value, row);
  const ms = toWallClockMs(value);
  if (ms === null) return null;
  const d = new Date(ms);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth();
  if (groupBy === 'year') return String(year);
  if (groupBy === 'quarter') return `${year} Q${Math.floor(month / 3) + 1}`;
  return `${year}-${pad(month + 1)}`;
}
