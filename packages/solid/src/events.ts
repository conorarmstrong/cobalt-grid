import type { CellAddress, CellChangeSource, CellRange, CsvExportOptions, ExportShape, JsonExportOptions, PdfExportOptions, XlsxExportOptions, ColumnFilter, RowId, RowsChangedEvent, SortModelItem } from '@cobalt-grid/core';
import type { CellRendererParams, CobaltGridElement, ContextMenuParams, LocaleText, MenuEntry, PasteResult, RowOptions, WebComponentTheme } from '@cobalt-grid/web-components';

export type { CellRendererParams, CobaltGridElement, ContextMenuParams, LocaleText, MenuEntry, PasteResult, RowOptions, WebComponentTheme };

export type Data = Record<string, unknown>;

/** Detail of `cobalt-cell-edit`. */
export interface CellEditDetail {
  rowId: RowId;
  colKey: string;
  value: unknown;
}
/** Detail of `cobalt-sort-change`. */
export interface SortChangeDetail {
  sortModel: SortModelItem[];
}
/** Detail of `cobalt-row-click`. */
export interface RowClickDetail<T = Data> {
  rowId: RowId;
  row: T;
}
/** Detail of `cobalt-filter-change`. */
export interface FilterChangeDetail {
  quickSearch: string;
  filters: ColumnFilter[];
}
export interface ZoomChangeDetail {
  zoom: number;
}

/** Detail of `cobalt-cells-changed`. */
export interface CellsChangedDetail {
  changes: Array<{ rowId: RowId; colKey: string; before: unknown; after: unknown }>;
  source: CellChangeSource;
}
/** Detail of `cobalt-row-selection-change`. */
export interface RowSelectionChangeDetail {
  selectedRowIds: RowId[];
}

/** Detail of `cobalt-export`. CSV and JSON carry `content`, the binary formats carry `byteLength`. */
export interface ExportDetail {
  format: 'csv' | 'json' | 'xlsx' | 'pdf';
  content?: string;
  byteLength?: number;
}

/** Detail of `cobalt-cell-click`. */
export interface CellClickDetail {
  rowId: RowId;
  rowIndex: number;
  colKey: string;
  colIndex: number;
  value: unknown;
}
/** Detail of `cobalt-row-dblclick`. */
export interface RowDblClickDetail<T = Data> {
  rowId: RowId;
  row: T;
  rowIndex: number;
}
/** Detail of `cobalt-selection-change`. */
export interface SelectionChangeDetail {
  activeCell: CellAddress | null;
  ranges: CellRange[];
}
/** Detail of `cobalt-page-change`. */
export interface PageChangeDetail {
  pageIndex: number;
  pageSize: number;
  pageCount: number;
}
/** Detail of `cobalt-column-change`. `colKey` is absent for a reorder. */
export interface ColumnChangeDetail {
  change: 'width' | 'pin' | 'visibility' | 'order';
  colKey?: string;
}
/** Detail of `cobalt-column-filter-change`. `filter` is null when the column's filter was removed. */
export interface ColumnFilterChangeDetail {
  colKey: string;
  filter: ColumnFilter | null;
}
/** Detail of `cobalt-group-open` and `cobalt-group-close`. */
export interface GroupToggleDetail {
  groupKey: string;
  level: number;
}
/** Detail of `cobalt-copy` and `cobalt-cut`. */
export interface ClipboardDetail {
  text: string;
  rows: number;
  columns: number;
}
/** Detail of `cobalt-scroll`. */
export interface ScrollDetail {
  scrollTop: number;
  scrollLeft: number;
}
/** Detail of `cobalt-load`. */
export interface LoadDetail {
  url: string;
  rowCount: number;
}
/** Detail of `cobalt-load-error`. */
export interface LoadErrorDetail {
  url: string | null;
  error: Error;
  message: string;
}
/** Detail of `cobalt-filter-opened` and `cobalt-filter-closed`. */
export interface FilterBoxDetail {
  colKey: string;
}
/** Detail of `cobalt-rows-moved`. */
export interface RowsMovedDetail {
  rowIds: RowId[];
  targetRowId: RowId;
  position: 'before' | 'after' | 'inside';
}
/** Detail of `cobalt-rows-drag-end`. */
export interface RowsDragEndDetail {
  rows: unknown[];
  dropEffect: 'none' | 'copy' | 'move' | 'link';
}
/** Detail of `cobalt-saved-filters-change`. */
export interface SavedFiltersChangeDetail {
  list: unknown[];
}
/** Detail of `cobalt-menu-open`. `cobalt-menu-close` carries an empty object. */
export interface MenuOpenDetail {
  menu: 'context' | 'export' | 'column' | 'columns';
  rowIndex?: number;
  colIndex?: number;
  colKey?: string;
}

