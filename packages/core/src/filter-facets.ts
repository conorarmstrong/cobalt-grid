import { filterValueKey, getCellValue, type FilterRowsOptions, type QuickSearchCache } from './data-pipeline.js';
import { applyFilters } from './filter-compile.js';
import { toISODate } from './dates.js';
import type { ColumnDef, ColumnFilter, CompoundFilter, GridRow } from './types.js';

/** What a column holds among the rows its own filter is not hiding. See `GridEngine.getFilterFacets`. */
export interface FilterFacets {
  /** Rows per value, by the key a set filter compares. Blank cells are counted under `null`. */
  counts: Map<unknown, number>;
  /** The smallest and largest number, or `yyyy-mm-dd` day for a date column. Null when there is none. */
  min: number | string | null;
  max: number | string | null;
}

const NUMERIC = new Set(['number', 'currency', 'percent', 'rating', 'progress']);

/** Counts and range of one column over the rows that pass every other filter, quick search and your own test. */
export function computeFacets<T>(
  rawRows: GridRow<T>[],
  columns: ColumnDef<T>[],
  filters: ColumnFilter[],
  compound: CompoundFilter | null,
  quickSearch: string,
  options: FilterRowsOptions<T> | undefined,
  column: ColumnDef<T>,
  searchCache?: QuickSearchCache
): FilterFacets {
  // A masked column never shows its values, so it has none to count
  if (column.dataType === 'masked') return { counts: new Map(), min: null, max: null };
  const others = filters.filter((f) => f.colKey !== column.key);
  const rows = applyFilters(rawRows, columns, others, compound, quickSearch, searchCache, options);
  const counts = new Map<unknown, number>();
  const numeric = NUMERIC.has(column.dataType ?? '');
  const date = column.dataType === 'date';
  let min: number | string | null = null;
  let max: number | string | null = null;
  const customBlank = column.isBlank ?? column.filterParams?.isBlank ?? options?.isBlank;
  for (let i = 0; i < rows.length; i++) {
    const v = getCellValue(rows[i], column);
    const blank = customBlank
      ? customBlank(v)
      : v === null || v === undefined || v === '' || v !== v;
    const key = blank ? null : filterValueKey(v, column);
    counts.set(key, (counts.get(key) ?? 0) + 1);
    if (blank) continue;
    const n = numeric ? (typeof v === 'number' ? v : Number(v)) : date ? toISODate(v) : null;
    if (n === null || (typeof n === 'number' && Number.isNaN(n))) continue;
    if (min === null || n < min) min = n;
    if (max === null || n > max) max = n;
  }
  return { counts, min, max };
}
