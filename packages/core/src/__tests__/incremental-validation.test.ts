import { describe, it, expect } from 'vitest';
import {
  GridEngine,
  revalidateGridRows,
  validateGridRows,
  type ColumnDef,
  type GridRow,
} from '../index';

type Data = { a: number; b: number; c: string };
type Mut = { id: number; key: string; before: unknown; after: unknown };

// Tiny seeded PRNG so failures are reproducible.
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const columns: ColumnDef<Data>[] = [
  { key: 'a', title: 'A', validators: [(v) => (typeof v === 'number' && v >= 0) || 'A must be >= 0'] },
  {
    key: 'b',
    title: 'B',
    // Reads another field of the same row.
    validators: [(v, row) => (typeof v === 'number' && v <= (row.data as Data).a * 2) || 'B too large'],
  },
  {
    key: 'c',
    title: 'C',
    validators: [
      (v, row) => ((row.data as Data).a > 50 ? typeof v === 'string' && v.length > 0 : true) || 'C required',
    ],
  },
];

const read = (row: GridRow<Data>, col: ColumnDef<Data>) => (row.data as Data)[col.key as keyof Data];

describe('incremental validation', () => {
  it('matches a full run over random edit sequences', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const rand = rng(seed);
      const n = 40;
      const rows: GridRow<Data>[] = Array.from({ length: n }, (_, i) => ({
        id: i,
        data: { a: Math.floor(rand() * 100), b: Math.floor(rand() * 200), c: rand() < 0.5 ? '' : 'x' },
      }));
      const engine = new GridEngine<Data>({ rows, columns });
      let errors = validateGridRows(engine.getState().rawRows, columns, read);
      const undoStack: Mut[][] = [];
      const redoStack: Mut[][] = [];

      const apply = (muts: Mut[], useAfter: boolean) => {
        engine.updateCells(muts.map((m) => ({ rowId: m.id, colKey: m.key, value: useAfter ? m.after : m.before })));
        const changed = [...new Set(muts.map((m) => m.id))].map((id) => engine.getRowById(id)!);
        errors = revalidateGridRows(errors, changed, columns, read);
      };

      for (let step = 0; step < 60; step++) {
        const op = rand();
        if (op < 0.2 && undoStack.length) {
          const m = undoStack.pop()!;
          apply(m.slice().reverse(), false);
          redoStack.push(m);
        } else if (op < 0.3 && redoStack.length) {
          const m = redoStack.pop()!;
          apply(m, true);
          undoStack.push(m);
        } else {
          // edit, paste or fill: one cell, or several cells over several rows
          const count = op < 0.6 ? 1 : 1 + Math.floor(rand() * 8);
          const muts: Mut[] = [];
          for (let k = 0; k < count; k++) {
            const id = Math.floor(rand() * n);
            const key = ['a', 'b', 'c'][Math.floor(rand() * 3)];
            const row = engine.getRowById(id)!;
            const after = key === 'c' ? (rand() < 0.5 ? '' : 'y') : Math.floor(rand() * 200) - 20;
            muts.push({ id, key, before: read(row, { key } as ColumnDef<Data>), after });
          }
          apply(muts, true);
          undoStack.push(muts);
          redoStack.length = 0;
        }
        expect(errors).toEqual(validateGridRows(engine.getState().rawRows, columns, read));
      }
    }
  });

  it('does not mutate the previous map', () => {
    const rows: GridRow<Data>[] = [{ id: 1, data: { a: -1, b: 0, c: '' } }];
    const prev = validateGridRows(rows, columns, read);
    const snapshot = { ...prev };
    revalidateGridRows(prev, [{ id: 1, data: { a: 5, b: 0, c: '' } }], columns, read);
    expect(prev).toEqual(snapshot);
  });
});
