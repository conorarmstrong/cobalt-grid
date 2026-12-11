import { computeAutoMergeSpans, resolveCellSpans, type CellSpanInfo, type GridState } from '@cobalt-grid/core';

/** Works out merged and spanned cells, and keeps the answer until the rows, columns or merge list change. */
export class SpanCache<T extends Record<string, unknown>> {
  private rows: unknown = null;
  private cols: unknown = null;
  private merge: unknown = null;
  private server = false;
  private map: Map<string, CellSpanInfo> | null = null;

  /** Spans by `row:col`, or null when nothing spans. Server-side rows are never spanned. */
  public get(state: GridState<T>, merge: string[]): Map<string, CellSpanInfo> | null {
    const server = state.serverSide.enabled;
    if (this.rows === state.visibleRows && this.cols === state.visibleColumns && this.merge === merge && this.server === server) return this.map;
    this.rows = state.visibleRows;
    this.cols = state.visibleColumns;
    this.merge = merge;
    this.server = server;
    const hasDefs = state.visibleColumns.some((c) => c.colSpan || c.rowSpan);
    if (merge.length === 0 && !hasDefs) return (this.map = null);
    const rows = server ? [] : state.visibleRows;
    const base = resolveCellSpans(rows, state.visibleColumns);
    if (merge.length > 0) {
      for (const [k, v] of computeAutoMergeSpans(rows, state.visibleColumns, merge)) {
        if (!base.has(k)) base.set(k, { colSpan: 1, rowSpan: v.rowSpan, covered: v.covered });
      }
    }
    return (this.map = base);
  }
}
