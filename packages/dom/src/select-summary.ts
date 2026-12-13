import type { GridEngine, GridState } from '@cobalt-grid/core';

interface Summary {
  version: number;
  count: number;
}
const summaries = new WeakMap<object, Summary>();

/**
 * How many rows the select-all checkbox covers, and whether they are all selected. The count is
 * kept per rows array until `isRowSelectable` is replaced, so the header does not recount on every draw.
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
