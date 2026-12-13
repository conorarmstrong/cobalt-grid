import type { CellSpanInfo } from '../cell-spans.js';
import type { CellMerge } from '../sheet-tools.js';
import { placeMerges } from './merge-walk.js';
import type { ColumnDef, GridRow } from '../types.js';

// Span lookups keyed by number, for the XLSX writer. Not part of the public API.

function toSpan(n: number): number {
  return Number.isFinite(n) ? Math.max(1, Math.floor(n)) : 1;
}

/**
 * The spans as a map from `row * columns.length + column` to the span, for code that looks at many cells.
 * Only the columns with a `colSpan` or `rowSpan` are visited, so a grid that spans few cells costs
 * little however many rows it has. Spans are clipped at the grid edges, never run across group/detail
 * rows, and never overlap a cell already covered by an earlier span.
 */
export function resolveCellSpanIndex<T = Record<string, unknown>>(
  rows: GridRow<T>[],
  columns: ColumnDef<T>[]
): Map<number, CellSpanInfo> {
  const spans = new Map<number, CellSpanInfo>();
  const n = columns.length;
  const spanCols: number[] = [];
  for (let c = 0; c < n; c++) if (columns[c].colSpan || columns[c].rowSpan) spanCols.push(c);
  if (spanCols.length === 0) return spans;
  // A cell is covered once a span has claimed it, and the span's own cell is in `spans` too
  const covered = new Set<number>();

  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    for (const c of spanCols) {
      const key = r * n + c;
      if (covered.has(key)) continue;
      const col = columns[c];
      let cs = toSpan(col.colSpan ? col.colSpan(row, r) : 1);
      let rs = toSpan(col.rowSpan ? col.rowSpan(row, r) : 1);
      if (cs === 1 && rs === 1) continue;

      cs = Math.min(cs, n - c);
      rs = Math.min(rs, rows.length - r);
      // Do not extend over structural rows or into cells another span already owns.
      for (let dc = 1; dc < cs; dc++) {
        if (covered.has(key + dc)) {
          cs = dc;
          break;
        }
      }
      for (let dr = 1; dr < rs; dr++) {
        const k = rows[r + dr].kind;
        let blocked = k === 'group' || k === 'detail';
        for (let dc = 0; dc < cs && !blocked; dc++) {
          if (covered.has(key + dr * n + dc)) blocked = true;
        }
        if (blocked) {
          rs = dr;
          break;
        }
      }

      if (cs > 1 || rs > 1) {
        spans.set(key, { colSpan: cs, rowSpan: rs, covered: false });
        for (let dr = 0; dr < rs; dr++) {
          for (let dc = 0; dc < cs; dc++) {
            if (dr === 0 && dc === 0) continue;
            const at = key + dr * n + dc;
            covered.add(at);
            spans.set(at, { colSpan: 1, rowSpan: 1, covered: true });
          }
        }
      }
    }
  }

  return spans;
}

/** `applyCellMerges` for the map `resolveCellSpanIndex` gives, which is keyed by `row * columns.length + column`. */
export function applyCellMergesToIndex<T>(
  spans: Map<number, CellSpanInfo>,
  merges: readonly CellMerge[],
  rows: ReadonlyArray<GridRow<T>>,
  columns: ReadonlyArray<ColumnDef<T>>
): Map<number, CellSpanInfo> {
  const n = columns.length;
  placeMerges(merges, rows, columns, (r, c) => spans.has(r * n + c), (r, c, info) => void spans.set(r * n + c, info));
  return spans;
}
