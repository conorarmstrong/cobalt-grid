// Reading pasted text into a typed value, apart from `spreadsheet-engine.ts` so a first load that only validates leaves it out.
import { toISODate } from './dates.js';
import { isDayFirst } from './day-first.js';
import { normalizeNumberText } from './number-format.js';
import { parseTagsText } from './cell-content.js';
import { readBigInt, readDateTime, readTime, timeToText } from './rich-types.js';
import { roundFloat } from './internal/round.js';
import type { ColumnDef } from './types.js';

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
 * The value a number editor, the formula bar or a cell input stores for typed text. It reads the text as
 * `coercePastedValue` does, so accounting parentheses, the Unicode minus and currency marks give the same
 * number, and text that is not a finite number stays as typed. Blank text is null. On a percent column a
 * number below 1 with no percent sign is the ratio, and any other is a percentage: 0.125, 12.5 and 12.5% are the same.
 */
export function coerceNumberEntry<T = Record<string, unknown>>(text: string, column: ColumnDef<T>): unknown {
  if (text.trim() === '') return null;
  if (column.dataType !== 'percent') {
    const n = coercePastedValue(text, column);
    return typeof n === 'number' ? n : text;
  }
  const n = coercePastedValue(text.replace(/%/g, ''), { ...column, dataType: 'number' });
  if (typeof n !== 'number') return text;
  if (!text.includes('%') && Math.abs(n) < 1) return n;
  // Move the point two places in the decimal text, so 1.1 gives 0.011 and not 0.011000000000000001
  const m = /^(-?[\d.]+)(?:e([+-]?\d+))?$/i.exec(String(n));
  return m ? Number(`${m[1]}e${Number(m[2] ?? 0) - 2}`) : n / 100;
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

