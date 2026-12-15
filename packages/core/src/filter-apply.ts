import { readBigInt } from './rich-types.js';
import { assertOptionsObject } from './internal/options-guard.js';
import { regexRefusal, type RegexRefusal } from './regex-safety.js';
import { isRelativeDate, type FilterEnv } from './filter-match.js';
import { applyFilters, compileColumnFilter, filterComparable, isBigIntFilterColumn } from './filter-compile.js';
import { customOperator, filterConditions, FILTER_OPERATORS, COMPONENT_FILTER_OPERATOR, type FilterProblem, type FilterQuery, type FilterRowsOptions } from './data-pipeline.js';
import type { ColumnDef, ColumnFilter, CompoundFilter, GridRow } from './types.js';

// The filter code the first load runs is in `filter-compile.ts`. The checks and the one-row forms are here, which only lazy parts and apps use.
export { applyFilters, compileColumnFilter, foldCase } from './filter-compile.js';
export { regexRefusal } from './regex-safety.js';

/**
 * Says why a filter would do nothing useful, or null when it is fine. It never throws.
 * An unknown column or operator matches every row. A refused or invalid regex and a
 * `between` with a bound that cannot be read match no rows.
 */
export function validateFilter<T>(filter: ColumnFilter, columns: ReadonlyArray<ColumnDef<T>>): FilterProblem | null {
  if (!columns.some((c) => c.key === filter.colKey)) return 'unknownColumn';
  const parts = filterConditions(filter);
  if (!parts) return 'unknownOperator';
  for (const part of parts) {
    const problem = validateCondition(part, columns);
    if (problem) return problem;
  }
  return null;
}

function validateCondition<T>(filter: ColumnFilter, columns: ReadonlyArray<ColumnDef<T>>): FilterProblem | null {
  const column = columns.find((c) => c.key === filter.colKey);
  if (!column) return 'unknownColumn';
  if (customOperator(column, filter.operator)) return null;
  if (filter.operator === COMPONENT_FILTER_OPERATOR && column.filterTest) return null;
  if (!FILTER_OPERATORS.has(filter.operator)) return 'unknownOperator';
  if (filter.operator === 'regex') {
    const pattern = String(filter.value ?? '');
    try {
      new RegExp(pattern);
    } catch {
      return 'invalidRegex';
    }
    const refused: RegexRefusal | null = regexRefusal(pattern);
    if (refused) return refused;
  }
  if (filter.operator === 'relative' && !isRelativeDate(filter.value)) return 'unknownRelativeDate';
  if (filter.operator === 'between') {
    if (isBigIntFilterColumn(column)) {
      if (readBigInt(filter.value, column.locale) === null || readBigInt(filter.valueTo, column.locale) === null) {
        return 'unreadableBetween';
      }
    } else {
      const comparable = filterComparable(filter, column);
      const validBound = (v: unknown) => typeof v === 'bigint' || comparable(v) !== null;
      if (!validBound(filter.value) || !validBound(filter.valueTo)) return 'unreadableBetween';
    }
  }
  return null;
}

/**
 * Compiles a column filter into a reusable row predicate. All per-filter work
 * (lower-casing, number parsing, regex construction, set building) happens once
 * here instead of once per row.
 */

export function evaluateColumnFilter<T = Record<string, unknown>>(
  row: GridRow<T>,
  filter: ColumnFilter,
  columnMap: Map<string, ColumnDef<T>>,
  env?: FilterEnv
): boolean {
  return compileColumnFilter(filter, columnMap.get(filter.colKey), env)(row);
}


export function evaluateCompoundFilter<T = Record<string, unknown>>(
  row: GridRow<T>,
  compound: CompoundFilter,
  columnMap: Map<string, ColumnDef<T>>,
  env?: FilterEnv
): boolean {
  if (compound.conditions.length === 0) return true;
  if (compound.logic === 'AND') {
    return compound.conditions.every((cond) =>
      'logic' in cond
        ? evaluateCompoundFilter(row, cond, columnMap, env)
        : evaluateColumnFilter(row, cond, columnMap, env)
    );
  }
  return compound.conditions.some((cond) =>
    'logic' in cond
      ? evaluateCompoundFilter(row, cond, columnMap, env)
      : evaluateColumnFilter(row, cond, columnMap, env)
  );
}

/**
 * Filters rows by quickSearch (global full-text across all columns),
 * per-column filters, and optional compound AND/OR filter tree.
 * Pass a `searchCache` to make repeated quick searches (typing) near-instant.
 * The engines call this one. `filterRows` is the public form of it.
 */

export function filterRows<T = Record<string, unknown>>(
  rows: GridRow<T>[],
  columns: ColumnDef<T>[],
  query: FilterQuery,
  options?: FilterRowsOptions<T>
): GridRow<T>[] {
  assertOptionsObject(query, 'filterRows(rows, columns, { filters, compoundFilter, quickSearch }, options?)');
  return applyFilters(
    rows,
    columns,
    query.filters ?? [],
    query.compoundFilter ?? null,
    query.quickSearch ?? '',
    undefined,
    options
  );
}
