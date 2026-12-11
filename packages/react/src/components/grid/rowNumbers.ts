import { useEffect, useMemo, useRef } from 'react';
import type { GridEngine, GridRow, GridState } from '@cobalt-grid/core';
import { columnsPart } from '../lazyParts.js';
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

export interface Options<T> {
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

/**
 * Selecting cells from the row numbers: click for a row, drag or Shift for several, the corner for all.
 * What a press does is in the columns part, which loads when the row numbers are on.
 */
export function useRowNumbers<T>(o: Options<T>): RowNumbers {
  const live = useRef(o);
  live.current = o;
  const logic = useRef<ReturnType<NonNullable<ReturnType<typeof columnsPart.get>>['createRowNumbers']> | null>(null);
  useEffect(() => {
    if (o.enabled) columnsPart.request();
  }, [o.enabled]);
  useEffect(() => () => logic.current?.dispose(), []);
  return useMemo(() => {
    const part = () => (logic.current ??= columnsPart.get()?.createRowNumbers<T>(() => live.current) ?? null);
    return {
      onMouseDown(e) {
        const m = part();
        if (m) return m.onMouseDown(e);
        // The code is still on its way. The press is still a row number's, so it does not select a cell.
        return live.current.enabled && e.button === 0 && e.target instanceof Element && e.target.closest('[data-rn]') !== null;
      },
      onMouseOver: (e) => part()?.onMouseOver(e) ?? false,
      selectAllCells() {
        const m = part();
        if (m) m.selectAllCells();
        else void columnsPart.load().then(() => part()?.selectAllCells(), () => undefined);
      },
      onKeyDown: (e) => part()?.onKeyDown(e) ?? false,
    };
  }, []);
}
