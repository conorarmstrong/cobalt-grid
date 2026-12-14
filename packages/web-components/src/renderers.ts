import './locale-late.js';
import type { ColumnDef, ColumnFilter, GridRow } from '@cobalt-grid/core';
import type { SlotFn } from './ext/types.js';

/** What a cell renderer is given. The same fields as the React grid's renderer params. */
export interface CellRendererParams<T = Record<string, unknown>> {
  value: unknown;
  formattedValue: string;
  row: GridRow<T>;
  column: ColumnDef<T>;
  rowIndex: number;
  colIndex: number;
}

/**
 * Column definition with the element's renderer hooks.
 * `renderCell` returns text or a node, and `null` for an empty cell. `mountCell` lets a framework own the
 * cell: it is called whenever the cell shows new data, and `unmountCell` when the cell stops showing this
 * column, so the framework can free what it mounted.
 */
export type ElementColumn<T = Record<string, unknown>> = ColumnDef<T> & {
  renderCell?: (params: CellRendererParams<T>) => string | Node | null | undefined;
  mountCell?: (el: HTMLElement, params: CellRendererParams<T>) => void;
  unmountCell?: (el: HTMLElement) => void;
  /** The cell keeps to one line and has a button that opens the whole text in a pop-up */
  longText?: boolean;
  /** Draws the tooltip of this column's header in place of its text. Return text or a node, or null for no tooltip. */
  headerTooltipRenderer?: (params: { column: ColumnDef<T>; text: string; context?: unknown }) => string | Node | null | undefined;
  /** For `rating` and `progress` columns: the stars or bar are set by a click, a drag or a key, with no editor */
  editInPlace?: boolean;
  /** The size of a `+` or `-` step in a progress cell with `editInPlace`. Default 10. */
  step?: number;
  /** Where the editor opens: in the cell, in a pop-up under it or in a dialog. Default `'cell'`. */
  editorPlacement?: 'cell' | 'popup' | 'dialog';
  /** An icon before the title: text, a node, or a function that returns either. */
  headerIcon?: string | Node | ((column: ColumnDef<T>) => string | Node | null | undefined);
  /** Tool buttons after the title. A click on one does not sort the column. */
  headerButtons?: Array<ElementHeaderButton<T>>;
  /** Draws the title yourself. Runs again when the column or its sort changes. */
  headerRenderer?: SlotFn<ColumnDef<T>>;
  /** Draws the filter box of this column in the floating filter row. Runs again when the column's filters change. */
  floatingFilterComponent?: SlotFn<ElementFloatingFilterParams<T>>;
};

/** A tool button in a header cell. */
export interface ElementHeaderButton<T = Record<string, unknown>> {
  key: string;
  /** The accessible name and the tooltip */
  label: string;
  /** The face of the button: text, or a node */
  icon?: string | Node | (() => string | Node);
  onClick(params: { column: ColumnDef<T>; event: MouseEvent }): void;
  /** Return true to leave the button out for a column */
  hidden?: (column: ColumnDef<T>) => boolean;
}

/** What `floatingFilterComponent` is given. */
export interface ElementFloatingFilterParams<T = Record<string, unknown>> {
  column: ColumnDef<T>;
  /** The first filter on this column, or undefined when there is none */
  filter: ColumnFilter | undefined;
  /** Every filter on this column */
  filters: ColumnFilter[];
  /** Replace the column's filter. `null` clears it. `colKey` is filled in for you. */
  setFilter: (filter: Omit<ColumnFilter, 'colKey'> | null) => void;
}

/** What `renderDetailRow` may return: text or a node to place, or a function that cleans up. */
export type DetailRenderer<T> = (row: GridRow<T>, el: HTMLElement) => string | Node | null | void | (() => void);

/** The cell being edited, and the key that opened it, when one did */
export interface EditingState {
  rowIndex: number;
  colIndex: number;
  initial?: string;
}

/** Runs a column's `renderCell` into `host`. A string is text, a node is placed as it is. */
export function fillCustom<T>(host: HTMLElement, col: ColumnDef<T>, params: CellRendererParams<T>): boolean {
  const out = (col as ElementColumn<T>).renderCell?.(params);
  if (out === undefined) return false;
  if (out === null) host.replaceChildren();
  else if (typeof out === 'string') host.textContent = out;
  else host.replaceChildren(out);
  return true;
}


/** Styles for what this module draws. The element adds them when the module loads. */
export const RENDERER_CSS = '.cg-cell svg{flex:none}';
