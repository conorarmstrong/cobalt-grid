import { describe, expect, it } from 'vitest';
import {
  FormulaEngine,
  StableFormulaSheet,
  isFormulaError,
  type ColumnDef,
  type GridRow,
} from '../index.js';

type Rec = Record<string, unknown>;

const columns: ColumnDef<Rec>[] = [
  { key: 'a', title: 'A' },
  { key: 'b', title: 'B' },
  { key: 'c', title: 'C' },
  { key: 'd', title: 'D' },
];

/** Small seeded generator so a failing seed can be replayed */
function prng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function show(v: unknown): unknown {
  return isFormulaError(v) ? v.code : v instanceof Date ? v.toISOString() : v;
}

function makeSheet(incremental: boolean): StableFormulaSheet<Rec> {
  return new StableFormulaSheet<Rec>(new FormulaEngine(), { incremental });
}

function evalAll(sheet: StableFormulaSheet<Rec>, rows: GridRow<Rec>[]): Map<string, unknown> {
  const out = new Map<string, unknown>();
  for (const row of rows) {
    for (const col of columns) out.set(`${String(row.id)}.${col.key}`, show(sheet.evaluate(row, col)));
  }
  return out;
}

function rowOf(id: string, values: unknown[]): GridRow<Rec> {
  const data: Rec = {};
  const formulas: Record<string, string> = {};
  columns.forEach((col, i) => {
    const v = values[i];
    if (typeof v === 'string' && v.startsWith('=')) formulas[col.key] = v;
    else data[col.key] = v;
  });
  return Object.keys(formulas).length > 0 ? { id, data, formulas } : { id, data };
}

function generator(rand: () => number, ids: () => string[]) {
  const pick = <X>(xs: X[]): X => xs[Math.floor(rand() * xs.length)];
  const ref = (): string => `[${pick(ids())}|${pick(columns).key}]`;
  const range = (): string => {
    const c1 = pick(columns).key;
    const c2 = rand() < 0.7 ? c1 : pick(columns).key;
    return `[${pick(ids())}|${c1}]:[${pick(ids())}|${c2}]`;
  };
  const expr = (depth: number): string => {
    const r = rand();
    if (depth <= 0 || r < 0.25) return rand() < 0.7 ? ref() : String(Math.floor(rand() * 20));
    if (r < 0.45) return `${expr(depth - 1)}${pick(['+', '-', '*'])}${expr(depth - 1)}`;
    if (r < 0.55) return `SUM(${range()})`;
    if (r < 0.62) return `${pick(['MAX', 'MIN', 'AVERAGE', 'COUNT'])}(${range()})`;
    if (r < 0.75) return `IF(${expr(depth - 1)}>5,${expr(depth - 1)},${expr(depth - 1)})`;
    if (r < 0.85) return `IFERROR(${expr(depth - 1)}/${expr(depth - 1)},-1)`;
    if (r < 0.9) return `ABS(${expr(depth - 1)})`;
    return `SUM(${ref()},${expr(depth - 1)})`;
  };
  const cell = (): unknown => {
    const r = rand();
    if (r < 0.4) return `=${expr(2)}`;
    if (r < 0.8) return Math.floor(rand() * 30) - 5;
    if (r < 0.9) return pick(['x', 'y', 'hello']);
    return null;
  };
  return { cell, pick };
}

describe('incremental recalculation matches a full recalculation', () => {
  for (let seed = 1; seed <= 60; seed++) {
    it(`seed ${seed}: values and row versions after random edits`, () => {
      const rand = prng(seed);
      let nextId = 0;
      let rows: GridRow<Rec>[] = [];
      const gen = generator(rand, () => rows.map((r) => String(r.id)));
      const size = 6 + Math.floor(rand() * 10);
      // Rows exist before formulas name them
      for (let i = 0; i < size; i++) rows.push(rowOf(`r${nextId++}`, [0, 0, 0, 0]));
      rows = rows.map((r) =>
        rowOf(
          String(r.id),
          columns.map(() => gen.cell())
        )
      );

      const inc = makeSheet(true);
      const full = makeSheet(false);
      inc.setData(rows, columns);
      full.setData(rows, columns);
      let before = evalAll(inc, rows);
      let versions = new Map(rows.map((r) => [String(r.id), inc.rowVersion(r.id)]));

      for (let step = 0; step < 40; step++) {
        const r = rand();
        const next = rows.slice();
        if (r < 0.85) {
          const n = 1 + Math.floor(rand() * 3);
          for (let k = 0; k < n; k++) {
            const at = Math.floor(rand() * next.length);
            const col = gen.pick(columns).key;
            const v = gen.cell();
            const old = next[at];
            const data = { ...old.data, [col]: undefined as unknown };
            const formulas = { ...(old.formulas ?? {}) };
            delete formulas[col];
            if (typeof v === 'string' && v.startsWith('=')) formulas[col] = v;
            else data[col] = v;
            next[at] = { ...old, data, formulas: Object.keys(formulas).length > 0 ? formulas : undefined };
          }
        } else if (r < 0.92 && next.length > 3) {
          next.splice(Math.floor(rand() * next.length), 1);
        } else if (r < 0.97) {
          const id = `r${nextId++}`;
          next.splice(
            Math.floor(rand() * (next.length + 1)),
            0,
            rowOf(
              id,
              columns.map(() => gen.cell())
            )
          );
        } else {
          const a = Math.floor(rand() * next.length);
          const b = Math.floor(rand() * next.length);
          [next[a], next[b]] = [next[b], next[a]];
        }
        rows = next;
        inc.setData(rows, columns);
        full.setData(rows, columns);

        // Read part of the sheet first, so later reads mix cached and fresh cells
        const order = rows.flatMap((row) => columns.map((col) => ({ row, col })));
        for (let i = order.length - 1; i > 0; i--) {
          const j = Math.floor(rand() * (i + 1));
          [order[i], order[j]] = [order[j], order[i]];
        }
        for (const { row, col } of order.slice(0, Math.floor(order.length * rand()))) {
          expect(show(inc.evaluate(row, col))).toEqual(show(full.evaluate(row, col)));
        }
        const got = evalAll(inc, rows);
        expect(got).toEqual(evalAll(full, rows));

        // A row whose shown values changed must report a new version, so it is drawn again
        for (const row of rows) {
          const id = String(row.id);
          if (!versions.has(id)) continue;
          const moved = columns.some((c) => !Object.is(before.get(`${id}.${c.key}`), got.get(`${id}.${c.key}`)));
          if (moved) expect(inc.rowVersion(row.id), `row ${id} step ${step}`).not.toBe(versions.get(id));
        }
        before = got;
        versions = new Map(rows.map((r2) => [String(r2.id), inc.rowVersion(r2.id)]));
      }
    });
  }
});
