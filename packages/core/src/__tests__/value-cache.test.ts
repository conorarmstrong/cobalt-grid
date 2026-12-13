import { describe, expect, it } from 'vitest';
import { GridEngine } from '../grid-engine.js';
import { getCellValue } from '../data-pipeline.js';
import type { ColumnDef } from '../types.js';

type Rec = { id: number; a: number; b: number };
const rows: Rec[] = Array.from({ length: 50 }, (_, i) => ({ id: i, a: i, b: 2 }));

function make(cacheValue: boolean) {
  let calls = 0;
  const columns: ColumnDef<Rec>[] = [
    { key: 'a', title: 'A', dataType: 'number' },
    { key: 'sum', title: 'Sum', dataType: 'number', cacheValue, valueGetter: (r) => (calls++, r.data.a + r.data.b) },
  ];
  const engine = new GridEngine<Rec>({ rows, columns, getRowId: (d) => d.id });
  const value = (id: number) => {
    const row = engine.getState().rawRows.find((r) => r.id === id)!;
    return getCellValue(row, engine.getState().columns[1]);
  };
  return { engine, value, calls: () => calls };
}

describe('cacheValue', () => {
  it('works each row out once across sorts and reads', () => {
    const { engine, value, calls } = make(true);
    engine.setSortModel([{ colKey: 'sum', direction: 'desc' }]);
    engine.setSortModel([{ colKey: 'sum', direction: 'asc' }]);
    for (let i = 0; i < 50; i++) value(i);
    for (let i = 0; i < 50; i++) value(i);
    expect(calls()).toBe(50);
  });

  it('works every read out when it is off', () => {
    const { engine, value, calls } = make(false);
    engine.setSortModel([{ colKey: 'sum', direction: 'desc' }]);
    for (let i = 0; i < 50; i++) value(i);
    expect(calls()).toBe(100);
  });

  it('works only a changed row out again', () => {
    const { engine, value, calls } = make(true);
    for (let i = 0; i < 50; i++) value(i);
    const before = calls();
    engine.updateCell(3, 'a', 100);
    for (let i = 0; i < 50; i++) value(i);
    expect(calls() - before).toBe(1);
    expect(value(3)).toBe(102);
  });

  it('invalidateCaches starts over', () => {
    const { engine, value, calls } = make(true);
    for (let i = 0; i < 50; i++) value(i);
    engine.invalidateCaches();
    for (let i = 0; i < 50; i++) value(i);
    expect(calls()).toBe(100);
  });
});
