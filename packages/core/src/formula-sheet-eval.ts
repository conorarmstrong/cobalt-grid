// The part of `FormulaSheet` that works results out. It loads with the formula engine.
import type { FormulaEngine } from './formula-engine.js';
import type { SheetEvaluator, SheetHost } from './formula-sheet-slot.js';
import { CELL_SPAN, RecalcCache, diffCells } from './recalc-cache.js';
import type { ColumnDef, GridRow, RowId } from './types.js';

class FormulaSheetEvaluator<T> implements SheetEvaluator<T> {
  #engine: FormulaEngine | null = null;
  #cache = new RecalcCache();
  #functionsVersion = 0;

  readonly #host: SheetHost<T>;
  readonly #incremental: boolean;

  constructor(host: SheetHost<T>, incremental: boolean) {
    this.#host = host;
    this.#incremental = incremental;
  }

  attach(engine: FormulaEngine): void {
    this.#engine = engine;
    this.#functionsVersion = engine.stats.functionsVersion;
    this.#cache.reset();
  }

  reset(): void {
    this.#cache.reset();
  }

  rowVersion(rowId: RowId): number {
    return this.#cache.rowVersion(rowId);
  }

  dataChanged(prev: GridRow<T>[], rows: GridRow<T>[], columns: ColumnDef<T>[], sameColumns: boolean): boolean {
    const changed = this.#incremental && sameColumns ? diffCells(prev, rows, columns) : null;
    if (changed === null) {
      this.#cache.reset();
      return false;
    }
    // Same rows in the same places, so the index maps and bound text still hold
    this.#cache.invalidate(changed, (i) => rows[i]?.id);
    return true;
  }

  servable(r: number, c: number): boolean {
    return this.#incremental && this.#cache.servable(r * CELL_SPAN + c);
  }

  value(r: number, c: number): unknown {
    return this.#cache.values.get(r * CELL_SPAN + c);
  }

  evaluate(row: GridRow<T>, col: ColumnDef<T>, bound: string): unknown {
    const engine = this.#engine as FormulaEngine;
    const host = this.#host;
    if (engine.stats.functionsVersion !== this.#functionsVersion) {
      this.#functionsVersion = engine.stats.functionsVersion;
      this.#cache.reset();
    }
    const frame = host.frame();
    const origin = {
      row: frame.rowIndex.get(String(row.id)) ?? -1,
      col: frame.colIndex.get(col.key) ?? -1,
    };
    // A view can hold copies of the data rows, as tree data does. Read the data row they stand for,
    // so the result is cached and its precedents are known.
    const rawRow = origin.row >= 0 ? host.rows()[origin.row] : undefined;
    if (!this.#incremental || origin.col < 0 || !rawRow || rawRow.id !== row.id) {
      return engine.evaluate(host.text(bound), host.provider(), origin);
    }
    if (rawRow !== row && host.bound(rawRow, col) !== bound) {
      return engine.evaluate(host.text(bound), host.provider(), origin);
    }
    const key = origin.row * CELL_SPAN + origin.col;
    if (this.#cache.values.has(key)) return this.#cache.values.get(key);
    const stats = engine.stats;
    const volatile = stats.volatile;
    const unsafe = stats.unsafe;
    const results = new Map<number, unknown>();
    const value = engine.evaluate(host.text(bound), host.provider(), origin, new Set(), results);
    // A cell that returned an array was collected as its first element only. Do not keep that
    // as its value, since reading the cell directly gives the whole array.
    const arrays = engine.arrayCells;
    if (Array.isArray(value)) results.set(key, value);
    const sawVolatile = stats.volatile !== volatile;
    const sawUnsafe = stats.unsafe !== unsafe;
    if (!sawVolatile && !sawUnsafe) this.#recordPrecedents(engine, results.keys());
    for (const k of arrays) if (k !== key) results.delete(k);
    this.#cache.store(results, sawVolatile, sawUnsafe);
    return value;
  }

  probe(row: GridRow<T>, col: ColumnDef<T>, bound: string, evaluate: boolean) {
    const frame = this.#host.frame();
    const origin = { row: frame.rowIndex.get(String(row.id)) ?? -1, col: frame.colIndex.get(col.key) ?? -1 };
    return (this.#engine as FormulaEngine).probe(this.#host.text(bound), this.#host.provider(), origin, evaluate);
  }

  /** Tells the graph what each newly evaluated formula reads. */
  #recordPrecedents(engine: FormulaEngine, keys: Iterable<number>): void {
    const rows = this.#host.rows();
    const cols = this.#host.cols();
    for (const k of keys) {
      const r = Math.floor(k / CELL_SPAN);
      const c = k - r * CELL_SPAN;
      const row = rows[r];
      const col = cols[c];
      const bound = row && col ? this.#host.bound(row, col) : undefined;
      if (bound === undefined) continue;
      try {
        const refs = engine.extractReferences(this.#host.text(bound), this.#host.provider());
        this.#cache.setPrecedents(k, refs.cells, refs.ranges);
      } catch {
        // A formula that does not parse has no cells to read
        this.#cache.setPrecedents(k, [], []);
      }
    }
  }
}

export function createSheetEvaluator<T>(host: SheetHost<T>, incremental: boolean): SheetEvaluator<T> {
  return new FormulaSheetEvaluator(host, incremental);
}
