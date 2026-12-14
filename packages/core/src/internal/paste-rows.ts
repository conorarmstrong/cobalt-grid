import type { CellRange, ColumnDef, GridRow, GridState } from '../types.js';
import { setFieldValue } from '../field-path.js';

// Small rules of the clipboard that the React grid and the custom element share: whether a paste may add rows, how a draft row for a pasted
// row is written, and the JSON form of a copy (`clipboardJson`).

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
  return { ...draft, data: setFieldValue(draft.data, field, value) };
}

/** The rows of a range as a JSON array of records, keyed by column key. Group and detail rows are left out. */
export function rangeToJson<T>(
  range: CellRange,
  rows: ReadonlyArray<GridRow<T>>,
  cols: ReadonlyArray<ColumnDef<T>>,
  valueAt: (rowIndex: number, colIndex: number) => unknown
): string {
  const r0 = Math.min(range.start.rowIndex, range.end.rowIndex);
  const r1 = Math.max(range.start.rowIndex, range.end.rowIndex);
  const c0 = Math.min(range.start.colIndex, range.end.colIndex);
  const c1 = Math.max(range.start.colIndex, range.end.colIndex);
  const records: Record<string, unknown>[] = [];
  for (let r = r0; r <= r1; r++) {
    if (!rows[r] || rows[r].kind === 'group' || rows[r].kind === 'detail') continue;
    const record: Record<string, unknown> = {};
    for (let c = c0; c <= c1; c++) if (cols[c]) record[cols[c].key] = valueAt(r, c);
    records.push(record);
  }
  return JSON.stringify(records);
}

/**
 * Reads clipboard text that is a JSON array of records into a matrix of text. The columns are the
 * run of visible columns from `startCol` whose key some record has. Null when the text is not that.
 */
export function jsonToMatrix<T>(text: string, cols: ReadonlyArray<ColumnDef<T>>, startCol: number): string[][] | null {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  const isRecord = (x: unknown): x is Record<string, unknown> => x !== null && typeof x === 'object' && !Array.isArray(x);
  if (!Array.isArray(data) || data.length === 0 || !data.every(isRecord)) return null;
  const used: ColumnDef<T>[] = [];
  for (let c = startCol; c < cols.length && data.some((d) => Object.hasOwn(d, cols[c].key)); c++) used.push(cols[c]);
  if (used.length === 0) return null;
  const cell = (v: unknown): string => (v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v));
  return data.map((d) => used.map((col) => cell(d[col.key])));
}
