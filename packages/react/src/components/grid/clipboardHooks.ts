import type { CellRange, ColumnDef, GridRow } from '@cobalt-grid/core';

/** What `processCopyValue` is given for each copied cell. */
export interface ProcessCopyParams<T = Record<string, unknown>> {
  /** The value the cell holds, with formulas worked out */
  value: unknown;
  row: GridRow<T>;
  column: ColumnDef<T>;
  rowIndex: number;
  colIndex: number;
}

/** What `processPasteValue` is given for each pasted cell. */
export interface ProcessPasteParams<T = Record<string, unknown>> {
  /** The text from the clipboard */
  value: string;
  /** The row being pasted into. For a row the paste adds, a draft row that holds what is pasted so far. */
  row: GridRow<T>;
  column: ColumnDef<T>;
  rowIndex: number;
  colIndex: number;
}

/** Makes the record for a row that a paste adds. `index` counts from 0 over the new rows of this paste. */
export type NewPasteRow<T = Record<string, unknown>> = (params: { index: number; rowIndex: number }) => T;

export interface PasteBeforeParams {
  /** The clipboard text */
  text: string;
  /** The text read into rows and cells */
  rows: string[][];
  /** Position in the rows on show where the paste starts */
  rowIndex: number;
  /** Position in the visible columns where the paste starts */
  colIndex: number;
}

export interface CopyBeforeParams {
  /** The text that will go on the clipboard */
  text: string;
  range: CellRange;
}

export interface DeleteBeforeParams {
  ranges: CellRange[];
}

export { canPasteAddRows, writeDraftCell } from '@cobalt-grid/core/internal';
