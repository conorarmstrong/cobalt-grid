import { useMemo } from 'react';
import type { CellAddress, GridEngine, GridState } from '@cobalt-grid/core';

interface Options<T> {
  engine: GridEngine<T>;
  stateRef: React.MutableRefObject<GridState<T>>;
  enabled: boolean;
  scrollToColumn: (colIndex: number) => void;
  focus: () => void;
}

export interface ColumnSelect {
  /** Select the cells of a column from its header. Returns true when it did, so the click does not sort. */
  selectColumn: (colIndex: number, mods: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }) => boolean;
  /** Ctrl+Space: select the cells of the active cell's column. Returns true when it did. */
  onKeyDown: (e: React.KeyboardEvent) => boolean;
}

/**
 * Selecting whole columns, with `selectColumnOnHeaderClick`: a header click selects the column's
 * cells, Shift selects the columns from the active one, Ctrl or Cmd adds the column to the selection.
 */
export function useColumnSelect<T>({ engine, stateRef, enabled, scrollToColumn, focus }: Options<T>): ColumnSelect {
  return useMemo(() => {
    const select = (from: number, to: number, add: boolean, rowIndex: number) => {
      const s = stateRef.current;
      const rows = s.visibleRows.length;
      const cols = s.visibleColumns.length;
      if (rows === 0 || cols === 0) return false;
      const a = Math.max(0, Math.min(cols - 1, Math.min(from, to)));
      const b = Math.max(0, Math.min(cols - 1, Math.max(from, to)));
      const ri = Math.max(0, Math.min(rows - 1, rowIndex));
      const active: CellAddress = { rowIndex: ri, colIndex: to, rowId: s.visibleRows[ri]?.id, colKey: s.visibleColumns[to]?.key };
      const prior = add ? s.selectionRanges : [];
      engine.batch(() => {
        engine.setActiveCell(active);
        engine.setSelectionRanges([...prior, { start: { rowIndex: 0, colIndex: a }, end: { rowIndex: rows - 1, colIndex: b } }]);
      });
      scrollToColumn(to);
      return true;
    };
    return {
      selectColumn(ci, mods) {
        if (!enabled) return false;
        const s = stateRef.current;
        if (s.editingCell) engine.setEditingCell(null);
        const done = mods.shiftKey && s.activeCell ? select(s.activeCell.colIndex, ci, false, s.activeCell.rowIndex) : select(ci, ci, mods.metaKey || mods.ctrlKey, 0);
        if (done) focus();
        return done;
      },
      onKeyDown(e) {
        const active = stateRef.current.activeCell;
        if (!enabled || !active || e.key !== ' ' || !(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) return false;
        e.preventDefault();
        return select(active.colIndex, active.colIndex, false, active.rowIndex);
      },
    };
  }, [engine, stateRef, enabled, scrollToColumn, focus]);
}
