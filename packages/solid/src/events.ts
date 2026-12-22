import type { CellAddress, CellChangeSource, CellRange, CsvExportOptions, ExportShape, JsonExportOptions, PdfExportOptions, XlsxExportOptions, ColumnFilter, RowId, RowsChangedEvent, SortModelItem } from '@cobalt-grid/core';
import type { CellRendererParams, CobaltGridElement, ContextMenuParams, GridImportOptions, LocaleText, MenuEntry, PasteResult, WebComponentTheme, SwipeActions, CellNotesChangeDetail, ChartChangeDetail, MergeChangeDetail, PivotDrillDownDetail, PivotTreeMapClickDetail, PartAttrs, PartProps, PartMethods, RowOptions, PropertyChangeDetail, SideBarChangeDetail, GanttShiftDetail, GanttScheduleDetail, GanttResizeDetail, GanttLinkDetail, GanttProgressDetail, ElementGanttAllow, PinnedAreaChangeDetail, CardMoveDetail, ItemEditDetail, ItemCreateDetail, ItemDeleteDetail } from '@cobalt-grid/web-components';

export type { CellRendererParams, CobaltGridElement, ContextMenuParams, GridImportOptions, LocaleText, MenuEntry, PasteResult, WebComponentTheme, SwipeActions, CellNotesChangeDetail, ChartChangeDetail, MergeChangeDetail, PivotDrillDownDetail, PivotTreeMapClickDetail, PartAttrs, PartProps, PartMethods, RowOptions, PropertyChangeDetail, SideBarChangeDetail, GanttShiftDetail, GanttScheduleDetail, GanttResizeDetail, GanttLinkDetail, GanttProgressDetail, ElementGanttAllow, PinnedAreaChangeDetail, CardMoveDetail, ItemEditDetail, ItemCreateDetail, ItemDeleteDetail };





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
export interface EventDetails {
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

/** The element methods of the extra exports and the file import, which the handle passes on. */
export const ELEMENT_METHODS = ['exportJSONL', 'exportArrow', 'exportParquet', 'exportXML2003', 'exportInBackground', 'exportAs', 'print', 'importFile', 'showPopup', 'hidePopup', 'createChart', 'updateChart', 'removeChart', 'openChartBuilder', 'showPivotRecords', 'openChat', 'closeChat', 'openSideBar', 'closeSideBar', 'getSideBarPanel', 'openDevtools', 'closeDevtools', 'setPinnedArea', 'find', 'findNext', 'findPrevious', 'closeFind', 'addRangeHighlight', 'removeRangeHighlight', 'clearRangeHighlights'] as const;

export const EVENTS = [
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
  'pinned-area-change',
] as const;

/** The event names without their `cobalt-` prefix. `cobalt-cell-edit` is listened to as `onCobaltCellEdit`. */
export const handlerName = (name: string) => 'onCobalt' + name.replace(/(^|-)(\w)/g, (_, __, c: string) => c.toUpperCase());


/** Attributes the element reads as strings or numbers. Each is set when the prop is given. */
export const VALUE_ATTRS = ['theme', 'height', 'quickSearch', 'pageSize', 'src', 'rowHeight', 'locale', 'currency', 'dir', 'zoom', 'nonce', 'tabBehavior', 'columnResizeMode', 'ariaLabel', 'ariaLabelledby'] as const;
/** Attributes the element reads as flags. Each is present when the prop is true. */
export const FLAG_ATTRS = ['pagination', 'editable', 'zoomControl', 'rowSelection', 'contextMenu', 'formulaBar', 'exportMenu', 'undoButtons', 'noFillHandle', 'groupPanel', 'floatingFilters', 'hideHeader', 'pullToRefresh', 'enableCellNotes', 'enableMergeCells', 'enableCellFormatting', 'alwaysShowScrollbars', 'scrollAxisLock', 'hideFocusOutline', 'stateMarks', 'undoColumnChanges', 'highlightHoveredColumn', 'autoHeight', 'userColumns', 'columnEvents', 'readOnly', 'rowResize', 'enableCharts', 'enablePivotSwitch', 'pivotPanel', 'pivotTreeMap', 'pivotDrillDown', 'pageScroll', 'trackDataMutations', 'resizablePinnedAreas', 'enableFind'] as const;
/** Properties the element takes as values, not attributes. */
export const VALUE_PROPS = ['columns', 'autoMergeColumns', 'serverSide', 'masterDetail', 'rowOptions', 'contextMenuItems', 'localeText', 'fileImport', 'onBeforeExport', 'onAfterExport', 'swipeActions', 'onRefresh'] as const;
/** Properties of the element's lazy parts, passed on as they are. Each loads its part when it is first given a value. */
export const PART_PROPS = ['conditionalFormats', 'colourScales', 'cellNotes', 'cellMerges', 'titleBar', 'popups', 'emptyAreaMenu', 'sortTypes', 'postSort', 'sortWorker', 'naturalLanguageFilter', 'aiSampleRows', 'aiTimeoutMs', 'enableVoiceInput', 'renderFocusOutline', 'chartModels', 'cardView', 'alignedGrids', 'chat', 'propertyGrid', 'renderFloatingFilter', 'pinnedMaxWidth', 'renderFindBar', 'searchOptions', 'tooltips', 'rangeHighlights', 'rangeHandle', 'copyOutline', 'pasteMode', 'pasteKey', 'pasteSkipBlanks', 'bulkActions', 'previewChanges', 'clipboardJson', 'namedRanges', 'validateFormula', 'formulaHelp', 'overlays', 'groupHeaders', 'sideBar', 'devtools', 'ganttView', 'kanbanView', 'calendarView'] as const;
/**
 * A part property with the prop that makes it controlled, the element attribute the wrapper sets, the event it answers and the key of that
 * event's detail. Given the value and that prop, the element only proposes a change, and the prop is called with it. The plain
 * `onCobalt*Change` event props never change the mode: they only report.
 */
export const CONTROLLED = [
  ['cellNotes', 'onCellNotesChange', 'controlled-cell-notes', 'cell-notes-change', 'notes'],
  ['cellMerges', 'onCellMergesChange', 'controlled-cell-merges', 'merge-change', 'merges'],
  ['chartModels', 'onChartModelsChange', 'controlled-chart-models', 'chart-change', 'models'],
] as const;
/** The props that control a part property, by name. They are not attributes of the element. */
export const CONTROL_PROPS: readonly string[] = CONTROLLED.map((c) => c[1]);
/**
 * The props that make a part property controlled. Pass the value and the prop: the grid proposes a change through the prop and the app applies it
 * by passing the new value. `onCobaltCellNotesChange` and its kin only report, and never change this.
 */
export interface ControlProps {
  /** With `cellNotes`: called with the notes the grid proposes and the change that made them. */
  onCellNotesChange?: (notes: CellNotesChangeDetail['notes'], change: CellNotesChangeDetail['change']) => void;
  /** With `cellMerges`: called with the merges the grid proposes. */
  onCellMergesChange?: (merges: MergeChangeDetail['merges']) => void;
  /** With `chartModels`: called with the models the grid proposes and the change that made them. */
  onChartModelsChange?: (models: ChartChangeDetail['models'], change: ChartChangeDetail['change']) => void;
}
/** `quickSearch` becomes `quick-search`. */
export const kebab = (name: string) => name.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase());
/** The TAG the wrappers render. */
export const TAG = 'cobalt-grid';
