/**
 * Calendar dates from the mixed values grids hold: `Date` objects, ISO text and other text.
 *
 * A `Date` is an instant, so which day it means is a guess. One at exactly midnight UTC is read
 * as that UTC day, since `new Date('2026-07-01')` and date-only data make those. Any other is
 * read in local time, since `new Date(2026, 6, 1)` and date pickers make those. Text with no time
 * zone keeps the day it spells out.
 */

const DAY_MS = 86_400_000;

/** Dates read from text with no zone. Their UTC fields hold the time as written. */
const writtenAsUtc = new WeakSet<Date>();

/** Marks a Date whose UTC fields hold the time as it was written. */
export function markWrittenAsUtc(d: Date): Date {
  writtenAsUtc.add(d);
  return d;
}

// From the local fields, not getTimezoneOffset(), which rounds to whole minutes: old zones such as
// Madras time in 1900 (+5:21:10) have seconds, and the rounding would leave a fraction of a day
const localWall = (d: Date): number => {
  const w = new Date(0);
  w.setUTCFullYear(d.getFullYear(), d.getMonth(), d.getDate());
  w.setUTCHours(d.getHours(), d.getMinutes(), d.getSeconds(), d.getMilliseconds());
  return w.getTime();
};

function instantWall(d: Date): number | null {
  const t = d.getTime();
  if (Number.isNaN(t)) return null;
  return t % DAY_MS === 0 || writtenAsUtc.has(d) ? t : localWall(d);
}

const DATE_ONLY = /^(\d{4})-(\d{1,2})-(\d{1,2})$/;
const YEAR_MONTH = /^\d{4}(?:-\d{2})?$/;
const NO_ZONE = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)$/;
const ZONED = /(?:Z|GMT|UTC|[+-]\d{2}:?\d{2})(?:\s*\([^)]*\))?$/i;

/**
 * The date and time a value shows on a clock and calendar, as milliseconds whose UTC fields hold
 * it. Null when the value is not a date.
 */
export function toWallClockMs(value: unknown): number | null {
  if (value instanceof Date) return instantWall(value);
  if (value === null || value === undefined) return null;
  const s = String(value).trim();
  const ymd = DATE_ONLY.exec(s);
  if (ymd) {
    const [y, m, d] = [Number(ymd[1]), Number(ymd[2]), Number(ymd[3])];
    const t = Date.UTC(y, m - 1, d);
    return new Date(t).getUTCMonth() === m - 1 ? t : null;
  }
  const plain = NO_ZONE.exec(s);
  if (plain) {
    const t = Date.parse(`${plain[1]}T${plain[2]}Z`);
    return Number.isNaN(t) ? null : t;
  }
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return null;
  return YEAR_MONTH.test(s) || ZONED.test(s) ? instantWall(d) : localWall(d);
}

/** A Date as text: `yyyy-mm-dd`, with ` hh:mm:ss` when it has a time. Empty when it is not valid. */
export function dateToText(d: Date): string {
  const t = instantWall(d);
  if (t === null) return '';
  const iso = new Date(t).toISOString();
  return t % DAY_MS === 0 ? iso.slice(0, 10) : `${iso.slice(0, 10)} ${iso.slice(11, 19)}`;
}

/** The text of a raw cell value, with a Date as a date and not as JavaScript prints one. */
export function plainText(v: unknown, dayOnly = false): string {
  if (!(v instanceof Date)) return String(v);
  return dayOnly ? (toISODate(v) ?? '') : dateToText(v);
}

/** Numeric dates are read day first in this locale. */
export function isDayFirst(locale: string | undefined): boolean {
  if (!locale) return false;
  try {
    const parts = new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'numeric', day: 'numeric' }).formatToParts(0);
    return parts.findIndex((p) => p.type === 'day') < parts.findIndex((p) => p.type === 'month');
  } catch {
    return false;
  }
}

/** The calendar day a value shows, as `yyyy-mm-dd`. Null when the value is not a date. */
export function toISODate(value: unknown): string | null {
  const t = toWallClockMs(value);
  return t === null ? null : new Date(t).toISOString().slice(0, 10);
}
