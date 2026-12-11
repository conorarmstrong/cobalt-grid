import type { ColumnDef, GridRow } from './types.js';

export interface CellSpanInfo {
  colSpan: number;
  rowSpan: number;
  covered: boolean;
}

function toSpan(n: number): number {
  return Number.isFinite(n) ? Math.max(1, Math.floor(n)) : 1;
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
  const spans = new Map<string, CellSpanInfo>();
  const covered = new Set<string>();

  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    for (let c = 0; c < columns.length; c++) {
      const key = `${r}:${c}`;
      if (covered.has(key)) {
        spans.set(key, { colSpan: 1, rowSpan: 1, covered: true });
        continue;
      }
      const col = columns[c];
      let cs = toSpan(col.colSpan ? col.colSpan(row, r) : 1);
      let rs = toSpan(col.rowSpan ? col.rowSpan(row, r) : 1);
      if (cs === 1 && rs === 1) continue;

      cs = Math.min(cs, columns.length - c);
      rs = Math.min(rs, rows.length - r);
      // Do not extend over structural rows or into cells another span already owns.
      for (let dc = 1; dc < cs; dc++) {
        if (covered.has(`${r}:${c + dc}`)) {
          cs = dc;
          break;
        }
      }
      for (let dr = 1; dr < rs; dr++) {
        const k = rows[r + dr].kind;
        let blocked = k === 'group' || k === 'detail';
        for (let dc = 0; dc < cs && !blocked; dc++) {
          if (covered.has(`${r + dr}:${c + dc}`)) blocked = true;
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
            covered.add(`${r + dr}:${c + dc}`);
          }
        }
      }
    }
  }

  return spans;
}
