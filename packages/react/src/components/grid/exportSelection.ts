import type { ColumnDef, GridRow, GridState } from '@cobalt-grid/core';

/** Which rows and columns an export holds, and how the file is made. */
export interface ExportOptions {
  /** File name without the extension. Default `grid-export`. */
  filename?: string;
  /**
   * `'all'`, the default, is every row that passes the filters, in sort order. `'page'` is the rows now
   * on show: the current page, and without collapsed group members. `'selected'` is the rows ticked in the
   * row selection.
   */
  rows?: 'all' | 'selected' | 'page';
  /**
   * Keys of the columns to export, in the order to write them. Hidden columns may be listed. Default is the
   * visible columns in their order. A column with `exportable: false` is never written.
   */
  columns?: string[];
  /** Write the styles from `cellStyle` to an XLSX file. Default true. */
  styles?: boolean;
}

/** The rows and columns an export holds. Server rows that have not loaded are left out. */
export function chooseExport<T>(
  s: GridState<T>,
  options: Pick<ExportOptions, 'rows' | 'columns'> = {}
): { rows: GridRow<T>[]; columns: ColumnDef<T>[] } {
  const mode = options.rows ?? 'all';
  let rows = s.serverSide.enabled ? s.processedRows.filter(Boolean) : s.processedRows;
  if (mode === 'page') rows = s.visibleRows.filter(Boolean);
  else if (mode === 'selected') rows = rows.filter((r) => s.selectedRowIds.has(r.id));
  let columns = s.visibleColumns;
  if (options.columns) {
    const byKey = new Map(s.columns.map((c) => [c.key, c]));
    columns = options.columns.map((k) => byKey.get(k)).filter((c): c is ColumnDef<T> => c !== undefined);
  }
  return { rows, columns: columns.filter((c) => c.exportable !== false) };
}
