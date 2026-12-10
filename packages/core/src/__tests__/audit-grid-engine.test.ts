import { describe, it, expect } from 'vitest';
import { GridEngine } from '../index';

type Row = { id: number; a?: number };

describe('audit grid-engine', () => {
  it('applyTransaction inserts a very large batch at addIndex', () => {
    const engine = new GridEngine<Row>({
      rows: [{ id: 1 }, { id: 2 }],
      columns: [{ key: 'a', title: 'A' }],
    });
    const add: Row[] = [];
    for (let i = 0; i < 200000; i++) add.push({ id: 100 + i });
    const res = engine.applyTransaction({ add, addIndex: 1 });
    expect(res.added).toHaveLength(200000);
    const rows = engine.getState().rawRows;
    expect(rows).toHaveLength(200002);
    expect(rows[0].id).toBe(1);
    expect(rows[1].id).toBe(100);
    expect(rows[200001].id).toBe(2);
  });

  it('getDistinctValues reports NaN as blank and sorts numerically', () => {
    const engine = new GridEngine<Row>({
      rows: [3, NaN, 1, NaN, 2].map((a, i) => ({ id: i, a })),
      columns: [{ key: 'a', title: 'A' }],
    });
    expect(engine.getDistinctValues('a')).toEqual([null, 1, 2, 3]);
  });
});
