import { drawnScale } from '@cobalt-grid/core/internal';
import { clampRowHeight, draggedRowHeight, ROW_RESIZE_STEP } from '@cobalt-grid/core/internal/lazy';
import type { RowId } from '@cobalt-grid/core';
import type { Input, RowResize } from './rowResize.js';

const STEP = ROW_RESIZE_STEP;
const clamp = clampRowHeight;

/** Setting a row's height by dragging its edge or from the keyboard. `bump` says a height was set. */
export function createRowResize<T>(live: () => Input<T>, bump: () => void): Omit<RowResize<T>, 'version'> {
  const drag: { current: { id: RowId; y: number; h: number; el: HTMLElement; scale: number; style: string } | null } = { current: null };

  const commit = (id: RowId, height: number | null): boolean => {
    const { engine, props } = live();
    if (!engine.setRowHeight(id, height === null ? null : clamp(height))) return false;
    bump();
    props.onRowResized?.({ rowId: id, height: engine.getRowHeightOverrides().get(id) ?? null });
    return true;
  };

  /** The row as drawn now, without the gap under it */
  const heightOf = (index: number): number => {
    const { engine } = live();
    return engine.getVirtualizer().getRowHeight(index) - engine.getRowSpacing();
  };

  return {
    start(row, e) {
      const rowEl = e.currentTarget.closest<HTMLElement>('[data-ri]');
      if (!rowEl || e.button !== 0 || live().engine.isServerSide()) return;
      const index = Number(rowEl.dataset.ri);
      e.preventDefault();
      e.stopPropagation();
      e.currentTarget.setPointerCapture?.(e.pointerId);
      drag.current = { id: row.id, y: e.clientY, h: heightOf(index), el: rowEl, scale: drawnScale(rowEl), style: rowEl.style.height };
      const target = e.currentTarget;
      const move = (ev: PointerEvent) => {
        const d = drag.current;
        if (d) d.el.style.height = `${draggedRowHeight(d.h, ev.clientY - d.y, d.scale)}px`;
      };
      const stop = (ev: PointerEvent) => {
        target.removeEventListener('pointermove', move);
        target.removeEventListener('pointerup', stop);
        target.removeEventListener('pointercancel', stop);
        const d = drag.current;
        drag.current = null;
        if (!d) return;
        // A drag that is cancelled or refused puts back the height the row was drawn with
        if (ev.type === 'pointercancel' || !commit(d.id, d.h + (ev.clientY - d.y) / d.scale)) d.el.style.height = d.style;
      };
      target.addEventListener('pointermove', move);
      target.addEventListener('pointerup', stop);
      target.addEventListener('pointercancel', stop);
    },
    clear(row) {
      commit(row.id, null);
    },
    adjust(row, by) {
      const { engine, stateRef, setAnnouncement, announce } = live();
      const index = stateRef.current.visibleRows.findIndex((r) => r.id === row.id);
      if (index < 0 || row.kind === 'group' || row.kind === 'detail' || engine.isServerSide()) return;
      if (by === null) {
        if (commit(row.id, null)) setAnnouncement(announce(null));
        return;
      }
      const next = clamp(heightOf(index) + by);
      if (commit(row.id, next)) setAnnouncement(announce(next));
    },
    onKey(e) {
      const { engine, stateRef, setAnnouncement, announce, props } = live();
      if (!props.enableRowResize || !e.altKey || !e.shiftKey || e.ctrlKey || e.metaKey) return false;
      if (e.key !== 'PageUp' && e.key !== 'PageDown' && e.key !== 'Home') return false;
      const s = stateRef.current;
      const at = s.activeCell;
      const row = at ? s.visibleRows[at.rowIndex] : undefined;
      if (!at || !row || row.kind === 'group' || row.kind === 'detail' || engine.isServerSide()) return false;
      e.preventDefault();
      if (e.key === 'Home') {
        if (commit(row.id, null)) setAnnouncement(announce(null));
        return true;
      }
      const next = clamp(heightOf(at.rowIndex) + (e.key === 'PageUp' ? STEP : -STEP));
      if (commit(row.id, next)) setAnnouncement(announce(next));
      return true;
    },
  };
}
