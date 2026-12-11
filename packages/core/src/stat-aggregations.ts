import type { AggregationFnName } from './types.js';

/** The aggregations that need every value, not a running total. */
export type StatAggregation = Extract<AggregationFnName, 'median' | 'stdDev' | 'variance' | 'range' | 'uniqueValues'>;

const isStat = (name: string): name is StatAggregation =>
  name === 'median' || name === 'stdDev' || name === 'variance' || name === 'range' || name === 'uniqueValues';

export const isStatAggregation = isStat;

function numbers(values: unknown[], toNumber: (v: unknown) => number | null): number[] {
  const out: number[] = [];
  for (let i = 0; i < values.length; i++) {
    const n = toNumber(values[i]);
    if (n !== null) out.push(n);
  }
  return out;
}

/**
 * `median`, `stdDev`, `variance`, `range` and `uniqueValues`. The first four read numeric values and
 * numeric strings, skip the rest and give null when too few are numeric: none for `median` and `range`,
 * fewer than two for `stdDev` and `variance`, which are the sample figures, divided by n - 1.
 * `uniqueValues` joins each different non-blank value, in the order first seen, with a comma and a space.
 */
export function computeStatAggregation(name: StatAggregation, values: unknown[], toNumber: (v: unknown) => number | null): unknown {
  if (name === 'uniqueValues') {
    const seen = new Set<string>();
    for (let i = 0; i < values.length; i++) {
      const v = values[i];
      if (v === null || v === undefined || v === '') continue;
      seen.add(v instanceof Date ? v.toISOString() : String(v));
    }
    return Array.from(seen).join(', ');
  }
  const nums = numbers(values, toNumber);
  if (name === 'range' || name === 'median') {
    if (nums.length === 0) return null;
    if (name === 'range') {
      let lo = Infinity;
      let hi = -Infinity;
      for (const n of nums) {
        if (n < lo) lo = n;
        if (n > hi) hi = n;
      }
      return hi - lo;
    }
    nums.sort((a, b) => a - b);
    const mid = nums.length >> 1;
    return nums.length % 2 ? nums[mid] : (nums[mid - 1] + nums[mid]) / 2;
  }
  if (nums.length < 2) return null;
  let mean = 0;
  for (const n of nums) mean += n;
  mean /= nums.length;
  let sq = 0;
  for (const n of nums) sq += (n - mean) * (n - mean);
  const variance = sq / (nums.length - 1);
  return name === 'variance' ? variance : Math.sqrt(variance);
}
