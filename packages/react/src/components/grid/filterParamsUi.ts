import { RELATIVE_DATES } from '@cobalt-grid/core/internal/lazy';
import type { FilterParams, RelativeDate } from '@cobalt-grid/core';
import type { LocaleKey } from './locale.js';

/** Returns a function that drops the characters `allowedChars` does not allow, or null when there is no rule. */
export function charFilter(allowedChars: string | undefined): ((text: string) => string) | null {
  if (!allowedChars) return null;
  let re: RegExp;
  try {
    re = new RegExp(`^(?:${allowedChars})$`, 'u');
  } catch {
    return null;
  }
  return (text) => Array.from(text).filter((ch) => re.test(ch)).join('');
}

/** A date limit as `yyyy-mm-dd`, for the `min` and `max` of a date box. Undefined when it cannot be read. */
export function dayText(v: string | Date | undefined): string | undefined {
  if (v instanceof Date) {
    if (Number.isNaN(v.getTime())) return undefined;
    const p = (n: number) => String(n).padStart(2, '0');
    return `${String(v.getFullYear()).padStart(4, '0')}-${p(v.getMonth() + 1)}-${p(v.getDate())}`;
  }
  return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : undefined;
}

/** The named date ranges a column offers. */
export function relativeChoices(params: Pick<FilterParams, 'relativeDates'> | undefined): readonly RelativeDate[] {
  const r = params?.relativeDates;
  return Array.isArray(r) ? r : RELATIVE_DATES;
}

export const RELATIVE_LABELS: Record<RelativeDate, LocaleKey> = {
  today: 'relToday',
  yesterday: 'relYesterday',
  tomorrow: 'relTomorrow',
  thisWeek: 'relThisWeek',
  lastWeek: 'relLastWeek',
  nextWeek: 'relNextWeek',
  thisMonth: 'relThisMonth',
  lastMonth: 'relLastMonth',
  nextMonth: 'relNextMonth',
  thisQuarter: 'relThisQuarter',
  lastQuarter: 'relLastQuarter',
  nextQuarter: 'relNextQuarter',
  thisYear: 'relThisYear',
  lastYear: 'relLastYear',
  nextYear: 'relNextYear',
  last7Days: 'relLast7Days',
  last30Days: 'relLast30Days',
  next7Days: 'relNext7Days',
  next30Days: 'relNext30Days',
};
