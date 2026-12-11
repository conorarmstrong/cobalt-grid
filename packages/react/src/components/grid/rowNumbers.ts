import { useCallback, useEffect, useMemo, useRef } from 'react';
import type { CellAddress, GridEngine, GridRow, GridState } from '@cobalt-grid/core';
import { ROW_NUMBER_WIDTH } from './layout.js';

/** `rowNumbers: true`, or an object to set the width */
export type RowNumbersOption = boolean | { width?: number };

/** The width of the row number column. With no width given, it grows with the count of digits. */
export function rowNumberColumnWidth(option: RowNumbersOption | undefined, largest: number): number {
  if (!option) return 0;
  const set = typeof option === 'object' ? option.width : undefined;
  if (set !== undefined && set > 0) return Math.round(set);
  return Math.max(ROW_NUMBER_WIDTH, String(Math.max(0, Math.floor(largest))).length * 9 + 22);
}

const isRecord = (r: GridRow<unknown> | undefined) => !r || (r.kind !== 'group' && r.kind !== 'detail');

/**
 * The number to show on each row of the view: records only, so group and detail rows have none,
 * counted from one in view order and continuing across pages. Returns undefined for a row with no number.
 */
export function buildRowNumber<T>(
  state: Pick<GridState<T>, 'visibleRows' | 'processedRows' | 'pagination'>
): { at: (rowIndex: number) => number | undefined; last: number } {
  const rows = state.visibleRows;
  const { pagination } = state;
  let offset = 0;
  const skip = pagination.enabled ? pagination.pageIndex * pagination.pageSize : 0;
  if (skip > 0) {
    // Rows ahead of this page, from the whole processed list
    const all = state.processedRows;
    for (let i = 0; i < skip && i < all.length; i++) if (isRecord(all[i])) offset++;
  }
  let plain = true;
  for (let i = 0; i < rows.length; i++) {
    if (!isRecord(rows[i])) {
      plain = false;
      break;
    }
  }
  if (plain) return { at: (i) => (i >= 0 && i < rows.length ? offset + i + 1 : undefined), last: offset + rows.length };
  const numbers = new Int32Array(rows.length);
  let n = offset;
  for (let i = 0; i < rows.length; i++) numbers[i] = isRecord(rows[i]) ? ++n : 0;
  return { at: (i) => numbers[i] || undefined, last: n };
}

interface Options<T> {
  engine: GridEngine<T>;
  stateRef: React.MutableRefObject<GridState<T>>;
  enabled: boolean;
  scrollToRow: (rowIndex: number) => void;
  focus: () => void;
  /** Saves or refuses an edit that is open, before the click selects a row */
  settle: (rowIndex: number) => 'close' | 'stay';
}

export interface RowNumbers {
  /** Handles a press on a row number. Returns true when it was one. */
  onMouseDown: (e: React.MouseEvent) => boolean;
  /** Extends the selection while a press on a row number is dragged. Returns true while dragging. */
  onMouseOver: (e: React.MouseEvent) => boolean;
  /** Select every cell. The corner cell calls this. */
  selectAllCells: () => void;
  /** Shift+Space: select the cells of the active row. Returns true when it did. */
  onKeyDown: (e: React.KeyboardEvent) => boolean;
}

/** Selecting cells from the row numbers: click for a row, drag or Shift for several, the corner for all. */
export function useRowNumbers<T>({ engine, stateRef, enabled, scrollToRow, focus, settle }: Options<T>): RowNumbers {
  const settleRef = useRef(settle);
  settleRef.current = settle;
  const anchor = useRef<number | null>(null);
  const dragging = useRef(false);
  const stop = useCallback(() => {
    dragging.current = false;
    window.removeEventListener('mouseup', stop);
  }, []);
  useEffect(() => () => window.removeEventListener('mouseup', stop), [stop]);

  return useMemo(() => {
    const rowRange = (from: number, to: number, add: boolean) => {
      const s = stateRef.current;
      const last = s.visibleColumns.length - 1;
      if (last < 0 || s.visibleRows.length === 0) return;
      const a = Math.max(0, Math.min(s.visibleRows.length - 1, from));
      const b = Math.max(0, Math.min(s.visibleRows.length - 1, to));
      const range = { start: { rowIndex: a, colIndex: 0 }, end: { rowIndex: b, colIndex: last } };
      const row = s.visibleRows[a];
      const active: CellAddress = { rowIndex: a, colIndex: 0, rowId: row?.id, colKey: s.visibleColumns[0]?.key };
      const prior = add ? s.selectionRanges : [];
      engine.batch(() => {
        engine.setActiveCell(active);
        engine.setSelectionRanges([...prior, range]);
      });
      scrollToRow(b);
    };
    const rowAt = (target: EventTarget | null): number | null => {
      if (!(target instanceof Element)) return null;
      const rowEl = target.closest<HTMLElement>('[data-ri]');
      return rowEl ? Number(rowEl.dataset.ri) : null;
    };
    const selectAllCells = () => {
      const s = stateRef.current;
      const rCount = s.visibleRows.length;
      const cCount = s.visibleColumns.length;
      if (rCount === 0 || cCount === 0) return;
      engine.batch(() => {
        if (!s.activeCell) engine.setActiveCell({ rowIndex: 0, colIndex: 0 });
        engine.setSelectionRanges([{ start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: rCount - 1, colIndex: cCount - 1 } }]);
      });
      focus();
    };
    return {
      onMouseDown(e) {
        if (!enabled || e.button !== 0 || !(e.target instanceof Element) || !e.target.closest('[data-rn]')) return false;
        const ri = rowAt(e.target);
        if (ri === null) return true;
        const s = stateRef.current;
        if (s.editingCell) {
          if (settleRef.current(ri) === 'stay') {
            e.preventDefault();
            return true;
          }
          engine.setEditingCell(null);
        }
        if (e.shiftKey && s.activeCell) {
          anchor.current = s.activeCell.rowIndex;
          rowRange(anchor.current, ri, false);
        } else {
          anchor.current = ri;
          rowRange(ri, ri, e.metaKey || e.ctrlKey);
        }
        dragging.current = true;
        window.addEventListener('mouseup', stop);
        focus();
        return true;
      },
      onMouseOver(e) {
        if (!dragging.current || anchor.current === null) return false;
        const ri = rowAt(e.target);
        if (ri === null) return true;
        const s = stateRef.current;
        const last = s.selectionRanges[s.selectionRanges.length - 1];
        if (last && last.end.rowIndex === ri) return true;
        // The range being dragged is the last one, so any ranges added with Ctrl stay
        const prior = s.selectionRanges.slice(0, -1);
        const lastCol = s.visibleColumns.length - 1;
        engine.setSelectionRanges([...prior, { start: { rowIndex: anchor.current, colIndex: 0 }, end: { rowIndex: ri, colIndex: lastCol } }]);
        return true;
      },
      selectAllCells,
      onKeyDown(e) {
        const active = stateRef.current.activeCell;
        if (!enabled || !active || e.key !== ' ' || !e.shiftKey || e.metaKey || e.ctrlKey) return false;
        e.preventDefault();
        rowRange(active.rowIndex, active.rowIndex, false);
        return true;
      },
    };
  }, [engine, stateRef, enabled, scrollToRow, focus, stop]);
}
