import { toISODate } from './dates.js';
import { isDayFirst } from './day-first.js';
import { cellText, objectText, readBigInt, readDateTime, readTime } from './rich-types.js';
import { assertOptionsObject } from './internal/options-guard.js';
import { enterprisePart } from './internal/lazy-parts.js';
import { MAX_REGEX_TEXT, regexRefusal, type RegexRefusal } from './regex-safety.js';
import {
  compareBigIntToNumber,
  compareNumericValues,
  foldAccents,
  isRelativeDate,
  isSafeIntegerBigInt,
  matchesTerms,
  parseExactBigInt,
  parseSearchTerms,
  relativeDateRange,
  resolveIsBlank,
  type FilterEnv,
} from './filter-match.js';
import { getCellValue, filterValueKey, customOperator, FILTER_OPERATORS, COMPONENT_FILTER_OPERATOR, filterConditions, type FilterProblem, type FilterQuery, type FilterRowsOptions, type QuickSearchCache, type RowPredicate } from './data-pipeline.js';
import type { ColumnDef, ColumnFilter, CompoundFilter, GridRow } from './types.js';

/** Midnight of the day a date and time falls on, in the same milliseconds. */
const dayOfMs = (ms: number): number => Math.floor(ms / 86400000) * 86400000;

/** Date-looking strings only: V8's Date.parse accepts junk like "Item 1" as a date. */
// ISO dates (2024-03-09, with optional time) and slash dates with a four-digit year
// (3/9/2024, 2024/03/09). Dotted and dashed triples such as "1.2.3" are version
// numbers or part codes far more often than dates, so they stay text.
const DATE_LIKE =
  /^\d{4}-\d{1,2}(-\d{1,2})?([T ].*)?$|^\d{1,2}\/\d{1,2}\/\d{4}([T ].*)?$|^\d{4}\/\d{1,2}\/\d{1,2}([T ].*)?$/;

function toComparableNumber(val: unknown, dayFirst = false): number | null {
  if (typeof val === 'number') return Number.isNaN(val) ? null : val;
  if (val instanceof Date) return Number.isNaN(val.getTime()) ? null : val.getTime();
  if (typeof val === 'string' && val.trim() !== '') {
    const n = Number(val);
    if (!Number.isNaN(n)) return n;
    const trimmed = val.trim();
    if (DATE_LIKE.test(trimmed)) {
      // A day-first locale writes 3/5/2024 as the 3rd of May. Date.parse reads month first.
      const m = dayFirst ? /^(\d{1,2})\/(\d{1,2})\/(\d{4})(.*)$/.exec(trimmed) : null;
      const t = Date.parse(m ? `${m[2]}/${m[1]}/${m[3]}${m[4]}` : trimmed);
      if (!Number.isNaN(t)) return t;
    }
  }
  return null;
}
/** True for a filter value that names a day and no time. */
function isDayOnly(v: unknown): boolean {
  return v instanceof Date || (typeof v === 'string' && /^\s*\d{4}-\d{1,2}-\d{1,2}\s*$/.test(v));
}

/** Languages whose lower-casing differs from the default (Unicode SpecialCasing). */
const SPECIAL_CASE_LANGS: ReadonlySet<string> = new Set(['tr', 'az', 'lt']);

/** Lower-case text for a case-blind match. With a locale, Turkish `İ` folds to `i`. Nothing else is folded. */
export function foldCase(text: string, locale?: string): string {
  if (!locale || !SPECIAL_CASE_LANGS.has(locale.split(/[-_]/)[0].toLowerCase())) return text.toLowerCase();
  try {
    return text.toLocaleLowerCase(locale);
  } catch {
    return text.toLowerCase();
  }
}
function isBigIntFilterColumn<T>(column: ColumnDef<T>): boolean {
  return column.dataType === 'bigint' || column.filterType === 'bigint';
}

