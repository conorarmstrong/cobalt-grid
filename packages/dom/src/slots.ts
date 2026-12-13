import type { ColumnDef } from '@cobalt-grid/core';
import type { HeaderCell } from './model/header-model.js';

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
}
