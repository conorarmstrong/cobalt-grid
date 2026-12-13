import { useMemo, useRef } from 'react';
import type { GridEngine, GridRow, GridState, RowId } from '@cobalt-grid/core';

export { selectionSummary } from '@cobalt-grid/dom/select-summary';

export interface RowSelection<T> {
  /** The checkbox and the Space key: toggles one row, or with Shift adds the rows back to the last one */
  toggle: (row: GridRow<T>, rowIndex: number, shiftKey: boolean) => void;
  /** A click on a cell, with `selectRowOnClick` */
  click: (row: GridRow<T>, rowIndex: number, mods: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }) => void;
}

/** Row selection by checkbox, click and keyboard. Rows `isRowSelectable` refuses are skipped everywhere. */
export function useRowSelection<T>(engine: GridEngine<T>, stateRef: React.MutableRefObject<GridState<T>>): RowSelection<T> {
  // The anchor is a row id, so a sort or filter does not move it to another row
  const last = useRef<RowId | null>(null);
  return useMemo(() => {
    /** Where the anchor row is now, or -1 when it is not in the visible rows */
    const anchorIndex = (): number => {
      if (last.current === null) return -1;
      const id = last.current;
      return stateRef.current.visibleRows.findIndex((r) => r.id === id);
    };
    const selectableBetween = (a: number, b: number): RowId[] => {
      const rows = stateRef.current.visibleRows;
      const ids: RowId[] = [];
      for (let i = Math.min(a, b); i <= Math.max(a, b); i++) {
        const r = rows[i];
        if (r && engine.isRowSelectable(r)) ids.push(r.id);
      }
      return ids;
    };
    const multiple = () => engine.getSelectionMode() === 'multiple';
    return {
      toggle(row, rowIndex, shiftKey) {
        if (engine.toggleGroupSelection(row)) return;
        if (!engine.isRowSelectable(row)) return;
        const from = shiftKey && multiple() && rowIndex >= 0 ? anchorIndex() : -1;
        if (from >= 0) {
          const next = new Set(stateRef.current.selectedRowIds);
          for (const id of selectableBetween(from, rowIndex)) next.add(id);
          engine.setSelectedRowIds(next);
        } else {
          engine.toggleRowSelection(row.id);
        }
        // Pinned rows are drawn with index -1 and never become the anchor
        if (rowIndex >= 0) last.current = row.id;
      },
      click(row, rowIndex, mods) {
        if (!engine.isRowSelectable(row)) return;
        const selected = stateRef.current.selectedRowIds;
        const toggling = mods.ctrlKey || mods.metaKey;
        const from = mods.shiftKey && multiple() && rowIndex >= 0 ? anchorIndex() : -1;
        if (from >= 0) {
          const ids = selectableBetween(from, rowIndex);
          engine.setSelectedRowIds(toggling ? [...selected, ...ids] : ids);
          return;
        }
        if (rowIndex >= 0) last.current = row.id;
        if (toggling) engine.toggleRowSelection(row.id);
        else if (!(selected.size === 1 && selected.has(row.id))) engine.setSelectedRowIds([row.id]);
      },
    };
  }, [engine, stateRef]);
}