/** How a filter reads a value as a number. A date column compares calendar days, so a Date at local midnight equals its ISO text. */
function filterComparable<T>(filter: ColumnFilter, column: ColumnDef<T>): (v: unknown) => number | null {
  if (column.dataType === 'datetime') {
    // A filter that names a day and no time compares days, so a day picks every time on it
    const dayFilter = isDayOnly(filter.value);
    return (v) => {
      const ms = readDateTime(v);
      return ms === null ? null : dayFilter ? dayOfMs(ms) : ms;
    };
  }
  if (column.dataType === 'time') return (v) => readTime(v);
  const dayFilter = column.dataType === 'date' && isDayOnly(filter.value);
  const dayFirst = column.dataType === 'date' && isDayFirst(column.locale);
  return (v) => {
    if (dayFilter) {
      const iso = toISODate(v);
      if (iso !== null) return Date.parse(iso);
    }
    return toComparableNumber(v, dayFirst);
  };
}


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
export function compileColumnFilter<T = Record<string, unknown>>(
  filter: ColumnFilter,
  column: ColumnDef<T> | undefined,
  env?: FilterEnv
): RowPredicate<T> {
  if (!column) return () => true;
  if (filter.extraConditions !== undefined) {
    const list = filterConditions(filter);
    // A list that cannot be read is an unknown operator, which matches every row
    if (!list) return () => true;
    if (list.length > 1) {
      const parts = list.map((c) => compileColumnFilter(c, column, env));
      if (filter.extraLogic === 'OR') {
        return (row) => {
          for (let i = 0; i < parts.length; i++) if (parts[i](row)) return true;
          return false;
        };
      }
      return (row) => {
        for (let i = 0; i < parts.length; i++) if (!parts[i](row)) return false;
        return true;
      };
    }
    filter = list[0];
  }
  if (filter.operator === 'relative') {
    // A named range of days is a day-to-day `between`
    const range = relativeDateRange(filter.value, env?.now, column.filterParams?.weekStartsOn);
    if (!range) return () => false;
    filter = { colKey: filter.colKey, operator: 'between', value: range[0], valueTo: range[1] };
  }
  const op = filter.operator;

  const own = customOperator(column, op);
  if (own) {
    const arg = filter.value;
    return (row) => {
      try {
        return Boolean(own.test(getCellValue(row, column), arg, row));
      } catch {
        return false;
      }
    };
  }
  if (op === COMPONENT_FILTER_OPERATOR && column.filterTest) {
    const test = column.filterTest;
    const arg = filter.value;
    return (row) => {
      try {
        return Boolean(test(getCellValue(row, column), arg, row));
      } catch {
        return false;
      }
    };
  }

  const isBlank = resolveIsBlank(column, env);

  if (op === 'isEmpty') return (row) => isBlank(getCellValue(row, column));
  if (op === 'isNotEmpty') return (row) => !isBlank(getCellValue(row, column));

  if (op === 'in' || op === 'notIn') {
    const list = Array.isArray(filter.value) ? filter.value : [filter.value];
    const keyOf = (v: unknown) => filterValueKey(v, column);
    const set = new Set<unknown>(list.map(keyOf));
    // null and undefined are the filter panel's blank marker, whatever isBlank says
    const matchesEmpty = list.some((v) => v === null || v === undefined || isBlank(v));
    const bigCol = isBigIntFilterColumn(column);
    const hasBigIntInSet = !bigCol && list.some((v) => typeof v === 'bigint');
    const negate = op === 'notIn';
    return (row) => {
      const raw = getCellValue(row, column);
      let hit: boolean;
      // NaN counts as blank, as facets and the number comparisons count it
      if (isBlank(raw) || (typeof raw === 'number' && raw !== raw)) {
        hit = matchesEmpty;
      } else {
        hit = set.has(keyOf(raw));
        if (!hit && !bigCol) {
          if (typeof raw === 'bigint') {
            hit = set.has(raw.toString()) || (isSafeIntegerBigInt(raw) && set.has(Number(raw)));
          } else if (hasBigIntInSet) {
            const b = parseExactBigInt(raw);
            if (b !== null) hit = set.has(b);
          }
        }
      }
      return negate ? !hit : hit;
    };
  }

  if (isBigIntFilterColumn(column)) {
    const exact = compileBigIntFilter(filter, column, isBlank);
    if (exact) return exact;
  }

  const params = column.filterParams;
  const cs = Boolean(filter.caseSensitive ?? params?.caseSensitive);
  const accents = params?.ignoreAccents ?? env?.ignoreAccents ?? false;
  const fold = (text: string) => {
    const cased = cs ? text : foldCase(text, column.locale);
    return accents ? foldAccents(cased) : cased;
  };
  const target = filter.value === null || filter.value === undefined ? '' : fold(String(filter.value));
  const str = (raw: unknown) => fold(cellText(raw, column));
  const comparable = filterComparable(filter, column);
  const numTarget = comparable(filter.value);
  const isTemporal = column.dataType === 'date' || column.dataType === 'datetime' || column.dataType === 'time';
  const exactBigTarget = isTemporal ? null : parseExactBigInt(filter.value);
  const preferBigInt =
    typeof filter.value === 'bigint' || (exactBigTarget !== null && !isSafeIntegerBigInt(exactBigTarget));

  const numeric = (
    cmpNum: (a: number, b: number) => boolean,
    cmpStr: (a: string, b: string) => boolean,
    cmpOrd: (ord: -1 | 0 | 1) => boolean
  ): RowPredicate<T> => {
    return (row) => {
      const raw = getCellValue(row, column);
      // NaN is blank here, as it is in facets and `between`, so it never reaches the string compare
      if (isBlank(raw) || (typeof raw === 'number' && Number.isNaN(raw))) return false;
      if (typeof raw === 'bigint' || preferBigInt) {
        const lhs = exactOrNumber(raw, comparable);
        const rhs: bigint | number | null = preferBigInt ? exactBigTarget : exactBigTarget ?? numTarget;
        if (lhs !== null && rhs !== null) {
          const ord = compareNumericValues(lhs, rhs);
          if (ord !== null) return cmpOrd(ord);
        }
      }
      if (numTarget !== null) {
        const n = comparable(raw);
        if (n !== null) return cmpNum(n, numTarget);
      }
      return cmpStr(str(raw), target);
    };
  };

  switch (op) {
    case 'contains':
      return (row) => {
        const raw = getCellValue(row, column);
        return !isBlank(raw) && str(raw).includes(target);
      };
    case 'notContains':
      return (row) => {
        const raw = getCellValue(row, column);
        return !isBlank(raw) && !str(raw).includes(target);
      };
    case 'startsWith':
      return (row) => {
        const raw = getCellValue(row, column);
        return !isBlank(raw) && str(raw).startsWith(target);
      };
    case 'endsWith':
      return (row) => {
        const raw = getCellValue(row, column);
        return !isBlank(raw) && str(raw).endsWith(target);
      };
    case 'equals':
      return numeric(
        (a, b) => a === b,
        (a, b) => a === b,
        (ord) => ord === 0
      );
    case 'notEquals':
      return numeric(
        (a, b) => a !== b,
        (a, b) => a !== b,
        (ord) => ord !== 0
      );
    case 'gt':
      return numeric(
        (a, b) => a > b,
        (a, b) => a > b,
        (ord) => ord > 0
      );
    case 'gte':
      return numeric(
        (a, b) => a >= b,
        (a, b) => a >= b,
        (ord) => ord >= 0
      );
    case 'lt':
      return numeric(
        (a, b) => a < b,
        (a, b) => a < b,
        (ord) => ord < 0
      );
    case 'lte':
      return numeric(
        (a, b) => a <= b,
        (a, b) => a <= b,
        (ord) => ord <= 0
      );
    case 'between': {
      const fromBig = isTemporal ? null : parseExactBigInt(filter.value);
      const toBig = isTemporal ? null : parseExactBigInt(filter.valueTo);
      const useBigBounds =
        typeof filter.value === 'bigint' ||
        typeof filter.valueTo === 'bigint' ||
        (fromBig !== null && !isSafeIntegerBigInt(fromBig)) ||
        (toBig !== null && !isSafeIntegerBigInt(toBig));
      if (useBigBounds) {
        const fromVal: bigint | number | null = fromBig ?? comparable(filter.value);
        const toVal: bigint | number | null = toBig ?? comparable(filter.valueTo);
        if (fromVal === null || toVal === null) return () => false;
        const ord = compareNumericValues(fromVal, toVal);
        if (ord === null) return () => false;
        const lo = ord <= 0 ? fromVal : toVal;
        const hi = ord <= 0 ? toVal : fromVal;
        return (row) => {
          const raw = getCellValue(row, column);
          if (isBlank(raw)) return false;
          const n = exactOrNumber(raw, comparable);
          if (n === null) return false;
          const cLo = compareNumericValues(n, lo);
          const cHi = compareNumericValues(n, hi);
          return cLo !== null && cHi !== null && cLo >= 0 && cHi <= 0;
        };
      }
      const from = comparable(filter.value);
      const to = comparable(filter.valueTo);
      if (from === null || to === null) return () => false;
      const lo = Math.min(from, to);
      const hi = Math.max(from, to);
      return (row) => {
        const raw = getCellValue(row, column);
        if (isBlank(raw)) return false;
        if (typeof raw === 'bigint') {
          const cLo = compareBigIntToNumber(raw, lo);
          const cHi = compareBigIntToNumber(raw, hi);
          return cLo !== null && cHi !== null && cLo >= 0 && cHi <= 0;
        }
        const n = comparable(raw);
        return n !== null && n >= lo && n <= hi;
      };
    }
    case 'regex': {
      const pattern = String(filter.value ?? '');
      let re: RegExp;
      try {
        // A refused pattern, like an invalid one, matches nothing
        if (regexRefusal(pattern)) return () => false;
        re = new RegExp(pattern, cs ? '' : 'i');
      } catch {
        return () => false;
      }
      return (row) => {
        const raw = getCellValue(row, column);
        if (isBlank(raw)) return false;
        const text =
          column.dataType === 'object'
            ? objectText(raw)
            : column.dataType === 'tags' || column.dataType === 'masked'
              ? cellText(raw, column)
              : String(raw);
        return re.test(text.length > MAX_REGEX_TEXT ? text.slice(0, MAX_REGEX_TEXT) : text);
      };
    }
    default:
      return () => true;
  }
}

