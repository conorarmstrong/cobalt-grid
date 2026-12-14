import { isDayFirst, plainText, toISODate } from './dates.js';
import { formatISODate, formatNumber } from './number-format.js';
import {
  cellText,
  dayOfMs,
  formatBigInt,
  formatDateTime,
  formatTime,
  isRichType,
  objectText,
  readBigInt,
  readDateTime,
  readTime,
  richSortValue,
} from './rich-types.js';
import { maskText, tagsText } from './cell-content.js';
import type { AlphanumericRankPart, SortTypeLookup } from './internal/sort-types.js';
import type { LazyPart } from './internal/lazy-parts.js';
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
import { getFieldValue } from './field-path.js';
import type {
  ColumnDef,
  ColumnFilter,
  CompoundFilter,
  CustomFilterOperator,
  FilterOperator,
  GridRow,
  PaginationState,
  QuickSearchOptions,
  SortCollationOptions,
  SortModelItem,
} from './types.js';

/**
 * Extracts a cell's raw value from a GridRow using valueGetter, field, or key.
 * Supports dotted paths (e.g. "address.city") and bracket array indices (e.g. "albums[0].title").
 */
export function getCellValue<T = Record<string, unknown>>(
  row: GridRow<T>,
  column: ColumnDef<T>
): unknown {
  if (column.valueGetter) {
    return column.valueGetter(row);
  }
  const field = column.field ?? column.key;
  const data = row.data as Record<string, unknown>;
  // Getters and prototype values count, but not members every object inherits, such as toString
  if (field in data && (Object.hasOwn(data, field) || !(field in Object.prototype))) {
    return data[field];
  }
  return getFieldValue(data, field);
}

/** The label `valueLabels` gives a code, or undefined when it names none. */
export function valueLabelOf<T>(column: ColumnDef<T>, value: unknown): string | undefined {
  const map = column.valueLabels;
  if (typeof map === 'function') return map(value);
  const k = String(value);
  return map && Object.hasOwn(map, k) ? map[k] : undefined;
}

/**
 * Formats a cell value for display using valueFormatter or dataType defaults.
 */
export function formatCellValue<T = Record<string, unknown>>(
  value: unknown,
  row: GridRow<T>,
  column: ColumnDef<T>
): string {
  if (column.valueFormatter) {
    return column.valueFormatter(value, row, column);
  }
  if (value === null || value === undefined) {
    return '';
  }
  if (column.valueLabels) {
    const label = valueLabelOf(column, value);
    if (label !== undefined) return label;
  }
  if (
    typeof value === 'string' &&
    value.trim() === '' &&
    (column.dataType === 'currency' ||
      column.dataType === 'percent' ||
      column.dataType === 'number')
  ) {
    return '';
  }
  switch (column.dataType) {
    case 'currency': {
      const num = Number(value);
      if (Number.isNaN(num)) return String(value);
      return formatNumber(num, column.locale, {
        style: 'currency',
        currency: column.currency ?? 'USD',
        // Left to the currency when not set: two for most, none for yen
        minimumFractionDigits: column.decimals,
        maximumFractionDigits: column.decimals,
      });
    }
    case 'percent': {
      const num = Number(value);
      if (Number.isNaN(num)) return String(value);
      const decimals = column.decimals ?? 1;
      if (column.locale) {
        return formatNumber(num, column.locale, {
          style: 'percent',
          minimumFractionDigits: decimals,
          maximumFractionDigits: decimals,
        });
      }
      return `${(num * 100).toFixed(decimals)}%`;
    }
    case 'number': {
      const num = Number(value);
      if (Number.isNaN(num)) return String(value);
      if (column.decimals !== undefined) {
        return formatNumber(num, column.locale, {
          minimumFractionDigits: column.decimals,
          maximumFractionDigits: column.decimals,
        });
      }
      return formatNumber(num, column.locale, {});
    }
    case 'date': {
      const iso = toISODate(value);
      if (iso === null) return String(value);
      return column.locale ? formatISODate(iso, column.locale) : iso;
    }
    case 'boolean':
      if (typeof value === 'string') {
        return ['', 'false', '0', 'no', 'n', 'off'].includes(value.trim().toLowerCase())
          ? 'false'
          : 'true';
      }
      return value ? 'true' : 'false';
    case 'datetime': {
      const ms = readDateTime(value);
      return ms === null ? plainText(value) : formatDateTime(ms, column.locale);
    }
    case 'time': {
      const s = readTime(value);
      return s === null ? plainText(value) : formatTime(s, column.locale);
    }
    case 'bigint': {
      const b = readBigInt(value, column.locale);
      return b === null ? plainText(value) : formatBigInt(b, column.locale);
    }
    case 'object':
      // An array of option values, as a `multiSelect` editor stores, shows the option labels
      if (Array.isArray(value) && column.options) {
        return value.map((v) => column.options?.find((o) => o.value === v)?.label ?? plainText(v)).join(', ');
      }
      return objectText(value);
    case 'actions':
    case 'button':
      return '';
    case 'tags':
      return tagsText(value, column);
    case 'masked':
      return maskText(value, column.content?.keep, column.content?.maskChar);
    default:
      return plainText(value);
  }
}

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

