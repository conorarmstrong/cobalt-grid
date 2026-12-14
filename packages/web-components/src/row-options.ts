import type { ColumnDef, ColumnFilter, CompoundFilter, GridRow } from '@cobalt-grid/core';
import type { GridView } from '@cobalt-grid/dom/internal';
import type { RowDragOptions } from '@cobalt-grid/dom/row-extras';
import type { GridContext } from './context.js';

/** The filters of a grid under a name the user chose */
export interface SavedFilter {
  name: string;
  /** The column filters */
  filters: ColumnFilter[];
  /** The compound filter, or null for none */
  compoundFilter: CompoundFilter | null;
  /** The quick search text */
  quickSearch: string;
}

/** Where the saved filters live. With none of these they are kept in memory for as long as the grid is on the page. */
export interface SavedFiltersConfig {
  /** A storage key. The list is read from it when the bar is first drawn, and written to it on every change. */
  storageKey?: string;
  /** Where `storageKey` is kept. Default `window.localStorage`. */
  storage?: { getItem(key: string): string | null; setItem(key: string, value: string): void };
  /** Called with the new list after a save or delete */
  onChange?: (list: SavedFilter[]) => void;
}

/** The options of the filter bar above the grid */
export interface FilterBarOptions {
  /** Pills for the filters, the groups and the columns. `true` shows all three, or give the sections. */
  filterPills?: boolean | Array<'filters' | 'groups' | 'columns'>;
  /** A box for the compound filter typed as one line, such as `[Price] > 100 AND [Region] = "EMEA"` */
  filterExpression?: boolean;
  /** Names the current filters, and lists, applies and deletes them */
  savedFilters?: boolean | SavedFiltersConfig;
}

/** What a function that draws into an element may return: text or a node to place there, or a function that cleans up. */
export type DrawResult = string | Node | null | void | (() => void);

/** What `renderGroupRow` is given. The group row is drawn across the whole width of the grid. */
export interface GroupRowParams<T = Record<string, unknown>> {
  row: GridRow<T>;
  rowIndex: number;
  /** The value the group is made of */
  value: unknown;
  /** Key of the column the group is made from */
  field: string | undefined;
  /** Title of that column */
  title: string;
  /** Rows under the group */
  count: number;
  depth: number;
  expanded: boolean;
  /** Opens or closes the group */
  toggle: () => void;
  /** The group's aggregates, by column field */
  aggregates: T;
}

/** What `renderExpandIcon` is given for the mark that opens and closes a group, tree node or detail row. */
export interface ExpandIconParams<T = Record<string, unknown>> {
  row: GridRow<T>;
  rowIndex: number;
  kind: 'group' | 'tree' | 'detail';
  expanded: boolean;
  loading: boolean;
  failed: boolean;
}

/** What `renderLoadingCell` is given for a cell of a row a server has not sent yet. */
export interface LoadingCellParams<T = Record<string, unknown>> {
  rowIndex: number;
  colIndex: number;
  column: ColumnDef<T>;
}

/** The config of a grid in the detail panel of every master row. */
export interface DetailGridConfig {
  /** The columns of the detail grid */
  columns: ColumnDef<never>[];
  /** The rows of one master row. The row is the master row. It may return a promise. */
  getRows: (master: GridRow<never>) => unknown[] | Promise<unknown[]>;
  /** The config of the next level, so the detail grid has detail rows of its own */
  detailGrid?: DetailGridConfig;
  /** Attributes set on the grid of this level, such as `{ 'row-height': '30' }` */
  attributes?: Record<string, string>;
  /** The height of the panel in pixels. Default 240. */
  height?: number;
}

/**
 * The row options of the element. They are the props of the React grid with the same names. Functions that draw take the element to
 * draw into. Setting any of them loads the code for the row features once.
 */
