import { isDayFirst, toISODate } from './dates.js';
import { normalizeNumberText } from './number-format.js';
import { parseTagsText } from './cell-content.js';
import { readBigInt, readDateTime, readTime, timeToText } from './rich-types.js';
import { roundFloat } from './internal/round.js';
import type {
  CellRange,
  ColumnDef,
  ColumnKey,
  GridRow,
  RowId,
  ValidationResult,
} from './types.js';

export interface NormalizedRange {
  minRow: number;
  maxRow: number;
  minCol: number;
  maxCol: number;
}

export function normalizeRange(range: CellRange): NormalizedRange {
  return {
    minRow: Math.min(range.start.rowIndex, range.end.rowIndex),
    maxRow: Math.max(range.start.rowIndex, range.end.rowIndex),
    minCol: Math.min(range.start.colIndex, range.end.colIndex),
    maxCol: Math.max(range.start.colIndex, range.end.colIndex),
  };
}

export function isCellInRanges(rowIndex: number, colIndex: number, ranges: CellRange[]): boolean {
  for (const r of ranges) {
    const n = normalizeRange(r);
    if (
      rowIndex >= n.minRow &&
      rowIndex <= n.maxRow &&
      colIndex >= n.minCol &&
      colIndex <= n.maxCol
    ) {
      return true;
    }
  }
  return false;
}


const CURRENCY_SYMBOLS = /[$€£¥₹]/g;

const MONTH_NAME = /\b(jan(uary)?|feb(ruary)?|mar(ch)?|apr(il)?|may|june?|july?|aug(ust)?|sep(t(ember)?)?|oct(ober)?|nov(ember)?|dec(ember)?)\b/i;

function parseDateInput(raw: string, locale?: string): string | null {
  const s = raw.trim();
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s) ?? /^(\d{4})\/(\d{1,2})\/(\d{1,2})$/.exec(s);
  const dayFirst = isDayFirst(locale);
  // Dots and dashes are only read as a date in a locale that writes them
  const us = (dayFirst ? /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/ : /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/).exec(s);
  let y: number;
  let m: number;
  let d: number;
  if (iso) {
    [y, m, d] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  } else if (us) {
    [m, d, y] = [Number(us[dayFirst ? 2 : 1]), Number(us[dayFirst ? 1 : 2]), Number(us[3])];
  } else if (/^\d{4}-\d{2}-\d{2}[T ]/.test(s)) {
    return toISODate(s);
  } else {
    const t = new Date(s);
    if (Number.isNaN(t.getTime()) || !MONTH_NAME.test(s)) return null;
    [y, m, d] = [t.getFullYear(), t.getMonth() + 1, t.getDate()];
  }
  const check = new Date(Date.UTC(y, m - 1, d));
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) return null;
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

const DATE_AND_TIME = /^(.*?)[T\s]+(\d{1,2}):(\d{2})(?::(\d{2})(\.\d+)?)?\s*(am|pm)?\s*(Z|[+-]\d{2}:?\d{2})?$/i;

/**
 * Reads typed or pasted date and time text into `yyyy-mm-ddThh:mm`, with seconds and a zone when
 * the text had them. The date is read as `coercePastedValue` reads a date. Null when it cannot be read.
 */
function parseDateTimeInput(raw: string, locale?: string): string | null {
  const s = raw.trim();
  const m = DATE_AND_TIME.exec(s);
  if (!m) return parseDateInput(s, locale);
  const day = parseDateInput(m[1], locale);
  if (day === null) return null;
  let h = Number(m[2]);
  const min = Number(m[3]);
  const sec = m[4] === undefined ? undefined : Number(m[4]);
  const ampm = m[6]?.toLowerCase();
  if (min > 59 || (sec ?? 0) > 59) return null;
  if (ampm) {
    if (h < 1 || h > 12) return null;
    h = (h % 12) + (ampm === 'pm' ? 12 : 0);
  } else if (h > 23) {
    return null;
  }
  const two = (n: number) => String(n).padStart(2, '0');
  const text = `${day}T${two(h)}:${two(min)}${sec === undefined ? '' : `:${two(sec)}${m[5] ?? ''}`}${m[7] ?? ''}`;
  return readDateTime(text) === null ? null : text;
}

/** An object or array read from JSON text, or undefined when the text is not one. */
function parseObjectInput(raw: string): object | undefined {
  try {
    const v: unknown = JSON.parse(raw);
    return typeof v === 'object' && v !== null ? v : undefined;
  } catch {
    return undefined;
  }
}

