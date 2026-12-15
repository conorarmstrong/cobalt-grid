import type { SparklineConfig } from './types.js';

/** The text lookup the summary reads: the grid's `t`, or any function with the same shape. */
export type SparklineText = (key: string, vars?: Record<string, string | number>) => string;

/**
 * The text alternative of a sparkline, such as "Sparkline, 12 points, from 4 to 18, last 15, rising". The trend compares the
 * first value with the last. A `pie` or `bullet` chart has no trend, so it gives the count and the range only. Numbers are
 * written in `locale`, and values that are not finite are left out. Returns the plain label when there is nothing to say.
 */
export function sparklineSummary(values: readonly number[], type: SparklineConfig['type'] | undefined, t: SparklineText, locale?: string): string {
  const label = t('sparklineLabel');
  const finite = Array.isArray(values) ? values.filter((v) => typeof v === 'number' && Number.isFinite(v)) : [];
  if (finite.length === 0) return label;
  const num = (n: number): string => n.toLocaleString(locale);
  const min = Math.min(...finite);
  const max = Math.max(...finite);
  const first = finite[0];
  const last = finite[finite.length - 1];
  if (finite.length === 1) return t('sparklineSingle', { label, value: num(last) });
  if (type === 'pie' || type === 'bullet') return t('sparklineRange', { label, count: finite.length, min: num(min), max: num(max) });
  const trend = last > first ? 'sparklineRising' : last < first ? 'sparklineFalling' : 'sparklineFlat';
  return t('sparklineSummary', { label, count: finite.length, min: num(min), max: num(max), last: num(last), trend: t(trend) });
}
