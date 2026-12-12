import type { CellSpanInfo } from '../cell-spans.js';
import type { CellMerge } from '../sheet-tools.js';
import type { ColumnDef, GridRow } from '../types.js';

// Span lookups keyed by number, for the XLSX writer. Not part of the public API.

function toSpan(n: number): number {
  return Number.isFinite(n) ? Math.max(1, Math.floor(n)) : 1;
}

const blockedRow = (row: GridRow<unknown> | undefined) => !row || row.kind === 'group' || row.kind === 'detail' || row.kind === 'loading';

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

export function placeMerges<T>(
  merges: readonly CellMerge[],
  rows: ReadonlyArray<GridRow<T>>,
  columns: ReadonlyArray<ColumnDef<T>>,
  has: (r: number, c: number) => boolean,
  set: (r: number, c: number, info: CellSpanInfo) => void
): void {
  if (merges.length === 0) return;
  const rowAt = new Map<string, number>();
  rows.forEach((r, i) => rowAt.set(String(r.id), i));
  const colAt = new Map<string, number>();
  columns.forEach((c, i) => colAt.set(c.key, i));
  for (const m of merges) {
    const r = rowAt.get(String(m.rowId));
    const c = colAt.get(m.colKey);
    if (r === undefined || c === undefined || blockedRow(rows[r] as GridRow<unknown>)) continue;
    let rs = Math.min(Math.max(1, Math.floor(m.rowSpan) || 1), rows.length - r);
    const cs = Math.min(Math.max(1, Math.floor(m.colSpan) || 1), columns.length - c);
    for (let dr = 0; dr < rs; dr++) {
      if (dr > 0 && blockedRow(rows[r + dr] as GridRow<unknown>)) {
        rs = dr;
        break;
      }
    }
    // A merge that would touch a cell another span owns is left out
    let free = true;
    for (let dr = 0; dr < rs && free; dr++) for (let dc = 0; dc < cs && free; dc++) free = !has(r + dr, c + dc);
    if (!free || (rs === 1 && cs === 1)) continue;
    set(r, c, { colSpan: cs, rowSpan: rs, covered: false });
    for (let dr = 0; dr < rs; dr++) {
      for (let dc = 0; dc < cs; dc++) if (dr > 0 || dc > 0) set(r + dr, c + dc, { colSpan: 1, rowSpan: 1, covered: true });
    }
  }
}

