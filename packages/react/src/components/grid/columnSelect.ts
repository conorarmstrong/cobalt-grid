import type { CellAddress, GridEngine, GridState } from '@cobalt-grid/core';

/** What selecting columns needs of the grid */
export interface ColumnSelectOptions<T> {
  engine: GridEngine<T>;
  stateRef: React.MutableRefObject<GridState<T>>;
  scrollToColumn: (colIndex: number) => void;
  focus: () => void;
}

/** The modifier keys of a click */
export interface ClickMods {
  shiftKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
}

function select<T>(o: ColumnSelectOptions<T>, from: number, to: number, add: boolean, rowIndex: number): boolean {
  const s = o.stateRef.current;
  const rows = s.visibleRows.length;
  const cols = s.visibleColumns.length;
  if (rows === 0 || cols === 0) return false;
  const a = Math.max(0, Math.min(cols - 1, Math.min(from, to)));
  const b = Math.max(0, Math.min(cols - 1, Math.max(from, to)));
  const ri = Math.max(0, Math.min(rows - 1, rowIndex));
  const active: CellAddress = { rowIndex: ri, colIndex: to, rowId: s.visibleRows[ri]?.id, colKey: s.visibleColumns[to]?.key };
  const prior = add ? s.selectionRanges : [];
  o.engine.batch(() => {
    o.engine.setActiveCell(active);
    o.engine.setSelectionRanges([...prior, { start: { rowIndex: 0, colIndex: a }, end: { rowIndex: rows - 1, colIndex: b } }]);
  });
  o.scrollToColumn(to);
  return true;
}

/**
 * `selectColumnOnHeaderClick`: a header click selects the column's cells, Shift selects the columns
 * from the active one, Ctrl or Cmd adds the column to the selection. Returns true when it selected.
 */
export function selectColumnCells<T>(o: ColumnSelectOptions<T>, colIndex: number, mods: ClickMods): boolean {
  const s = o.stateRef.current;
  if (s.editingCell) o.engine.setEditingCell(null);
  const done =
    mods.shiftKey && s.activeCell
      ? select(o, s.activeCell.colIndex, colIndex, false, s.activeCell.rowIndex)
      : select(o, colIndex, colIndex, mods.metaKey || mods.ctrlKey, 0);
  if (done) o.focus();
  return done;
}

/** Ctrl+Space: select the cells of the active cell's column. Returns true when it did. */
export function selectActiveColumn<T>(o: ColumnSelectOptions<T>, e: React.KeyboardEvent): boolean {
  const active = o.stateRef.current.activeCell;
  if (!active || e.key !== ' ' || !(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) return false;
  e.preventDefault();
  return select(o, active.colIndex, active.colIndex, false, active.rowIndex);
}
