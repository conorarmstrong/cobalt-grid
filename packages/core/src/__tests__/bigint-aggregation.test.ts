import { describe, expect, it } from 'vitest';
import { computeAggregation } from '../aggregation.js';
import { buildTreeRows } from '../enterprise-engine.js';
import type { ColumnDef } from '../types.js';

describe('bigint aggregation', () => {
  const v = [1n, 2n, 9007199254740993n];
  it('keeps sum, min and max as bigint', () => {
    expect(computeAggregation('sum', v, [])).toBe(9007199254740996n);
    expect(computeAggregation('min', v, [])).toBe(1n);
    expect(computeAggregation('max', v, [])).toBe(9007199254740993n);
  });
  it('returns avg as a number and counts every value', () => {
    expect(computeAggregation('avg', [2n, 4n], [])).toBe(3);
    expect(computeAggregation('count', v, [])).toBe(3);
  });
  it('converts to number when mixed with plain numbers', () => {
    expect(computeAggregation('sum', [1n, 2.5], [])).toBe(3.5);
    expect(computeAggregation('max', [1n, 5], [])).toBe(5);
  });
  it('aggregates tree parents', () => {
    type R = { id: string; parent: string | null; n: bigint };
    const columns: ColumnDef<R>[] = [{ key: 'n', title: 'N', aggFunc: 'sum' }];
    const rows = [
      { id: 'a', parent: null, n: 1n },
      { id: 'b', parent: 'a', n: 2n },
      { id: 'c', parent: 'a', n: 3n },
    ].map((data) => ({ id: data.id, data, kind: 'data' as const }));
    const out = buildTreeRows(rows, { enabled: true, aggregate: true, idField: 'id', parentIdField: 'parent' }, columns);
    expect(out.find((r) => r.id === 'a')!.data.n).toBe(5n);
  });
});
