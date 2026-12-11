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
