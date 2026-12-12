import type { CellAddress, CellRange, ColumnKey, GridRow, RowId } from './types.js';

/** Minimal column shape the anchoring code needs. */
interface KeyedColumn {
  key: ColumnKey;
}

export interface AnchorResult<A> {
  /** The re-resolved value, or null if it was dropped. */
  value: A | null;
  /** True if the value is not the same object that went in. */
  changed: boolean;
}

interface Lookup {
  rows: GridRow<unknown>[];
  cols: KeyedColumn[];
  rowIndex: Map<RowId, number> | null;
  colIndex: Map<ColumnKey, number> | null;
}

function indexOfRow(lk: Lookup, id: RowId): number {
  if (!lk.rowIndex) {
    lk.rowIndex = new Map();
    for (let i = 0; i < lk.rows.length; i++) lk.rowIndex.set(lk.rows[i].id, i);
  }
  return lk.rowIndex.get(id) ?? -1;
}

function indexOfCol(lk: Lookup, key: ColumnKey): number {
  if (!lk.colIndex) {
    lk.colIndex = new Map();
    for (let i = 0; i < lk.cols.length; i++) lk.colIndex.set(lk.cols[i].key, i);
  }
  return lk.colIndex.get(key) ?? -1;
}

/**
 * Resolve one address against the current rows and columns. An address that carries a
 * rowId or colKey follows that record. A missing rowId or colKey is filled from the
 * index. When the record has gone, `clamp` decides: true moves the address to the
 * nearest valid index, false reports it as lost.
 */
function resolve(
  a: CellAddress,
  lk: Lookup,
  clamp: boolean
): { address: CellAddress | null; lost: boolean } {
  const nRows = lk.rows.length;
  const nCols = lk.cols.length;
  let rowIndex = a.rowIndex;
  let colIndex = a.colIndex;
  let lost = false;

  // Fast path: nothing moved under this address.
  const rowHere = lk.rows[rowIndex];
  const colHere = lk.cols[colIndex];
  const rowOk = a.rowId === undefined ? rowHere !== undefined : rowHere?.id === a.rowId;
  const colOk = a.colKey === undefined ? colHere !== undefined : colHere?.key === a.colKey;
  if (rowOk && colOk && a.rowId !== undefined && a.colKey !== undefined) {
    return { address: a, lost: false };
  }

  if (!rowOk && a.rowId !== undefined) {
    const found = indexOfRow(lk, a.rowId);
    if (found >= 0) rowIndex = found;
    else lost = true;
  }
  if (!colOk && a.colKey !== undefined) {
    const found = indexOfCol(lk, a.colKey);
    if (found >= 0) colIndex = found;
    else lost = true;
  }

  if (lost && !clamp) return { address: null, lost: true };
  if (nRows === 0 || nCols === 0) return { address: null, lost: true };

  // Clamp indexes that point past the data or that belong to a lost record.
  if (rowIndex < 0) rowIndex = 0;
  else if (rowIndex >= nRows) rowIndex = nRows - 1;
  if (colIndex < 0) colIndex = 0;
  else if (colIndex >= nCols) colIndex = nCols - 1;

  const rowId = lk.rows[rowIndex].id;
  const colKey = lk.cols[colIndex].key;
  if (
    rowIndex === a.rowIndex &&
    colIndex === a.colIndex &&
    rowId === a.rowId &&
    colKey === a.colKey
  ) {
    return { address: a, lost };
  }
  return { address: { ...a, rowIndex, colIndex, rowId, colKey }, lost };
}

/**
 * Fill rowId and colKey on an address from its indexes. An address with no matching row
 * or column keeps the missing field undefined. Returns the same object if nothing
 * needed filling.
 */
export function fillAddress<T>(
  a: CellAddress,
  rows: GridRow<T>[],
  cols: KeyedColumn[]
): CellAddress {
  const rowId = a.rowId !== undefined ? a.rowId : rows[a.rowIndex]?.id;
  const colKey = a.colKey !== undefined ? a.colKey : cols[a.colIndex]?.key;
  if (rowId === a.rowId && colKey === a.colKey) return a;
  return { ...a, rowId, colKey };
}

export function fillRanges<T>(
  ranges: CellRange[],
  rows: GridRow<T>[],
  cols: KeyedColumn[]
): CellRange[] {
  let out: CellRange[] | null = null;
  for (let i = 0; i < ranges.length; i++) {
    const start = fillAddress(ranges[i].start, rows, cols);
    const end = fillAddress(ranges[i].end, rows, cols);
    if (start !== ranges[i].start || end !== ranges[i].end) {
      if (!out) out = ranges.slice();
      out[i] = { start, end };
    }
  }
  return out ?? ranges;
}

export interface AnchorInput<T> {
  activeCell: CellAddress | null;
  editingCell: CellAddress | null;
  selectionRanges: CellRange[];
  rows: GridRow<T>[];
  cols: KeyedColumn[];
  /**
   * True when the row id is still in the table but not in `rows`, as when it moved to
   * another page. The active cell on such a row is cleared, not moved to a different row.
   */
  isElsewhere?: (id: RowId) => boolean;
}

export interface AnchorOutput {
  activeCell: CellAddress | null;
  editingCell: CellAddress | null;
  selectionRanges: CellRange[];
}

/**
 * Re-resolve the active cell, the editing cell and every selection range after rows or
 * columns changed. Each address follows its rowId and colKey to the new indexes.
 *
 * - The active cell whose row or column has gone moves to the nearest valid index.
 * - The editing cell whose row or column has gone is cleared, which closes the editor.
 * - A range is two corner addresses. Each corner follows its own record, so the range is
 *   the rectangle between the two corners in the new order. If the rows in between are
 *   no longer contiguous, the rectangle still spans corner to corner and covers whatever
 *   sits between them now. A range with one lost corner clamps that corner. A range with
 *   both corners lost is dropped.
 *
 * Objects are reused when nothing changed, so callers can compare by identity.
 */
export function reanchorSelection<T>(input: AnchorInput<T>): AnchorOutput {
  const lk: Lookup = {
    rows: input.rows as GridRow<unknown>[],
    cols: input.cols,
    rowIndex: null,
    colIndex: null,
  };

  let activeCell = input.activeCell;
  if (activeCell) {
    const id = activeCell.rowId;
    const here = lk.rows[activeCell.rowIndex];
    if (id !== undefined && here?.id !== id && indexOfRow(lk, id) < 0 && input.isElsewhere?.(id)) {
      activeCell = null;
    } else {
      activeCell = resolve(activeCell, lk, true).address;
    }
  }

  let editingCell = input.editingCell;
  if (editingCell) editingCell = resolve(editingCell, lk, false).address;

  let ranges = input.selectionRanges;
  let nextRanges: CellRange[] | null = null;
  for (let i = 0; i < ranges.length; i++) {
    const r = ranges[i];
    const s = resolve(r.start, lk, true);
    const e = resolve(r.end, lk, true);
    const drop = !s.address || !e.address || (s.lost && e.lost);
    if (!drop && s.address === r.start && e.address === r.end) {
      if (nextRanges) nextRanges.push(r);
      continue;
    }
    if (!nextRanges) nextRanges = ranges.slice(0, i);
    if (!drop) nextRanges.push({ start: s.address as CellAddress, end: e.address as CellAddress });
  }
  if (nextRanges) ranges = nextRanges;

  return { activeCell, editingCell, selectionRanges: ranges };
}
