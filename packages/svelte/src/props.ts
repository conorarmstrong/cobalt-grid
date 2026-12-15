import type { Snippet } from 'svelte';
import type { ColumnDef, GridEngine, GridRow, MasterDetailConfig, ServerDataSource } from '@cobalt-grid/core';
import type { CellRendererParams, CobaltGridElement, ContextMenuParams, ControlProps, Data, EventDetails, GridImportOptions, LocaleText, MenuEntry, PartAttrs, PartProps, WebComponentTheme, SwipeActions, RowOptions } from './events.js';

type Camel<S extends string> = S extends `${infer A}-${infer B}` ? `${A}${Camel<Capitalize<B>>}` : S;
/** `cobalt-cell-edit` becomes the callback prop `onCobaltCellEdit`. */
type Handlers = { [K in keyof EventDetails as `on${Capitalize<Camel<K & string>>}`]?: (detail: EventDetails[K]) => void };

/** What a `cells` snippet receives: the cell's value, row and column. */
export type CellSnippet = Snippet<[CellRendererParams]>;
/** What the `detail` snippet receives. */
export type DetailSnippet = Snippet<[{ row: GridRow<Data> }]>;

export interface CobaltGridProps extends Handlers, ControlProps, PartAttrs, Partial<Omit<PartProps<Data>, 'fileImport'>> {
  /** Rows. Use `bind:rows` to receive edits and row changes. */
  rows?: Array<Data | GridRow<Data>>;
  columns?: ColumnDef<Data>[];
  theme?: WebComponentTheme;
  /** A CSS length such as `420px`. */
  height?: string;
  quickSearch?: string;
  pagination?: boolean;
  pageSize?: number;
  editable?: boolean;
  /** How large the sheet is drawn, from `0.5` to `2`. */
  zoom?: number;
  zoomControl?: boolean;
  /** URL the element loads rows from. */
  src?: string;
  rowSelection?: boolean;
  contextMenu?: boolean;
  contextMenuItems?: (params: ContextMenuParams, defaults: MenuEntry[]) => MenuEntry[];
  /** Imports a file dropped on the grid. `true`, or the options of `importFile`. */
  fileImport?: boolean | GridImportOptions<Data>;
  /** Called before an export from a button, `exportAs` or `print`. Return `false` to stop it. */
  onBeforeExport?: CobaltGridElement<Data>['onBeforeExport'];
  /** Called after such an export is written. */
  onAfterExport?: CobaltGridElement<Data>['onAfterExport'];
  /** Buttons a row shows when a finger or pen swipes it sideways. `left` shows after a swipe to the left, `right` after a swipe to the right. */
  swipeActions?: SwipeActions<Data>;
  /** Called when a finger pulls the grid down at the top and lets go. The busy mark stays until the returned promise settles. */
  onRefresh?: () => void | Promise<unknown>;
  /** Turns on pull to refresh with no function: `cobalt-refresh` fires. */
  pullToRefresh?: boolean;
  formulaBar?: boolean;
  exportMenu?: boolean;
  undoButtons?: boolean;
  noFillHandle?: boolean;
  groupPanel?: boolean;
  autoMergeColumns?: string[];
  locale?: string;
  currency?: string;
  dir?: 'ltr' | 'rtl' | 'auto';
  floatingFilters?: boolean;
  /** Records resizing, moving, pinning and hiding columns as undo steps. */
  undoColumnChanges?: boolean;
  /** Tints the header and cells of the column under the pointer. */
  highlightHoveredColumn?: boolean;
  /** Sizes rows to fit wrapped columns. */
  autoHeight?: boolean;
  /** Adds Add, Duplicate and Remove column to the column menu. */
  userColumns?: boolean;
  /** Sends `cobalt-column-renamed`, `cobalt-columns-edited` and `cobalt-column-drag-outside` for changes made from code too. */
  columnEvents?: boolean;
  /** `'onRelease'` draws a guide line while a column is resized and sets the width on release. */
  columnResizeMode?: 'live' | 'onRelease';
  /** A picture to show under the pointer while a header is dragged. Text, an element, or null for the browser's. */
  columnDragImage?: (params: { column: ColumnDef<Data> }) => HTMLElement | string | null | undefined;
  /** Hides the header row. */
  hideHeader?: boolean;
  /** No cell can be changed. */
  readOnly?: boolean;
  /** Lets users drag the bottom edge of a row to set its height. */
  rowResize?: boolean;
  /** A CSP nonce for the element's styles. */
  nonce?: string;
  rowHeight?: number;
  localeText?: Partial<LocaleText>;
  serverSide?: ServerDataSource<Data>;
  masterDetail?: Partial<MasterDetailConfig<Data>>;
  /** Row, group and filter options: frozen and sticky rows, captions, row drag, load more, the draft row, filter pills and more. */
  rowOptions?: RowOptions<Data>;
  /** An engine you made, such as a view from `createTransposedView`. The grid shows it, and never destroys it. Keep it out of `$state`, or use `$state.raw`. Without one the grid makes its own. `rows` and `columns` are ignored while it is given. */
  engine?: GridEngine<Data>;
  /** A snippet per column key. It draws that column's cells. */
  cells?: Record<string, CellSnippet>;
  /** Draws the panel of an expanded master-detail row. It turns master-detail on. */
  detail?: DetailSnippet;
  /** Any other attribute, such as `class` or `style`, goes to the element. */
  [attribute: string]: unknown;
}
