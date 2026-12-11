import type { CellAddress } from '@cobalt-grid/core';
import type { Options, RowNumbers } from './rowNumbers.js';

/** Selecting cells from the row numbers: click for a row, drag or Shift for several, the corner for all. */
export function createRowNumbers<T>(live: () => Options<T>): RowNumbers & { dispose: () => void } {
  let anchor: number | null = null;
  let dragging = false;
  const stop = () => {
    dragging = false;
    window.removeEventListener('mouseup', stop);
  };
  const rowRange = (from: number, to: number, add: boolean) => {
    const { engine, stateRef, scrollToRow } = live();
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
    const { engine, stateRef, focus } = live();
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
      const { engine, stateRef, enabled, focus, settle } = live();
      if (!enabled || e.button !== 0 || !(e.target instanceof Element) || !e.target.closest('[data-rn]')) return false;
      const ri = rowAt(e.target);
      if (ri === null) return true;
      const s = stateRef.current;
      if (s.editingCell) {
        if (settle(ri) === 'stay') {
          e.preventDefault();
          return true;
        }
        engine.setEditingCell(null);
      }
      if (e.shiftKey && s.activeCell) {
        anchor = s.activeCell.rowIndex;
        rowRange(anchor, ri, false);
      } else {
        anchor = ri;
        rowRange(ri, ri, e.metaKey || e.ctrlKey);
      }
      dragging = true;
      window.addEventListener('mouseup', stop);
      focus();
      return true;
    },
    onMouseOver(e) {
      if (!dragging || anchor === null) return false;
      const ri = rowAt(e.target);
      if (ri === null) return true;
      const { engine, stateRef } = live();
      const s = stateRef.current;
      const last = s.selectionRanges[s.selectionRanges.length - 1];
      if (last && last.end.rowIndex === ri) return true;
      // The range being dragged is the last one, so any ranges added with Ctrl stay
      const prior = s.selectionRanges.slice(0, -1);
      const lastCol = s.visibleColumns.length - 1;
      engine.setSelectionRanges([...prior, { start: { rowIndex: anchor, colIndex: 0 }, end: { rowIndex: ri, colIndex: lastCol } }]);
      return true;
    },
    selectAllCells,
    onKeyDown(e) {
      const { stateRef, enabled } = live();
      const active = stateRef.current.activeCell;
      if (!enabled || !active || e.key !== ' ' || !e.shiftKey || e.metaKey || e.ctrlKey) return false;
      e.preventDefault();
      rowRange(active.rowIndex, active.rowIndex, false);
      return true;
    },
    dispose: () => window.removeEventListener('mouseup', stop),
  };
}
