/* eslint-disable @typescript-eslint/no-explicit-any -- the options are not generic over the row type */
import type { ColumnDef, ExportEvent, ExportExtraCell, ExportProgress, ExportShape, GridRow, GridState, PdfExportOptions, XlsxSheetOptions } from '@cobalt-grid/core';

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
  /**
   * Server-side grids, with `rows: 'all'`: fetch every row for the sort, filters and search from
   * the data source before writing, in place of the rows loaded so far. Default is the grid's
   * `exportAllFromServer`, which is off.
   */
  allFromServer?: boolean;
  /** With `allFromServer`: stop after this many rows. The file is written and a notice says it is cut short. */
  maxRows?: number;
  /** With `allFromServer`: stops the fetch. No file is written. */
  signal?: AbortSignal;
  /** With `allFromServer`: called after each block with the rows read so far. */
  onProgress?: (progress: { loaded: number; total?: number }) => void;
  /** Returns what to write in a cell. See `ExportShape.processCell`. Does not change the grid's data. */
  processCell?: ExportShape<any>['processCell'];
  /** Return `true` to leave a row out of the file. */
  skipRow?: ExportShape<any>['skipRow'];
  /** XLSX: lines of text above the header, one array per row. */
  prependRows?: ExportExtraCell[][];
  /** XLSX: lines of text below the data, one array per row. */
  appendRows?: ExportExtraCell[][];
  /** CSV and XLSX: write a header row for each level of `groupHeader`. In XLSX the cells are merged. Default false. */
  groupHeaders?: boolean;
  /** XLSX: merge the cells that `colSpan` and `rowSpan` cover, and write the grid's `mergedCells`. Default false. */
  mergeCells?: boolean;
  /** XLSX: write the grid's `cellNotes` as Excel notes. Default false. */
  notes?: boolean;
  /** XLSX: freeze this many columns at the left. Default 0. */
  freezeColumns?: number;
  /** XLSX: give columns an outline level from their `groupHeader`, so Excel can fold them. Default false. */
  columnOutline?: boolean;
  /** XLSX: make links of text that starts with `http://`, `https://` or `mailto:`, or of what the function returns. Default false. */
  hyperlinks?: XlsxSheetOptions<any>['hyperlinks'];
  /** PDF: layout and style options, as `PdfExportOptions`. They win over what the grid sets: `title`, `pageSize`, `pageLabel`, `truncatedLabel` and `rtl`. */
  pdf?: PdfExportOptions<any>;
  /**
   * Write the file without freezing the page, with progress to `onWriteProgress`. `true` writes in chunks on the main thread
   * for CSV, JSON Lines and XLSX, and in one block for the other formats. `worker` is a worker running
   * `@cobalt-grid/core/export-worker`, or a function that makes one, and moves the writing off the page for every format but
   * an XLSX with merges, notes, links, pictures, group headers, outline, frozen columns or extra rows, which is written in one piece.
   * `chunkSize` is the rows written before the main thread pauses, 5000 by default. `signal` stops it.
   */
  background?: boolean | { worker?: Worker | (() => Worker); chunkSize?: number };
  /** With `background`: called as the file is made. */
  onWriteProgress?: (progress: ExportProgress) => void;
  /** XLSX: put a picture in cells that hold a `data:image` PNG, JPEG or GIF URL, or what the function returns. Default false. */
  images?: XlsxSheetOptions<any>['images'];
  /** XLSX: write the header and rows as an Excel table. Not in a chunked file. */
  table?: XlsxSheetOptions<any>['table'];
  /** XLSX: how the sheet prints: orientation, paper, fit, margins, headers and footers. */
  pageSetup?: XlsxSheetOptions<any>['pageSetup'];
  /** XLSX: protect the sheet. The cells of editable columns stay unlocked. */
  protect?: XlsxSheetOptions<any>['protect'];
  /** CSV and XLSX: lines to write under a row, in the columns from the second. Formulas are written as values. */
  detailRows?: XlsxSheetOptions<any>['detailRows'];
}

/** What `onBeforeExport` and `onAfterExport` are told. */
export type ExportEventParams = ExportEvent<ExportOptions>;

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
