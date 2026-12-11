import { maskText, tagsText } from './cell-content.js';
import { plainText, toWallClockMs } from './dates.js';
import type { CellDataType, ColumnDef } from './types.js';

/**
 * Reading, showing and ordering the `datetime`, `time`, `bigint` and `object` column types.
 *
 * A date and time is read as `dates.ts` reads a date: a `Date` is read in local time unless it is
 * exactly midnight UTC, and text with no zone keeps the clock time it spells out. A time is held as
 * `HH:mm` or `HH:mm:ss` text. A bigint is held as a `bigint`, or as digits in text, and is never
 * turned into a `number`, which would round it. An object is shown as JSON.
 */

const DAY_MS = 86_400_000;

const RICH: ReadonlySet<string> = new Set<CellDataType>(['datetime', 'time', 'bigint', 'object', 'tags']);

/** True for the column types this file reads and shows. */
export function isRichType(dataType: string | undefined): boolean {
  return dataType !== undefined && RICH.has(dataType);
}

// ==================== DATE AND TIME ====================

/** Text this reads as a date and time. Text in other forms is for `coercePastedValue` to turn into this. */
const ISO_DATETIME =
  /^\d{4}-\d{1,2}-\d{1,2}(?:[T ]\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?\s*(?:Z|[+-]\d{2}:?\d{2})?)?$/i;

/**
 * The clock and calendar time a value shows, as milliseconds whose UTC fields hold it. Null when
 * the value is not a `Date` or ISO text. Numbers are not read, as they could be seconds or milliseconds.
 */
export function readDateTime(value: unknown): number | null {
  if (value instanceof Date) return toWallClockMs(value);
  if (typeof value !== 'string') return null;
  const s = value.trim();
  return ISO_DATETIME.test(s) ? toWallClockMs(s) : null;
}

const pad = (n: number, width = 2): string => String(n).padStart(width, '0');

/** `yyyy-mm-dd` and `hh:mm`, with `:ss` when the seconds are not zero. */
function isoParts(ms: number): { date: string; time: string } {
  const d = new Date(ms);
  const sec = d.getUTCSeconds();
  return {
    date: `${pad(d.getUTCFullYear(), 4)}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`,
    time: `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}${sec || d.getUTCMilliseconds() ? `:${pad(sec)}` : ''}`,
  };
}

/** Text that a datetime editor and a paste read back: `yyyy-mm-ddThh:mm`, with seconds when there are some. */
export function dateTimeToEditText(ms: number): string {
  const p = isoParts(ms);
  return `${p.date}T${p.time}`;
}

const formatters = new Map<string, Intl.DateTimeFormat | null>();

function formatterFor(key: string, locale: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat | null {
  let f = formatters.get(key);
  if (f === undefined) {
    try {
      f = new Intl.DateTimeFormat(locale, { timeZone: 'UTC', ...options });
    } catch {
      f = null;
    }
    if (formatters.size >= 200) formatters.clear();
    formatters.set(key, f);
  }
  return f;
}

/** A date and time as a locale writes it. Without a locale, as `yyyy-mm-dd hh:mm`. */
export function formatDateTime(ms: number, locale?: string): string {
  const withSeconds = new Date(ms).getUTCSeconds() !== 0;
  if (locale) {
    const f = formatterFor(`dt|${locale}|${withSeconds}`, locale, {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      ...(withSeconds ? { second: '2-digit' } : null),
    });
    if (f) return f.format(new Date(ms));
  }
  const p = isoParts(ms);
  return `${p.date} ${p.time}`;
}

/** Midnight of the day a date and time falls on, in the same milliseconds. */
export const dayOfMs = (ms: number): number => Math.floor(ms / DAY_MS) * DAY_MS;

const TIME_TEXT = /^(\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?\s*(am|pm)?$/i;

/**
 * The seconds since midnight a value shows. Reads `HH:mm`, `HH:mm:ss`, `h:mm pm`, a `Date` and
 * ISO date and time text, the last two by their clock time. Null when it is none of these.
 */
export function readTime(value: unknown): number | null {
  if (value instanceof Date || (typeof value === 'string' && ISO_DATETIME.test(value.trim()) && /[T ]/.test(value.trim()))) {
    const ms = readDateTime(value);
    return ms === null ? null : Math.floor((((ms % DAY_MS) + DAY_MS) % DAY_MS) / 1000);
  }
  if (typeof value !== 'string') return null;
  const m = TIME_TEXT.exec(value.trim());
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2]);
  const sec = m[3] === undefined ? 0 : Number(m[3]);
  const ampm = m[4]?.toLowerCase();
  if (min > 59 || sec > 59) return null;
  if (ampm) {
    if (h < 1 || h > 12) return null;
    h = (h % 12) + (ampm === 'pm' ? 12 : 0);
  } else if (h > 23) {
    return null;
  }
  return h * 3600 + min * 60 + sec;
}

/** Seconds since midnight as `HH:mm`, or `HH:mm:ss` when the seconds are not zero. */
export function timeToText(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  return `${pad(h)}:${pad(m)}${s ? `:${pad(s)}` : ''}`;
}

/** A time of day as a locale writes it. Without a locale, as `HH:mm`. */
export function formatTime(seconds: number, locale?: string): string {
  if (locale) {
    const withSeconds = seconds % 60 !== 0;
    const f = formatterFor(`t|${locale}|${withSeconds}`, locale, {
      hour: '2-digit',
      minute: '2-digit',
      ...(withSeconds ? { second: '2-digit' } : null),
    });
    if (f) return f.format(new Date(seconds * 1000));
  }
  return timeToText(seconds);
}

