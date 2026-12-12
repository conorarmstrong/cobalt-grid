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
export function selectionSummary<T>(engine: GridEngine<T>, state: GridState<T>): { selectableCount: number; allSelected: boolean; anySelected: boolean } {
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
  // Only ids inside the select-all scope count, so ids a filter or page hides do not make the box mixed
  let anySelected = allSelected;
  if (!anySelected && selected.size > 0) {
    for (const r of rows) {
      if (selected.has(r.id)) {
        anySelected = true;
        break;
      }
    }
  }
  return { selectableCount: targetCount, allSelected, anySelected };
}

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
