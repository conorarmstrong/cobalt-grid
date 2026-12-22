import {
  Teleport,
  defineComponent,
  getCurrentInstance,
  h,
  onBeforeUnmount,
  onMounted,
  ref,
  shallowReactive,
  shallowRef,
  toRaw,
  watch,
  type PropType,
} from 'vue';
import type { CellAddress, CellChangeSource, CellRange, ColumnDef, CsvExportOptions, ExportShape, JsonExportOptions, PdfExportOptions, XlsxExportOptions, ColumnFilter, GridRow, MasterDetailConfig, RowId, RowsChangedEvent, ServerDataSource, SortModelItem, GridEngine } from '@cobalt-grid/core';
import { warnOnce } from '@cobalt-grid/core/internal';
import type { CellNotesChangeDetail, CellRendererParams, ChartChangeDetail, PivotDrillDownDetail, PivotTreeMapClickDetail, CobaltGridElement, ContextMenuParams, GridImportOptions, LocaleText, MenuEntry, MergeChangeDetail, PartProps, PasteResult, WebComponentTheme, SwipeActions, RowOptions, PropertyChangeDetail, SideBarChangeDetail, GanttShiftDetail, GanttScheduleDetail, GanttResizeDetail, GanttLinkDetail, PinnedAreaChangeDetail, CardMoveDetail, ItemEditDetail, ItemCreateDetail, ItemDeleteDetail, GanttProgressDetail, ElementGanttAllow } from '@cobalt-grid/web-components';

export type { CellNotesChangeDetail, CellRendererParams, ChartChangeDetail, PivotDrillDownDetail, PivotTreeMapClickDetail, ContextMenuParams, GridImportOptions, LocaleText, MenuEntry, MergeChangeDetail, PasteResult, WebComponentTheme, SwipeActions, RowOptions, PropertyChangeDetail, SideBarChangeDetail, GanttShiftDetail, GanttScheduleDetail, GanttResizeDetail, GanttLinkDetail, GanttProgressDetail, ElementGanttAllow, PinnedAreaChangeDetail, CardMoveDetail, ItemEditDetail, ItemCreateDetail, ItemDeleteDetail };





type Data = Record<string, unknown>;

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
  rowIndex: number;
}
/** Detail of `cobalt-row-resized`. `height` is `null` when the row went back to its own height. */
export interface RowResizedDetail {
  rowId: RowId;
  height: number | null;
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
  format: 'csv' | 'json' | 'jsonl' | 'xlsx' | 'xml2003' | 'arrow' | 'parquet' | 'pdf' | 'print';
  content?: string;
  byteLength?: number;
}

