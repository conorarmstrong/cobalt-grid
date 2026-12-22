import { computeAutoMergeSpans, resolveCellSpans, type CellSpanInfo, type GridState, type PendingChangesState } from '@cobalt-grid/core';
import { changeMarks } from '@cobalt-grid/core/internal';
import type { ViewOptions } from '@cobalt-grid/dom/internal';
import './locale-late.js';
import { cellButtons, cellDecor, cellWidgets, flash, richContent, spans, wrapText } from '@cobalt-grid/dom/models';
import { CELL_FEATURES_CSS as DOM_CELL_CSS } from '@cobalt-grid/dom/feature-css';

// The cell features of the shared view, for the grids that have a rich cell type, a sparkline, link, button, actions or markdown cell, cell
// decoration, spans, wrapped text or a flash. A part, so a plain grid never downloads them. The element has no find, remote cursors or
// row styling to draw. The marks of changes a server has not accepted are here too. The copy and read-more buttons draw when the grid gives the view their actions.
export const cellFeatures = [richContent, cellWidgets, spans, cellDecor, wrapText, flash, cellButtons];
/** The rules of the cell features, and the one that keeps a chart in a cell from shrinking */
export const CELL_FEATURES_CSS = `${DOM_CELL_CSS}.cg-cell svg{flex:none}`;

/** The `change` option of the view: the pending marks, a refusal and a change made elsewhere */
export function changeSource<T>(pending: () => PendingChangesState, t: (key: 'undoDropped') => string): NonNullable<ViewOptions<T>['change']> {
  return (row, col) => changeMarks(pending(), row.id, col?.key, t);
}

/** Works out merged and spanned cells, and keeps the answer until the rows, columns or merge list change. */
export class SpanCache<T extends Record<string, unknown>> {
  #rows: unknown = null;
  #cols: unknown = null;
  #merge: unknown = null;
  #server = false;
  #map: Map<string, CellSpanInfo> | null = null;
  #max = 1;
  #opt: { get(ri: number, ci: number): CellSpanInfo | undefined; maxColSpan: number } | undefined;

  /** Spans by `row:col`, or null when nothing spans. Server-side rows are never spanned. */
  public get(state: GridState<T>, merge: string[]): Map<string, CellSpanInfo> | null {
    const server = state.serverSide.enabled;
    if (this.#rows === state.visibleRows && this.#cols === state.visibleColumns && this.#merge === merge && this.#server === server) return this.#map;
    this.#rows = state.visibleRows;
    this.#cols = state.visibleColumns;
    this.#merge = merge;
    this.#server = server;
    this.#opt = undefined;
    const hasDefs = state.visibleColumns.some((c) => c.colSpan || c.rowSpan);
    this.#max = 1;
    if (merge.length === 0 && !hasDefs) return (this.#map = null);
    const rows = server ? [] : state.visibleRows;
    const base = resolveCellSpans(rows, state.visibleColumns);
    if (merge.length > 0) {
      for (const [k, v] of computeAutoMergeSpans(rows, state.visibleColumns, merge)) {
        if (!base.has(k)) base.set(k, { colSpan: 1, rowSpan: v.rowSpan, covered: v.covered });
      }
    }
    for (const v of base.values()) if (v.colSpan > this.#max) this.#max = v.colSpan;
    return (this.#map = base);
  }

  /** The spans as the view reads them, or undefined when nothing spans */
  public option(state: GridState<T>, merge: string[]): { get(ri: number, ci: number): CellSpanInfo | undefined; maxColSpan: number } | undefined {
    const map = this.get(state, merge);
    // The same object while the spans are the same, so the view does not see a changed option on every frame
    return map ? (this.#opt ??= { get: (ri, ci) => map.get(`${ri}:${ci}`), maxColSpan: this.#max }) : undefined;
  }
}
