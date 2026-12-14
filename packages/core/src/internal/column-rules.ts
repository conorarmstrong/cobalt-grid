import type { compileExpression as Compile } from '../expression.js';
import { getCellValue } from '../data-pipeline.js';
import type { ColumnDef, GridRow } from '../types.js';

// The `cellClassRules` and `editableWhen` column settings, which are expressions. The React grid and the custom element both give a column
// the functions that these settings stand for. It loads with the expression reader.

/** The key of the column a `{reference}` names: by key first, then by title, ignoring case. */
export function columnResolver<T>(columns: ColumnDef<T>[], self?: string): (name: string) => string | undefined {
  const byKey = new Map<string, string>();
  const byTitle = new Map<string, string>();
  for (const c of columns) {
    if (c.key === self) continue;
    byKey.set(c.key.toLowerCase(), c.key);
    if (!byTitle.has(c.title.toLowerCase())) byTitle.set(c.title.toLowerCase(), c.key);
  }
  return (name) => byKey.get(name.toLowerCase()) ?? byTitle.get(name.toLowerCase());
}

const truthy = (v: unknown): boolean => v === true || (typeof v === 'number' && v !== 0);

/** Gives a column's `cellClassRules` and `editableWhen` expressions their functions. `read` gives the value of a column in a row. `compileExpression` is passed in so that this file, which the barrel exports, does not pull the expression reader into a first load. */
export function withColumnRules<T>(col: ColumnDef<T>, all: ColumnDef<T>[], read: (row: GridRow<T>, key: string) => unknown, compileExpression: typeof Compile): ColumnDef<T> {
  if (!col.cellClassRules && col.editableWhen === undefined) return col;
  const byName = columnResolver(all);
  // In a rule, `{value}` is the cell's own value unless a column has that name
  const resolve = (name: string) => byName(name) ?? (name.toLowerCase() === 'value' ? col.key : undefined);
  const test = (source: string): ((row: GridRow<T>) => boolean) => {
    const compiled = compileExpression(source, resolve);
    return compiled.ok ? (row) => truthy(compiled.evaluate((k) => read(row, k))) : () => false;
  };
  const out: ColumnDef<T> = { ...col };
  if (col.cellClassRules) {
    // Each expression is read once, not once per cell
    const rules = Object.entries(col.cellClassRules).map(([name, rule]) => {
      if (typeof rule !== 'string') return { name, pass: rule };
      const run = test(rule);
      return { name, pass: (_v: unknown, row: GridRow<T>) => run(row) };
    });
    const own = col.cellClass;
    out.cellClass = (value, row, ctx) => {
      const names: string[] = [];
      const base = typeof own === 'function' ? own(value, row, ctx) : own;
      if (base) names.push(base);
      for (const r of rules) {
        try {
          if (r.pass(value, row, ctx)) names.push(r.name);
        } catch {
          // A rule that throws does not apply
        }
      }
      return names.join(' ');
    };
  }
  if (col.editableWhen !== undefined) {
    const allowed = test(col.editableWhen);
    const own = col.editable;
    out.editable = (row, ctx) => (typeof own === 'function' ? own(row, ctx) : own !== false) && allowed(row);
  }
  return out;
}

/** A reader of a column's value in a row, for the rules, over these columns */
export function columnReader<T>(columns: ColumnDef<T>[]): (row: GridRow<T>, key: string) => unknown {
  const byKey = new Map(columns.map((c) => [c.key, c]));
  return (row, key) => {
    const col = byKey.get(key);
    return col ? getCellValue(row, col) : undefined;
  };
}
