import { isCellEditable, type ColumnDef, type GridRow, type GridState, type RowId } from '@cobalt-grid/core';
import type { UseCobaltGridResult } from '../../hooks/useCobaltGrid.js';
import { normalizeRect } from './layout.js';

/** What `commitToRange` needs from the editing hook */
export interface RangeEditHost<T> {
  state: GridState<T>;
  hook: UseCobaltGridResult<T>;
  /** The cell the editor is open on */
  rowIndex: number;
  colIndex: number;
  parse: (row: GridRow<T>, col: ColumnDef<T>, value: unknown) => unknown;
  /** Called when no cell was written and a message explains why. The editor stays open. */
  blocked: (message: string) => void;
  /** Called when the edit is over. `reverted` is the message of a cell that was put back, if any. */
  done: (changed: boolean, reverted?: string) => void;
  /** Called when only the open cell is selected */
  single: () => void;
}

/**
 * Ctrl or Cmd with Enter: writes `value` into every editable cell of the selection as one undo
 * step. Boolean and sparkline cells, group and detail rows and cells the server owns are skipped.
 */
export function commitToRange<T>(host: RangeEditHost<T>, value: unknown): void {
  const { state: s, hook } = host;
  const ranges = s.selectionRanges;
  const one = ranges.length === 0 || (ranges.length === 1 && ranges[0].start.rowIndex === ranges[0].end.rowIndex && ranges[0].start.colIndex === ranges[0].end.colIndex);
  if (one || (s.serverSide.enabled && !s.serverSide.editable)) {
    host.single();
    return;
  }
  const edits: { rowId: RowId; colKey: string; value: unknown }[] = [];
  const seen = ranges.length > 1 ? new Set<number>() : null;
  const width = s.visibleColumns.length;
  for (const range of ranges) {
    const n = normalizeRect(range);
    for (let ri = n.r0; ri <= n.r1; ri++) {
      const row = s.visibleRows[ri];
      if (!row || row.kind === 'group' || row.kind === 'detail') continue;
      for (let ci = n.c0; ci <= n.c1; ci++) {
        const col = s.visibleColumns[ci];
        if (!col || col.dataType === 'boolean' || col.dataType === 'sparkline' || !isCellEditable(col, row, s.treeData)) continue;
        if (seen) {
          const k = ri * width + ci;
          if (seen.has(k)) continue;
          seen.add(k);
        }
        edits.push({ rowId: row.id, colKey: col.key, value: host.parse(row, col, value) });
      }
    }
  }
  const result = hook.commitCellEdits(edits, 'Range Edit', undefined, 'edit');
  if (!result.ok || (result.invalid.length > 0 && result.mutations.length === 0 && result.refused === 0)) {
    if (result.invalid[0]) host.blocked(result.invalid[0].message);
    return;
  }
  host.done(result.mutations.length > 0, result.invalid[0]?.message);
}
