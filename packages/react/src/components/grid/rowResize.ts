import { useRef, useState } from 'react';
import { drawnScale } from '@cobalt-grid/core/internal';
import type { GridEngine, GridRow, GridState, RowId } from '@cobalt-grid/core';

/** What `onRowResized` gets. */
export interface RowResizedParams {
  rowId: RowId;
  /** The new height in pixels, or `null` when the height went back to what it was before */
  height: number | null;
}

export interface CobaltGridRowResizeProps {
  /** Users drag the bottom edge of a row, in the leading columns, to set its height. Double click clears it. Alt + Shift + Page Up and Page Down change the active row's height by 10 px, and Alt + Shift + Home clears it. */
  enableRowResize?: boolean;
  /** Fired after a row's height is set or cleared by the user */
  onRowResized?: (params: RowResizedParams) => void;
}

/** The shortest and tallest height a person can give a row, in pixels. */
export const ROW_RESIZE_MIN = 16;
export const ROW_RESIZE_MAX = 800;
const STEP = 10;

export interface RowResize<T> {
  /** Changes whenever a height is set, so row offsets are worked out again */
  version: number;
  start: (row: GridRow<T>, e: React.PointerEvent<HTMLElement>) => void;
  clear: (row: GridRow<T>) => void;
  /** Alt + Shift + Page Up, Page Down or Home. Returns true when the key was taken. */
  onKey: (e: React.KeyboardEvent) => boolean;
}

interface Input<T> {
  engine: GridEngine<T>;
  stateRef: React.MutableRefObject<GridState<T>>;
  props: CobaltGridRowResizeProps;
  setAnnouncement: (text: string) => void;
  announce: (height: number | null) => string;
}

const clamp = (h: number) => Math.min(ROW_RESIZE_MAX, Math.max(ROW_RESIZE_MIN, Math.round(h)));

/** Setting a row's height by dragging its edge or from the keyboard. */
export function useRowResize<T>(input: Input<T>): RowResize<T> {
  const live = useRef(input);
  live.current = input;
  const [version, setVersion] = useState(0);
  const drag = useRef<{ id: RowId; y: number; h: number; el: HTMLElement; scale: number; style: string } | null>(null);

  const commit = (id: RowId, height: number | null): boolean => {
    const { engine, props } = live.current;
    if (!engine.setRowHeight(id, height === null ? null : clamp(height))) return false;
    setVersion((v) => v + 1);
    props.onRowResized?.({ rowId: id, height: engine.getRowHeightOverrides().get(id) ?? null });
    return true;
  };

  /** The row as drawn now, without the gap under it */
  const heightOf = (index: number): number => {
    const { engine } = live.current;
    return engine.getVirtualizer().getRowHeight(index) - engine.getRowSpacing();
  };

  return {
    version,
    start(row, e) {
      const rowEl = e.currentTarget.closest<HTMLElement>('[data-ri]');
      if (!rowEl || e.button !== 0 || live.current.engine.isServerSide()) return;
      const index = Number(rowEl.dataset.ri);
      e.preventDefault();
      e.stopPropagation();
      e.currentTarget.setPointerCapture?.(e.pointerId);
      drag.current = { id: row.id, y: e.clientY, h: heightOf(index), el: rowEl, scale: drawnScale(rowEl), style: rowEl.style.height };
      const target = e.currentTarget;
      const move = (ev: PointerEvent) => {
        const d = drag.current;
        if (d) d.el.style.height = `${clamp(d.h + (ev.clientY - d.y) / d.scale)}px`;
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
    onKey(e) {
      const { engine, stateRef, setAnnouncement, announce, props } = live.current;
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
