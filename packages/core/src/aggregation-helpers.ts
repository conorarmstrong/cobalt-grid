import { toWallClockMs } from './dates.js';

export function toAggNumber(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'bigint') return Number(v);
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

const ISO_LIKE = /^\d{4}-\d{2}-\d{2}(?:[T ]|$)/;

/** The earliest or latest date among the values, as it was given. Null when there are none. */
export function extremeDate(values: unknown[], which: 'min' | 'max'): unknown {
  let best: unknown = null;
  let bestMs = 0;
  for (const v of values) {
    if (!(v instanceof Date) && !(typeof v === 'string' && ISO_LIKE.test(v))) continue;
    const ms = toWallClockMs(v);
    if (ms === null) continue;
    if (best === null || (which === 'min' ? ms < bestMs : ms > bestMs)) {
      best = v;
      bestMs = ms;
    }
  }
  return best;
}

export function isBlank(v: unknown): boolean {
  return v === null || v === undefined || v === '';
}
