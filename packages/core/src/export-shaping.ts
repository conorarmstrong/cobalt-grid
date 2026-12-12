import { formatCellValue, getCellValue } from './data-pipeline.js';
import type { ColumnDef, GridRow } from './types.js';

/** One cell of a line added above or below the data of an export. */
export type ExportExtraCell = string | number | boolean | null | undefined;

/** The formats an export can write. */
export type ExportKind = 'csv' | 'xlsx' | 'json' | 'pdf' | 'print' | 'markdown';

export interface ExportCellParams<T = Record<string, unknown>> {
  /** The cell's value, before any formatting. */
  value: unknown;
  row: GridRow<T>;
  column: ColumnDef<T>;
  /** Position among the rows being exported, from 0. */
  rowIndex: number;
  format: ExportKind;
}

export interface ExportRowParams<T = Record<string, unknown>> {
  row: GridRow<T>;
  /** Position among the rows being exported, from 0. */
  rowIndex: number;
  format: ExportKind;
}

/** The parts of an export that change what is written. */
export interface ExportShape<T = Record<string, unknown>> {
  /**
   * Returns what to write in a cell. Text comes out as text, even when it starts with `=`. Return a
   * number, boolean or `Date` for a typed cell in an XLSX file. Other formats write it as text.
   */
  processCell?: (params: ExportCellParams<T>) => unknown;
  /** Return `true` to leave a row out. */
  skipRow?: (params: ExportRowParams<T>) => boolean;
}

// Columns made by `shapeExport`, and the rows whose cell `processCell` changed in each.
const LITERAL = new WeakSet<object>();
const CHANGED = new WeakMap<object, WeakSet<object>>();

/**
 * True for a column made by `shapeExport` with `processCell`. With a row, true only when
 * `processCell` changed that row's cell. The XLSX writer treats the text of such a cell as text,
 * never as a formula, and leaves the formulas of cells that were not changed alone.
 */
export function isLiteralColumn(column: object, row?: object): boolean {
  if (!LITERAL.has(column)) return false;
  return row === undefined ? true : (CHANGED.get(column)?.has(row) ?? false);
}

function asText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? '' : value.toISOString();
  return String(value);
}

/**
 * Applies `skipRow` and `processCell` to the rows and columns of an export. Rows are not changed:
 * `processCell` works through copies of the columns. Without either callback the arguments come back
 * as they are.
 */
export function shapeExport<T>(
  rows: GridRow<T>[],
  columns: ColumnDef<T>[],
  shape: ExportShape<T>,
  format: ExportKind
): { rows: GridRow<T>[]; columns: ColumnDef<T>[] } {
  const { processCell, skipRow } = shape;
  if (!processCell && !skipRow) return { rows, columns };
  let kept = rows;
  if (skipRow) {
    kept = [];
    rows.forEach((row, rowIndex) => {
      if (!skipRow({ row, rowIndex, format })) kept.push(row);
    });
  }
  if (!processCell) return { rows: kept, columns };
  const index = new Map<GridRow<T>, number>();
  kept.forEach((row, i) => index.set(row, i));
  const made = columns.map((column): ColumnDef<T> => {
    const changed = new WeakSet<object>();
    const copy: ColumnDef<T> = {
      ...column,
      valueGetter: (row) => {
        const value = row.data == null && !column.valueGetter ? undefined : getCellValue(row, column);
        // Group and totals rows are not data
        if (row.kind === 'group') return value;
        const out = processCell({ value, row, column, rowIndex: index.get(row) ?? 0, format });
        // A cell that comes back as it went in keeps what it was, formula included
        if (Object.is(out, value)) changed.delete(row);
        else changed.add(row);
        return out;
      },
      valueFormatter: (value, row) => (row.kind === 'group' ? formatCellValue(value, row, column) : asText(value)),
    };
    LITERAL.add(copy);
    CHANGED.set(copy, changed);
    return copy;
  });
  return { rows: kept, columns: made };
}

/** What `onBeforeExport` and `onAfterExport` are told. */
export interface ExportEvent<O = unknown> {
  format: ExportKind;
  /** File name without the extension. */
  filename: string;
  /** The options the export was asked for. */
  options: O;
  /** Rows in the file, after `skipRow`. Group and total rows count. */
  rowCount: number;
  columnCount: number;
}

/**
 * Runs `skipRow` and `processCell`, then tells `onBeforeExport`. `shape` stands in for the two callbacks of `options`. Returns `null` when it returned `false`.
 * Otherwise returns the rows and columns to write, and `finish`, which tells `onAfterExport`.
 */
export function startExport<T, O extends object>(
  format: ExportKind,
  options: O,
  rows: GridRow<T>[],
  columns: ColumnDef<T>[],
  filename: string,
  events: { onBeforeExport?: (event: ExportEvent<O>) => boolean | void; onAfterExport?: (event: ExportEvent<O>) => void },
  shape?: ExportShape<T>
): { rows: GridRow<T>[]; columns: ColumnDef<T>[]; finish: () => void } | null {
  ({ rows, columns } = shapeExport(rows, columns, shape ?? (options as unknown as ExportShape<T>), format));
  const event: ExportEvent<O> = { format, filename, options, rowCount: rows.length, columnCount: columns.length };
  if (events.onBeforeExport?.(event) === false) return null;
  return { rows, columns, finish: () => events.onAfterExport?.(event) };
}
