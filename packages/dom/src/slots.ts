import type { ColumnDef } from '@cobalt-grid/core';
import type { FilterCellModel, HeaderCell, HeaderCellModel } from './model/header-model.js';

/**
 * Content a framework draws for the header. `wants` asks about one kind while the model is built:
 * - `header`: the text of a header cell, for a `headerComponent`, a `headerRenderer` or the rename box
 * - `headerIcon`: the icon before the text
 * - `headerButtons`: the tool buttons after the text
 * - `headerSummary`: the value under the title
 * - `headerGroup`: the content of a group header cell
 * - `selectHeader`: the header of the checkbox column
 * - `floatingFilter`: the whole box of a floating filter cell
 */
export type HeaderSlotKind = 'header' | 'headerIcon' | 'headerButtons' | 'headerSummary' | 'headerGroup' | 'selectHeader' | 'floatingFilter';

/**
 * One portal target for a header row, or for the centre zone of it. The framework draws the whole element of every
 * cell in `cells`, from the cell's own class, style and attributes, so the target is the only host a row needs.
 * Cells that need no framework content are drawn by the renderer, beside the target.
 */
export interface HeaderRowSlot<T = Record<string, unknown>> {
  /** Unique among the live slots of a view */
  readonly id: string;
  /** The row, as `band0`, `header` or `filter` */
  readonly row: string;
  readonly zone: 'pinned' | 'center';
  /** The element the content goes into. It takes no box of its own. */
  readonly host: HTMLElement;
  /** The cells to draw, in order */
  cells: Array<HeaderCell<T>>;
  /** Counts up each time the content may have changed */
  version: number;
}

/**
 * A host that draws DOM, not framework nodes. It does not own a cell: the renderer draws every cell, and this adds to it. A host
 * with a `decorate` takes no portal targets, so `attach`, `update` and `detach` are never called.
 */
export interface HeaderDecorator<T = Record<string, unknown>> {
  /**
   * Nodes for a column name cell: an icon before the title, the title's content, and tool buttons after it. A node is placed where it
   * is and kept, so return the same node while it has not changed. Null leaves the cell as the renderer drew it.
   */
  name(m: HeaderCellModel<T>, el: HTMLElement): { icon?: Node | null; label?: Node | null; buttons?: readonly Node[] } | null;
  /** What a floating filter cell holds. `drawn` is the box the renderer made. Null keeps it. */
  filter(m: FilterCellModel<T>, el: HTMLElement, drawn: readonly Node[]): readonly Node[] | null;
  /** The cell was taken away, or the view went */
  release?(el: HTMLElement): void;
}

/**
 * Hands framework-owned content to a view. React draws portals into the hosts, and the element has no need of one.
 */
export interface HeaderSlotHost<T = Record<string, unknown>> {
  wants(kind: HeaderSlotKind, col?: ColumnDef<T>): boolean;
  /** The app replaced some of the grid's icons, so header cells that draw one are left to the framework */
  wantsIcons?(): boolean;
  /** A target is ready */
  attach(slot: HeaderRowSlot<T>): void;
  /** The target is the same and its cells may have changed */
  update(slot: HeaderRowSlot<T>): void;
  /** The target left the DOM */
  detach(slot: HeaderRowSlot<T>): void;
  /** The view finished drawing */
  flush(): void;
  /** Draws content as DOM into the cells the renderer draws, in place of owning cells. See `HeaderDecorator`. */
  decorate?: HeaderDecorator<T>;
}