export function coercePastedValue<T = Record<string, unknown>>(
  raw: string,
  column: ColumnDef<T>
): unknown {
  if (column.formulas !== false && raw.startsWith('=')) return raw;
  switch (column.dataType) {
    case 'number':
    case 'currency':
    case 'percent':
    case 'progress':
    case 'rating': {
      let s = raw.trim();
      let negative = false;
      // Accounting negatives: (1,234.50)
      const paren = /^\((.*)\)$/.exec(s);
      if (paren) {
        negative = true;
        s = paren[1];
      }
      const hasPercent = s.includes('%');
      s = normalizeNumberText(s.replace(CURRENCY_SYMBOLS, '').replace(/[%\s]/g, ''), column.locale);
      s = s.replace(/,/g, '').replace(/−/g, '-');
      const n = Number(s);
      if (s === '' || !Number.isFinite(n)) return raw;
      const signed = negative ? -n : n;
      const isRatioType = column.dataType !== 'progress' && column.dataType !== 'rating';
      return hasPercent && isRatioType ? roundFloat(signed / 100) : signed;
    }
    case 'boolean': {
      const lower = raw.trim().toLowerCase();
      if (['true', '1', 'yes', 'y', 'on'].includes(lower)) return true;
      if (['false', '0', 'no', 'n', 'off'].includes(lower)) return false;
      return raw;
    }
    case 'date':
      return parseDateInput(raw, column.locale) ?? raw;
    case 'datetime':
      return parseDateTimeInput(raw, column.locale) ?? raw;
    case 'time': {
      const seconds = readTime(raw);
      return seconds === null ? raw : timeToText(seconds);
    }
    case 'bigint':
      return readBigInt(raw, column.locale) ?? raw;
    case 'object':
      return parseObjectInput(raw) ?? raw;
    case 'tags':
      return parseTagsText(raw, column);
    default:
      return raw;
  }
}

/**
 * True when a number or date column holds text that could not be read as one. Such text is kept,
 * since throwing away what someone typed is worse, so this is how a caller can tell it from a value.
 * A formula, an empty string and a value that is not text are never unreadable.
 */
export function isUnreadableEntry<T = Record<string, unknown>>(value: unknown, column: ColumnDef<T>): boolean {
  if (typeof value !== 'string' || value.trim() === '' || (column.formulas !== false && value.startsWith('='))) return false;
  switch (column.dataType) {
    case 'number':
    case 'currency':
    case 'percent':
    case 'progress':
    case 'rating':
      return typeof coercePastedValue(value, column) === 'string';
    case 'date':
      return parseDateInput(value, column.locale) === null;
    case 'datetime':
      return parseDateTimeInput(value, column.locale) === null;
    case 'time':
      return readTime(value) === null;
    case 'bigint':
      return readBigInt(value, column.locale) === null;
    case 'object':
      return parseObjectInput(value) === undefined;
    default:
      return false;
  }
}

// ==================== CELL VALIDATION ENGINE ====================

export function validationCellKey(rowId: RowId, colKey: ColumnKey): string {
  return `${String(rowId)}::${colKey}`;
}

export function validateCellValue<T = Record<string, unknown>>(
  value: unknown,
  row: GridRow<T>,
  column: ColumnDef<T>
): ValidationResult {
  if (!column.validators || column.validators.length === 0) {
    return { valid: true };
  }

  const fallback = `Invalid value for ${column.title}`;
  for (const validator of column.validators) {
    let res: ReturnType<typeof validator>;
    try {
      res = validator(value, row, column);
    } catch (err) {
      // A throwing validator must not take the grid down; surface it as an error on the cell.
      return { valid: false, message: err instanceof Error && err.message ? err.message : fallback, severity: 'error' };
    }
    if (res === true || res === undefined || res === null) continue;
    if (res === false) {
      return { valid: false, message: fallback, severity: 'error' };
    }
    if (typeof res === 'string') {
      return { valid: false, message: res || fallback, severity: 'error' };
    }
    if (!res.valid) {
      return {
        valid: false,
        message: res.message || fallback,
        severity: res.severity ?? 'error',
      };
    }
  }

  return { valid: true };
}

export function validateGridRows<T = Record<string, unknown>>(
  rows: GridRow<T>[],
  columns: ColumnDef<T>[],
  getValue: (row: GridRow<T>, col: ColumnDef<T>) => unknown
): Record<string, ValidationResult> {
  const errors: Record<string, ValidationResult> = {};
  for (const row of rows) {
    if (row.kind && row.kind !== 'data') continue;
    for (const col of columns) {
      if (!col.validators || col.validators.length === 0) continue;
      const val = getValue(row, col);
      const res = validateCellValue(val, row, col);
      if (!res.valid) {
        errors[validationCellKey(row.id, col.key)] = res;
      }
    }
  }
  return errors;
}

/**
 * Re-validates only the given rows and merges the result into a previous error map.
 * Every column of each changed row is re-run, so validators that read other fields of
 * the same row stay correct. The result equals a full `validateGridRows` run as long as
 * the other rows are unchanged and validators only look at their own row.
 */
export function revalidateGridRows<T = Record<string, unknown>>(
  previous: Record<string, ValidationResult>,
  changedRows: GridRow<T>[],
  columns: ColumnDef<T>[],
  getValue: (row: GridRow<T>, col: ColumnDef<T>) => unknown
): Record<string, ValidationResult> {
  const next = { ...previous };
  for (const row of changedRows) {
    for (const col of columns) delete next[validationCellKey(row.id, col.key)];
  }
  return Object.assign(next, validateGridRows(changedRows, columns, getValue));
}
