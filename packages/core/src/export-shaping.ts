import { formatCellValue, getCellValue } from './data-pipeline.js';
import type { ColumnDef, GridRow } from './types.js';

/** One cell of a line added above or below the data of an export. */
export type ExportExtraCell = string | number | boolean | null | undefined;

/** The formats an export can write. */
export type ExportKind = 'csv' | 'xlsx' | 'json' | 'pdf' | 'print';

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

// Columns made by `shapeExport`. The XLSX writer treats their text as text, never as a formula.
const LITERAL = new WeakSet<object>();

/** True for a column made by `shapeExport` with `processCell`. */
export function isLiteralColumn(column: object): boolean {
  return LITERAL.has(column);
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
    const copy: ColumnDef<T> = {
      ...column,
      valueGetter: (row) => {
        const value = row.data == null && !column.valueGetter ? undefined : getCellValue(row, column);
        // Group and totals rows are not data
        return row.kind === 'group' ? value : processCell({ value, row, column, rowIndex: index.get(row) ?? 0, format });
      },
      valueFormatter: (value, row) => (row.kind === 'group' ? formatCellValue(value, row, column) : asText(value)),
    };
    LITERAL.add(copy);
    return copy;
  });
  return { rows: kept, columns: made };
}
