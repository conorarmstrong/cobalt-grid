import type { ColumnDef, ColumnFilter, GridEngine } from '@cobalt-grid/core';
import type { ReorderDeps } from './gestures/column-reorder.js';
import type { FilterCellModel, HeaderCellModel, HeaderModelInput, HeaderRowModel } from './model/header-model.js';
import type { CellRec, PatchEnv } from './patch/header-patch.js';

/**
 * The parts of the header a grid needs only sometimes, in one module that loads right after the first draw: floating
 * filters, check-all boxes, header summaries and column drag and drop. The first draw has names, sort marks, buttons,
 * resize handles and group headers.
 */
/**
 * How floating filter text is read and written. The app passes it in, so a grid that already carries it for its menus does not
 * carry a second copy for the header features.
 */
export interface FilterText {
  filterToText<T>(filter: ColumnFilter | undefined, col?: ColumnDef<T>): string;
  parseFloatingFilter<T>(text: string, col: ColumnDef<T>): ColumnFilter | null;
}

export interface HeaderFeatures<T> {
  /** The style an app gave a header, as CSS declarations */
  styleOf(style: Record<string, string | number> | undefined): Record<string, string>;
  /** The row of floating filter cells */
  filterRow(input: HeaderModelInput<T>): HeaderRowModel<T>;
  /** Draws the box of a floating filter cell into its element */
  patchFilter(env: PatchEnv<T>, rec: CellRec<T>, m: FilterCellModel<T>): void;
  /** Reads an event on a floating filter cell the renderer draws */
  filterEvent(type: string, e: Event, target: Element, cell: HTMLElement, m: FilterCellModel<T>, rec: CellRec<T> | undefined, engine: GridEngine<T>, text: FilterText): void;
  /** The check-all box of a header cell, set to what the rows hold */
  checkBox(env: PatchEnv<T>, rec: CellRec<T>, m: HeaderCellModel<T>): HTMLElement;
  /** The value under a header title, or null when the column has none */
  summary(env: PatchEnv<T>, rec: CellRec<T>, m: HeaderCellModel<T>): HTMLElement | null;
  /** Drag and drop of a header cell */
  dragStart(e: DragEvent, col: ColumnDef<T>, deps: ReorderDeps<T>): void;
  dragEnd(deps: ReorderDeps<T>): void;
  dragOver(e: DragEvent, col: ColumnDef<T>, cell: HTMLElement, deps: ReorderDeps<T>): void;
  dragLeave(col: ColumnDef<T>, deps: ReorderDeps<T>): void;
  drop(e: DragEvent, col: ColumnDef<T>, cell: HTMLElement, deps: ReorderDeps<T>): void;
}