/**
 * What a set filter compares. A date column compares days, so a Date and its ISO text are the
 * same. Elsewhere two Date objects for the same instant are the same.
 */
export function filterValueKey<T>(v: unknown, column: ColumnDef<T>): unknown {
  if (column.dataType === 'date' && (v instanceof Date || typeof v === 'string')) return toISODate(v) ?? v;
  switch (column.dataType) {
    case 'datetime':
      return readDateTime(v) ?? v;
    case 'time':
      return readTime(v) ?? v;
    case 'bigint':
      return readBigInt(v, column.locale)?.toString() ?? v;
    case 'object':
      return v === null || v === undefined ? v : objectText(v);
    case 'tags':
      return v === null || v === undefined ? v : tagsText(v, column);
    default:
      break;
  }
  if (column.filterType === 'bigint') return readBigInt(v, column.locale)?.toString() ?? v;
  return v instanceof Date ? `\u0000d${v.getTime()}` : v;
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

export type RowPredicate<T = Record<string, unknown>> = (row: GridRow<T>) => boolean;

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

const FILTER_OPERATORS: ReadonlySet<string> = new Set<FilterOperator>([
  'contains', 'notContains', 'equals', 'notEquals', 'startsWith', 'endsWith', 'gt', 'gte', 'lt', 'lte',
  'between', 'in', 'notIn', 'isEmpty', 'isNotEmpty', 'regex', 'relative',
]);

/** Why a filter does nothing useful. See `validateFilter`. */
export type FilterProblem =
  | 'unknownColumn'
  | 'unknownOperator'
  | 'invalidRegex'
  | 'regexTooLong'
  | 'regexUnsafe'
  | 'unreadableBetween'
  | 'unknownRelativeDate';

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

/**
 * A column filter as single-condition filters, the first condition and then the rest. The
 * logic that joins them is `filter.extraLogic`. Null when `extraConditions` is not a list of objects.
 */
export function filterConditions(filter: ColumnFilter): ColumnFilter[] | null {
  const { extraConditions, extraLogic: _logic, ...first } = filter;
  if (extraConditions === undefined || extraConditions === null) return [first];
  if (!Array.isArray(extraConditions)) return null;
  const out: ColumnFilter[] = [first];
  for (const c of extraConditions) {
    if (typeof c !== 'object' || c === null || Array.isArray(c)) return null;
    out.push({ ...c, colKey: filter.colKey });
  }
  return out;
}

/** The own-operator entry of a column for a key, if it has one. */
function customOperator<T>(column: ColumnDef<T>, key: string): CustomFilterOperator<T> | undefined {
  for (const o of column.filterOperators ?? []) if (typeof o === 'object' && o.key === key) return o;
  return undefined;
}

/** The operator a column's `filterComponent` filter is stored under. */
export const COMPONENT_FILTER_OPERATOR = 'custom';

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

/** Per-row lower-cased search text cache, keyed by the row's data object. */
export type QuickSearchCache = WeakMap<object, string>;

/** What `filterRows` reads besides the filters. All of it is optional. */
export interface FilterRowsOptions<T = Record<string, unknown>> extends FilterEnv {
  /** How quick search reads its text. */
  search?: QuickSearchOptions;
  /** Your own test. Rows it rejects are dropped. */
  external?: ((row: GridRow<T>) => boolean) | null;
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

/** The filters `filterRows` applies. `GridState` and `ServerBlockRequest` both satisfy it. */
export interface FilterQuery {
  filters?: ColumnFilter[];
  compoundFilter?: CompoundFilter | null;
  quickSearch?: string;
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

const NATURAL_COLLATOR = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: 'base',
});

const MAX_COLLATOR_CACHE = 256;
const naturalCollators = new Map<string, Intl.Collator>();

function isDefaultCollation(options?: SortCollationOptions): boolean {
  if (!options) return true;
  return (
    (options.sensitivity === undefined || options.sensitivity === 'base') &&
    (options.numeric === undefined || options.numeric === true) &&
    options.caseFirst === undefined &&
    !options.ignorePunctuation
  );
}

/**
 * The text collator for a locale and optional per-column collation settings.
 * Without a locale or custom options it follows the host in natural base-sensitivity order.
 */
export function naturalCollator(locale?: string, options?: SortCollationOptions): Intl.Collator {
  const defaultOpts = isDefaultCollation(options);
  if (!locale && defaultOpts) return NATURAL_COLLATOR;
  const sensitivity = options?.sensitivity ?? 'base';
  const numeric = options?.numeric ?? true;
  const caseFirst = options?.caseFirst;
  const ignorePunctuation = options?.ignorePunctuation ?? false;
  const key = defaultOpts
    ? locale!
    : `${locale ?? ''}|${sensitivity}|${numeric ? '1' : '0'}|${caseFirst ?? ''}|${ignorePunctuation ? '1' : '0'}`;
  let c = naturalCollators.get(key);
  if (!c) {
    const collatorOpts: Intl.CollatorOptions = {
      numeric,
      sensitivity,
      ...(caseFirst !== undefined ? { caseFirst } : {}),
      ...(ignorePunctuation ? { ignorePunctuation: true } : {}),
    };
    try {
      c = new Intl.Collator(locale, collatorOpts);
    } catch {
      try {
        c = new Intl.Collator(undefined, collatorOpts);
      } catch {
        c = NATURAL_COLLATOR;
      }
    }
    if (naturalCollators.size >= MAX_COLLATOR_CACHE) naturalCollators.clear();
    naturalCollators.set(key, c);
  }
  return c;
}

/**
 * Languages where plain code-point order of lower-cased letters, digits and spaces gives the
 * collator's order. A test checks each against Intl.Collator. Languages with their own letters
 * or digraphs (Danish, Estonian, Czech, Hungarian, Turkish and others) are left out.
 */
const ASCII_ORDER_LANGS: ReadonlySet<string> = new Set([
  'en', 'de', 'fr', 'es', 'it', 'pt', 'nl', 'ro', 'ca', 'ga', 'is', 'sv', 'fi', 'pl', 'sl', 'vi',
  'ja', 'zh', 'ko', 'ru', 'el', 'id', 'ms', 'sw', 'eu', 'gl', 'mt', 'af', 'lb',
]);
const PLAIN_ASCII = /^[A-Za-z0-9 ]*$/;

/** True when the ASCII key path orders strings the way the collator for this locale does. */
function asciiOrderMatches(locale: string | undefined): boolean {
  if (!locale) return true;
  if (/-u-/i.test(locale)) return false;
  return ASCII_ORDER_LANGS.has(locale.split(/[-_]/)[0].toLowerCase());
}

/**
 * Text form used to order values in columns that mix types. Everything compares
 * as natural-order text so the order is a consistent total order (comparing
 * numbers numerically but numbers against strings as text is not transitive).
 */
function textKey(v: unknown): string {
  return v instanceof Date ? v.toISOString() : String(v);
}

function defaultCompareValues(a: unknown, b: unknown, collator: Intl.Collator = NATURAL_COLLATOR): number {
  if (a === b) return 0;
  // Big integers compare exactly. A number would round them.
  if (typeof a === 'bigint' && typeof b === 'bigint') return a < b ? -1 : 1;
  return collator.compare(textKey(a), textKey(b));
}

type IndexComparator = (a: number, b: number) => number;

const NON_ASCII = /[^\x00-\x7f]/;
const DIGIT_RUN = /\d+/g;

/**
 * For all-ASCII string columns, builds case-insensitive natural-order keys
 * ("item2" before "item10") that sort correctly with plain `<`. Returns null
 * when any value is not an ASCII string, so the caller falls back to Intl.Collator.
 */
function buildAsciiNaturalKeys(values: unknown[], locale?: string): string[] | null {
  if (!asciiOrderMatches(locale)) return null;
  const keys: string[] = new Array(values.length);
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (typeof v !== 'string' || NON_ASCII.test(v)) return null;
    if (locale && !PLAIN_ASCII.test(v)) return null;
    const lower = v.toLowerCase();
    keys[i] =
      lower.search(/\d/) === -1
        ? lower
        : lower.replace(DIGIT_RUN, (m) => {
            const digits = m.replace(/^0+(?=\d)/, '');
            // Length prefix makes longer numbers sort after shorter ones. Each '`' (96)
            // stands for 47 digits so the prefix stays below letters for any run length.
            const len = digits.length;
            return '`'.repeat(Math.floor((len - 1) / 47)) + String.fromCharCode(48 + ((len - 1) % 47) + 1) + digits;
          });
  }
  return keys;
}