/** A cell read for comparing exactly: a bigint stays one, a number is itself, text is read as a bigint when it is whole. */
function exactOrNumber(raw: unknown, comparable: (v: unknown) => number | null): bigint | number | null {
  return typeof raw === 'bigint' ? raw : typeof raw === 'number' ? (Number.isNaN(raw) ? null : raw) : parseExactBigInt(raw) ?? comparable(raw);
}

/**
 * Filters on a bigint column compare exact values, since a number would round them. Null for an
 * operator that is not a comparison (e.g. `contains`), which then matches as text. An unreadable
 * comparison value (such as `'abc'` or `'1.5'`) matches no rows.
 */
function compileBigIntFilter<T>(
  filter: ColumnFilter,
  column: ColumnDef<T>,
  isBlank: (value: unknown) => boolean
): RowPredicate<T> | null {
  const op = filter.operator;
  const read = (row: GridRow<T>): bigint | null => {
    const raw = getCellValue(row, column);
    return isBlank(raw) ? null : readBigInt(raw, column.locale);
  };
  if (op === 'between') {
    const target = readBigInt(filter.value, column.locale);
    const to = readBigInt(filter.valueTo, column.locale);
    if (target === null || to === null) return () => false;
    const lo = target < to ? target : to;
    const hi = target < to ? to : target;
    return (row) => {
      const n = read(row);
      return n !== null && n >= lo && n <= hi;
    };
  }
  const compare: Record<string, (a: bigint, b: bigint) => boolean> = {
    equals: (a, b) => a === b,
    notEquals: (a, b) => a !== b,
    gt: (a, b) => a > b,
    gte: (a, b) => a >= b,
    lt: (a, b) => a < b,
    lte: (a, b) => a <= b,
  };
  const cmp = compare[op];
  if (!cmp) return null;
  const target = readBigInt(filter.value, column.locale);
  if (target === null) return () => false;
  return (row) => {
    const n = read(row);
    return n !== null && cmp(n, target);
  };
}

