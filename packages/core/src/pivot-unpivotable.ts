import { warnOnce } from './internal/dev.js';
import type { ColumnDef, PivotConfig } from './types.js';

/** The pivot without the columns that have `pivotable: false`, which are left out with a warning in development. */
export function withoutUnpivotable<T>(pivot: PivotConfig, columns: ColumnDef<T>[]): PivotConfig {
  const barred = new Set(columns.filter((c) => c.pivotable === false).map((c) => c.key));
  if (barred.size === 0) return pivot;
  const left: string[] = [];
  const ok = (k: string): boolean => !barred.has(k.split('::')[0]) || !left.push(k);
  const next = {
    ...pivot,
    rowGroupColumns: pivot.rowGroupColumns.filter(ok),
    pivotColumns: pivot.pivotColumns.filter(ok),
    valueColumns: pivot.valueColumns.filter((v) => ok(v.colKey)),
    ...(pivot.filterColumns && { filterColumns: pivot.filterColumns.filter(ok) }),
    ...(pivot.filters && { filters: pivot.filters.filter((f) => ok(f.colKey)) }),
  };
  if (left.length === 0) return pivot;
  warnOnce(`pivotable:${left}`, `The pivot left out ${left.map((k) => `"${k}"`).join(', ')}: the column has pivotable: false.`);
  return next;
}