export interface RowOptions<T = Record<string, unknown>> extends RowDragOptions<T>, FilterBarOptions {
  /** When the group panel shows. It takes the place of the `group-panel` attribute when set. Default as the attribute. */
  groupPanelShow?: 'always' | 'onlyWhenGrouping' | 'never';
  /** Above or below the grid. Default `'top'`. */
  groupPanelPosition?: 'top' | 'bottom';
  /** Keeps the first rows of the grid in view while the rest scroll under them */
  frozenRows?: number;
  /** Keeps the group rows you are inside at the top of a grouped grid */
  stickyGroupRows?: boolean;
  /** Keeps the totals rows of the groups you are inside at the foot, with `groupTotals: 'bottom'` */
  stickyGroupTotals?: boolean;
  /** Slides rows to their new place after a change of order */
  animateRows?: boolean;
  /** Slides columns that are moved, shown or hidden */
  animateColumns?: boolean;
  /** Length of the slide in milliseconds. Default 200. */
  animationDuration?: number;
  /** A line of text or a node above or below a row. Return nothing for a row without one. */
  rowCaption?: (row: GridRow<T>) => string | Node | null | undefined | false;
  rowCaptionPosition?: 'above' | 'below';
  rowCaptionHeight?: number;
  /** The selected range can leave the grid by a native drag */
  enableCellDragOut?: boolean;
  /** Text, a table or a text file dropped on a cell is pasted from that cell */
  enableCellDrop?: boolean;
  /** Called when the rows run low. Return a promise to show the loading state. */
  onLoadMore?: () => void | Promise<unknown>;
  loadMoreThreshold?: number;
  hasMoreRows?: boolean;
  loadMoreButton?: boolean;
  /** An inline row for a new record, at the top or the bottom */
  draftRow?: 'top' | 'bottom' | { position: 'top' | 'bottom'; commit?: 'enter' | 'onLeave' };
  draftRowDefaults?: Partial<T>;
  onDraftRowCommit?: (record: T) => T | false | void;
  /** A bar of the letters A to Z. `true` reads the sorted column, a string is a column key. */
  indexBar?: boolean | string;
  /** Draws a `+` button at the end of the header and calls this when it is pressed */
  onAddColumn?: () => void;
  /** A panel past the last column. It draws into the element it is given. */
  endPanel?: (el: HTMLElement) => DrawResult;
  endPanelWidth?: number;
  overscrollX?: number;
  overscrollY?: number;
  /** A drag handle on each row. The rows can be moved by drag, and to other grids with the same `rowDragGroup`. */
  enableRowDrag?: boolean;
  /** Cut, paste and move entries in the cell menu, and Alt + Shift + Up and Down */
  enableRowActions?: boolean;
  /** Draws a whole group row across the grid, in the place of the built-in one */
  renderGroupRow?: (params: GroupRowParams<T>, el: HTMLElement) => DrawResult;
  /** Draws the mark that opens a group, a tree node or a detail row */
  renderExpandIcon?: (params: ExpandIconParams<T>, el: HTMLElement) => DrawResult;
  /** Draws the cell of a row a server has not sent yet, in place of the grey bar */
  renderLoadingCell?: (params: LoadingCellParams<T>, el: HTMLElement) => DrawResult;
  /** A grid with its own columns in the detail panel of every master row. `renderDetailRow` wins when both are set. */
  detailGrid?: DetailGridConfig;
}

/** What the row part needs from the element. The rest it reads from the element and its engine. */
export interface RowExtrasHost<T extends Record<string, unknown>> {
  ctx: GridContext<T>;
  /** The view, or null before the first draw */
  view(): GridView<T> | null;
  options(): RowOptions<T>;
  /** Opens or closes a group, a tree node or a detail row */
  toggle(row: GridRow<T>): void;
  addCss(css: string): void;
  /** Pastes text at the selected range, as a paste does */
  paste(text: string): void;
  /** The gestures the view installs */
  gestures: unknown[];
}
