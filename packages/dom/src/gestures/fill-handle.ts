import { fillDragRect, rectToRange, sameRect, type FillRect } from '@cobalt-grid/core/internal/lazy';
import type { GestureSpec } from '../contracts/gesture.js';

/** The block the selection's last range covers, normalised */
function lastRect(ranges: ReadonlyArray<{ start: { rowIndex: number; colIndex: number }; end: { rowIndex: number; colIndex: number } }>): FillRect | null {
  const r = ranges[ranges.length - 1];
  if (!r) return null;
  return { r0: Math.min(r.start.rowIndex, r.end.rowIndex), r1: Math.max(r.start.rowIndex, r.end.rowIndex), c0: Math.min(r.start.colIndex, r.end.colIndex), c1: Math.max(r.start.colIndex, r.end.colIndex) };
}

/**
 * A drag on the handle at the corner of the selection. With the `fill` handle the selection grows along the axis the pointer is
 * further from, and on release the adapter is asked to fill the new cells from the old block, through `callbacks.onFill`. The fill
 * rules and the series are core's `computeSmartFill`. With the `range` handle the selection grows from the active cell and nothing is filled.
 * Escape puts the selection back.
 */
export function fillHandleGesture<T>(): GestureSpec<T> {
  return {
    id: 'fillHandle',
    cssParts: [],
    priority: 90,
    pointerTypes: ['mouse', 'pen'],
    start(e, hit, ctx) {
      if (e.button !== 0 || !hit || hit.part !== 'fillHandle') return null;
      const mode = ctx.options().fillHandle;
      if (!mode) return null;
      const { engine } = ctx;
      const s = engine.getState();
      if (mode === 'range') {
        if (!s.activeCell) return null;
        e.preventDefault();
        const before = s.selectionRanges;
        const active = s.activeCell;
        let at = '';
        const follow = (h: { ri: number; ci: number; zone: string } | null) => {
          if (!h || h.zone !== 'body' || h.ci < 0) return;
          const key = `${h.ri}:${h.ci}`;
          if (key === at) return;
          at = key;
          const now = engine.getState().selectionRanges;
          engine.setSelectionRanges([...now.slice(0, -1), { start: active, end: { rowIndex: h.ri, colIndex: h.ci } }]);
        };
        return { autoScroll: true, move: (_e, h) => follow(h), scrolled: (h) => follow(h), end: (_e, h) => follow(h), cancel: () => engine.setSelectionRanges([...before]) };
      }
      const src = lastRect(s.selectionRanges);
      if (!src) return null;
      e.preventDefault();
      const source = rectToRange(src);
      const before = s.selectionRanges;
      let target = src;
      const follow = (h: { ri: number; ci: number; zone: string } | null) => {
        if (!h || h.zone !== 'body' || h.ci < 0) return;
        const next = fillDragRect(src, h.ri, h.ci);
        if (sameRect(next, target)) return;
        target = next;
        engine.setSelectionRanges([rectToRange(target)]);
      };
      return {
        autoScroll: true,
        cursor: 'crosshair',
        move: (_e, h) => follow(h),
        scrolled: (h) => follow(h),
        end: (_e, h) => {
          follow(h);
          if (sameRect(target, src)) return;
          const range = rectToRange(target);
          ctx.callbacks.onFill?.(source, range, () => engine.setSelectionRanges([source]));
        },
        cancel: () => engine.setSelectionRanges([...before]),
      };
    },
  };
}
