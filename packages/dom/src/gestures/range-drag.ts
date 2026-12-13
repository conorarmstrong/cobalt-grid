import type { CellAddress } from '@cobalt-grid/core';
import type { GestureSpec } from '../contracts/gesture.js';

export interface RangeDragOptions {
  /**
   * True when the gesture selects the pressed cell itself, with shift to extend and ctrl or meta to add. False when the adapter
   * already selects on a press (React does), and the gesture only follows the pointer from the active cell.
   */
  press: boolean;
}

/** The address of a cell hit, as the engine takes it */
const addressOf = (ri: number, ci: number): CellAddress => ({ rowIndex: ri, colIndex: ci });

/**
 * A drag over cells from the active cell grows the last range to the cell under the pointer. It scrolls the body while the pointer
 * is near or past an edge, and the range follows the cell it comes to.
 */
export function rangeDragGesture<T>(o: RangeDragOptions): GestureSpec<T> {
  return {
    id: 'rangeDrag',
    cssParts: [],
    priority: 10,
    pointerTypes: ['mouse', 'pen'],
    start(e, hit, ctx) {
      if (e.button !== 0 || !hit || hit.zone !== 'body' || hit.ci < 0 || (hit.part !== 'cell' && hit.part !== 'slotContent')) return null;
      const { engine } = ctx;
      if (o.press) {
        const s = engine.getState();
        const addr = { ...addressOf(hit.ri, hit.ci), rowId: hit.rowId, colKey: hit.colKey ?? undefined };
        if (e.shiftKey && s.activeCell) engine.setSelectionRanges([...s.selectionRanges.slice(0, -1), { start: s.activeCell, end: addr }]);
        else if (e.metaKey || e.ctrlKey) {
          const prior = s.selectionRanges;
          engine.batch(() => {
            engine.setActiveCell(addr);
            engine.setSelectionRanges([...prior, { start: addr, end: addr }]);
          });
        } else engine.setActiveCell(addr);
      }
      let at = `${hit.ri}:${hit.ci}`;
      // When the adapter selects on a press, the pressed cell is the active one by the time the pointer moves. If it is not, the app stopped the press, and the drag has nothing to grow.
      const anchored = () => {
        if (o.press) return true;
        const a = engine.getState().activeCell;
        return a !== null && a.rowIndex === hit.ri && a.colIndex === hit.ci;
      };
      const extend = (h: typeof hit | null) => {
        if (!h || h.zone !== 'body' || h.ci < 0 || !anchored()) return;
        const key = `${h.ri}:${h.ci}`;
        if (key === at) return;
        const s = engine.getState();
        if (!s.activeCell) return;
        at = key;
        engine.setSelectionRanges([...s.selectionRanges.slice(0, -1), { start: s.activeCell, end: addressOf(h.ri, h.ci) }]);
      };
      return {
        autoScroll: true,
        passThrough: !o.press,
        move: (_e, h) => extend(h),
        scrolled: (h) => extend(h),
        end: (_e, h) => extend(h),
        cancel: () => undefined,
      };
    },
  };
}
