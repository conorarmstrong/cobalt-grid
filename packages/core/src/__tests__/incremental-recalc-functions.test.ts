import { describe, expect, it } from 'vitest';
import {
  FormulaEngine,
  StableFormulaSheet,
  isFormulaError,
  type ColumnDef,
  type GridRow,
} from '../index.js';
type Rec = Record<string, unknown>;
const columns: ColumnDef<Rec>[] = ['a', 'b', 'c', 'd'].map((k) => ({ key: k, title: k }));
function prng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const show = (v: unknown) => (isFormulaError(v) ? v.code : v instanceof Date ? v.toISOString() : v);
describe('incremental recalculation with lookup, row and array functions', () => {
  for (let seed = 1; seed <= 80; seed++) {
    it(`seed ${seed}`, () => {
      const rand = prng(seed);
      const pick = <X>(xs: X[]): X => xs[Math.floor(rand() * xs.length)];
      let n = 0;
      let rows: GridRow<Rec>[] = [];
      const ids = () => rows.map((r) => String(r.id));
      const ref = () => `[${pick(ids())}|${pick(columns).key}]`;
      const rng = () =>
        `[${pick(ids())}|${pick(columns).key}]:[${pick(ids())}|${pick(columns).key}]`;
      const f = (): string => {
        const r = rand();
        if (r < 0.1) return `=ROW()+COLUMN()+${ref()}`;
        if (r < 0.2) return `=INDEX(${rng()},1,1)+${ref()}`;
        if (r < 0.3) return `=VLOOKUP(${ref()},${rng()},2,FALSE)`;
        if (r < 0.4) return `=COUNTIF(${rng()},">3")+${ref()}`;
        if (r < 0.5) return `=SUMIF(${rng()},">3")`;
        if (r < 0.6) return `=ROWS(${rng()})+${ref()}`;
        if (r < 0.7) return `=${ref()}&${ref()}`;
        if (r < 0.8) return `=IF(ISNUMBER(${ref()}),${ref()},0)+SUM(${rng()})`;
        if (r < 0.9) return `=XLOOKUP(${ref()},${rng()},${rng()})`;
        return `=ROW(${ref()})+SUM(${ref()},${rng()})`;
      };
      const cell = (): unknown => {
        const r = rand();
        if (r < 0.4) return f();
        if (r < 0.8) return Math.floor(rand() * 8) - 2;
        if (r < 0.9) return pick(['x', 'y', '3']);
        return pick([null, true, new Date(2020, 1, 1)]);
      };
      const mk = (id: string): GridRow<Rec> => {
        const data: Rec = {};
        const formulas: Record<string, string> = {};
        for (const c of columns) {
          const v = cell();
          if (typeof v === 'string' && v.startsWith('=')) formulas[c.key] = v;
          else data[c.key] = v;
        }
        return Object.keys(formulas).length ? { id, data, formulas } : { id, data };
      };
      for (let i = 0; i < 8; i++) rows.push({ id: `r${n++}`, data: { a: 1, b: 2, c: 3, d: 4 } });
      rows = rows.map((r) => mk(String(r.id)));
      const inc = new StableFormulaSheet<Rec>(new FormulaEngine());
      const full = new StableFormulaSheet<Rec>(new FormulaEngine(), { incremental: false });
      inc.setData(rows, columns);
      full.setData(rows, columns);
      for (let step = 0; step < 40; step++) {
        const next = rows.slice();
        const r = rand();
        if (r < 0.9) {
          const at = Math.floor(rand() * next.length);
          next[at] = { ...mk(String(next[at].id)) };
        } else if (r < 0.95 && next.length > 3) next.splice(Math.floor(rand() * next.length), 1);
        else next.splice(Math.floor(rand() * (next.length + 1)), 0, mk(`r${n++}`));
        rows = next;
        inc.setData(rows, columns);
        full.setData(rows, columns);
        const order = rows.flatMap((row) => columns.map((col) => ({ row, col })));
        for (let i = order.length - 1; i > 0; i--) {
          const j = Math.floor(rand() * (i + 1));
          [order[i], order[j]] = [order[j], order[i]];
        }
        for (const { row, col } of order) {
          expect(show(inc.evaluate(row, col)), `${row.id}.${col.key} step ${step}`).toEqual(
            show(full.evaluate(row, col))
          );
        }
      }
    });
  }
});
