import { describe, expect, it } from 'vitest';
import {
  FormulaEngine,
  StableFormulaSheet,
  isFormulaError,
  type ColumnDef,
  type GridRow,
} from '../index.js';

type Rec = Record<string, unknown>;

const cols: ColumnDef<Rec>[] = [
  { key: 'qty', title: 'Qty' },
  { key: 'price', title: 'Price' },
  { key: 'total', title: 'Total' },
];

function show(v: unknown): unknown {
  return isFormulaError(v) ? v.code : v;
}

describe('incremental recalculation work', () => {
  const N = 20_000;
  const VISIBLE = 40;

  function bigSheet(): GridRow<Rec>[] {
    const rows: GridRow<Rec>[] = [];
    for (let i = 0; i < N; i++) {
      rows.push({
        id: `r${i}`,
        data: { qty: (i % 7) + 1, price: (i % 5) + 1 },
        formulas: { total: `=[r${i}|qty]*[r${i}|price]` },
      });
    }
    rows.push({ id: 'sum', data: {}, formulas: { total: `=SUM([r0|total]:[r${N - 1}|total])` } });
    return rows;
  }

  /** Reads what a screen shows: the first rows and the summary row */
  function readScreen(sheet: StableFormulaSheet<Rec>, rows: GridRow<Rec>[]): unknown[] {
    const out: unknown[] = [];
    for (const row of [...rows.slice(0, VISIBLE), rows[rows.length - 1]]) {
      for (const col of cols) out.push(show(sheet.evaluate(row, col)));
    }
    return out;
  }

  function editQty(rows: GridRow<Rec>[], at: number, qty: number): GridRow<Rec>[] {
    const next = rows.slice();
    next[at] = { ...rows[at], data: { ...rows[at].data, qty } };
    return next;
  }

  function run(incremental: boolean) {
    const engine = new FormulaEngine();
    const sheet = new StableFormulaSheet<Rec>(engine, { incremental });
    let rows = bigSheet();
    sheet.setData(rows, cols);
    readScreen(sheet, rows);
    const versions = rows.map((r) => sheet.rowVersion(r.id));
    const start = engine.stats.evaluations;
    rows = editQty(rows, 5, 100);
    sheet.setData(rows, cols);
    const screen = readScreen(sheet, rows);
    const redrawn = rows.filter((r, i) => sheet.rowVersion(r.id) !== versions[i]).map((r) => String(r.id));
    return { evaluations: engine.stats.evaluations - start, redrawn, screen };
  }

  it('evaluates only the cells that depend on an edit', () => {
    const before = run(false);
    const after = run(true);
    console.info(
      `1 edit, ${N} formulas: evaluations ${before.evaluations} -> ${after.evaluations}, rows to redraw ${before.redrawn.length} -> ${after.redrawn.length}`
    );
    expect(after.screen).toEqual(before.screen);
    // The edited row's total, and the summary that reads it
    expect(after.evaluations).toBe(2);
    expect(after.redrawn.sort()).toEqual(['r5', 'sum']);
    expect(before.evaluations).toBeGreaterThan(N);
    expect(before.redrawn.length).toBe(N + 1);
  });

  it('keeps a row steady when an edit changes a cell it does not read', () => {
    const sheet = new StableFormulaSheet<Rec>();
    const c: ColumnDef<Rec>[] = [...cols, { key: 'note', title: 'Note' }];
    let rows: GridRow<Rec>[] = [
      { id: 'a', data: { qty: 2, price: 3, note: 'x' }, formulas: { total: '=[a|qty]*[a|price]' } },
      { id: 'b', data: { qty: 1, price: 1, note: 'y' }, formulas: { total: '=[b|qty]*[b|price]' } },
    ];
    sheet.setData(rows, c);
    for (const r of rows) sheet.evaluate(r, c[2]);
    const v = rows.map((r) => sheet.rowVersion(r.id));
    rows = rows.slice();
    rows[0] = { ...rows[0], data: { ...rows[0].data, note: 'z' } };
    sheet.setData(rows, c);
    expect(sheet.evaluate(rows[0], c[2])).toBe(6);
    expect(sheet.rowVersion('b')).toBe(v[1]);
  });

  it('follows a range when a cell inside it changes and ignores one outside it', () => {
    const sheet = new StableFormulaSheet<Rec>();
    let rows: GridRow<Rec>[] = [
      { id: 'a', data: { qty: 1 } },
      { id: 'b', data: { qty: 2 } },
      { id: 'c', data: { qty: 4 } },
      { id: 'sum', data: {}, formulas: { qty: '=SUM([a|qty]:[b|qty])' } },
    ];
    sheet.setData(rows, cols);
    expect(sheet.evaluate(rows[3], cols[0])).toBe(3);
    const v = sheet.rowVersion('sum');
    rows = rows.slice();
    rows[2] = { ...rows[2], data: { qty: 40 } };
    sheet.setData(rows, cols);
    expect(sheet.rowVersion('sum')).toBe(v);
    rows = rows.slice();
    rows[1] = { ...rows[1], data: { qty: 20 } };
    sheet.setData(rows, cols);
    expect(sheet.rowVersion('sum')).not.toBe(v);
    expect(sheet.evaluate(rows[3], cols[0])).toBe(21);
  });

  describe('volatile functions', () => {
    function volatileSheet(setup?: (engine: FormulaEngine) => void) {
      const engine = new FormulaEngine();
      setup?.(engine);
      const sheet = new StableFormulaSheet<Rec>(engine);
      const rows: GridRow<Rec>[] = [
        { id: 'plain', data: { qty: 3 }, formulas: { price: '=[plain|qty]*2' } },
        { id: 'rand', data: { qty: 1 }, formulas: { price: '=RAND()' } },
        { id: 'uses', data: { qty: 1 }, formulas: { price: '=[rand|price]+1' } },
        { id: 'other', data: { qty: 9 } },
      ];
      sheet.setData(rows, cols);
      for (const r of rows) sheet.evaluate(r, cols[1]);
      return { sheet, rows, engine };
    }

    it('are never cached and their rows are drawn again after every edit', () => {
      const { sheet, rows } = volatileSheet();
      const a = sheet.evaluate(rows[1], cols[1]);
      expect(sheet.evaluate(rows[1], cols[1])).not.toBe(a);
      const v = rows.map((r) => sheet.rowVersion(r.id));
      const next = rows.slice();
      next[3] = { ...rows[3], data: { qty: 10 } };
      sheet.setData(next, cols);
      expect(sheet.rowVersion('rand')).not.toBe(v[1]);
      expect(sheet.rowVersion('uses')).not.toBe(v[2]);
      expect(sheet.rowVersion('plain')).toBe(v[0]);
    });

    it('a formula that reads a volatile cell is evaluated each time', () => {
      const { sheet, rows } = volatileSheet();
      const first = sheet.evaluate(rows[2], cols[1]);
      expect(typeof first).toBe('number');
      expect(sheet.evaluate(rows[2], cols[1])).not.toBe(first);
    });

    it('treats NOW and TODAY as volatile', () => {
      const engine = new FormulaEngine();
      const sheet = new StableFormulaSheet<Rec>(engine);
      const rows: GridRow<Rec>[] = [
        { id: 'n', data: { qty: 1 }, formulas: { price: '=NOW()' } },
        { id: 't', data: { qty: 1 }, formulas: { price: '=TODAY()' } },
      ];
      sheet.setData(rows, cols);
      sheet.evaluate(rows[0], cols[1]);
      sheet.evaluate(rows[1], cols[1]);
      const before = engine.stats.evaluations;
      sheet.evaluate(rows[0], cols[1]);
      sheet.evaluate(rows[1], cols[1]);
      expect(engine.stats.evaluations - before).toBe(2);
    });

    it('honours a custom function registered as volatile', () => {
      let n = 0;
      const engine = new FormulaEngine();
      engine.registerFunction('TICK', () => ++n, { volatile: true });
      const sheet = new StableFormulaSheet<Rec>(engine);
      const rows: GridRow<Rec>[] = [{ id: 'a', data: { qty: 1 }, formulas: { price: '=TICK()' } }];
      sheet.setData(rows, cols);
      const a = sheet.evaluate(rows[0], cols[1]);
      expect(sheet.evaluate(rows[0], cols[1])).not.toBe(a);
    });

    it('caches a custom function that is not volatile, and drops it when functions change', () => {
      let n = 0;
      const engine = new FormulaEngine();
      engine.registerFunction('COUNTER', () => ++n);
      const sheet = new StableFormulaSheet<Rec>(engine);
      const rows: GridRow<Rec>[] = [{ id: 'a', data: { qty: 1 }, formulas: { price: '=COUNTER()' } }];
      sheet.setData(rows, cols);
      expect(sheet.evaluate(rows[0], cols[1])).toBe(1);
      expect(sheet.evaluate(rows[0], cols[1])).toBe(1);
      engine.registerFunction('COUNTER', () => 99);
      expect(sheet.evaluate(rows[0], cols[1])).toBe(99);
    });
  });

  it('does not reuse a result that depends on where a circular reference was entered', () => {
    const rows: GridRow<Rec>[] = [
      { id: 'a', data: { qty: 1 }, formulas: { price: '=IFERROR([b|price],5)' } },
      { id: 'b', data: { qty: 1 }, formulas: { price: '=[a|price]+1' } },
    ];
    const sheet = new StableFormulaSheet<Rec>();
    const full = new StableFormulaSheet<Rec>(new FormulaEngine(), { incremental: false });
    sheet.setData(rows, cols);
    full.setData(rows, cols);
    for (const r of [rows[1], rows[0], rows[1], rows[0]]) {
      expect(show(sheet.evaluate(r, cols[1]))).toBe(show(full.evaluate(r, cols[1])));
    }
  });

  it('starts over when rows are added', () => {
    const sheet = new StableFormulaSheet<Rec>();
    let rows: GridRow<Rec>[] = [
      { id: 'a', data: { qty: 1 } },
      { id: 'sum', data: {}, formulas: { qty: '=SUM([a|qty]:[b|qty])' } },
    ];
    sheet.setData(rows, cols);
    const v = sheet.rowVersion('a');
    sheet.evaluate(rows[1], cols[0]);
    rows = [rows[0], { id: 'b', data: { qty: 5 } }, rows[1]];
    sheet.setData(rows, cols);
    expect(sheet.rowVersion('a')).not.toBe(v);
    expect(show(sheet.evaluate(rows[2], cols[0]))).toBe(6);
  });
});