/** Detail of `cobalt-import`: what a file import did. */
export interface ImportDetail {
  fileName: string;
  sheet?: string;
  imported: number;
  skipped: number;
  warnings: Array<{ row?: number; message: string }>;
  rows: Data[];
  cancelled: boolean;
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
/** Detail of `cobalt-column-renamed`. */
export interface ColumnRenamedDetail {
  colKey: string;
  /** The new title. It is the column's own title when the name was cleared. */
  title: string;
  previousTitle: string;
}
/** Detail of `cobalt-columns-edited`: a user added, duplicated or removed a column. */
export interface ColumnsEditedDetail {
  kind: 'added' | 'duplicated' | 'removed';
  colKey: string;
  /** For `'duplicated'`, the column that was copied */
  copyOf?: string;
}
/** Detail of `cobalt-column-drag-outside`: a header was dropped outside the grid. */
export interface ColumnDragOutsideDetail {
  colKey: string;
  clientX: number;
  clientY: number;
}
/** Detail of `cobalt-filter-opened` and `cobalt-filter-closed`. */
export interface FilterBoxDetail {
  /** The column whose filter opened or closed. Not set for the side bar's filters panel. */
  colKey?: string;
  /** `'sideBar'` for the filters panel of the side bar */
  ui?: 'sideBar';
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

/** Detail of `cobalt-refresh`. Pass a promise to `waitUntil` to keep the busy mark until it settles. */
export interface RefreshDetail {
  waitUntil(promise: Promise<unknown>): void;
}
/** Detail of `cobalt-swipe-action`. */
export interface SwipeActionDetail<T = Data> {
  key: string;
  rowId: RowId;
  row: T;
  rowIndex: number;
}

/**
 * What a template ref to `<CobaltGrid>` gives you. `element` is the raw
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
  exportJSONL: CobaltGridElement<T>['exportJSONL'];
  exportArrow: CobaltGridElement<T>['exportArrow'];
  exportParquet: CobaltGridElement<T>['exportParquet'];
  exportXML2003: CobaltGridElement<T>['exportXML2003'];
  exportInBackground: CobaltGridElement<T>['exportInBackground'];
  exportAs: CobaltGridElement<T>['exportAs'];
  print: CobaltGridElement<T>['print'];
  importFile: CobaltGridElement<T>['importFile'];
  showPopup: CobaltGridElement<T>['showPopup'];
  hidePopup: CobaltGridElement<T>['hidePopup'];
  createChart: CobaltGridElement<T>['createChart'];
  updateChart: CobaltGridElement<T>['updateChart'];
  removeChart: CobaltGridElement<T>['removeChart'];
  openChartBuilder: CobaltGridElement<T>['openChartBuilder'];
  showPivotRecords: CobaltGridElement<T>['showPivotRecords'];
  setPinnedArea: CobaltGridElement<T>['setPinnedArea'];
  find: CobaltGridElement<T>['find'];
  findNext: CobaltGridElement<T>['findNext'];
  findPrevious: CobaltGridElement<T>['findPrevious'];
  closeFind: CobaltGridElement<T>['closeFind'];
  addRangeHighlight: CobaltGridElement<T>['addRangeHighlight'];
  removeRangeHighlight: CobaltGridElement<T>['removeRangeHighlight'];
  clearRangeHighlights: CobaltGridElement<T>['clearRangeHighlights'];
  openChat: CobaltGridElement<T>['openChat'];
  closeChat: CobaltGridElement<T>['closeChat'];
  openSideBar: CobaltGridElement<T>['openSideBar'];
  closeSideBar: CobaltGridElement<T>['closeSideBar'];
  getSideBarPanel: CobaltGridElement<T>['getSideBarPanel'];
  openDevtools: CobaltGridElement<T>['openDevtools'];
  closeDevtools: CobaltGridElement<T>['closeDevtools'];
  loadFromUrl(url: string): Promise<boolean>;
  hydrateFromHtmlTable(table: HTMLTableElement): void;
  undo(): void;
  redo(): void;
}

/** The detail each custom event carries. The wrapper re-emits every one of them with its `detail` as the payload. */
interface EventDetails {
  'cobalt-cell-edit': CellEditDetail;
  'cobalt-sort-change': SortChangeDetail;
  'cobalt-row-click': RowClickDetail;
  'cobalt-filter-change': FilterChangeDetail;
  'cobalt-rows-changed': RowsChangedEvent<Data>;
  'cobalt-export': ExportDetail;
  'cobalt-import': ImportDetail;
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
  'cobalt-column-renamed': ColumnRenamedDetail;
  'cobalt-columns-edited': ColumnsEditedDetail;
  'cobalt-column-drag-outside': ColumnDragOutsideDetail;
  'cobalt-refresh': RefreshDetail;
  'cobalt-swipe-action': SwipeActionDetail;
  'cobalt-cell-notes-change': CellNotesChangeDetail;
  'cobalt-merge-change': MergeChangeDetail;
  'cobalt-chart-change': ChartChangeDetail;
  'cobalt-pivot-drill-down': PivotDrillDownDetail;
  'cobalt-pivot-tree-map-click': PivotTreeMapClickDetail;
  'cobalt-pinned-area-change': PinnedAreaChangeDetail;
  'cobalt-property-change': PropertyChangeDetail;
  'cobalt-side-bar-change': SideBarChangeDetail;
  'cobalt-gantt-shift': GanttShiftDetail;
  'cobalt-gantt-schedule': GanttScheduleDetail;
  'cobalt-gantt-resize': GanttResizeDetail;
  'cobalt-gantt-link': GanttLinkDetail;
  'cobalt-gantt-progress': GanttProgressDetail;
  'cobalt-card-move': CardMoveDetail;
  'cobalt-item-edit': ItemEditDetail;
  'cobalt-item-create': ItemCreateDetail;
  'cobalt-item-delete': ItemDeleteDetail;
  'cobalt-row-resized': RowResizedDetail;
}

const EVENTS = [
  'cell-edit',
  'sort-change',
  'row-click',
  'filter-change',
  'rows-changed',
  'export',
  'import',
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
  'column-renamed',
  'columns-edited',
  'column-drag-outside',
  'refresh',
  'swipe-action',
  'cell-notes-change',
  'merge-change',
  'chart-change',
  'pivot-drill-down',
  'pivot-tree-map-click',
  'pinned-area-change',
  'property-change',
  'side-bar-change',
  'gantt-shift',
  'gantt-schedule',
  'gantt-resize',
  'gantt-link',
  'gantt-progress',
  'card-move',
  'item-edit',
  'item-create',
  'item-delete',
  'row-resized',
] as const;

/** The event names without their `cobalt-` prefix. `cobalt-cell-edit` is listened to as `onCobaltCellEdit`. */
const handlerName = (name: string) => 'onCobalt' + name.replace(/(^|-)(\w)/g, (_, __, c: string) => c.toUpperCase());
const accept = () => true;

/** The element methods of the extra exports and the file import, which the handle passes on. */
const ELEMENT_METHODS = ['exportJSONL', 'exportArrow', 'exportParquet', 'exportXML2003', 'exportInBackground', 'exportAs', 'print', 'importFile', 'showPopup', 'hidePopup', 'createChart', 'updateChart', 'removeChart', 'openChartBuilder', 'showPivotRecords', 'openChat', 'closeChat', 'openSideBar', 'closeSideBar', 'getSideBarPanel', 'openDevtools', 'closeDevtools', 'setPinnedArea', 'find', 'findNext', 'findPrevious', 'closeFind', 'addRangeHighlight', 'removeRangeHighlight', 'clearRangeHighlights'] as const;

/** Properties of the element's lazy parts, passed on as they are. Each loads its part when it is first given a value. */
/** A part property, its `v-model` update, its event, the event's detail key and the element attribute that makes it controlled. */
const CONTROLLED = [
  ['cellNotes', 'cell-notes-change', 'notes', 'controlled-cell-notes'],
  ['cellMerges', 'merge-change', 'merges', 'controlled-cell-merges'],
  ['chartModels', 'chart-change', 'models', 'controlled-chart-models'],
] as const;

const PART_PROPS = ['conditionalFormats', 'colourScales', 'cellNotes', 'cellMerges', 'titleBar', 'popups', 'emptyAreaMenu', 'sortTypes', 'postSort', 'sortWorker', 'naturalLanguageFilter', 'aiSampleRows', 'aiTimeoutMs', 'enableVoiceInput', 'renderFocusOutline', 'chartModels', 'cardView', 'alignedGrids', 'chat', 'propertyGrid', 'renderFloatingFilter', 'pinnedMaxWidth', 'renderFindBar', 'searchOptions', 'tooltips', 'rangeHighlights', 'rangeHandle', 'copyOutline', 'pasteMode', 'pasteKey', 'pasteSkipBlanks', 'bulkActions', 'previewChanges', 'clipboardJson', 'namedRanges', 'validateFormula', 'formulaHelp', 'overlays', 'groupHeaders', 'sideBar', 'devtools', 'ganttView', 'kanbanView', 'calendarView'] as const;

/** The same props as Vue declares them: any type, no default */
const partProp = <K extends (typeof PART_PROPS)[number]>() => ({ type: null as unknown as PropType<PartProps<Data>[K]>, default: undefined });

const TAG = 'cobalt-grid';

export const CobaltGrid = defineComponent({
  name: 'CobaltGrid',
  props: {
    /** Rows. Use `v-model:rows` to receive edits and row changes. */
    rows: { type: Array as PropType<Array<Data | GridRow<Data>>>, default: undefined },
    columns: { type: Array as PropType<ColumnDef<Data>[]>, default: undefined },
    theme: { type: String as PropType<WebComponentTheme>, default: undefined },
    /** A CSS length such as `420px`. */
    height: { type: String, default: undefined },
    quickSearch: { type: String, default: undefined },
    pagination: { type: Boolean, default: false },
    pageSize: { type: Number, default: undefined },
    editable: { type: Boolean, default: false },
    /** How large the sheet is drawn, from `0.5` to `2`. */
    zoom: { type: Number, default: undefined },
    /** Lets the user zoom, with Ctrl and the mouse wheel and a slider. */
    zoomControl: { type: Boolean, default: false },
    /** URL the element loads rows from. */
    src: { type: String, default: undefined },
    /** A checkbox column. The ticked rows come through `cobalt-row-selection-change`. */
    rowSelection: { type: Boolean, default: false },
    /** The cell context menu. */
    contextMenu: { type: Boolean, default: false },
    /** Replaces the context menu. It gets the cell and the default entries, and returns the whole list. */
    contextMenuItems: { type: Function as PropType<(params: ContextMenuParams, defaults: MenuEntry[]) => MenuEntry[]>, default: undefined },
    /** Imports a file dropped on the grid. `true`, or the options of `importFile`. */
    fileImport: { type: [Boolean, Object] as PropType<boolean | GridImportOptions<Data>>, default: undefined },
    /** Called before an export from a button, `exportAs` or `print`. Return `false` to stop it. */
    onBeforeExport: { type: Function as PropType<CobaltGridElement<Data>['onBeforeExport']>, default: undefined },
    /** Called after such an export is written. */
    onAfterExport: { type: Function as PropType<CobaltGridElement<Data>['onAfterExport']>, default: undefined },
    /** Buttons a row shows when a finger or pen swipes it sideways. `left` shows after a swipe to the left, `right` after a swipe to the right. */
    swipeActions: { type: Object as PropType<SwipeActions<Data>>, default: undefined },
    /** Called when a finger pulls the grid down at the top and lets go. The busy mark stays until the returned promise settles. */
    onRefresh: { type: Function as PropType<() => void | Promise<unknown>>, default: undefined },
    /** Turns on pull to refresh with no function: `cobalt-refresh` fires. */
    pullToRefresh: { type: Boolean, default: false },
    /** The formula bar. */
    formulaBar: { type: Boolean, default: false },
    /** One Export menu in place of the CSV, XLSX and PDF buttons. */
    exportMenu: { type: Boolean, default: false },
    /** Undo and Redo buttons in the toolbar. */
    undoButtons: { type: Boolean, default: false },
    /** Turns off the fill handle and Ctrl+D. */
    noFillHandle: { type: Boolean, default: false },
    /** Shows the strip where a header is dropped to group by it. */
    groupPanel: { type: Boolean, default: false },
    /** Columns, by key, whose equal neighbouring cells are merged. */
    autoMergeColumns: { type: Array as PropType<string[]>, default: undefined },
    /** Number format locale, such as `de-DE`. */
    locale: { type: String },
    /** ISO 4217 code used by currency columns, such as `EUR`. */
    currency: { type: String },
    /** Layout direction. `auto` follows the direction the element inherits. */
    dir: { type: String as PropType<'ltr' | 'rtl' | 'auto'> },
    /** A row of filter inputs under the header. */
    floatingFilters: Boolean,
    /** Records resizing, moving, pinning and hiding columns as undo steps. */
    undoColumnChanges: { type: Boolean, default: false },
    /** Tints the header and cells of the column under the pointer. */
    highlightHoveredColumn: { type: Boolean, default: false },
    /** Sizes rows to fit wrapped columns. */
    autoHeight: { type: Boolean, default: false },
    /** Adds Add, Duplicate and Remove column to the column menu. */
    userColumns: { type: Boolean, default: false },
    /** Sends `cobalt-column-renamed`, `cobalt-columns-edited` and `cobalt-column-drag-outside` for changes made from code too. */
    columnEvents: { type: Boolean, default: false },
    /** `'onRelease'` draws a guide line while a column is resized and sets the width on release. */
    columnResizeMode: { type: String as PropType<'live' | 'onRelease'>, default: undefined },
    /** A picture to show under the pointer while a header is dragged. Text, an element, or null for the browser's. */
    columnDragImage: { type: Function as PropType<(params: { column: ColumnDef<Data> }) => HTMLElement | string | null | undefined>, default: undefined },
    /** Hides the header row. */
    hideHeader: Boolean,
    /** No cell can be changed. */
    readOnly: Boolean,
    /** Lets users drag the bottom edge of a row to set its height. */
    rowResize: Boolean,
    /** A CSP nonce for the element's styles. */
    nonce: { type: String },
    /** Row height in pixels. The theme's height applies when it is left out. */
    rowHeight: { type: Number },
    /** Overrides for the grid's text. */
    localeText: { type: Object as PropType<Partial<LocaleText>> },
    /** A server-side data source. */
    serverSide: { type: Object as PropType<ServerDataSource<Data>>, default: undefined },
    /** Master-detail settings. The `detail` slot turns it on. */
    masterDetail: { type: Object as PropType<Partial<MasterDetailConfig<Data>>>, default: undefined },
    /** Rules that style cells by their value. */
    conditionalFormats: partProp<'conditionalFormats'>(),
    /** Cells shaded between two or three colours by where their number falls in the column. */
    colourScales: partProp<'colourScales'>(),
    /** Notes on cells. The notes users make come through `cobalt-cell-notes-change`. */
    cellNotes: partProp<'cellNotes'>(),
    /** Merged cells. The merges users make come through `cobalt-merge-change`. */
    cellMerges: partProp<'cellMerges'>(),
    /** A bar above the toolbar with a title, your own content and buttons. */
    titleBar: partProp<'titleBar'>(),
    /** Pop-ups on cells, rows and headers, on hover or click. */
    popups: partProp<'popups'>(),
    /** A menu for a right click on the empty space of the grid. */
    emptyAreaMenu: partProp<'emptyAreaMenu'>(),
    /** Your own named sort types. A column picks one with `sortType`. */
    sortTypes: partProp<'sortTypes'>(),
    /** Runs after sorting and gives back the rows in the order to show. */
    postSort: partProp<'postSort'>(),
    /** Sorts large row sets in a Web Worker. */
    sortWorker: partProp<'sortWorker'>(),
    /** Your model for the plain-language filter box, or `true` for the built-in parser alone. */
    naturalLanguageFilter: partProp<'naturalLanguageFilter'>(),
    /** Sample values in the schema the model is given, 0 to 5. */
    aiSampleRows: partProp<'aiSampleRows'>(),
    aiTimeoutMs: partProp<'aiTimeoutMs'>(),
    /** Adds a microphone to the search box and to the editor of a cell. */
    enableVoiceInput: partProp<'enableVoiceInput'>(),
    /** Draws the outline of the active cell yourself. */
    renderFocusOutline: partProp<'renderFocusOutline'>(),
    /** The charts made from models. The charts users make come through `cobalt-chart-change`. */
    chartModels: partProp<'chartModels'>(),
    /** Ranges drawn in a colour, like the selection. */
    rangeHighlights: partProp<'rangeHighlights'>(),
    /** A handle at the corner of the selection that grows it when dragged. */
    rangeHandle: { type: Boolean, default: undefined },
    /** A moving outline round the cells of the last copy or cut. */
    copyOutline: { type: Boolean, default: undefined },
    /** How a paste places its rows: overwrite, update or insert. */
    pasteMode: partProp<'pasteMode'>(),
    /** The key of the column that `pasteMode: update` matches rows on. */
    pasteKey: partProp<'pasteKey'>(),
    /** A blank pasted cell leaves the cell under it as it is. */
    pasteSkipBlanks: { type: Boolean, default: undefined },
    /** A bar for the selected rows, with built-in or your own buttons. */
    bulkActions: { type: [Boolean, Array] as PropType<PartProps<Data>['bulkActions']>, default: undefined },
    /** Holds a paste or fill in a list of changes until the user confirms. */
    previewChanges: { type: Boolean, default: undefined },
    /** Copy and cut put JSON records on the clipboard, and paste reads them. */
    clipboardJson: { type: Boolean, default: undefined },
    /** Names for ranges, such as { Sales: "B2:B10" }. */
    namedRanges: partProp<'namedRanges'>(),
    /** Asked about each typed or pasted formula. Return a message or false to refuse it. */
    validateFormula: partProp<'validateFormula'>(),
    /** Help while a formula is typed, and a check that it can be read. */
    formulaHelp: { type: Boolean, default: undefined },
    /** Your own content fixed to cells, ranges and column headers. */
    overlays: partProp<'overlays'>(),
    /** The menu of a right click on a group header. */
    groupHeaders: partProp<'groupHeaders'>(),
    /** Replaces the filter box of every column in the floating filter row. */
    renderFloatingFilter: partProp<'renderFloatingFilter'>(),
    /** Holds each pinned area to a width, in pixels. Its columns scroll inside it. */
    pinnedMaxWidth: partProp<'pinnedMaxWidth'>(),
    /** Replaces the find bar. */
    renderFindBar: partProp<'renderFindBar'>(),
    /** How quick search reads its text. */
    searchOptions: partProp<'searchOptions'>(),
    tooltips: { type: [Boolean, Object] as unknown as PropType<PartProps<Data>['tooltips']>, default: undefined },
    /** Shows each row as a card, in place of the table, when the grid is narrower than 600 pixels. `true` takes the defaults. */
    cardView: partProp<'cardView'>(),
    /** Other grids that scroll sideways and change columns with this one. Give each grid the others. */
    alignedGrids: partProp<'alignedGrids'>(),
    /** A chat that drives the grid through your own model, in a panel the toolbar opens. */
    chat: partProp<'chat'>(),
    /** One object as rows of names and values, with an editor for each value by its type. The edits come through `cobalt-property-change`. */
    propertyGrid: partProp<'propertyGrid'>(),
    /** A side bar of panels beside the rows: columns, filters, pivot and groups. `true` shows the panels the grid provides. */
    sideBar: partProp<'sideBar'>(),
    ganttView: partProp<'ganttView'>(),
    /** The rows as cards in lanes, in place of the table. The moves and edits come through `cobalt-card-move`, `cobalt-item-edit`, `cobalt-item-create` and `cobalt-item-delete`. */
    kanbanView: partProp<'kanbanView'>(),
    /** The rows as events in a month, week or day, in place of the table. The changes come through `cobalt-item-edit`, `cobalt-item-create` and `cobalt-item-delete`. */
    calendarView: partProp<'calendarView'>(),
    /** A developer tools button in the toolbar, which opens a panel with the engine's state, timings and a log of changes. */
    devtools: { type: [Boolean, Object] as unknown as PropType<PartProps<Data>['devtools']>, default: undefined },
    /** The page scrolls the grid, not the grid itself. */
    pageScroll: Boolean,
    /** A write to a row's data refreshes the row. */
    trackDataMutations: Boolean,
    /** Offers Add note, Edit note and Delete note in the cell menu, and Shift+F2 on the active cell. */
    enableCellNotes: Boolean,
    /** Offers Merge cells and Unmerge cells in the cell menu. */
    enableMergeCells: Boolean,
    enableCellFormatting: Boolean,
    /** Adds a Chart button to the toolbar and Chart selection to the cell menu. */
    enableCharts: Boolean,
    /** Adds a Pivot button to the toolbar. */
    enablePivotSwitch: Boolean,
    /** Shows the pivot panel under the grid. */
    pivotPanel: Boolean,
    /** Shows a tree map of the pivot under the grid. */
    pivotTreeMap: Boolean,
    /** Adds Show records to the cell menu while the pivot is on. */
    pivotDrillDown: Boolean,
    /** Keeps the scroll bars on screen. */
    alwaysShowScrollbars: Boolean,
    /** A wheel or trackpad gesture scrolls one direction at a time. */
    scrollAxisLock: Boolean,
    /** Hides the built-in outline of the active cell. */
    hideFocusOutline: Boolean,
    /** Shows state with patterns and shapes as well as colour. */
    stateMarks: Boolean,
    /** Lets the user drag the inner edge of a pinned area to set its width, and double click it to collapse it. */
    resizablePinnedAreas: Boolean,
    /** Ctrl or Cmd+F opens a find bar over the grid, and `find` works. */
    enableFind: Boolean,
    /** What Tab does in the body: `'cells'` (default) or `'leave'`. */
    tabBehavior: { type: String as PropType<'cells' | 'leave'>, default: undefined },
    /** Row, group and filter options: frozen and sticky rows, captions, row drag, load more, the draft row, filter pills and more. */
    rowOptions: { type: Object as PropType<RowOptions<Data>>, default: undefined },
    /** An engine you made, such as a view from `createTransposedView`. The grid shows it, and never destroys it. Without one the grid makes its own. `rows` and `columns` are ignored while it is given. */
    engine: { type: Object as PropType<GridEngine<Data>>, default: undefined },
  },
  emits: {
    'update:rows': (_rows: GridRow<Data>[]) => true,
    /** The notes, merges or chart models a user change would give. With `v-model` they are applied by the parent. */
    'update:cellNotes': (_notes: NonNullable<PartProps<Data>['cellNotes']>) => true,
    'update:cellMerges': (_merges: NonNullable<PartProps<Data>['cellMerges']>) => true,
    'update:chartModels': (_models: NonNullable<PartProps<Data>['chartModels']>) => true,
    ...(Object.fromEntries(EVENTS.map((name) => ['cobalt-' + name, accept])) as unknown as { [K in keyof EventDetails]: (detail: EventDetails[K]) => true }),
  },
  setup(props, { emit, expose, slots }) {
    const instance = getCurrentInstance();
    const el = shallowRef<CobaltGridElement<Data> | null>(null);
    // True once the element module has loaded and the tag is upgraded. Properties
    // set before that would shadow the element's accessors, so we wait.
    const ready = ref(false);
    let lastEmitted: unknown = null;
    let disposed = false;

    onMounted(async () => {
      // The element module extends HTMLElement at load, so it can only run in a browser.
      await import('@cobalt-grid/web-components');
      if (disposed) return;
      await customElements.whenDefined(TAG);
      if (!disposed) ready.value = true;
    });
    onBeforeUnmount(() => {
      disposed = true;
    });

    // The `cell-<key>` and `detail` slots are drawn into the cells the element hands over, through Teleport
    const hosts = shallowReactive(new Map<HTMLElement, { id: number; slot: string; arg: unknown }>());
    let hostId = 0;
    const own = (slot: string) => (host: HTMLElement, arg: unknown) => {
      const had = hosts.get(host);
      // The same slot in the same cell keeps its key, so the component inside is updated and not made again
      hosts.set(host, { id: had?.slot === slot ? had.id : hostId++, slot, arg });
    };
    const columnsWithSlots = () =>
      props.columns?.map((c) =>
        slots[`cell-${c.key}`]
          ? { ...c, mountCell: own(`cell-${c.key}`), unmountCell: (host: HTMLElement) => void hosts.delete(host) }
          : c,
      );
    // The engine goes in before the rows and columns, which would otherwise land in the element's own engine.
    // With an engine the grid shows its data, so `rows` and `columns` are not applied.
    let engineSet: GridEngine<Data> | undefined;
    const engineOwnsData = () => {
      if (props.engine && (props.rows || props.columns)) warnOnce('engine-data', 'The `rows` and `columns` props are ignored when `engine` is given. The engine holds the data: set it on the engine.');
      return Boolean(props.engine);
    };
    watch(
      [ready, () => props.engine],
      () => {
        const grid = el.value;
        if (!ready.value || !grid || (!props.engine && !engineSet)) return;
        grid.engine = engineSet = props.engine;
      },
      { flush: 'post' },
    );
    watch(
      [ready, () => props.columns, () => props.engine],
      () => {
        if (ready.value && el.value && props.columns && !engineOwnsData()) el.value.columns = columnsWithSlots() as ColumnDef<Data>[];
      },
      { flush: 'post' },
    );
    let set: { merge?: unknown; server?: unknown; detail?: unknown } = {};
    watch(
      [ready, () => props.autoMergeColumns, () => props.serverSide, () => props.masterDetail],
      () => {
        const grid = el.value;
        if (!ready.value || !grid) return;
        // Only what differs is set: a source set again loads again, and a prop taken away is undone
        if (props.autoMergeColumns !== set.merge) grid.autoMergeColumns = props.autoMergeColumns ?? [];
        if (props.serverSide !== set.server) grid.serverSide = props.serverSide ?? null;
        if (props.masterDetail !== set.detail) grid.masterDetail = props.masterDetail;
        set = { merge: props.autoMergeColumns, server: props.serverSide, detail: props.masterDetail };
        if (slots.detail) {
          grid.renderDetailRow = (row, host) => {
            own('detail')(host, { row });
            return () => void hosts.delete(host);
          };
        }
      },
      { flush: 'post' },
    );
    watch(
      [ready, () => props.rowOptions],
      () => {
        const grid = el.value;
        if (ready.value && grid && (props.rowOptions || grid.rowOptions)) grid.rowOptions = props.rowOptions;
      },
      { flush: 'post' },
    );
    watch(
      [ready, () => props.rows, () => props.engine],
      () => {
        if (!ready.value || !el.value || !props.rows || engineOwnsData()) return;
        // Skip the array we just emitted through v-model. It is already in the grid.
        // `v-model` may hand the array back as a reactive proxy, so compare the raw array
        if (toRaw(props.rows) === lastEmitted) return;
        el.value.rows = props.rows;
      },
      { flush: 'post' },
    );

    watch(
      [ready, () => props.contextMenuItems, () => props.columnDragImage, () => props.localeText, () => props.swipeActions, () => props.onRefresh],
      () => {
        if (!ready.value || !el.value) return;
        el.value.contextMenuItems = props.contextMenuItems as never;
        el.value.columnDragImage = props.columnDragImage as never;
        el.value.swipeActions = props.swipeActions;
        el.value.onRefresh = props.onRefresh;
        el.value.localeText = props.localeText;
      },
      { flush: 'post' },
    );

    // Parts write some of these back (notes, merges, chart models), so only the ones that changed are set
    const partSet: Record<string, unknown> = {};
    watch(
      [ready, ...PART_PROPS.map((name) => () => props[name])],
      () => {
        if (!ready.value || !el.value) return;
        for (const name of PART_PROPS) {
          if (props[name] === partSet[name]) continue;
          partSet[name] = props[name];
          (el.value as unknown as Record<string, unknown>)[name] = props[name];
        }
      },
      { flush: 'post' },
    );

    watch(
      [ready, () => props.fileImport, () => props.onBeforeExport, () => props.onAfterExport],
      () => {
        if (!ready.value || !el.value) return;
        el.value.fileImport = props.fileImport ?? false;
        el.value.onBeforeExport = props.onBeforeExport;
        el.value.onAfterExport = props.onAfterExport;
      },
      { flush: 'post' },
    );

    const publishRows = () => {
      if (!el.value) return;
      const next = el.value.rows;
      lastEmitted = next;
      emit('update:rows', next);
    };

    const need = (): CobaltGridElement<Data> => {
      if (!el.value) throw new Error('<CobaltGrid> is not mounted in a browser yet.');
      return el.value;
    };
    expose({
      get element() {
        return el.value;
      },
      get selectedRowIds() {
        return el.value ? el.value.selectedRowIds : new Set<RowId>();
      },
      set selectedRowIds(ids: Set<RowId>) {
        need().selectedRowIds = ids;
      },
      setQuickSearch: (q: string) => need().setQuickSearch(q),
      exportCSV: (o) => need().exportCSV(o),
      exportJSON: (o) => need().exportJSON(o),
      exportXLSX: (o) => need().exportXLSX(o),
      exportPDF: (o) => need().exportPDF(o),
      ...(Object.fromEntries(ELEMENT_METHODS.map((n) => [n, (...a: unknown[]) => (need()[n] as (...x: unknown[]) => unknown)(...a)])) as Pick<CobaltGridHandle, (typeof ELEMENT_METHODS)[number]>),
      loadFromUrl: (url: string) => need().loadFromUrl(url),
      hydrateFromHtmlTable: (t: HTMLTableElement) => need().hydrateFromHtmlTable(t),
      undo: () => need().undo(),
      redo: () => need().redo(),
    } satisfies CobaltGridHandle);

    return () => {
      const attrs: Record<string, unknown> = { ref: el };
      // The attribute is the prop name in kebab-case. A flag is present when true. Anything else is set when given.
      const kebab = (name: string) => name.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase());
      for (const name of ['theme', 'height', 'quickSearch', 'pageSize', 'src', 'rowHeight', 'locale', 'currency', 'dir', 'nonce', 'tabBehavior', 'columnResizeMode'] as const) {
        if (props[name] !== undefined) attrs[kebab(name)] = props[name];
      }
      for (const name of ['pagination', 'editable', 'zoomControl', 'rowSelection', 'contextMenu', 'formulaBar', 'exportMenu', 'undoButtons', 'noFillHandle', 'groupPanel', 'floatingFilters', 'hideHeader', 'pullToRefresh', 'enableCellNotes', 'enableMergeCells', 'enableCellFormatting', 'alwaysShowScrollbars', 'scrollAxisLock', 'hideFocusOutline', 'stateMarks', 'undoColumnChanges', 'highlightHoveredColumn', 'autoHeight', 'userColumns', 'columnEvents', 'readOnly', 'rowResize', 'enableCharts', 'enablePivotSwitch', 'pivotPanel', 'pivotTreeMap', 'pivotDrillDown', 'pageScroll', 'trackDataMutations', 'resizablePinnedAreas', 'enableFind'] as const) {
        if (props[name]) attrs[kebab(name)] = '';
      }
      // A value with `v-model:name` (an `update:name` listener) is controlled: the element proposes a change and the parent applies it.
      // A plain `@cobalt-cell-notes-change` listener only reports. The listeners are read at each render, which the parent's re-render triggers when they change.
      const given = (instance?.vnode.props ?? {}) as Record<string, unknown>;
      for (const [name, , , attr] of CONTROLLED) {
        if (props[name] !== undefined && given[`onUpdate:${name}`]) attrs[attr] = '';
      }
      // `^` keeps it an attribute: Vue would set the property, which the element's attribute then overrules
      if (props.zoom !== undefined) attrs['^zoom'] = props.zoom;
      for (const name of EVENTS) {
        attrs[handlerName(name)] = (event: Event) => {
          (emit as (name: string, detail: unknown) => void)('cobalt-' + name, (event as CustomEvent).detail);
          for (const [prop, controlledEvent, key] of CONTROLLED) {
            if (name === controlledEvent) (emit as (name: string, value: unknown) => void)(`update:${prop}`, ((event as CustomEvent).detail as Record<string, unknown>)[key]);
          }
          if (name === 'cell-edit' || name === 'rows-changed' || name === 'cells-changed') publishRows();
        };
      }
      // Undeclared props, attributes and listeners fall through to the element.
      const slotted = [...hosts].map(([host, { id, slot, arg }]) => h(Teleport as never, { to: host, key: id }, slots[slot]?.(arg)));
      return h(TAG, attrs, slotted);
    };
  },
});

export default CobaltGrid;
