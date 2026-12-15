import { describe, expect, it } from 'vitest';
import { sparklineSummary } from '../sparkline-summary';

const EN: Record<string, string> = {
  sparklineLabel: 'Sparkline',
  sparklineSummary: '{label}, {count} points, from {min} to {max}, last {last}, {trend}',
  sparklineSingle: '{label}, {value}',
  sparklineRange: '{label}, {count} values, from {min} to {max}',
  sparklineRising: 'rising',
  sparklineFalling: 'falling',
  sparklineFlat: 'flat',
};
const t = (key: string, vars?: Record<string, string | number>): string => (EN[key] ?? key).replace(/\{(\w+)\}/g, (_m, k: string) => String(vars?.[k] ?? ''));

describe('sparklineSummary', () => {
  it('gives the count, the range, the last value and the trend', () => {
    expect(sparklineSummary([4, 9, 18, 7, 15], 'line', t)).toBe('Sparkline, 5 points, from 4 to 18, last 15, rising');
    expect(sparklineSummary([9, 3, 5], 'bar', t)).toBe('Sparkline, 3 points, from 3 to 9, last 5, falling');
    expect(sparklineSummary([5, 8, 5], undefined, t)).toBe('Sparkline, 3 points, from 5 to 8, last 5, flat');
  });

  it('compares the first value with the last, not the highest with the lowest', () => {
    expect(sparklineSummary([10, 0, 3], 'line', t)).toContain('falling');
  });

  it('writes numbers in the locale', () => {
    expect(sparklineSummary([1234.5, 2345.5], 'line', t, 'de-DE')).toBe('Sparkline, 2 points, from 1.234,5 to 2.345,5, last 2.345,5, rising');
    expect(sparklineSummary([1234.5, 2345.5], 'line', t, 'en-US')).toBe('Sparkline, 2 points, from 1,234.5 to 2,345.5, last 2,345.5, rising');
  });

  it('skips values that are not finite and handles one value or none', () => {
    expect(sparklineSummary([Number.NaN, 2, Number.POSITIVE_INFINITY, 6], 'line', t)).toBe('Sparkline, 2 points, from 2 to 6, last 6, rising');
    expect(sparklineSummary([3], 'line', t)).toBe('Sparkline, 3');
    expect(sparklineSummary([], 'line', t)).toBe('Sparkline');
    expect(sparklineSummary([Number.NaN], 'line', t)).toBe('Sparkline');
  });

  it('gives a pie or bullet chart the range without a trend', () => {
    expect(sparklineSummary([1, 5, 3], 'pie', t)).toBe('Sparkline, 3 values, from 1 to 5');
    expect(sparklineSummary([70, 90, 50, 100], 'bullet', t)).toBe('Sparkline, 4 values, from 50 to 100');
  });
});
