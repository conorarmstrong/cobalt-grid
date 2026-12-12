import { resolveCellSpanIndex } from './internal/span-index.js';
import type { ColumnDef, GridRow } from './types.js';

export interface CellSpanInfo {
  colSpan: number;
  rowSpan: number;
  covered: boolean;
}

/**
 * Resolves colSpan/rowSpan callbacks into a `"row:col"` map.
 * Spans are clipped at the grid edges, never run across group/detail rows,
 * and never overlap a cell already covered by an earlier span.
 */
export function resolveCellSpans<T = Record<string, unknown>>(
  rows: GridRow<T>[],
  columns: ColumnDef<T>[]
): Map<string, CellSpanInfo> {
  const n = columns.length;
  const spans = new Map<string, CellSpanInfo>();
  for (const [key, info] of resolveCellSpanIndex(rows, columns)) spans.set(`${Math.floor(key / n)}:${key % n}`, info);
  return spans;
}
