// The pointer gestures of the shared view that the element uses: dragging a range, dragging the fill handle and dragging the edge of a row.
// This is its own download. It loads the first time a pointer is over the grid.
import type { GridEngine } from '@cobalt-grid/core';
import { fillHandleGesture, rangeDragGesture, rowResizeGesture } from '@cobalt-grid/dom/gestures';
import { lateLoad } from '@cobalt-grid/dom/late';
import { Dirty, type GridView } from '@cobalt-grid/dom/internal';

/**
 * Gives a view its gestures, once the view's event code is in. A press on the grid then goes to them: a drag from a cell selects a range,
 * one from the fill handle fills, and one from the edge of a row sets its height. Two clicks on that edge set the height back.
 */
export async function installGestures<T>(
  view: GridView<T>,
  engine: GridEngine<T>,
  host: { resized(resized: { rowId: unknown; height: number | null }): void; taken(taken: boolean, e: PointerEvent): void },
  /** The list the view reads its gestures from, which other parts add to as well */
  list: unknown[]
): Promise<void> {
  await lateLoad('events');
  // A view made again keeps the list, so a gesture that is in it is not added twice
  for (const g of [rangeDragGesture<T>({ press: true }), fillHandleGesture<T>(), rowResizeGesture<T>()]) if (!list.some((x) => (x as { id: string }).id === g.id)) list.push(g);
  view.invalidate(Dirty.FEATURES);
  // The view says whether a gesture took the press. A press on a box, a button or an editor is not one, so the element selects as it did.
  view.dom.viewport.addEventListener('pointerdown', (e) => host.taken(view.dispatch('pointerdown', e), e));
  view.dom.viewport.addEventListener(
    'dblclick',
    (e) => {
      if (!(e.target instanceof Element) || !e.target.closest('[data-cg-part="rowResizeEdge"]')) return;
      e.stopPropagation();
      const rowEl = e.target.closest<HTMLElement>('.cg-row[data-ri]');
      const row = rowEl ? engine.getState().visibleRows[Number(rowEl.dataset.ri)] : undefined;
      if (row && engine.setRowHeight(row.id, null)) host.resized({ rowId: row.id, height: null });
    },
    true
  );
}
