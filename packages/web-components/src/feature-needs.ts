import { isWrapColumn, type GridState } from '@cobalt-grid/core';
import type { ElementColumn } from './renderers.js';

// Whether a grid uses the features the shared view draws it with, so the code of a feature loads only for a grid that needs it. Each is
// cheap and answers yes whenever the feature may have something to draw: a feature that is asked for and has nothing to do draws nothing.

/** The data types of cells the cell features draw, rich types and the types that run code in the cell */
const RICH = new Set(['badge', 'select', 'progress', 'rating', 'tags', 'image', 'avatar', 'sparkline', 'link', 'button', 'actions', 'markdown']);

/** The grid has group, totals, tree, detail or loading rows */
export function rowsNeeded<T>(s: GridState<T>): boolean {
  return s.grouping.columns.length > 0 || s.pivot.enabled || s.treeData.enabled || s.masterDetail.enabled || s.serverSide.enabled || Boolean(s.totals.groupTotals) || Boolean(s.totals.grandTotal);
}

/** The grid has a rich or code cell type, cell decoration, spans, wrapped text, a flash or change marks */
export function cellsNeeded<T>(s: GridState<T>, merged: boolean): boolean {
  if (merged || s.hasCellFormats) return true;
  const p = s.pendingChanges;
  if ([p.cells, p.rows, p.rejections, p.elsewhere].some((m) => Object.keys(m).length > 0)) return true;
  for (const col of s.visibleColumns) {
    const c = col as ElementColumn<T>;
    if (c.colSpan || c.rowSpan || c.cellClass || c.cellStyle || c.tooltip || c.flashOnChange || c.copyButton || c.longText || isWrapColumn(c) || (c.dataType && RICH.has(c.dataType))) return true;
  }
  return false;
}
