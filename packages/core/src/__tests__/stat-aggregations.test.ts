import { describe, it, expect } from 'vitest';
import { computeAggregation, GridEngine, createEnterprisePipelineHook, type ColumnDef } from '../index';

const agg = (name: Parameters<typeof computeAggregation>[0], values: unknown[]) => computeAggregation(name, values, []);

describe('statistical aggregations', () => {
  it('median', () => {
    expect(agg('median', [3, 1, 2])).toBe(2);
    expect(agg('median', [4, 1, 3, 2])).toBe(2.5);
    expect(agg('median', ['5', 1, 'x', null])).toBe(3);
    expect(agg('median', [])).toBeNull();
  });
  it('range', () => {
    expect(agg('range', [5, 1, 9])).toBe(8);
    expect(agg('range', ['a'])).toBeNull();
  });
  it('variance and standard deviation are the sample figures', () => {
    expect(agg('variance', [2, 4, 4, 4, 5, 5, 7, 9])).toBeCloseTo(4.5714, 4);
    expect(agg('stdDev', [2, 4, 4, 4, 5, 5, 7, 9])).toBeCloseTo(2.138, 3);
    expect(agg('variance', [3])).toBeNull();
    expect(agg('stdDev', [])).toBeNull();
  });
  it('uniqueValues lists each value once, in the order first seen', () => {
    expect(agg('uniqueValues', ['b', 'a', 'b', '', null, 'c', 'a'])).toBe('b, a, c');
    expect(agg('uniqueValues', [1, 1, 2])).toBe('1, 2');
    expect(agg('uniqueValues', [])).toBe('');
  });
  it('skips NaN and works on a large input', () => {
    const big = Array.from({ length: 300000 }, (_, i) => i);
    expect(agg('median', big)).toBe(149999.5);
    expect(agg('range', [NaN, 2, 5])).toBe(3);
  });

  it('shows on group rows', () => {
    interface R { id: string; g: string; v: number }
    const rows: R[] = [
      { id: '1', g: 'a', v: 1 },
      { id: '2', g: 'a', v: 9 },
      { id: '3', g: 'a', v: 5 },
      { id: '4', g: 'b', v: 2 },
    ];
    const columns: ColumnDef<R>[] = [
      { key: 'g', title: 'G' },
      { key: 'v', title: 'V', dataType: 'number', aggFunc: 'median' },
    ];
    const e = new GridEngine<R>({ rows, columns, grouping: { columns: ['g'], expandedGroups: {}, defaultExpanded: false } });
    e.registerPipelineHook(createEnterprisePipelineHook<R>());
    const vals = e.getState().visibleRows.map((r) => (r.data as unknown as R).v);
    expect(vals).toEqual([5, 2]);
  });
});
