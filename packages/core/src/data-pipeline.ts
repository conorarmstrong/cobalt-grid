import { toISODate } from './dates.js';
import { formatISODate, formatNumber } from './number-format.js';
import {
  formatBigInt,
  formatDateTime,
  formatTime,
  objectText,
  readBigInt,
  readDateTime,
  readTime,
} from './rich-types.js';
import { maskText, tagsText } from './cell-content.js';
import { plainText } from './dates.js';
import { getFieldValue } from './field-path.js';
import { formatOf } from './internal/format-of.js';
import { formulasPart } from './internal/lazy-parts.js';
import type { FilterEnv } from './filter-match.js';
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
  const code = formatOf(row, column.key)?.numberFormat;
  // A masked column never shows its value, whatever format a cell has
  if (code && column.dataType !== 'masked') {
    const text = formulasPart.get()?.formatNumberCode(value, code, column.dataType, column.locale);
    if (text !== undefined) return text;
  }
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


export type RowPredicate<T = Record<string, unknown>> = (row: GridRow<T>) => boolean;

/** Why a filter does nothing useful. See `validateFilter`. */
export type FilterProblem =
  | 'unknownColumn'
  | 'unknownOperator'
  | 'invalidRegex'
  | 'regexTooLong'
  | 'regexUnsafe'
  | 'unreadableBetween'
  | 'unknownRelativeDate';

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


/** The operator a column's `filterComponent` filter is stored under. */
export const COMPONENT_FILTER_OPERATOR = 'custom';

export const FILTER_OPERATORS: ReadonlySet<string> = new Set<FilterOperator>([
  'contains', 'notContains', 'equals', 'notEquals', 'startsWith', 'endsWith', 'gt', 'gte', 'lt', 'lte',
  'between', 'in', 'notIn', 'isEmpty', 'isNotEmpty', 'regex', 'relative',
]);

/** The own-operator entry of a column for a key, if it has one. */
export function customOperator<T>(column: ColumnDef<T>, key: string): CustomFilterOperator<T> | undefined {
  for (const o of column.filterOperators ?? []) if (typeof o === 'object' && o.key === key) return o;
  return undefined;
}

/**
 * The two problems that make `restoreState` drop a filter: an unknown column or operator. It needs none of the
 * filter code, so a saved state restores before that code has loaded. `validateFilter` finds the rest.
 */
export function filterStructureProblem<T>(filter: ColumnFilter, columns: ReadonlyArray<ColumnDef<T>>): 'unknownColumn' | 'unknownOperator' | null {
  const column = columns.find((c) => c.key === filter.colKey);
  if (!column) return 'unknownColumn';
  const parts = filterConditions(filter);
  if (!parts) return 'unknownOperator';
  for (const part of parts) {
    if (customOperator(column, part.operator) || (part.operator === COMPONENT_FILTER_OPERATOR && column.filterTest)) continue;
    if (!FILTER_OPERATORS.has(part.operator)) return 'unknownOperator';
  }
  return null;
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

/** The filters `filterRows` applies. `GridState` and `ServerBlockRequest` both satisfy it. */
export interface FilterQuery {
  filters?: ColumnFilter[];
  compoundFilter?: CompoundFilter | null;
  quickSearch?: string;
}


export const NATURAL_COLLATOR = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: 'base',
});

const MAX_COLLATOR_CACHE = 256;
const naturalCollators = new Map<string, Intl.Collator>();

export function isDefaultCollation(options?: SortCollationOptions): boolean {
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
