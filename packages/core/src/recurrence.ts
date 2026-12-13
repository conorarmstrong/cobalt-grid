// Repeating events. A subset of RFC 5545 RRULE is expanded into the start times of each occurrence.
// Times are wall clock: a time is the clock and calendar a person sees, with no time zone and no
// daylight saving shifts, so "every day at 09:00" is 09:00 on each day.

import { toWallClockMs } from './dates.js';

const DAY_MS = 86_400_000;
const MIN_MS = 60_000;

export type RecurrenceFrequency = 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';

/** A weekday, as `MO` to `SU`, with a number in front for the nth one of a month or year, as `2TU` or `-1FR`. */
export type RecurrenceDay = string;

export interface RecurrenceRule {
  freq: RecurrenceFrequency;
  /** Every n days, weeks, months or years. Default 1. */
  interval?: number;
  /** How many occurrences there are in all, counted from the first. */
  count?: number;
  /** The last moment an occurrence may start, as a date, a Date or wall clock milliseconds. Included. */
  until?: string | Date | number;
  /** Weekdays, as `['MO', 'WE']`. With a monthly or yearly rule a number may lead: `'-1FR'` is the last Friday. */
  byDay?: RecurrenceDay[];
  /** Days of the month, 1 to 31, or -1 for the last day, -2 for the one before. */
  byMonthDay?: number[];
  /** Months, 1 to 12. */
  byMonth?: number[];
  /** The day a week starts on, as `MO` to `SU`. Default `MO`. */
  weekStart?: string;
}

const WEEKDAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
const FREQS = ['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'];

/**
 * Reads an RRULE, as `FREQ=WEEKLY;BYDAY=MO,WE;COUNT=10`. A leading `RRULE:` is allowed. Throws when
 * the rule has no known `FREQ`.
 */
export function parseRecurrenceRule(text: string): RecurrenceRule {
  const body = text.trim().replace(/^RRULE:/i, '');
  const parts = new Map<string, string>();
  for (const part of body.split(';')) {
    const eq = part.indexOf('=');
    if (eq > 0) parts.set(part.slice(0, eq).trim().toUpperCase(), part.slice(eq + 1).trim());
  }
  const freq = (parts.get('FREQ') ?? '').toUpperCase();
  if (!FREQS.includes(freq)) throw new Error(`Unsupported recurrence rule: ${text}`);
  const rule: RecurrenceRule = { freq: freq as RecurrenceFrequency };
  const nums = (key: string) =>
    parts.get(key)?.split(',').map((n) => parseInt(n, 10)).filter((n) => Number.isFinite(n));
  const interval = Number(parts.get('INTERVAL'));
  if (interval >= 1) rule.interval = Math.floor(interval);
  const count = Number(parts.get('COUNT'));
  if (count >= 1) rule.count = Math.floor(count);
  const until = parts.get('UNTIL');
  if (until) rule.until = until;
  const byDay = parts.get('BYDAY');
  if (byDay) rule.byDay = byDay.split(',').map((d) => d.trim().toUpperCase()).filter((d) => /^[+-]?\d*(SU|MO|TU|WE|TH|FR|SA)$/.test(d));
  const monthDay = nums('BYMONTHDAY');
  if (monthDay?.length) rule.byMonthDay = monthDay;
  const month = nums('BYMONTH');
  if (month?.length) rule.byMonth = month;
  const wkst = parts.get('WKST')?.toUpperCase();
  if (wkst && WEEKDAYS.includes(wkst)) rule.weekStart = wkst;
  return rule;
}

/** A rule as RRULE text. */
export function formatRecurrenceRule(rule: RecurrenceRule): string {
  const out = [`FREQ=${rule.freq}`];
  if (rule.interval && rule.interval > 1) out.push(`INTERVAL=${rule.interval}`);
  if (rule.count) out.push(`COUNT=${rule.count}`);
  if (rule.until !== undefined) {
    const ms = untilMs(rule.until);
    out.push(`UNTIL=${ms === null ? String(rule.until) : new Date(ms).toISOString().replace(/[-:]/g, '').slice(0, 15)}`);
  }
  if (rule.byDay?.length) out.push(`BYDAY=${rule.byDay.join(',')}`);
  if (rule.byMonthDay?.length) out.push(`BYMONTHDAY=${rule.byMonthDay.join(',')}`);
  if (rule.byMonth?.length) out.push(`BYMONTH=${rule.byMonth.join(',')}`);
  if (rule.weekStart) out.push(`WKST=${rule.weekStart}`);
  return out.join(';');
}

