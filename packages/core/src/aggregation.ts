import { extremeDate, isBlank, toAggNumber } from './aggregation-helpers.js';
import { computeStatAggregation, isStatAggregation } from './stat-aggregations.js';
import type { AggregationFnName, CustomAggregationFn, GridRow } from './types.js';

/**
 * Computes one aggregate. Single pass, no spread arguments, so it is safe for
 * arbitrarily large inputs (Math.min(...arr) overflows the stack near 125k items).
 * `avg` and `min`/`max` of an input with no numeric values return null.
 */
export function computeAggregation<T = Record<string, unknown>>(
  aggFunc: AggregationFnName | CustomAggregationFn<T>,
  values: unknown[],
  rows: GridRow<T>[]
): unknown {
  if (typeof aggFunc === 'function') {
    return aggFunc(values, rows);
  }

  switch (aggFunc) {
    case 'sum':
    case 'avg':
    case 'min':
    case 'max': {
      let n = 0;
      let sum = 0;
      let min = Infinity;
      let max = -Infinity;
      for (let i = 0; i < values.length; i++) {
        const num = toAggNumber(values[i]);
        if (num === null) continue;
        n++;
        sum += num;
        if (num < min) min = num;
        if (num > max) max = num;
      }
      if (aggFunc === 'sum') return sum;
      if (n === 0) return aggFunc === 'avg' ? null : extremeDate(values, aggFunc);
      if (aggFunc === 'avg') return sum / n;
      return aggFunc === 'min' ? min : max;
    }
    case 'count': {
      let c = 0;
      for (let i = 0; i < values.length; i++) if (!isBlank(values[i])) c++;
      return c;
    }
    case 'first':
      return values[0];
    case 'last':
      return values[values.length - 1];
    case 'distinctCount': {
      const set = new Set<unknown>();
      for (let i = 0; i < values.length; i++) {
        const v = values[i];
        if (!isBlank(v)) set.add(v instanceof Date ? `\u0000d${v.getTime()}` : v);
      }
      return set.size;
    }
    default:
      return isStatAggregation(aggFunc) ? computeStatAggregation(aggFunc, values, toAggNumber) : null;
  }
}
