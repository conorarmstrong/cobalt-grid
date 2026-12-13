// The half of `FormulaSheet` that works results out is large and loads with the formula engine.
// The engine leaves it here when it is made, so the sheet can find it without importing it.
import type { FormulaCellProvider, FormulaEngine } from './formula-engine.js';
import type { ColumnDef, GridRow, RowId } from './types.js';

/** What the evaluator reads from its sheet. */
export interface SheetHost<T> {
  rows(): GridRow<T>[];
  cols(): ColumnDef<T>[];
  bound(row: GridRow<T>, col: ColumnDef<T>): string | undefined;
  text(bound: string): string;
  frame(): { rowIndex: Map<string, number>; colIndex: Map<string, number> };
  provider(): FormulaCellProvider;
}

/** Cached results and the evaluation of one sheet. */
export interface SheetEvaluator<T> {
  attach(engine: FormulaEngine): void;
  reset(): void;
  rowVersion(rowId: RowId): number;
  /** Takes new rows. False when the cache had to go, so positions may have moved. */
  dataChanged(prev: GridRow<T>[], rows: GridRow<T>[], columns: ColumnDef<T>[], sameColumns: boolean): boolean;
  servable(r: number, c: number): boolean;
  value(r: number, c: number): unknown;
  evaluate(row: GridRow<T>, col: ColumnDef<T>, bound: string): unknown;
  /** Reads and works out bound formula text as if `row` and `col` held it, storing nothing. See `FormulaEngine.probe`. */
  probe(row: GridRow<T>, col: ColumnDef<T>, bound: string, evaluate: boolean): { ok: true; value: unknown } | { ok: false; message: string };
}

type Factory = <T>(host: SheetHost<T>, incremental: boolean) => SheetEvaluator<T>;

let factory: Factory | undefined;
// Engines this copy of core made, so a sheet can refuse one from another copy
const made = new WeakSet<object>();

export function provideSheetEvaluator(make: Factory, engine: object): void {
  factory = make;
  made.add(engine);
}

export function madeHere(engine: object): boolean {
  return made.has(engine);
}

export function sheetEvaluator(): Factory | undefined {
  return factory;
}