/** UNTIL in RFC 5545 is `20261231` or `20261231T235959Z`. Both are read, as well as ISO dates. */
function untilMs(until: string | Date | number): number | null {
  if (typeof until === 'string') {
    const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?)?Z?$/.exec(until.trim());
    if (m) {
      const date = Date.UTC(+m[1], +m[2] - 1, +m[3], m[4] ? +m[4] : 23, m[5] ? +m[5] : 59, m[6] ? +m[6] : 59);
      return date;
    }
  }
  if (typeof until === 'number') return until;
  const ms = toWallClockMs(until);
  // A date with no time takes in the whole day
  return ms !== null && typeof until === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(until.trim()) ? ms + DAY_MS - 1 : ms;
}

export interface ExpandRecurrenceOptions {
  /** The first occurrence, a date and time, or wall clock milliseconds. The time of day repeats. */
  start: unknown;
  rule: RecurrenceRule | string;
  /** Occurrences to leave out, by their start. A day with no time leaves out every occurrence on it. */
  exceptions?: unknown[];
  /** Only occurrences that overlap from this moment. Default the start. */
  from?: unknown;
  /** Only occurrences that overlap up to this moment, not included. Default no end, which needs `count` or `until` or a `limit`. */
  to?: unknown;
  /** How long an occurrence lasts, in minutes. Counts for the overlap with `from`. Default 0. */
  durationMinutes?: number;
  /** The most occurrences returned. Default 1000. */
  limit?: number;
}

/** A date, or a number taken as wall clock milliseconds. */
function wall(value: unknown): number | null {
  return typeof value === 'number' ? (Number.isFinite(value) ? value : null) : toWallClockMs(value);
}

function ymd(ms: number): [number, number, number] {
  const d = new Date(ms);
  return [d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()];
}

function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
}

function weekdayIndex(day: string): number {
  return WEEKDAYS.indexOf(day.slice(-2));
}

function ordinalOf(day: string): number {
  const n = day.slice(0, -2);
  return n === '' ? 0 : parseInt(n, 10);
}

/** Days in [from, to] (day numbers) that match the BYDAY entries. An entry with a number is the nth in the range. */
function matchDays(from: number, to: number, byDay: RecurrenceDay[]): number[] {
  const out = new Set<number>();
  for (const entry of byDay) {
    const wd = weekdayIndex(entry);
    const ord = ordinalOf(entry);
    const all: number[] = [];
    for (let d = from; d <= to; d++) if ((((d + 4) % 7) + 7) % 7 === wd) all.push(d);
    if (ord === 0) all.forEach((d) => out.add(d));
    else {
      const pick = ord > 0 ? all[ord - 1] : all[all.length + ord];
      if (pick !== undefined) out.add(pick);
    }
  }
  return [...out];
}

/** The days of a period that the rule picks, as day numbers, before the start and the limits are applied. */
function candidates(rule: RecurrenceRule, startDay: number, index: number, interval: number): number[] {
  const [sy, sm, sd] = ymd(startDay * DAY_MS);
  const months = rule.byMonth;
  const byDay = rule.byDay;
  const monthDays = (y: number, m: number): number[] => {
    const n = daysInMonth(y, m);
    const first = Math.floor(Date.UTC(y, m, 1) / DAY_MS);
    let days: number[];
    if (rule.byMonthDay?.length) {
      days = rule.byMonthDay.filter((x) => x !== 0 && Math.abs(x) <= n).map((x) => first + (x > 0 ? x - 1 : n + x));
      if (byDay?.length) {
        const hit = new Set(matchDays(first, first + n - 1, byDay));
        days = days.filter((d) => hit.has(d));
      }
    } else if (byDay?.length) days = matchDays(first, first + n - 1, byDay);
    else days = sd <= n ? [first + sd - 1] : [];
    return days;
  };
  if (rule.freq === 'DAILY') {
    const day = startDay + index * interval;
    const [y, m, d] = ymd(day * DAY_MS);
    if (months && !months.includes(m + 1)) return [];
    if (rule.byMonthDay?.length) {
      const n = daysInMonth(y, m);
      if (!rule.byMonthDay.some((x) => (x > 0 ? x : n + x + 1) === d)) return [];
    }
    if (byDay?.length && !byDay.some((e) => weekdayIndex(e) === (((day + 4) % 7) + 7) % 7)) return [];
    return [day];
  }
  if (rule.freq === 'WEEKLY') {
    const wkst = rule.weekStart ? Math.max(0, weekdayIndex(rule.weekStart)) : 1;
    const startWd = (((startDay + 4) % 7) + 7) % 7;
    const weekFirst = startDay - ((startWd - wkst + 7) % 7) + index * interval * 7;
    const wanted = byDay?.length ? byDay.map(weekdayIndex) : [startWd];
    return wanted
      .map((wd) => weekFirst + ((wd - wkst + 7) % 7))
      .filter((d) => !months || months.includes(ymd(d * DAY_MS)[1] + 1))
      .sort((a, b) => a - b);
  }
  if (rule.freq === 'MONTHLY') {
    const total = sy * 12 + sm + index * interval;
    const y = Math.floor(total / 12);
    const m = ((total % 12) + 12) % 12;
    if (months && !months.includes(m + 1)) return [];
    return monthDays(y, m).sort((a, b) => a - b);
  }
  // YEARLY
  const y = sy + index * interval;
  if (months || rule.byMonthDay?.length) {
    const list = months ?? [sm + 1];
    return list.flatMap((m) => {
      const base = rule.byMonthDay?.length || byDay?.length ? monthDays(y, m - 1) : daysInMonth(y, m - 1) >= sd ? [Math.floor(Date.UTC(y, m - 1, sd) / DAY_MS)] : [];
      return base;
    }).sort((a, b) => a - b);
  }
  if (byDay?.length) return matchDays(Math.floor(Date.UTC(y, 0, 1) / DAY_MS), Math.floor(Date.UTC(y, 11, 31) / DAY_MS), byDay).sort((a, b) => a - b);
  return daysInMonth(y, sm) >= sd ? [Math.floor(Date.UTC(y, sm, sd) / DAY_MS)] : [];
}

