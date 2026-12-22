import {
  AfterViewInit,
  booleanAttribute,
  Component,
  CUSTOM_ELEMENTS_SCHEMA,
  ElementRef,
  EventEmitter,
  inject,
  Input,
  numberAttribute,
  OnChanges,
  OnDestroy,
  Output,
  PLATFORM_ID,
  SimpleChanges,
  TemplateRef,
  ViewChild,
  ViewContainerRef,
  EmbeddedViewRef,
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import type { ElementColumn } from '@cobalt-grid/web-components';
import type { ColumnDef, GridEngine, GridRow, MasterDetailConfig, RowId, ServerDataSource } from '@cobalt-grid/core';
import { warnOnce } from '@cobalt-grid/core/internal';
import { CONTROLLED, FLAG_ATTRS, PART_PROPS, TAG, VALUE_ATTRS, kebab } from './events.js';
import type {
  CellRendererParams,
  CobaltGridElement,
  ContextMenuParams,
  Data,
  EventDetails,
  GridImportOptions,
  LocaleText,
  MenuEntry,
  PartProps,
  RowOptions,
  SwipeActions,
  WebComponentTheme,
} from './events.js';

/** What a cell template receives: `let-value` is the cell value, `let-row="row"` is the row's data, and `params` has the rest. */
export interface CellContext {
  $implicit: unknown;
  row: Data;
  params: CellRendererParams;
}

/** What the detail template receives: `let-row` is the row's data, and `gridRow` is the whole `GridRow`. */
export interface DetailContext {
  $implicit: Data;
  gridRow: GridRow<Data>;
}

/** Like `numberAttribute`, but a missing value stays missing instead of becoming NaN. */
function optionalNumber(value: unknown): number | undefined {
  return value === undefined || value === null ? undefined : numberAttribute(value);
}

/** The event name and the output that carries it. `cobalt-cell-edit` is the output `cobaltCellEdit`. */
/** The events that also feed a two-way binding, with the output and the key of the detail it gets */
const TWO_WAY: Record<string, [string, string]> = {
  'cobalt-cell-notes-change': ['cellNotesChange', 'notes'],
  'cobalt-merge-change': ['cellMergesChange', 'merges'],
  'cobalt-chart-change': ['chartModelsChange', 'models'],
};

const OUTPUTS: ReadonlyArray<readonly [string, string]> = [
  ['cobalt-cell-edit', 'cobaltCellEdit'],
  ['cobalt-sort-change', 'cobaltSortChange'],
  ['cobalt-row-click', 'cobaltRowClick'],
  ['cobalt-filter-change', 'cobaltFilterChange'],
  ['cobalt-rows-changed', 'cobaltRowsChanged'],
  ['cobalt-export', 'cobaltExport'],
  ['cobalt-import', 'cobaltImport'],
  ['cobalt-zoom-change', 'cobaltZoomChange'],
  ['cobalt-paste', 'cobaltPaste'],
  ['cobalt-cells-changed', 'cobaltCellsChanged'],
  ['cobalt-row-selection-change', 'cobaltRowSelectionChange'],
  ['cobalt-selection-change', 'cobaltSelectionChange'],
  ['cobalt-page-change', 'cobaltPageChange'],
  ['cobalt-column-change', 'cobaltColumnChange'],
  ['cobalt-column-filter-change', 'cobaltColumnFilterChange'],
  ['cobalt-group-open', 'cobaltGroupOpen'],
  ['cobalt-group-close', 'cobaltGroupClose'],
  ['cobalt-cell-click', 'cobaltCellClick'],
  ['cobalt-row-dblclick', 'cobaltRowDblclick'],
  ['cobalt-copy', 'cobaltCopy'],
  ['cobalt-cut', 'cobaltCut'],
  ['cobalt-scroll', 'cobaltScroll'],
  ['cobalt-load', 'cobaltLoad'],
  ['cobalt-load-error', 'cobaltLoadError'],
  ['cobalt-menu-open', 'cobaltMenuOpen'],
  ['cobalt-menu-close', 'cobaltMenuClose'],
  ['cobalt-filter-opened', 'cobaltFilterOpened'],
  ['cobalt-filter-closed', 'cobaltFilterClosed'],
  ['cobalt-rows-moved', 'cobaltRowsMoved'],
  ['cobalt-rows-drag-end', 'cobaltRowsDragEnd'],
  ['cobalt-saved-filters-change', 'cobaltSavedFiltersChange'],
  ['cobalt-column-renamed', 'cobaltColumnRenamed'],
  ['cobalt-columns-edited', 'cobaltColumnsEdited'],
  ['cobalt-column-drag-outside', 'cobaltColumnDragOutside'],
  ['cobalt-refresh', 'cobaltRefresh'],
  ['cobalt-swipe-action', 'cobaltSwipeAction'],
  ['cobalt-cell-notes-change', 'cobaltCellNotesChange'],
  ['cobalt-merge-change', 'cobaltMergeChange'],
  ['cobalt-chart-change', 'cobaltChartChange'],
  ['cobalt-pivot-drill-down', 'cobaltPivotDrillDown'],
  ['cobalt-pivot-tree-map-click', 'cobaltPivotTreeMapClick'],
  ['cobalt-pinned-area-change', 'cobaltPinnedAreaChange'],
  ['cobalt-property-change', 'cobaltPropertyChange'],
  ['cobalt-side-bar-change', 'cobaltSideBarChange'],
  ['cobalt-gantt-shift', 'cobaltGanttShift'],
  ['cobalt-gantt-schedule', 'cobaltGanttSchedule'],
  ['cobalt-gantt-resize', 'cobaltGanttResize'],
  ['cobalt-gantt-link', 'cobaltGanttLink'],
  ['cobalt-gantt-progress', 'cobaltGanttProgress'],
  ['cobalt-card-move', 'cobaltCardMove'],
  ['cobalt-item-edit', 'cobaltItemEdit'],
  ['cobalt-item-create', 'cobaltItemCreate'],
  ['cobalt-item-delete', 'cobaltItemDelete'],
  ['cobalt-row-resized', 'cobaltRowResized'],
];

@Component({
  selector: 'cobalt-grid-ng',
  standalone: true,
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  template: '<cobalt-grid #grid></cobalt-grid>',
  styles: [':host { display: block; }'],
})
export class CobaltGridComponent implements AfterViewInit, OnChanges, OnDestroy {
  @Input() columns: ColumnDef<Data>[] | undefined;
  /** Rows. Use `[(rows)]` to receive edits and row changes. */
  @Input() rows: Array<Data | GridRow<Data>> | undefined;
  @Input() theme: WebComponentTheme | undefined;
  /** A CSS length such as `420px`. */
  @Input() height: string | undefined;
  @Input() quickSearch: string | undefined;
  @Input({ transform: optionalNumber }) pageSize: number | undefined;
  /** URL the element loads rows from. */
  @Input() src: string | undefined;
  @Input({ transform: optionalNumber }) rowHeight: number | undefined;
  /** A CSP nonce for the element's styles. */
  @Input() nonce: string | undefined;
  @Input() locale: string | undefined;
  @Input() currency: string | undefined;
  @Input() dir: 'ltr' | 'rtl' | 'auto' | undefined;
  /** How large the sheet is drawn, from `0.5` to `2`. */
  @Input({ transform: optionalNumber }) zoom: number | undefined;
  @Input({ transform: booleanAttribute }) pagination = false;
  @Input({ transform: booleanAttribute }) editable = false;
  @Input({ transform: booleanAttribute }) zoomControl = false;
  @Input({ transform: booleanAttribute }) rowSelection = false;
  @Input({ transform: booleanAttribute }) contextMenu = false;
  @Input({ transform: booleanAttribute }) formulaBar = false;
  @Input({ transform: booleanAttribute }) exportMenu = false;
  @Input({ transform: booleanAttribute }) undoButtons = false;
  @Input({ transform: booleanAttribute }) noFillHandle = false;
  @Input({ transform: booleanAttribute }) groupPanel = false;
  @Input({ transform: booleanAttribute }) floatingFilters = false;
  /** Records resizing, moving, pinning and hiding columns as undo steps. */
  @Input({ transform: booleanAttribute }) undoColumnChanges = false;
  /** Tints the header and cells of the column under the pointer. */
  @Input({ transform: booleanAttribute }) highlightHoveredColumn = false;
  /** Sizes rows to fit wrapped columns. */
  @Input({ transform: booleanAttribute }) autoHeight = false;
  /** Adds Add, Duplicate and Remove column to the column menu. */
  @Input({ transform: booleanAttribute }) userColumns = false;
  /** Sends `cobalt-column-renamed`, `cobalt-columns-edited` and `cobalt-column-drag-outside` for changes made from code too. */
  @Input({ transform: booleanAttribute }) columnEvents = false;
  /** `'onRelease'` draws a guide line while a column is resized and sets the width on release. */
  @Input() columnResizeMode: 'live' | 'onRelease' | undefined;
  /** The accessible name of the grid. */
  @Input() ariaLabel: string | undefined;
  /** The id of an element in the page whose text names the grid. */
  @Input() ariaLabelledby: string | undefined;
  /** A picture to show under the pointer while a header is dragged. Text, an element, or null for the browser's. */
  @Input() columnDragImage: ((params: { column: ColumnDef<Data> }) => HTMLElement | string | null | undefined) | undefined;
  @Input({ transform: booleanAttribute }) hideHeader = false;
  /** Turns on pull to refresh with no function: `cobaltRefresh` fires. */
  @Input({ transform: booleanAttribute }) pullToRefresh = false;
  /** No cell can be changed. */
  @Input({ transform: booleanAttribute }) readOnly = false;
  /** Lets users drag the bottom edge of a row to set its height. */
  @Input({ transform: booleanAttribute }) rowResize = false;
  /** Columns, by key, whose equal neighbouring cells are merged. */
  @Input() autoMergeColumns: string[] | undefined;
  /** Replaces the context menu. It gets the cell and the default entries, and returns the whole list. */
  @Input() contextMenuItems: ((params: ContextMenuParams, defaults: MenuEntry[]) => MenuEntry[]) | undefined;
  @Input() localeText: Partial<LocaleText> | undefined;
  /** Imports a file dropped on the grid. `true`, or the options of `importFile`. */
  @Input() fileImport: boolean | GridImportOptions<Data> = false;
  /** Called before an export from a button, `exportAs` or `print`. Return `false` to stop it. */
  @Input() onBeforeExport: CobaltGridElement<Data>['onBeforeExport'];
  /** Called after such an export is written. */
  @Input() onAfterExport: CobaltGridElement<Data>['onAfterExport'];
  /** Buttons a row shows when a finger or pen swipes it sideways. `left` shows after a swipe to the left, `right` after a swipe to the right. */
  @Input() swipeActions: SwipeActions<Data> | undefined;
  /** Called when a finger pulls the grid down at the top and lets go. The busy mark stays until the returned promise settles. */
  @Input() onRefresh: (() => void | Promise<unknown>) | undefined;
  /** Rules that style cells by their value. */
  @Input() conditionalFormats: PartProps<Data>['conditionalFormats'];
  /** Cells shaded between two or three colours by where their number falls in the column. */
  @Input() colourScales: PartProps<Data>['colourScales'];
  /** Notes on cells. The notes users make come through `cobaltCellNotesChange`. */
  @Input() cellNotes: PartProps<Data>['cellNotes'];
  /** Merged cells. The merges users make come through `cobaltMergeChange`. */
  @Input() cellMerges: PartProps<Data>['cellMerges'];
  /** A bar above the toolbar with a title, your own content and buttons. */
  @Input() titleBar: PartProps<Data>['titleBar'];
  /** Pop-ups on cells, rows and headers, on hover or click. */
  @Input() popups: PartProps<Data>['popups'];
  /** A menu for a right click on the empty space of the grid. */
  @Input() emptyAreaMenu: PartProps<Data>['emptyAreaMenu'];
  /** Your own named sort types. A column picks one with `sortType`. */
  @Input() sortTypes: PartProps<Data>['sortTypes'];
  /** Runs after sorting and gives back the rows in the order to show. */
  @Input() postSort: PartProps<Data>['postSort'];
  /** Sorts large row sets in a Web Worker. */
  @Input() sortWorker: PartProps<Data>['sortWorker'];
  /** Your model for the plain-language filter box, or `true` for the built-in parser alone. */
  @Input() naturalLanguageFilter: PartProps<Data>['naturalLanguageFilter'];
  /** Sample values in the schema the model is given, 0 to 5. */
  @Input() aiSampleRows: PartProps<Data>['aiSampleRows'];
  @Input() aiTimeoutMs: PartProps<Data>['aiTimeoutMs'];
  /** Adds a microphone to the search box and to the editor of a cell. */
  @Input() enableVoiceInput: PartProps<Data>['enableVoiceInput'];
  /** Draws the outline of the active cell yourself. */
  @Input() renderFocusOutline: PartProps<Data>['renderFocusOutline'];
  /** The charts made from models. The charts users make come through `cobaltChartChange`. */
  @Input() chartModels: PartProps<Data>['chartModels'];
  /** Replaces the filter box of every column in the floating filter row. */
  @Input() renderFloatingFilter: PartProps<Data>['renderFloatingFilter'];
  /** Holds each pinned area to a width, in pixels. Its columns scroll inside it. */
  @Input() pinnedMaxWidth: PartProps<Data>['pinnedMaxWidth'];
  /** Replaces the find bar. */
  @Input() renderFindBar: PartProps<Data>['renderFindBar'];
  /** How quick search reads its text. */
  @Input() searchOptions: PartProps<Data>['searchOptions'];
  /** Tooltips the grid draws, in place of the browser's: on hover and for the active cell or header. */
  @Input({ transform: (value: boolean | '' | object | undefined) => (value === '' ? true : value) }) tooltips: PartProps<Data>['tooltips'];
  /** Ranges drawn in a colour, like the selection. */
  @Input() rangeHighlights: PartProps<Data>['rangeHighlights'];
  /** A handle at the corner of the selection that grows it when dragged. */
  @Input() rangeHandle: PartProps<Data>['rangeHandle'];
  /** A moving outline round the cells of the last copy or cut. */
  @Input() copyOutline: PartProps<Data>['copyOutline'];
  /** How a paste places its rows: overwrite, update or insert. */
  @Input() pasteMode: PartProps<Data>['pasteMode'];
  /** The key of the column that `pasteMode: update` matches rows on. */
  @Input() pasteKey: PartProps<Data>['pasteKey'];
  /** A blank pasted cell leaves the cell under it as it is. */
  @Input() pasteSkipBlanks: PartProps<Data>['pasteSkipBlanks'];
  /** A bar for the selected rows, with built-in or your own buttons. */
  @Input() bulkActions: PartProps<Data>['bulkActions'];
  /** Holds a paste or fill in a list of changes until the user confirms. */
  @Input() previewChanges: PartProps<Data>['previewChanges'];
  /** Copy and cut put JSON records on the clipboard, and paste reads them. */
  @Input() clipboardJson: PartProps<Data>['clipboardJson'];
  /** Names for ranges, such as { Sales: "B2:B10" }. */
  @Input() namedRanges: PartProps<Data>['namedRanges'];
  /** Asked about each typed or pasted formula. Return a message or false to refuse it. */
  @Input() validateFormula: PartProps<Data>['validateFormula'];
  /** Help while a formula is typed, and a check that it can be read. */
  @Input() formulaHelp: PartProps<Data>['formulaHelp'];
  /** Your own content fixed to cells, ranges and column headers. */
  @Input() overlays: PartProps<Data>['overlays'];
  /** The menu of a right click on a group header. */
  @Input() groupHeaders: PartProps<Data>['groupHeaders'];
  /** Shows each row as a card, in place of the table, when the grid is narrower than 600 pixels. `true` takes the defaults, or give the breakpoint, the fields and the look. */
  @Input() cardView: PartProps<Data>['cardView'];
  /** Other grids that scroll sideways and change columns with this one. Give each grid the others. */
  @Input() alignedGrids: PartProps<Data>['alignedGrids'];
  /** A chat that drives the grid through your own model, in a panel the toolbar opens. */
  @Input() chat: PartProps<Data>['chat'];
  /** One object as rows of names and values, with an editor for each value by its type. The edits come through `cobaltPropertyChange`. */
  @Input() propertyGrid: PartProps<Data>['propertyGrid'];
  /** A side bar of panels beside the rows: columns, filters, pivot and groups. `true` shows the panels the grid provides. */
  @Input() sideBar: PartProps<Data>['sideBar'];
  /** The rows as a Gantt chart in place of the table. Moves and plans come through `cobaltGanttShift` and `cobaltGanttSchedule`. */
  @Input() ganttView: PartProps<Data>['ganttView'];
  /** The rows as cards in lanes, in place of the table. The moves and edits come through `cobaltCardMove`, `cobaltItemEdit`, `cobaltItemCreate` and `cobaltItemDelete`. */
  @Input() kanbanView: PartProps<Data>['kanbanView'];
  /** The rows as events in a month, week or day, in place of the table. The changes come through `cobaltItemEdit`, `cobaltItemCreate` and `cobaltItemDelete`. */
  @Input() calendarView: PartProps<Data>['calendarView'];
  /** A developer tools button in the toolbar, which opens a panel with the engine's state, timings and a log of changes. */
  @Input({ transform: (value: boolean | '' | undefined) => (value === '' ? true : value) }) devtools: PartProps<Data>['devtools'];
  /** The page scrolls the grid, not the grid itself. */
  @Input({ transform: booleanAttribute }) pageScroll = false;
  /** A write to a row's data refreshes the row. */
  @Input({ transform: booleanAttribute }) trackDataMutations = false;
  /** Offers Add note, Edit note and Delete note in the cell menu, and Shift+F2 on the active cell. */
  @Input({ transform: booleanAttribute }) enableCellNotes = false;
  /** Offers Merge cells and Unmerge cells in the cell menu. */
  @Input({ transform: booleanAttribute }) enableMergeCells = false;
  @Input({ transform: booleanAttribute }) enableCellFormatting = false;
  /** Adds a Chart button to the toolbar and Chart selection to the cell menu. */
  @Input({ transform: booleanAttribute }) enableCharts = false;
  /** Adds a Pivot button to the toolbar. */
  @Input({ transform: booleanAttribute }) enablePivotSwitch = false;
  /** Shows the pivot panel under the grid. */
  @Input({ transform: booleanAttribute }) pivotPanel = false;
  /** Shows a tree map of the pivot under the grid. */
  @Input({ transform: booleanAttribute }) pivotTreeMap = false;
  /** Adds Show records to the cell menu while the pivot is on. */
  @Input({ transform: booleanAttribute }) pivotDrillDown = false;
  /** Keeps the scroll bars on screen. */
  @Input({ transform: booleanAttribute }) alwaysShowScrollbars = false;
  /** A wheel or trackpad gesture scrolls one direction at a time. */
  @Input({ transform: booleanAttribute }) scrollAxisLock = false;
  /** Hides the built-in outline of the active cell. */
  @Input({ transform: booleanAttribute }) hideFocusOutline = false;
  /** Shows state with patterns and shapes as well as colour. */
  @Input({ transform: booleanAttribute }) stateMarks = false;
  /** Lets the user drag the inner edge of a pinned area to set its width, and double click it to collapse it. */
  @Input({ transform: booleanAttribute }) resizablePinnedAreas = false;
  /** Ctrl or Cmd+F opens a find bar over the grid, and `find` works. */
  @Input({ transform: booleanAttribute }) enableFind = false;
  /** What Tab does in the body: `'cells'` (default) or `'leave'`. */
  @Input() tabBehavior: 'cells' | 'leave' | undefined;
  @Input() serverSide: ServerDataSource<Data> | undefined;
  @Input() masterDetail: Partial<MasterDetailConfig<Data>> | undefined;
  /** Row, group and filter options: frozen and sticky rows, captions, row drag, load more, the draft row, filter pills and more. */
  @Input() rowOptions: RowOptions<Data> | undefined;
  /** An engine you made, such as a view from `createTransposedView`. The grid shows it, and never destroys it. Without one the grid makes its own. `rows` and `columns` are ignored while it is given. */
  @Input() engine: GridEngine<Data> | undefined;
  /** Angular templates for cells, by column key. A column with a template draws it in every cell. */
  @Input() cellTemplates: Record<string, TemplateRef<CellContext>> = {};
  /** Template for the panel of an expanded master-detail row. It turns master-detail on. */
  @Input() detailTemplate: TemplateRef<DetailContext> | null = null;

  /** Two-way binding: use `[(rows)]="rows"`. */
  @Output() rowsChange = new EventEmitter<GridRow<Data>[]>();
  @Output() cobaltCellEdit = new EventEmitter<EventDetails['cobalt-cell-edit']>();
  @Output() cobaltSortChange = new EventEmitter<EventDetails['cobalt-sort-change']>();
  @Output() cobaltRowClick = new EventEmitter<EventDetails['cobalt-row-click']>();
  @Output() cobaltFilterChange = new EventEmitter<EventDetails['cobalt-filter-change']>();
  @Output() cobaltRowsChanged = new EventEmitter<EventDetails['cobalt-rows-changed']>();
  @Output() cobaltExport = new EventEmitter<EventDetails['cobalt-export']>();
  @Output() cobaltImport = new EventEmitter<EventDetails['cobalt-import']>();
  @Output() cobaltZoomChange = new EventEmitter<EventDetails['cobalt-zoom-change']>();
  @Output() cobaltPaste = new EventEmitter<EventDetails['cobalt-paste']>();
  @Output() cobaltCellsChanged = new EventEmitter<EventDetails['cobalt-cells-changed']>();
  @Output() cobaltRowSelectionChange = new EventEmitter<EventDetails['cobalt-row-selection-change']>();
  @Output() cobaltSelectionChange = new EventEmitter<EventDetails['cobalt-selection-change']>();
  @Output() cobaltPageChange = new EventEmitter<EventDetails['cobalt-page-change']>();
  @Output() cobaltColumnChange = new EventEmitter<EventDetails['cobalt-column-change']>();
  @Output() cobaltColumnFilterChange = new EventEmitter<EventDetails['cobalt-column-filter-change']>();
  @Output() cobaltGroupOpen = new EventEmitter<EventDetails['cobalt-group-open']>();
  @Output() cobaltGroupClose = new EventEmitter<EventDetails['cobalt-group-close']>();
  @Output() cobaltCellClick = new EventEmitter<EventDetails['cobalt-cell-click']>();
  @Output() cobaltRowDblclick = new EventEmitter<EventDetails['cobalt-row-dblclick']>();
  @Output() cobaltCopy = new EventEmitter<EventDetails['cobalt-copy']>();
  @Output() cobaltCut = new EventEmitter<EventDetails['cobalt-cut']>();
  @Output() cobaltScroll = new EventEmitter<EventDetails['cobalt-scroll']>();
  @Output() cobaltLoad = new EventEmitter<EventDetails['cobalt-load']>();
  @Output() cobaltLoadError = new EventEmitter<EventDetails['cobalt-load-error']>();
  @Output() cobaltMenuOpen = new EventEmitter<EventDetails['cobalt-menu-open']>();
  @Output() cobaltMenuClose = new EventEmitter<EventDetails['cobalt-menu-close']>();
  @Output() cobaltFilterOpened = new EventEmitter<EventDetails['cobalt-filter-opened']>();
  @Output() cobaltFilterClosed = new EventEmitter<EventDetails['cobalt-filter-closed']>();
  @Output() cobaltRowsMoved = new EventEmitter<EventDetails['cobalt-rows-moved']>();
  @Output() cobaltRowsDragEnd = new EventEmitter<EventDetails['cobalt-rows-drag-end']>();
  @Output() cobaltSavedFiltersChange = new EventEmitter<EventDetails['cobalt-saved-filters-change']>();
  @Output() cobaltColumnRenamed = new EventEmitter<EventDetails['cobalt-column-renamed']>();
  @Output() cobaltColumnsEdited = new EventEmitter<EventDetails['cobalt-columns-edited']>();
  @Output() cobaltColumnDragOutside = new EventEmitter<EventDetails['cobalt-column-drag-outside']>();
  @Output() cobaltRefresh = new EventEmitter<EventDetails['cobalt-refresh']>();
  @Output() cobaltSwipeAction = new EventEmitter<EventDetails['cobalt-swipe-action']>();
  /** Two-way binding for `cellNotes`: `[(cellNotes)]`. With it, the grid proposes a change and the binding applies it. */
  @Output() cellNotesChange = new EventEmitter<NonNullable<PartProps<Data>['cellNotes']>>();
  /** Two-way binding for `cellMerges`: `[(cellMerges)]`. */
  @Output() cellMergesChange = new EventEmitter<NonNullable<PartProps<Data>['cellMerges']>>();
  /** Two-way binding for `chartModels`: `[(chartModels)]`. */
  @Output() chartModelsChange = new EventEmitter<NonNullable<PartProps<Data>['chartModels']>>();
  @Output() cobaltCellNotesChange = new EventEmitter<EventDetails['cobalt-cell-notes-change']>();
  @Output() cobaltMergeChange = new EventEmitter<EventDetails['cobalt-merge-change']>();
  @Output() cobaltChartChange = new EventEmitter<EventDetails['cobalt-chart-change']>();
  @Output() cobaltPivotDrillDown = new EventEmitter<EventDetails['cobalt-pivot-drill-down']>();
  @Output() cobaltPivotTreeMapClick = new EventEmitter<EventDetails['cobalt-pivot-tree-map-click']>();
  @Output() cobaltPinnedAreaChange = new EventEmitter<EventDetails['cobalt-pinned-area-change']>();
  @Output() cobaltPropertyChange = new EventEmitter<EventDetails['cobalt-property-change']>();
  @Output() cobaltSideBarChange = new EventEmitter<EventDetails['cobalt-side-bar-change']>();
  @Output() cobaltGanttShift = new EventEmitter<EventDetails['cobalt-gantt-shift']>();
  @Output() cobaltGanttSchedule = new EventEmitter<EventDetails['cobalt-gantt-schedule']>();
  /** A task's start or end was changed by dragging an edge of its bar. */
  @Output() cobaltGanttResize = new EventEmitter<EventDetails['cobalt-gantt-resize']>();
  /** A link between two tasks was added or removed. */
  @Output() cobaltGanttLink = new EventEmitter<EventDetails['cobalt-gantt-link']>();
  @Output() cobaltGanttProgress = new EventEmitter<EventDetails['cobalt-gantt-progress']>();
  @Output() cobaltCardMove = new EventEmitter<EventDetails['cobalt-card-move']>();
  @Output() cobaltItemEdit = new EventEmitter<EventDetails['cobalt-item-edit']>();
  @Output() cobaltItemCreate = new EventEmitter<EventDetails['cobalt-item-create']>();
  @Output() cobaltItemDelete = new EventEmitter<EventDetails['cobalt-item-delete']>();
  @Output() cobaltRowResized = new EventEmitter<EventDetails['cobalt-row-resized']>();

  @ViewChild('grid', { static: true }) private gridRef!: ElementRef<CobaltGridElement<Data>>;

  private readonly platformId = inject(PLATFORM_ID);
  private readonly views = inject(ViewContainerRef);
  private ready = false;
  private destroyed = false;
  private lastEmitted: unknown = null;
  private settingRows = false;
  private setSources: { merge?: unknown; server?: unknown; detail?: unknown } = {};
  private readonly cellViews = new Map<HTMLElement, EmbeddedViewRef<unknown>>();
  private readonly listeners: Array<() => void> = [];

  /** The underlying element. Null on the server and before the view is ready. */
  get element(): CobaltGridElement<Data> | null {
    return this.ready ? this.gridRef.nativeElement : null;
  }

  /** Keys of the rows ticked in the checkbox column. Assign to tick rows from code. */
  get selectedRowIds(): Set<RowId> {
    return this.element ? this.element.selectedRowIds : new Set<RowId>();
  }
  set selectedRowIds(ids: Set<RowId>) {
    this.need().selectedRowIds = ids;
  }

  async ngAfterViewInit(): Promise<void> {
    // The element module extends HTMLElement when it loads, so it must not run on the server.
    if (!isPlatformBrowser(this.platformId)) return;
    this.applyAttributes();
    await import('@cobalt-grid/web-components');
    await customElements.whenDefined(TAG);
    if (this.destroyed) return;
    this.ready = true;
    this.listen();
    this.apply();
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (!isPlatformBrowser(this.platformId) || !this.gridRef) return;
    this.applyAttributes();
    if (this.ready) this.apply(changes);
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.listeners.forEach((off) => off());
    for (const view of this.cellViews.values()) view.destroy();
    this.cellViews.clear();
  }

  setQuickSearch(query: string): void {
    this.need().setQuickSearch(query);
  }
  exportCSV(options?: Parameters<CobaltGridElement<Data>['exportCSV']>[0]): string {
    return this.need().exportCSV(options);
  }
  exportJSON(options?: Parameters<CobaltGridElement<Data>['exportJSON']>[0]): string {
    return this.need().exportJSON(options);
  }
  exportXLSX(options?: Parameters<CobaltGridElement<Data>['exportXLSX']>[0]): Promise<Uint8Array> {
    return this.need().exportXLSX(options);
  }
  exportPDF(options?: Parameters<CobaltGridElement<Data>['exportPDF']>[0]): Promise<Uint8Array> {
    return this.need().exportPDF(options);
  }
  exportJSONL(options?: Parameters<CobaltGridElement<Data>['exportJSONL']>[0]): Promise<string> {
    return this.need().exportJSONL(options);
  }
  exportArrow(options?: Parameters<CobaltGridElement<Data>['exportArrow']>[0]): Promise<Uint8Array> {
    return this.need().exportArrow(options);
  }
  exportParquet(options?: Parameters<CobaltGridElement<Data>['exportParquet']>[0]): Promise<Uint8Array> {
    return this.need().exportParquet(options);
  }
  exportXML2003(options?: Parameters<CobaltGridElement<Data>['exportXML2003']>[0]): Promise<string> {
    return this.need().exportXML2003(options);
  }
  exportInBackground(options: Parameters<CobaltGridElement<Data>['exportInBackground']>[0]): ReturnType<CobaltGridElement<Data>['exportInBackground']> {
    return this.need().exportInBackground(options);
  }
  exportAs(format: Parameters<CobaltGridElement<Data>['exportAs']>[0], options?: Parameters<CobaltGridElement<Data>['exportAs']>[1]): Promise<void> {
    return this.need().exportAs(format, options);
  }
  print(options?: Parameters<CobaltGridElement<Data>['print']>[0]): Promise<void> {
    return this.need().print(options);
  }
  importFile(file: Blob, options?: GridImportOptions<Data>): ReturnType<CobaltGridElement<Data>['importFile']> {
    return this.need().importFile(file, options);
  }
  createChart(model: Parameters<CobaltGridElement<Data>['createChart']>[0]): ReturnType<CobaltGridElement<Data>['createChart']> {
    return this.need().createChart(model);
  }
  updateChart(id: string, changes: Parameters<CobaltGridElement<Data>['updateChart']>[1]): Promise<boolean> {
    return this.need().updateChart(id, changes);
  }
  removeChart(id: string): Promise<boolean> {
    return this.need().removeChart(id);
  }
  openChartBuilder(id?: string): Promise<void> {
    return this.need().openChartBuilder(id);
  }
  showPivotRecords(records: Parameters<CobaltGridElement<Data>['showPivotRecords']>[0], title?: string): Promise<void> {
    return this.need().showPivotRecords(records, title);
  }
  addRangeHighlight(highlight: Parameters<CobaltGridElement<Data>['addRangeHighlight']>[0]): Promise<void> {
    return this.need().addRangeHighlight(highlight);
  }
  removeRangeHighlight(id: string): Promise<void> {
    return this.need().removeRangeHighlight(id);
  }
  clearRangeHighlights(): Promise<void> {
    return this.need().clearRangeHighlights();
  }
  showPopup(...args: Parameters<CobaltGridElement<Data>['showPopup']>): ReturnType<CobaltGridElement<Data>['showPopup']> {
    return this.need().showPopup(...args);
  }
  hidePopup(...args: Parameters<CobaltGridElement<Data>['hidePopup']>): ReturnType<CobaltGridElement<Data>['hidePopup']> {
    return this.need().hidePopup(...args);
  }
  setPinnedArea(...args: Parameters<CobaltGridElement<Data>['setPinnedArea']>): ReturnType<CobaltGridElement<Data>['setPinnedArea']> {
    return this.need().setPinnedArea(...args);
  }
  find(...args: Parameters<CobaltGridElement<Data>['find']>): ReturnType<CobaltGridElement<Data>['find']> {
    return this.need().find(...args);
  }
  findNext(...args: Parameters<CobaltGridElement<Data>['findNext']>): ReturnType<CobaltGridElement<Data>['findNext']> {
    return this.need().findNext(...args);
  }
  findPrevious(...args: Parameters<CobaltGridElement<Data>['findPrevious']>): ReturnType<CobaltGridElement<Data>['findPrevious']> {
    return this.need().findPrevious(...args);
  }
  closeFind(...args: Parameters<CobaltGridElement<Data>['closeFind']>): ReturnType<CobaltGridElement<Data>['closeFind']> {
    return this.need().closeFind(...args);
  }
  /** Opens the chat panel. */
  openChat(): Promise<void> {
    return this.need().openChat();
  }
  /** Closes the chat panel. */
  closeChat(): Promise<void> {
    return this.need().closeChat();
  }
  /** Opens a side bar panel by key, or the first one without a key. */
  openSideBar(...args: Parameters<CobaltGridElement<Data>['openSideBar']>): ReturnType<CobaltGridElement<Data>['openSideBar']> {
    return this.need().openSideBar(...args);
  }
  /** Closes the open side bar panel. */
  closeSideBar(): Promise<void> {
    return this.need().closeSideBar();
  }
  /** Resolves to the key of the open side bar panel, or `null`. */
  getSideBarPanel(): Promise<string | null> {
    return this.need().getSideBarPanel();
  }
  /** Opens the developer tools panel, whatever `devtools` is. */
  openDevtools(): Promise<void> {
    return this.need().openDevtools();
  }
  /** Closes the developer tools panel. */
  closeDevtools(): Promise<void> {
    return this.need().closeDevtools();
  }
  loadFromUrl(url: string): Promise<boolean> {
    return this.need().loadFromUrl(url);
  }
  hydrateFromHtmlTable(table: HTMLTableElement): void {
    this.need().hydrateFromHtmlTable(table);
  }
  undo(): void {
    this.need().undo();
  }
  redo(): void {
    this.need().redo();
  }

  /** Attributes can be set before the element is upgraded. */
  private applyAttributes(): void {
    const grid = this.gridRef.nativeElement;
    const self = this as unknown as Record<string, unknown>;
    for (const name of VALUE_ATTRS) {
      const value = self[name];
      if (value === undefined || value === null) grid.removeAttribute(kebab(name));
      else grid.setAttribute(kebab(name), String(value));
    }
    for (const name of FLAG_ATTRS) {
      if (self[name]) grid.setAttribute(kebab(name), '');
      else grid.removeAttribute(kebab(name));
    }
    // A value with the two-way output `<name>Change` subscribed (`[(cellNotes)]`) is controlled: the element proposes a change and the app applies it.
    // `(cobaltCellNotesChange)` alone only reports. Subscribers are read when the inputs change, so one added later by `@if` counts from the next change.
    const outs = this as unknown as Record<string, EventEmitter<unknown>>;
    for (const [name, attr] of CONTROLLED) {
      if (self[name] !== undefined && outs[name + 'Change'].observed) grid.setAttribute(attr, '');
      else grid.removeAttribute(attr);
    }
  }

  private listen(): void {
    const grid = this.gridRef.nativeElement;
    const self = this as unknown as Record<string, EventEmitter<unknown>>;
    for (const [event, output] of OUTPUTS) {
      const listener = (e: Event) => {
        self[output].emit((e as CustomEvent).detail);
        const two = TWO_WAY[event];
        if (two) self[two[0]].emit(((e as CustomEvent).detail as Record<string, unknown>)[two[1]]);
        // Rows the app just passed in are not sent back: that would change a bound value during change detection
        if (!this.settingRows && (event === 'cobalt-cell-edit' || event === 'cobalt-rows-changed' || event === 'cobalt-cells-changed')) this.publishRows();
      };
      grid.addEventListener(event, listener);
      this.listeners.push(() => grid.removeEventListener(event, listener));
    }
  }

  private publishRows(): void {
    const el = this.element;
    if (!el) return;
    this.lastEmitted = el.rows;
    this.rowsChange.emit(el.rows);
  }

  /** Sets the properties that changed. Without `changes`, every one is set. */
  private apply(changes?: SimpleChanges): void {
    const el = this.element;
    if (!el) return;
    const changed = (...names: string[]) => !changes || names.some((n) => n in changes);
    // The engine goes in first. With one, the grid shows its data, so `rows` and `columns` are not applied.
    if (changed('engine') && (this.engine || changes)) el.engine = this.engine;
    const engineOwnsData = Boolean(this.engine);
    if (engineOwnsData && (this.rows || this.columns)) warnOnce('engine-data', 'The `rows` and `columns` inputs are ignored when `engine` is given. The engine holds the data: set it on the engine.');
    if (changed('columns', 'cellTemplates', 'engine') && this.columns && !engineOwnsData) el.columns = this.withTemplates(this.columns);
    // Skip the array that was just emitted through rowsChange. It is already in the grid.
    if (changed('rows', 'engine') && this.rows && !engineOwnsData && this.rows !== this.lastEmitted) {
      this.settingRows = true;
      try {
        el.rows = this.rows;
      } finally {
        this.settingRows = false;
      }
    }
    // Only what differs is set: a source set again loads again, and a prop taken away is undone
    const was = this.setSources;
    if (this.autoMergeColumns !== was.merge) el.autoMergeColumns = this.autoMergeColumns ?? [];
    if (this.serverSide !== was.server) el.serverSide = this.serverSide ?? null;
    if (this.masterDetail !== was.detail) el.masterDetail = this.masterDetail;
    this.setSources = { merge: this.autoMergeColumns, server: this.serverSide, detail: this.masterDetail };
    if (changed('rowOptions') && (this.rowOptions || el.rowOptions)) el.rowOptions = this.rowOptions;
    if (changed('contextMenuItems')) el.contextMenuItems = this.contextMenuItems as never;
    if (changed('columnDragImage')) el.columnDragImage = this.columnDragImage as never;
    if (changed('localeText')) el.localeText = this.localeText;
    if (changed('fileImport')) el.fileImport = this.fileImport ?? false;
    if (changed('onBeforeExport')) el.onBeforeExport = this.onBeforeExport;
    if (changed('onAfterExport')) el.onAfterExport = this.onAfterExport;
    if (changed('swipeActions')) el.swipeActions = this.swipeActions;
    if (changed('onRefresh')) el.onRefresh = this.onRefresh;
    for (const name of PART_PROPS) if (changed(name)) (el as unknown as Record<string, unknown>)[name] = (this as unknown as Record<string, unknown>)[name];
    if (changed('detailTemplate')) this.applyDetail(el);
  }

  /** Columns with a template get `mountCell` and `unmountCell`, so Angular owns what is inside the cell. */
  private withTemplates(columns: ColumnDef<Data>[]): ColumnDef<Data>[] {
    return columns.map((col) => {
      const template = this.cellTemplates[col.key];
      if (!template) return col;
      const owned: ElementColumn<Data> = {
        ...col,
        mountCell: (host, params) => {
          const context: CellContext = { $implicit: params.value, row: params.row.data, params };
          const view = this.cellViews.get(host);
          if (view) {
            // The cell shows new data: the same view is updated
            Object.assign(view.context as object, context);
            view.detectChanges();
            return;
          }
          const created = this.views.createEmbeddedView(template, context);
          created.detectChanges();
          host.replaceChildren(...created.rootNodes);
          this.cellViews.set(host, created);
        },
        unmountCell: (host) => {
          this.cellViews.get(host)?.destroy();
          this.cellViews.delete(host);
        },
      };
      return owned;
    });
  }

  private applyDetail(el: CobaltGridElement<Data>): void {
    const template = this.detailTemplate;
    el.renderDetailRow = template
      ? (row, host) => {
          const view = this.views.createEmbeddedView(template, { $implicit: row.data, gridRow: row });
          view.detectChanges();
          host.replaceChildren(...view.rootNodes);
          return () => view.destroy();
        }
      : null;
  }

  private need(): CobaltGridElement<Data> {
    const el = this.element;
    if (!el) throw new Error('The grid is not ready. It only exists in the browser after the view loads.');
    return el;
  }
}

export default CobaltGridComponent;