/**
 * Multi-column stable sort with custom comparator and nulls placement support.
 *
 * Implementation: every sort key is reduced to a Float64Array of sortable keys
 * (numbers directly, everything else through a rank table built from the
 * distinct values), then a Uint32Array of row indices is sorted. Cell values are
 * read exactly once per row per key, and the collator runs once per distinct
 * value pair rather than once per row comparison.
 */
export function sortRows<T = Record<string, unknown>>(
  rows: GridRow<T>[],
  columns: ColumnDef<T>[],
  sortModel: SortModelItem[],
  sortTypes?: SortTypeLookup<T>
): GridRow<T>[] {
  if (sortModel.length === 0 || rows.length <= 1) {
    return rows;
  }

  const columnMap = new Map<string, ColumnDef<T>>();
  for (const col of columns) {
    columnMap.set(col.key, col);
  }

  const activeSorts = sortModel
    .map((item) => ({ item, col: columnMap.get(item.colKey) }))
    .filter((entry): entry is { item: SortModelItem; col: ColumnDef<T> } => Boolean(entry.col));

  if (activeSorts.length === 0) return rows;

  const n = rows.length;
  const comparators: IndexComparator[] = [];
  const keyArrays: Float64Array[] = [];
  let allKeyed = true;

  for (const { item, col } of activeSorts) {
    const dir = item.direction === 'asc' ? 1 : -1;
    const nullKey = item.nullsPosition === 'first' ? -Infinity : Infinity;
    const vals: unknown[] = new Array(n);
    let numericOnly = true;

    const typed = col.comparator ? null : (col.sortType && sortTypes?.(col.sortType)) || null;
    // The built-in alphanumeric order is ranked over the distinct values once its part has loaded. Until then it compares pairs.
    const rankPart = (typed as { rankPart?: LazyPart<AlphanumericRankPart> } | null)?.rankPart;
    rankPart?.request();
    const ranker = rankPart?.get()?.alphanumericRanks;
    const comparator = col.comparator ?? (ranker ? null : typed);
    const rich = !comparator && !ranker && isRichType(col.dataType);
    const abs = col.sortByAbs && !comparator && !ranker;
    for (let i = 0; i < n; i++) {
      let v = rich ? richSortValue(col, getCellValue(rows[i], col)) : getCellValue(rows[i], col);
      if (abs && typeof v === 'number') v = Math.abs(v);
      else if (abs && typeof v === 'bigint') v = v < 0n ? -v : v;
      vals[i] = v;
      if (v === null || v === undefined || v === '') continue;
      const t = typeof v;
      if (t !== 'number' && t !== 'boolean' && !(v instanceof Date)) numericOnly = false;
    }
    if (ranker) numericOnly = false;

    if (comparator) {
      const custom = comparator;
      const nullsFirst = item.nullsPosition === 'first';
      allKeyed = false;
      comparators.push((a, b) => {
        const va = vals[a];
        const vb = vals[b];
        const na = va === null || va === undefined || va === '';
        const nb = vb === null || vb === undefined || vb === '';
        if (na || nb) {
          if (na && nb) return 0;
          return na === nullsFirst ? -1 : 1;
        }
        return dir * custom(va, vb, rows[a], rows[b]);
      });
      continue;
    }

    const keys = new Float64Array(n);
    if (numericOnly) {
      for (let i = 0; i < n; i++) {
        const v = vals[i];
        if (v === null || v === undefined || v === '') {
          keys[i] = nullKey;
        } else if (typeof v === 'number') {
          keys[i] = v !== v ? nullKey : dir * v;
        } else if (v instanceof Date) {
          const time = v.getTime();
          keys[i] = time !== time ? nullKey : dir * time;
        } else {
          keys[i] = v ? dir : 0;
        }
      }
    } else {
      // Rank path: collate each distinct value once
      const slotOf = new Map<unknown, number>();
      const reps: unknown[] = [];
      const slots = new Int32Array(n);
      for (let i = 0; i < n; i++) {
        const v = vals[i];
        if (
          v === null ||
          v === undefined ||
          v === '' ||
          (!ranker && typeof v === 'number' && v !== v) ||
          (v instanceof Date && !ranker && v.getTime() !== v.getTime())
        ) {
          slots[i] = -1;
          continue;
        }
        const k = typeof v === 'object' ? (ranker && v instanceof Date ? String(v.getTime()) : textKey(v)) : v;
        let slot = slotOf.get(k);
        if (slot === undefined) {
          slot = reps.length;
          slotOf.set(k, slot);
          reps.push(v);
        }
        slots[i] = slot;
      }
      const order = reps.map((_, i) => i);
      const rankOfSlot = new Float64Array(reps.length);
      const allBigOrNum =
        reps.length > 0 &&
        reps.every((v) => typeof v === 'bigint' || typeof v === 'number') &&
        reps.some((v) => typeof v === 'bigint');
      const asciiKeys =
        !ranker && !allBigOrNum && isDefaultCollation(col.sortCollation)
          ? buildAsciiNaturalKeys(reps, col.locale)
          : null;
      let rank = 0;
      if (ranker) {
        rankOfSlot.set(ranker(reps));
      } else if (allBigOrNum) {
        order.sort((a, b) => compareNumericValues(reps[a] as bigint | number, reps[b] as bigint | number) ?? 0);
        for (let i = 0; i < order.length; i++) {
          if (i > 0 && compareNumericValues(reps[order[i - 1]] as bigint | number, reps[order[i]] as bigint | number) !== 0) rank++;
          rankOfSlot[order[i]] = rank;
        }
      } else if (asciiKeys) {
        // Plain string comparison on precomputed natural keys: far cheaper than a collator
        order.sort((a, b) => (asciiKeys[a] < asciiKeys[b] ? -1 : asciiKeys[a] > asciiKeys[b] ? 1 : 0));
        for (let i = 0; i < order.length; i++) {
          if (i > 0 && asciiKeys[order[i - 1]] !== asciiKeys[order[i]]) rank++;
          rankOfSlot[order[i]] = rank;
        }
      } else {
        const collator = naturalCollator(col.locale, col.sortCollation);
        order.sort((a, b) => defaultCompareValues(reps[a], reps[b], collator));
        for (let i = 0; i < order.length; i++) {
          if (i > 0 && defaultCompareValues(reps[order[i - 1]], reps[order[i]], collator) !== 0) rank++;
          rankOfSlot[order[i]] = rank;
        }
      }
      for (let i = 0; i < n; i++) {
        keys[i] = slots[i] === -1 ? nullKey : dir * rankOfSlot[slots[i]];
      }
    }
    keyArrays.push(keys);
    comparators.push((a, b) => {
      const d = keys[a] - keys[b];
      return d === d ? d : 0; // Infinity - Infinity (two nulls) is NaN
    });
  }

  const idx = new Uint32Array(n);
  for (let i = 0; i < n; i++) idx[i] = i;

  if (allKeyed && keyArrays.length === 1) {
    const k0 = keyArrays[0];
    idx.sort((a, b) => {
      const d = k0[a] - k0[b];
      return d ? d : a - b;
    });
  } else if (allKeyed && keyArrays.length === 2) {
    const k0 = keyArrays[0];
    const k1 = keyArrays[1];
    idx.sort((a, b) => {
      const d = k0[a] - k0[b];
      if (d) return d;
      const e = k1[a] - k1[b];
      return e ? e : a - b;
    });
  } else {
    const count = comparators.length;
    idx.sort((a, b) => {
      for (let c = 0; c < count; c++) {
        const d = comparators[c](a, b);
        if (d) return d;
      }
      return a - b;
    });
  }

  const sorted: GridRow<T>[] = new Array(n);
  for (let i = 0; i < n; i++) sorted[i] = rows[idx[i]];
  return sorted;
}

/**
 * Slices rows for pagination when enabled.
 */
export function paginateRows<T = Record<string, unknown>>(
  rows: GridRow<T>[],
  pagination: PaginationState
): { pageRows: GridRow<T>[]; pageCount: number; clampedPageIndex: number } {
  if (!pagination.enabled) {
    return { pageRows: rows, pageCount: 1, clampedPageIndex: 0 };
  }
  const pageSize = Math.max(1, pagination.pageSize);
  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
  const clampedPageIndex = Math.max(0, Math.min(pagination.pageIndex, pageCount - 1));
  const start = clampedPageIndex * pageSize;
  const end = start + pageSize;
  return {
    pageRows: rows.slice(start, end),
    pageCount,
    clampedPageIndex,
  };
}
