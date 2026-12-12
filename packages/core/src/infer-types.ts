import { getCellValue } from './data-pipeline.js';
import { isGridRow, type CellDataType, type ColumnDef, type GridRow } from './types.js';

/** What `inferColumnType` can be told. */
export interface InferTypesOptions<T = Record<string, unknown>> {
  /** How many rows to read, from the first. Default 200. */
  sample?: number;
  /**
   * Your own rule. It gets the non-empty values found in the sample, and the column. Return a data
   * type name, a settings object to merge into the column, such as `{ type: 'money' }` for a named
   * set in `columnTypes`, or `undefined` to leave it to the built-in rules.
   */
  infer?: (values: unknown[], column: ColumnDef<T>) => CellDataType | Partial<ColumnDef<T>> | undefined;
}

/** What `inferColumnsFromRows` can be told. */
export interface InferColumnsOptions<T = Record<string, unknown>> extends InferTypesOptions<T> {
  /** Base settings merged into each generated column (for example `{ editable: true }`). */
  defaults?: Partial<Omit<ColumnDef<T>, 'key'>>;
}

const DEFAULT_SAMPLE = 200;
/** A hard stop, so a huge `sample` cannot hold the page */
const MAX_SAMPLE = 5000;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const ISO_DATETIME = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?$/;

function isEmpty(v: unknown): boolean {
  return v === null || v === undefined || v === '' || (typeof v === 'string' && v.trim() === '');
}

/**
 * The type the values suggest. All booleans, all finite numbers, all bigints, all dates or all
 * arrays of text. Dates are `Date` objects or ISO text, `date` when none has a time and `datetime`
 * otherwise. Any mixture, and plain text, gives undefined so the column stays as it is.
 */
export function builtInColumnType(values: unknown[]): CellDataType | undefined {
  if (values.length === 0) return undefined;
  if (values.every((v) => typeof v === 'boolean')) return 'boolean';
  if (values.every((v) => typeof v === 'number' && Number.isFinite(v))) return 'number';
  if (values.every((v) => typeof v === 'bigint')) return 'bigint';
  if (values.every((v) => Array.isArray(v) && v.every((x) => typeof x === 'string'))) return 'tags';
  if (values.every((v) => typeof v === 'object' && v !== null && !(v instanceof Date))) return 'object';
  let timed = false;
  let dates = true;
  for (const v of values) {
    if (v instanceof Date) {
      if (Number.isNaN(v.getTime())) return undefined;
      // Midnight in either zone is a day. Dates are read in local time unless they are midnight UTC.
      const utc = v.getUTCHours() + v.getUTCMinutes() + v.getUTCSeconds() + v.getUTCMilliseconds();
      const local = v.getHours() + v.getMinutes() + v.getSeconds() + v.getMilliseconds();
      if (utc !== 0 && local !== 0) timed = true;
    } else if (typeof v === 'string' && ISO_DAY.test(v.trim())) {
      // a day with no time
    } else if (typeof v === 'string' && ISO_DATETIME.test(v.trim())) {
      timed = true;
    } else {
      dates = false;
      break;
    }
  }
  return dates ? (timed ? 'datetime' : 'date') : undefined;
}

/**
 * The settings to add to a column that has no `dataType`, read from the first rows. Undefined when
 * there is nothing to say: the column has a type, has no values yet, or the values do not agree.
 * A `Date` at midnight, in local time or UTC, is a day.
 */
export function inferColumnType<T>(
  column: ColumnDef<T>,
  rows: ReadonlyArray<T | GridRow<T>>,
  options: InferTypesOptions<T> = {}
): Partial<ColumnDef<T>> | undefined {
  if (column.dataType !== undefined) return undefined;
  const limit = Math.max(1, Math.min(MAX_SAMPLE, Math.floor(options.sample ?? DEFAULT_SAMPLE) || DEFAULT_SAMPLE));
  const values: unknown[] = [];
  const n = Math.min(rows.length, limit);
  for (let i = 0; i < n; i++) {
    const item = rows[i];
    const row = isGridRow<T>(item) ? item : ({ id: i, data: item as T } as GridRow<T>);
    if (row.kind === 'group' || row.kind === 'detail') continue;
    let v: unknown;
    try {
      v = getCellValue(row, column);
    } catch {
      continue;
    }
    // A formula is text until it is worked out
    if (!isEmpty(v) && !(typeof v === 'string' && v.startsWith('='))) values.push(v);
  }
  if (values.length === 0) return undefined;
  if (options.infer) {
    let own: ReturnType<NonNullable<InferTypesOptions<T>['infer']>>;
    try {
      own = options.infer(values, column);
    } catch {
      own = undefined;
    }
    if (typeof own === 'string') return { dataType: own };
    if (own && typeof own === 'object') return own;
  }
  const type = builtInColumnType(values);
  return type ? { dataType: type } : undefined;
}

const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function titleFromKey(key: string): string {
  const spaced = key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim();
  if (!spaced) return key;
  return spaced.replace(/(^|\s)\S/g, (m) => m.toUpperCase());
}

/**
 * Generates typed `ColumnDef`s from the keys and values of the first rows. Preserves first-seen
 * key order across the sampled rows and infers each column's `dataType` with `inferColumnType`.
 * Returns an empty array when `rows` is empty or contains no object records.
 */
export function inferColumnsFromRows<T = Record<string, unknown>>(
  rows: ReadonlyArray<T | GridRow<T>>,
  options: InferColumnsOptions<T> = {}
): ColumnDef<T>[] {
  if (!rows || rows.length === 0) return [];
  const limit = Math.max(1, Math.min(MAX_SAMPLE, Math.floor(options.sample ?? DEFAULT_SAMPLE) || DEFAULT_SAMPLE));
  const n = Math.min(rows.length, limit);
  const keys = new Set<string>();
  for (let i = 0; i < n; i++) {
    const item = rows[i];
    if (isGridRow<T>(item)) {
      if (item.kind === 'group' || item.kind === 'detail') continue;
      const data = item.data;
      if (data && typeof data === 'object' && !Array.isArray(data)) {
        for (const k of Object.keys(data)) {
          if (!UNSAFE_KEYS.has(k)) keys.add(k);
        }
      }
    } else if (item && typeof item === 'object' && !Array.isArray(item)) {
      for (const k of Object.keys(item)) {
        if (!UNSAFE_KEYS.has(k)) keys.add(k);
      }
    }
  }
  if (keys.size === 0) return [];
  const columns: ColumnDef<T>[] = [];
  for (const key of keys) {
    const col: ColumnDef<T> = {
      ...options.defaults,
      key,
      title: titleFromKey(key),
    };
    const inferred = inferColumnType<T>(col, rows, options);
    if (inferred) {
      for (const [k, v] of Object.entries(inferred)) {
        if (v !== undefined && (col as unknown as Record<string, unknown>)[k] === undefined) {
          (col as unknown as Record<string, unknown>)[k] = v;
        }
      }
    }
    columns.push(col);
  }
  return columns;
}
