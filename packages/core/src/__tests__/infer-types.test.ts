import { describe, it, expect } from 'vitest';
import { builtInColumnType, inferColumnType, type ColumnDef } from '../index';

const col = (extra: Partial<ColumnDef> = {}): ColumnDef => ({ key: 'v', title: 'V', ...extra });
const rows = (...vs: unknown[]) => vs.map((v) => ({ v }));

describe('inferColumnType', () => {
  it('reads numbers, booleans, bigints, dates and tags', () => {
    expect(inferColumnType(col(), rows(1, 2.5, null, ''))).toEqual({ dataType: 'number' });
    expect(inferColumnType(col(), rows(true, false))).toEqual({ dataType: 'boolean' });
    expect(inferColumnType(col(), rows(1n, 2n))).toEqual({ dataType: 'bigint' });
    expect(inferColumnType(col(), rows('2024-01-02', '2024-02-03'))).toEqual({ dataType: 'date' });
    expect(inferColumnType(col(), rows('2024-01-02', '2024-02-03T10:30'))).toEqual({ dataType: 'datetime' });
    expect(inferColumnType(col(), rows(new Date(Date.UTC(2024, 0, 2)), new Date(Date.UTC(2024, 0, 3))))).toEqual({ dataType: 'date' });
    expect(inferColumnType(col(), rows(['a'], ['b', 'c'], []))).toEqual({ dataType: 'tags' });
    expect(inferColumnType(col(), rows({ a: 1 }, [1, 2]))).toEqual({ dataType: 'object' });
  });
  it('leaves mixed, text, empty and typed columns alone', () => {
    expect(inferColumnType(col(), rows(1, 'a'))).toBeUndefined();
    expect(inferColumnType(col(), rows('a', 'b'))).toBeUndefined();
    expect(inferColumnType(col(), rows('10', '20'))).toBeUndefined();
    expect(inferColumnType(col(), rows(null, ''))).toBeUndefined();
    expect(inferColumnType(col({ dataType: 'text' }), rows(1, 2))).toBeUndefined();
    expect(inferColumnType(col(), rows('=A1+1', '=B2'))).toBeUndefined();
    expect(builtInColumnType([])).toBeUndefined();
  });
  it('reads only the sample', () => {
    const many = [...rows(1, 2), ...rows('x')];
    expect(inferColumnType(col(), many, { sample: 2 })).toEqual({ dataType: 'number' });
    expect(inferColumnType(col(), many)).toBeUndefined();
  });
  it('reads wrapped rows and field paths', () => {
    const c = col({ key: 'k', field: 'a.b' as never });
    expect(inferColumnType(c, [{ id: 1, data: { a: { b: 3 } } }])).toEqual({ dataType: 'number' });
  });
  it('lets your own rule go first, and survives it throwing', () => {
    const own = inferColumnType(col(), rows('a@b.c', 'd@e.f'), { infer: (vs) => (vs.every((v) => String(v).includes('@')) ? { type: 'email' } : undefined) });
    expect(own).toEqual({ type: 'email' });
    expect(inferColumnType(col(), rows(1), { infer: () => 'currency' })).toEqual({ dataType: 'currency' });
    expect(
      inferColumnType(col(), rows(1), {
        infer: () => {
          throw new Error('x');
        },
      })
    ).toEqual({ dataType: 'number' });
  });
});
