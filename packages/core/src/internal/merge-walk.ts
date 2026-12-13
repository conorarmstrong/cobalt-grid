import type { CellSpanInfo } from '../cell-spans.js';
import type { CellMerge } from '../sheet-tools.js';
import type { ColumnDef, GridRow } from '../types.js';

// The one walk over merged cells, for the string-keyed and the number-keyed span maps. Not part of the public API.

export const blockedRow = (row: GridRow<unknown> | undefined) => !row || row.kind === 'group' || row.kind === 'detail' || row.kind === 'loading';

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

