import { isDayFirst } from './day-first.js';
import { relativeDateRange } from './filter-match.js';
import type { RelativeDate } from './types.js';

/** A day or a run of days a phrase names, as `yyyy-mm-dd`. `relative` is set when a column's `relative` condition says the same. */
export interface DatePhrase {
  from: string;
  to: string;
  relative?: RelativeDate;
}

const pad = (n: number) => (n < 10 ? `0${n}` : String(n));
const fmt = (d: Date) => `${String(d.getFullYear()).padStart(4, '0')}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function day(y: number, m: number, d: number): string | null {
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d ? fmt(dt) : null;
}

function monthSpan(y: number, m: number): DatePhrase {
  return { from: fmt(new Date(y, m - 1, 1)), to: fmt(new Date(y, m, 0)) };
}

const EN_MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const monthMaps = new Map<string, Map<string, number>>();

/** Month names and their short forms, in English and in the locale, to the month number 1 to 12. */
function monthNames(locale: string | undefined): Map<string, number> {
  const key = locale ?? '';
  let map = monthMaps.get(key);
  if (map) return map;
  map = new Map();
  EN_MONTHS.forEach((name, i) => {
    map!.set(name, i + 1);
    map!.set(name.slice(0, 3), i + 1);
  });
  map.set('sept', 9);
  if (locale) {
    try {
      for (const style of ['long', 'short'] as const) {
        const f = new Intl.DateTimeFormat(locale, { month: style });
        for (let m = 0; m < 12; m++) map.set(f.format(new Date(2000, m, 15)).toLowerCase().replace(/\.$/, ''), m + 1);
      }
    } catch {
      // A locale the runtime does not know: English names only
    }
  }
  monthMaps.set(key, map);
  return map;
}

const UNIT_NAME: Record<string, 'Week' | 'Month' | 'Quarter' | 'Year'> = { week: 'Week', month: 'Month', quarter: 'Quarter', year: 'Year' };

function span(name: RelativeDate, now: Date): DatePhrase | null {
  const r = relativeDateRange(name, now);
  return r ? { from: r[0], to: r[1], relative: name } : null;
}

/**
 * Reads a day or a run of days from words: `today`, `last week`, `last 10 days`, `March`, `March 2024`, `2024`,
 * `Q2 2024`, `2024-03-05`, `5 March 2024`, `March 5th`, `5/3/2024` (the locale says which part is the day).
 * Month names are English and the locale's own. A date without a year is in the year of `now`. Null when it
 * cannot read the text.
 */
export function readDatePhrase(input: string, locale?: string, now: Date = new Date()): DatePhrase | null {
  const t = input
    .trim()
    .toLowerCase()
    .replace(/^(?:the|of|in|on|during)\s+/, '')
    .replace(/^["']|["']$/g, '')
    .replace(/\s+/g, ' ');
  if (t === '') return null;

  if (t === 'today') return span('today', now);
  if (t === 'yesterday') return span('yesterday', now);
  if (t === 'tomorrow') return span('tomorrow', now);

  const rel = /^(this|last|previous|next)\s+(week|month|quarter|year)$/.exec(t);
  if (rel) return span(`${rel[1] === 'this' ? 'this' : rel[1] === 'next' ? 'next' : 'last'}${UNIT_NAME[rel[2]]}` as RelativeDate, now);

  const run = /^(last|past|previous|next|coming)\s+(\d+)\s+(day|week|month|year)s?$/.exec(t);
  if (run) {
    const n = Number(run[2]);
    if (n < 1 || n > 3660) return null;
    const forward = run[1] === 'next' || run[1] === 'coming';
    if (run[3] === 'day' && (n === 7 || n === 30)) return span(`${forward ? 'next' : 'last'}${n}Days` as RelativeDate, now);
    const y = now.getFullYear();
    const m = now.getMonth();
    const d = now.getDate();
    const unit = run[3];
    // A month or a year added to the 31st must not spill into the next month: clamp the day first
    const shifted = (months: number): Date => {
      const first = new Date(y, m + months, 1);
      return new Date(first.getFullYear(), first.getMonth(), Math.min(d, new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate()));
    };
    const edge =
      unit === 'day' ? new Date(y, m, d + (forward ? n - 1 : -(n - 1))) :
      unit === 'week' ? new Date(y, m, d + (forward ? 7 * n - 1 : -(7 * n - 1))) :
      (() => {
        const t = shifted((unit === 'month' ? 1 : 12) * (forward ? n : -n));
        // A day that was clamped already is the last day of the month, so the forward end is that day
        return new Date(t.getFullYear(), t.getMonth(), t.getDate() + (forward ? (t.getDate() < d ? 0 : -1) : 1));
      })();
    const today = fmt(new Date(y, m, d));
    return forward ? { from: today, to: fmt(edge) } : { from: fmt(edge), to: today };
  }

  const q = /^q([1-4])(?:\s*-?\s*(\d{4}))?$/.exec(t);
  if (q) {
    const y = q[2] ? Number(q[2]) : now.getFullYear();
    const m = (Number(q[1]) - 1) * 3;
    return { from: fmt(new Date(y, m, 1)), to: fmt(new Date(y, m + 3, 0)) };
  }

  if (/^\d{4}$/.test(t)) {
    const y = Number(t);
    return y >= 1000 && y <= 2999 ? { from: `${t}-01-01`, to: `${t}-12-31` } : null;
  }

  const months = monthNames(locale);
  const monthOnly = /^([\p{L}]+)\.?(?:,?\s+(\d{4}))?$/u.exec(t);
  if (monthOnly && months.has(monthOnly[1])) return monthSpan(monthOnly[2] ? Number(monthOnly[2]) : now.getFullYear(), months.get(monthOnly[1])!);

  const ym = /^(\d{4})[-/](\d{1,2})$/.exec(t);
  if (ym) return Number(ym[2]) >= 1 && Number(ym[2]) <= 12 ? monthSpan(Number(ym[1]), Number(ym[2])) : null;

  const one = (iso: string | null): DatePhrase | null => (iso ? { from: iso, to: iso } : null);

  const ymd = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(t);
  if (ymd) return one(day(Number(ymd[1]), Number(ymd[2]), Number(ymd[3])));

  const dMonth = /^(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?([\p{L}]+)\.?(?:,?\s+(\d{4}))?$/u.exec(t);
  if (dMonth && months.has(dMonth[2])) return one(day(dMonth[3] ? Number(dMonth[3]) : now.getFullYear(), months.get(dMonth[2])!, Number(dMonth[1])));

  const monthD = /^([\p{L}]+)\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?$/u.exec(t);
  if (monthD && months.has(monthD[1])) return one(day(monthD[3] ? Number(monthD[3]) : now.getFullYear(), months.get(monthD[1])!, Number(monthD[2])));

  const num = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/.exec(t);
  if (num) {
    const a = Number(num[1]);
    const b = Number(num[2]);
    let y = Number(num[3]);
    if (num[3].length === 2) y += 2000;
    // The first part is the day when the locale says so, or when it cannot be a month
    const first = a > 12 ? true : b > 12 ? false : isDayFirst(locale);
    return one(first ? day(y, b, a) : day(y, a, b));
  }
  return null;
}