export function evaluateColumnFilter<T = Record<string, unknown>>(
  row: GridRow<T>,
  filter: ColumnFilter,
  columnMap: Map<string, ColumnDef<T>>,
  env?: FilterEnv
): boolean {
  return compileColumnFilter(filter, columnMap.get(filter.colKey), env)(row);
}

function compileCompoundFilter<T>(
  compound: CompoundFilter,
  columnMap: Map<string, ColumnDef<T>>,
  env?: FilterEnv
): RowPredicate<T> {
  if (compound.conditions.length === 0) return () => true;
  const parts = compound.conditions.map((cond) =>
    'logic' in cond
      ? compileCompoundFilter(cond, columnMap, env)
      : compileColumnFilter(cond, columnMap.get(cond.colKey), env)
  );
  if (compound.logic === 'AND') {
    return (row) => {
      for (let i = 0; i < parts.length; i++) if (!parts[i](row)) return false;
      return true;
    };
  }
  return (row) => {
    for (let i = 0; i < parts.length; i++) if (parts[i](row)) return true;
    return false;
  };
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
export function applyFilters<T = Record<string, unknown>>(
  rows: GridRow<T>[],
  columns: ColumnDef<T>[],
  filters: ColumnFilter[],
  compoundFilter: CompoundFilter | null,
  quickSearch: string,
  searchCache?: QuickSearchCache,
  options?: FilterRowsOptions<T>
): GridRow<T>[] {
  const rawSearch = quickSearch.trim();
  const searchLocale = rawSearch ? columns.find((c) => c.locale)?.locale : undefined;
  const accents = options?.ignoreAccents === true;
  const fold = (text: string) => (accents ? foldAccents(foldCase(text, searchLocale)) : foldCase(text, searchLocale));
  const trimmedSearch = fold(rawSearch);
  const hasFilters = filters.length > 0;
  const hasCompound = compoundFilter !== null && compoundFilter.conditions.length > 0;
  const external = options?.external ?? null;

  if (!trimmedSearch && !hasFilters && !hasCompound && !external) {
    return rows;
  }

  const columnMap = new Map<string, ColumnDef<T>>();
  for (const col of columns) {
    columnMap.set(col.key, col);
  }

  const predicates: RowPredicate<T>[] = filters.map((f) =>
    compileColumnFilter(f, columnMap.get(f.colKey), options)
  );
  if (hasCompound && compoundFilter) {
    predicates.push(compileCompoundFilter(compoundFilter, columnMap, options));
  }
  if (external) predicates.push(external);

  const terms = parseSearchTerms(trimmedSearch, options?.search);
  const searchTokens = [...terms.include, ...terms.exclude];
  const fuzzy = options?.search?.mode === 'fuzzy' ? enterprisePart.get()?.fuzzyMatcher(terms, options.search.typos) : undefined;
  const chosen = options?.search?.columns;
  const searchable = columns.filter(
    (c) => c.dataType !== 'sparkline' && c.dataType !== 'actions' && (!chosen || chosen.includes(c.key))
  );
  const pCount = predicates.length;
  const tCount = searchTokens.length;
  const out: GridRow<T>[] = [];

  rowLoop: for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    for (let p = 0; p < pCount; p++) {
      if (!predicates[p](row)) continue rowLoop;
    }

    if (tCount > 0) {
      // Every search token must match somewhere in the row
      const cacheKey = row.data as unknown as object;
      let combined = searchCache?.get(cacheKey);
      if (combined === undefined) {
        combined = '';
        for (let c = 0; c < searchable.length; c++) {
          const val = getCellValue(row, searchable[c]);
          if (val !== null && val !== undefined && val !== '') {
            combined += fold(cellText(val, searchable[c])) + '\u0001';
          }
        }
        if (searchCache && cacheKey !== null && typeof cacheKey === 'object') {
          searchCache.set(cacheKey, combined);
        }
      }
      if (!(fuzzy ? fuzzy(combined) : matchesTerms(combined, terms))) continue rowLoop;
    }

    out.push(row);
  }
  return out;
}

/**
 * Filters rows by the column filters, the compound filter and the quick search of `query`.
 * Pass a grid state or a server block request as `query`.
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