// ==================== BIG INTEGERS ====================

const INTEGER_TEXT = /^[+-]?\d+$/;
const numberFormats = new Map<string, Intl.NumberFormat | null>();

function numberFormat(locale: string | undefined): Intl.NumberFormat | null {
  const key = locale ?? '';
  let f = numberFormats.get(key);
  if (f === undefined) {
    try {
      f = new Intl.NumberFormat(locale ?? 'en-US', { maximumFractionDigits: 0 });
    } catch {
      f = null;
    }
    if (numberFormats.size >= 100) numberFormats.clear();
    numberFormats.set(key, f);
  }
  return f;
}

/** The character a locale puts between groups of digits, such as `,` or a space. Empty if it has none. */
function groupSeparator(locale: string | undefined): string {
  return numberFormat(locale)?.formatToParts(1_000_000).find((p) => p.type === 'group')?.value ?? ',';
}

/**
 * A `bigint`, a whole `number` or text of digits as a `bigint`. Text may carry a sign, and the
 * grouping a locale writes. Null for anything else, including a number with a fraction.
 */
export function readBigInt(value: unknown, locale?: string): bigint | null {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number') return Number.isInteger(value) ? BigInt(value) : null;
  if (typeof value !== 'string') return null;
  let s = value.trim().replace(/[\s\u00a0\u202f_']/g, '');
  const group = groupSeparator(locale);
  // "1.5" under a locale that groups with dots is not fifteen, so groups must look like groups
  if (group && /[,.]/.test(group) && new RegExp(`^[+-]?\\d{1,3}(?:\\${group}\\d{2,3})*\\${group}\\d{3}$`).test(s)) s = s.split(group).join('');
  return INTEGER_TEXT.test(s) ? BigInt(s) : null;
}

/** A bigint written with a locale's grouping. Digits are never rounded. */
export function formatBigInt(value: bigint, locale?: string): string {
  const f = numberFormat(locale);
  return f ? f.format(value) : value.toString();
}

/** True when a spreadsheet can hold a bigint as a number. Excel keeps 15 digits. */
export const isSafeBigInt = (b: bigint): boolean => b > -1_000_000_000_000_000n && b < 1_000_000_000_000_000n;

// ==================== OBJECTS ====================

/** An object or array as JSON text. Never throws: a cycle or a bigint inside is written as text. */
export function objectText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  try {
    const seen = new WeakSet<object>();
    const text = JSON.stringify(value, (_k, v: unknown) => {
      if (typeof v === 'bigint') return v.toString();
      if (typeof v === 'object' && v !== null) {
        if (seen.has(v)) return '[circular]';
        seen.add(v);
      }
      return v;
    });
    return text ?? String(value);
  } catch {
    return String(value);
  }
}

// ==================== BY COLUMN ====================

/** The text of a raw cell value for search, copy and export, as the column's type writes it. */
export function cellText<T>(value: unknown, col: ColumnDef<T>): string {
  if (value === null || value === undefined) return '';
  switch (col.dataType) {
    case 'object':
      return objectText(value);
    case 'time': {
      const s = readTime(value);
      return s === null ? plainText(value) : timeToText(s);
    }
    case 'actions':
    case 'button':
      return '';
    case 'tags':
      return tagsText(value, col);
    case 'masked':
      return maskText(value, col.content?.keep, col.content?.maskChar);
    default:
      return plainText(value, col.dataType === 'date');
  }
}

/**
 * What a sort compares for a value of one of these types: milliseconds for a datetime, seconds for
 * a time, a `bigint`, or JSON text for an object. Null when the value is empty or unreadable, so
 * it sorts with the empty cells. Undefined for other types, which sort as they always did.
 */
export function richSortValue<T>(col: ColumnDef<T>, value: unknown): number | bigint | string | null | undefined {
  switch (col.dataType) {
    case 'datetime':
      return readDateTime(value);
    case 'time':
      return readTime(value);
    case 'bigint':
      return readBigInt(value, col.locale);
    case 'object':
      return value === null || value === undefined || value === '' ? null : objectText(value);
    case 'tags': {
      const text = tagsText(value, col);
      return text === '' ? null : text;
    }
    default:
      return undefined;
  }
}

/** The columns that hold data: without `actions` columns, which are left out of exports and copies. */
export function dataColumns<C extends { dataType?: string }>(columns: C[]): C[] {
  const holdsNothing = (c: { dataType?: string }) => c.dataType === 'actions' || c.dataType === 'button';
  return columns.some(holdsNothing) ? columns.filter((c) => !holdsNothing(c)) : columns;
}

/**
 * The text that goes on the clipboard for a cell of one of these types, in a form a paste reads
 * back: ISO text for a date and time, `HH:mm` for a time, digits for a bigint, JSON for an object,
 * and nothing for an `actions` cell. Undefined for other types, which copy as they always did.
 */
export function cellCopyText<T>(value: unknown, col: ColumnDef<T>): string | undefined {
  switch (col.dataType) {
    case 'actions':
    case 'button':
      return '';
    case 'tags':
      return tagsText(value, col);
    case 'masked':
      return maskText(value, col.content?.keep, col.content?.maskChar);
    case 'datetime': {
      if (!(value instanceof Date)) return undefined;
      const ms = readDateTime(value);
      return ms === null ? '' : dateTimeToEditText(ms);
    }
    case 'time': {
      const s = readTime(value);
      return s !== null && typeof value !== 'string' ? timeToText(s) : undefined;
    }
    case 'bigint':
      return typeof value === 'bigint' ? value.toString() : undefined;
    case 'object':
      return objectText(value);
    default:
      return undefined;
  }
}
