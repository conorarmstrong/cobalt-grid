import { drawnScale } from '@cobalt-grid/core/internal';
import { draggedRowHeight } from '@cobalt-grid/core/internal/lazy';
import type { GestureSpec } from '../contracts/gesture.js';

/**
 * A drag on the handle at the bottom edge of a row sets the row's height. The row follows the pointer, and the height goes to the
 * engine on release. A drag that is cancelled, or that the engine refuses, puts back the height the row had. The adapter hears of
 * a set height through `callbacks.onRowResized`.
 */
export function rowResizeGesture<T>(): GestureSpec<T> {
  return {
    id: 'rowResize',
    cssParts: [],
    priority: 70,
    pointerTypes: ['mouse', 'pen', 'touch'],
    start(e, hit, ctx) {
      if (e.button !== 0 || !hit || hit.part !== 'rowResizeEdge' || hit.zone !== 'body' || ctx.engine.isServerSide()) return null;
      e.preventDefault();
      const { engine } = ctx;
      const el = hit.rowEl;
      const id = hit.rowId;
      const startHeight = engine.getVirtualizer().getRowHeight(hit.ri) - engine.getRowSpacing();
      const scale = drawnScale(el);
      const style = el.style.height;
      const y = e.clientY;
      const heightAt = (ev: PointerEvent) => draggedRowHeight(startHeight, ev.clientY - y, scale);
      return {
        autoScroll: false,
        cursor: 'row-resize',
        move: (ev) => {
          el.style.height = `${heightAt(ev)}px`;
        },
        end: (ev) => {
          if (engine.setRowHeight(id, heightAt(ev))) ctx.callbacks.onRowResized?.({ rowId: id, height: engine.getRowHeightOverrides().get(id) ?? null });
          else el.style.height = style;
        },
        cancel: () => {
          el.style.height = style;
        },
      };
    },
  };
}
