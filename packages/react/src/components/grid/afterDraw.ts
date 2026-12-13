/* eslint-disable @typescript-eslint/no-explicit-any -- the grid's row type is not known here */
import { attachCellDnd, type CellDndHost } from './cellDnd.js';
import { flipMoves } from './flipMoves.js';
import type { ColumnLayout } from './layout.js';

const attached = new WeakSet<HTMLElement>();

/**
 * What runs after each draw that changed the rows or the columns: the slide of rows and columns that moved, and
 * the drag and drop of cells, which attaches once and reads the props when an event comes.
 */
export function afterDraw(root: HTMLElement, layout: ColumnLayout<any>, host: { current: CellDndHost }): void {
  if (!attached.has(root)) {
    attached.add(root);
    attachCellDnd(root, host);
  }
  flipMoves(root, host.current.state.visibleRows, layout, host.current.props);
}
