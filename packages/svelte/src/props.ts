import type { Snippet } from 'svelte';
import type { ColumnDef, GridRow, MasterDetailConfig, ServerDataSource } from '@cobalt-grid/core';
import type { CellRendererParams, ContextMenuParams, Data, EventDetails, LocaleText, MenuEntry, WebComponentTheme } from './events.js';

type Camel<S extends string> = S extends `${infer A}-${infer B}` ? `${A}${Camel<Capitalize<B>>}` : S;
/** `cobalt-cell-edit` becomes the callback prop `onCobaltCellEdit`. */
type Handlers = { [K in keyof EventDetails as `on${Capitalize<Camel<K & string>>}`]?: (detail: EventDetails[K]) => void };

/** What a `cells` snippet receives: the cell's value, row and column. */
export type CellSnippet = Snippet<[CellRendererParams]>;
/** What the `detail` snippet receives. */
export type DetailSnippet = Snippet<[{ row: GridRow<Data> }]>;

export interface CobaltGridProps extends Handlers {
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
  /** A CSP nonce for the element's styles. */
  nonce?: string;
  rowHeight?: number;
  localeText?: Partial<LocaleText>;
  serverSide?: ServerDataSource<Data>;
  masterDetail?: Partial<MasterDetailConfig<Data>>;
  /** A snippet per column key. It draws that column's cells. */
  cells?: Record<string, CellSnippet>;
  /** Draws the panel of an expanded master-detail row. It turns master-detail on. */
  detail?: DetailSnippet;
  /** Any other attribute, such as `class` or `style`, goes to the element. */
  [attribute: string]: unknown;
}
