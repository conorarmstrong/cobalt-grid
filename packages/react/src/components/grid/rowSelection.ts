import { useMemo, useRef } from 'react';
import type { GridEngine, GridRow, GridState, RowId } from '@cobalt-grid/core';

interface Summary {
  version: number;
  count: number;
}
const summaries = new WeakMap<object, Summary>();

/**
 * How many rows the select-all checkbox covers, and whether they are all selected. The count is
 * kept per rows array until `isRowSelectable` is replaced, so the header does not recount on every render.
 */
export function selectionSummary<T>(engine: GridEngine<T>, state: GridState<T>): { selectableCount: number; allSelected: boolean } {
  const rows = engine.getSelectAllRows();
  const version = engine.getSelectableVersion();
  let cached = summaries.get(rows);
  if (!cached || cached.version !== version) {
    let count = 0;
    for (const r of rows) if (engine.isRowSelectable(r)) count++;
    cached = { version, count };
    summaries.set(rows, cached);
  }
  const selected = state.selectedRowIds;
  const maxRows = engine.getMaxSelectedRows();
  const targetCount = maxRows === null ? cached.count : Math.min(cached.count, maxRows);
  let allSelected = false;
  // Only walk the rows when enough ids are selected for "all" to be possible.
  if (targetCount > 0 && selected.size >= targetCount) {
    if (maxRows !== null && cached.count > maxRows) {
      let inScope = 0;
      for (const r of rows) {
        if (engine.isRowSelectable(r) && selected.has(r.id)) {
          inScope++;
          if (inScope >= targetCount) {
            allSelected = true;
            break;
          }
        }
      }
    } else {
      allSelected = true;
      for (const r of rows) {
        if (engine.isRowSelectable(r) && !selected.has(r.id)) {
          allSelected = false;
          break;
        }
      }
    }
  }
  return { selectableCount: targetCount, allSelected };
}

export interface RowSelection<T> {
  /** The checkbox and the Space key: toggles one row, or with Shift adds the rows back to the last one */
  toggle: (row: GridRow<T>, rowIndex: number, shiftKey: boolean) => void;
  /** A click on a cell, with `selectRowOnClick` */
  click: (row: GridRow<T>, rowIndex: number, mods: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }) => void;
}

/** Row selection by checkbox, click and keyboard. Rows `isRowSelectable` refuses are skipped everywhere. */
export function useRowSelection<T>(engine: GridEngine<T>, stateRef: React.MutableRefObject<GridState<T>>): RowSelection<T> {
  const last = useRef<number | null>(null);
  return useMemo(() => {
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
        if (shiftKey && multiple() && last.current !== null) {
          const next = new Set(stateRef.current.selectedRowIds);
          for (const id of selectableBetween(last.current, rowIndex)) next.add(id);
          engine.setSelectedRowIds(next);
        } else {
          engine.toggleRowSelection(row.id);
        }
        last.current = rowIndex;
      },
      click(row, rowIndex, mods) {
        if (!engine.isRowSelectable(row)) return;
        const selected = stateRef.current.selectedRowIds;
        const toggling = mods.ctrlKey || mods.metaKey;
        if (mods.shiftKey && multiple() && last.current !== null) {
          const ids = selectableBetween(last.current, rowIndex);
          engine.setSelectedRowIds(toggling ? [...selected, ...ids] : ids);
          return;
        }
        last.current = rowIndex;
        if (toggling) engine.toggleRowSelection(row.id);
        else if (!(selected.size === 1 && selected.has(row.id))) engine.setSelectedRowIds([row.id]);
      },
    };
  }, [engine, stateRef]);
}
