import { describe, expect, it } from 'vitest';
import { GridEngine } from '../grid-engine.js';
import type { ColumnDef } from '../types.js';

type R = { id: number; a: number; b: number };
const rows: R[] = [
  { id: 1, a: 3, b: 1 },
  { id: 2, a: 1, b: 2 },
  { id: 3, a: 2, b: 3 },
];

describe('context for column callbacks', () => {
  it('reaches valueGetter, valueFormatter, comparator and editable', () => {
    const seen: unknown[] = [];
    const cols: ColumnDef<R>[] = [
      { key: 'a', title: 'A', valueFormatter: (v, _r, _c, ctx) => `${String(v)}${(ctx as { u: string }).u}`, editable: (_r, ctx) => (ctx as { u: string }).u === 'kg' },
      {
        key: 'x',
        title: 'X',
        valueGetter: (r, ctx) => r.data.b * (ctx as { k: number }).k,
        comparator: (a, b, _ra, _rb, ctx) => {
          seen.push(ctx);
          return (a as number) - (b as number);
        },
      },
    ];
    const ctx = { u: 'kg', k: 10 };
    const e = new GridEngine<R>({ rows, columns: cols, context: ctx, sortModel: [{ colKey: 'x', direction: 'desc' }] });
    expect(e.getState().processedRows.map((r) => r.id)).toEqual([3, 2, 1]);
    expect(seen[0]).toBe(ctx);
    const col = e.getState().columns[0];
    expect(col.valueFormatter!(3, e.getState().processedRows[0], col)).toBe('3kg');
    expect((col.editable as (r: unknown) => boolean)(e.getState().processedRows[0])).toBe(true);
  });
  it('picks up a new context and sorts again', () => {
    const cols: ColumnDef<R>[] = [{ key: 'x', title: 'X', valueGetter: (r, ctx) => r.data.b * (ctx as { k: number }).k }];
    const e = new GridEngine<R>({ rows, columns: cols, context: { k: 1 }, sortModel: [{ colKey: 'x', direction: 'asc' }] });
    expect(e.getState().processedRows.map((r) => r.id)).toEqual([1, 2, 3]);
    e.setContext({ k: -1 });
    expect(e.getContext()).toEqual({ k: -1 });
    expect(e.getState().processedRows.map((r) => r.id)).toEqual([3, 2, 1]);
  });
  it('changes nothing when no context is given', () => {
    const cols: ColumnDef<R>[] = [{ key: 'a', title: 'A', valueGetter: (r, ...rest) => r.data.a + rest.length }];
    const e = new GridEngine<R>({ rows, columns: cols });
    expect(e.getState().columns[0]).toBe(e.getState().columns[0]);
    expect(e.getState().columns[0].valueGetter).toBe(cols[0].valueGetter);
  });
});