/**
 * What the grid component gives you. `element` is the raw
 * `<cobalt-grid>` element, so any method the element gains later is reachable
 * through it without a wrapper release.
 */
export interface CobaltGridHandle<T extends Data = Data> {
  /** The underlying element, or null before the client has mounted it. */
  readonly element: CobaltGridElement<T> | null;
  /** Keys of the rows ticked in the checkbox column. Assign to tick rows from code. */
  selectedRowIds: Set<RowId>;
  setQuickSearch(query: string): void;
  exportCSV(options?: CsvExportOptions & ExportShape<T>): string;
  exportJSON(options?: JsonExportOptions & ExportShape<T>): string;
  exportXLSX(options?: XlsxExportOptions<T> & ExportShape<T>): Promise<Uint8Array>;
  exportPDF(options?: PdfExportOptions & ExportShape<T>): Promise<Uint8Array>;
  loadFromUrl(url: string): Promise<boolean>;
  hydrateFromHtmlTable(table: HTMLTableElement): void;
  undo(): void;
  redo(): void;
}

/** The detail each custom event carries. The wrapper re-emits every one of them with its `detail` as the payload. */
export interface EventDetails {
  'cobalt-cell-edit': CellEditDetail;
  'cobalt-sort-change': SortChangeDetail;
  'cobalt-row-click': RowClickDetail;
  'cobalt-filter-change': FilterChangeDetail;
  'cobalt-rows-changed': RowsChangedEvent<Data>;
  'cobalt-export': ExportDetail;
  'cobalt-zoom-change': ZoomChangeDetail;
  'cobalt-paste': PasteResult;
  'cobalt-cells-changed': CellsChangedDetail;
  'cobalt-row-selection-change': RowSelectionChangeDetail;
  'cobalt-selection-change': SelectionChangeDetail;
  'cobalt-page-change': PageChangeDetail;
  'cobalt-column-change': ColumnChangeDetail;
  'cobalt-column-filter-change': ColumnFilterChangeDetail;
  'cobalt-group-open': GroupToggleDetail;
  'cobalt-group-close': GroupToggleDetail;
  'cobalt-cell-click': CellClickDetail;
  'cobalt-row-dblclick': RowDblClickDetail;
  'cobalt-copy': ClipboardDetail;
  'cobalt-cut': ClipboardDetail;
  'cobalt-scroll': ScrollDetail;
  'cobalt-load': LoadDetail;
  'cobalt-load-error': LoadErrorDetail;
  'cobalt-menu-open': MenuOpenDetail;
  'cobalt-menu-close': Record<string, never>;
  'cobalt-filter-opened': FilterBoxDetail;
  'cobalt-filter-closed': FilterBoxDetail;
  'cobalt-rows-moved': RowsMovedDetail;
  'cobalt-rows-drag-end': RowsDragEndDetail;
  'cobalt-saved-filters-change': SavedFiltersChangeDetail;
}

export const EVENTS = [
  'cell-edit',
  'sort-change',
  'row-click',
  'filter-change',
  'rows-changed',
  'export',
  'zoom-change',
  'paste',
  'cells-changed',
  'row-selection-change',
  'selection-change',
  'page-change',
  'column-change',
  'column-filter-change',
  'group-open',
  'group-close',
  'cell-click',
  'row-dblclick',
  'copy',
  'cut',
  'scroll',
  'load',
  'load-error',
  'menu-open',
  'menu-close',
  'filter-opened',
  'filter-closed',
  'rows-moved',
  'rows-drag-end',
  'saved-filters-change',
] as const;

/** The event names without their `cobalt-` prefix. `cobalt-cell-edit` is listened to as `onCobaltCellEdit`. */
export const handlerName = (name: string) => 'onCobalt' + name.replace(/(^|-)(\w)/g, (_, __, c: string) => c.toUpperCase());


/** Attributes the element reads as strings or numbers. Each is set when the prop is given. */
export const VALUE_ATTRS = ['theme', 'height', 'quickSearch', 'pageSize', 'src', 'rowHeight', 'locale', 'currency', 'dir', 'zoom', 'nonce'] as const;
/** Attributes the element reads as flags. Each is present when the prop is true. */
export const FLAG_ATTRS = ['pagination', 'editable', 'zoomControl', 'rowSelection', 'contextMenu', 'formulaBar', 'exportMenu', 'undoButtons', 'noFillHandle', 'groupPanel', 'floatingFilters', 'hideHeader'] as const;
/** Properties the element takes as values, not attributes. */
export const VALUE_PROPS = ['columns', 'autoMergeColumns', 'serverSide', 'masterDetail', 'rowOptions', 'contextMenuItems', 'localeText'] as const;
/** `quickSearch` becomes `quick-search`. */
export const kebab = (name: string) => name.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase());
/** The TAG the wrappers render. */
export const TAG = 'cobalt-grid';
