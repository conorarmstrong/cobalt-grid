import type { CellRange, ColumnDef, GridRow, GridState } from '@cobalt-grid/core';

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
  startRow: number;
  /** Position in the visible columns where the paste starts */
  startColumn: number;
}

export interface CopyBeforeParams {
  /** The text that will go on the clipboard */
  text: string;
  range: CellRange;
}

export interface DeleteBeforeParams {
  ranges: CellRange[];
}

/** True when a paste may add rows to this view. */
export function canPasteAddRows<T>(s: GridState<T>): boolean {
  if (s.serverSide.enabled || s.treeData.enabled || s.pivot.enabled) return false;
  if (s.grouping.columns.length > 0) return false;
  // Only the last page can run off the end of the rows
  if (s.pagination.enabled && s.pagination.pageIndex < s.pageCount - 1) return false;
  return true;
}

/** Sets a column's field on a draft row's data, as the engine does for a cell edit. */
export function writeDraftCell<T>(draft: GridRow<T>, col: ColumnDef<T>, value: unknown): GridRow<T> {
  if (col.valueSetter) return { ...draft, data: col.valueSetter(draft, value) };
  const field: string = col.field ?? col.key;
  const data = draft.data as Record<string, unknown>;
  if (!field.includes('.') || field in data) return { ...draft, data: { ...data, [field]: value } as T };
  const parts = field.split('.');
  const root: Record<string, unknown> = { ...data };
  let cursor = root;
  for (let i = 0; i < parts.length - 1; i++) {
    const child = cursor[parts[i]];
    const copy: Record<string, unknown> =
      child !== null && typeof child === 'object' ? { ...(child as Record<string, unknown>) } : {};
    cursor[parts[i]] = copy;
    cursor = copy;
  }
  cursor[parts[parts.length - 1]] = value;
  return { ...draft, data: root as T };
}