/**
 * The start of each occurrence of a repeating event, as wall clock milliseconds, in order. The first
 * is the event's own start. An occurrence is dropped when `exceptions` names it. A dropped occurrence
 * still counts towards `count`, as in RFC 5545. Supports `FREQ` of DAILY, WEEKLY, MONTHLY and YEARLY
 * with `INTERVAL`, `COUNT`, `UNTIL`, `BYDAY`, `BYMONTHDAY` and `BYMONTH`. Returns nothing when the
 * start is not a date.
 */
export function expandRecurrence(options: ExpandRecurrenceOptions): number[] {
  const startMs = wall(options.start);
  if (startMs === null) return [];
  const rule = typeof options.rule === 'string' ? parseRecurrenceRule(options.rule) : options.rule;
  const interval = Math.max(1, Math.floor(rule.interval ?? 1));
  const limit = options.limit ?? 1000;
  const lengthMs = Math.max(0, options.durationMinutes ?? 0) * MIN_MS;
  const fromMs = options.from === undefined ? startMs : wall(options.from);
  const toMs = options.to === undefined ? Infinity : wall(options.to);
  const until = rule.until === undefined ? Infinity : (untilMs(rule.until) ?? Infinity);
  if (fromMs === null || toMs === null) return [];
  const timeOfDay = startMs - Math.floor(startMs / DAY_MS) * DAY_MS;
  const startDay = Math.floor(startMs / DAY_MS);

  const skipDays = new Set<number>();
  const skipTimes = new Set<number>();
  for (const e of options.exceptions ?? []) {
    const ms = wall(e);
    if (ms === null) continue;
    if (ms % DAY_MS === 0 && timeOfDay !== 0) skipDays.add(ms / DAY_MS);
    else skipTimes.add(ms);
  }

  const out: number[] = [];
  let counted = 0;
  const maxPeriods = 200_000;
  for (let i = 0; i < maxPeriods; i++) {
    const days = candidates(rule, startDay, i, interval);
    // Past every limit when the period starts after them
    const earliest = days.length > 0 ? days[0] * DAY_MS + timeOfDay : null;
    if (earliest !== null && (earliest > toMs || earliest > until) && i > 0) break;
    for (const day of days) {
      const at = day * DAY_MS + timeOfDay;
      if (at < startMs) continue;
      if (at > until) return out;
      if (rule.count !== undefined && counted >= rule.count) return out;
      counted++;
      if (at >= toMs) return out;
      if (skipDays.has(day) || skipTimes.has(at)) continue;
      if (at + lengthMs > fromMs || (lengthMs === 0 && at >= fromMs)) {
        out.push(at);
        if (out.length >= limit) return out;
      }
    }
    if (rule.count === undefined && rule.until === undefined && toMs === Infinity && i > 0 && out.length >= limit) break;
    // Without a count, an until or a to there is no end, so the limit is the end
    if (days.length === 0 && i > 5000 && rule.count === undefined && until === Infinity && toMs === Infinity) break;
  }
  return out;
}
