import {
  FORMULA_PENDING,
  FormulaSheet,
  GridEngine,
  exportToCSV,
  exportToJSON,
  shapeExport,
  isTreeAggregateCell,
  isFormulaError,
  getCellValue,
  normalizeNumberText,
  revalidateGridRows,
  validateGridRows,
  type CellAddress,
  type CellChangeSource,
  type CellMutation,
  type CellRange,
  type ArrowExportOptions,
  type BackgroundExportOptions,
  type BackgroundExportResult,
  type CsvExportOptions,
  type ExcelXmlOptions,
  type ParquetExportOptions,
  type ExportKind,
  type ExportShape,
  type JsonExportOptions,
  type PdfExportOptions,
  type XlsxExportOptions,
  type ColumnDef,
  type GridRow,
  type ColumnFilter,
  type GridState,
  type RowId,
  type MasterDetailConfig,
  type ServerDataSource,
  type ValidationResult,
  type AuditGovernanceManager,
  type CorePart,
  preload as corePreload,
} from '@cobalt-grid/core';
import { FORMULA_LOADING } from './loading.js';
import type { GridContext } from './context.js';
import { el } from './dom.js';
import type { EditUi } from './edit-ui.js';
import type { EditController } from './edit.js';
import type { GridImportOptions, GridImportResult } from '@cobalt-grid/core/internal/import-file';
import type { ContextMenuParams, ExportFormat, ExtrasHost, MenuEntry } from './extras-types.js';
import type { Extras } from './extras.js';
import type { RowExtras } from './row-extras.js';
import type { RowExtrasHost, RowOptions } from './row-options.js';
import type { ElementExportEvent, ElementExportFormat, ElementExportOptions, ElementExportShape, ExportMoreHost, ExportSelect } from './export-more.js';
import type { Announcer } from './announce.js';
import { announcePart, cellFeaturesPart, columnExtrasPart, editingPart, exportMorePart, extrasPart, gesturesPart, headerPart, menuPart, pagerPart, rowExtrasPart, rowFeaturesPart, selectionPart, themesPart, toolsPart, lazyPart } from './parts.js';
import { cellsNeeded, rowsNeeded } from './feature-needs.js';
import { PART_ATTRS, PART_METHODS, PART_PROPS } from './ext/triggers.js';
import type { PartHost } from './ext/host.js';
import type { ElementSideBar, PartMethods, PartProps } from './ext/types.js';
import { toBoolean } from '@cobalt-grid/dom/editors/boolean';
import { columnsInGroup } from '@cobalt-grid/core';
import type { HeaderHooks, HeaderTranslate, HeaderView } from '@cobalt-grid/dom/header';
import type { SwipeActions } from '@cobalt-grid/dom/touch';
import { drawStaticHeader } from '@cobalt-grid/dom/header-static';
import { BODY_CSS } from '@cobalt-grid/dom/body-css';
import { HEADER_CSS } from '@cobalt-grid/dom/header-css';
import { computeCenterColumnRange, computeColumnLayout, type ColumnLayout } from '@cobalt-grid/dom/layout';
import { Dirty, type ActionMenuItem, type CellParams, type GridView, type RenderFeature, type ViewOptions } from '@cobalt-grid/dom/internal';
import { createSharedView, ElementSlots } from './shared-body.js';
import type { DragState } from './group-panel.js';
import type { GroupPanel, HeaderNav, HeaderNavHooks } from './chrome.js';
import {
  MAX_VIEWPORT_PX,
  resolveDirection,
  toLogicalScrollLeft,
  toNativeScrollLeft,
  type RowScale,
} from './layout.js';
import { createTranslator, LAZY_LOCALE, type LocaleText, type Translate } from './locale.js';
import type { MenuController } from './menu.js';
import type { Pager } from './pager.js';
import type { ColumnExtras } from './column-extras.js';
import { clampZoom, createLazyEnterpriseHook, exportPart, formulasPart, inferPart, textPart, wheelZoom, ZOOM_MAX, ZOOM_MIN } from '@cobalt-grid/core/internal';
import { columnFilterChanges, groupSnapshot, type GroupSnapshot, groupToggles } from '@cobalt-grid/core/internal/state-changes';
import { copyHtml, copyText } from './selection-copy.js';
import type { SelectionController } from './selection.js';
import { isFormField, normalizeRect } from './selection-util.js';
import { LATE_THEMES, SHADOW_STYLES } from './styles.js';
import { addShadowCss } from './shadow-css.js';

export type WebComponentTheme =
  | 'obsidian'
  | 'auto'
  | 'alpine'
  | 'midnight'
  | 'paper'
  | 'liquid-glass'
  | 'compact-terminal'
  | 'high-contrast';

export type { LocaleText } from './locale.js';
export type { ContextMenuParams, MenuEntry } from './extras-types.js';
export type { PasteResult } from './edit.js';
export type { DetailGridConfig, ExpandIconParams, GroupRowParams, LoadingCellParams, RowOptions } from './row-options.js';

/** A cell of the body, as `getCellAtPoint` finds it */
export interface CellLocation {
  rowId: RowId;
  colKey: string;
  rowIndex: number;
  colIndex: number;
}
export type { ElementExportEvent, ElementExportFormat, ElementExportOptions, ElementExportShape, ElementServerExport, ElementXlsxOptions, ExportSelect } from './export-more.js';
export type { GridImportOptions, GridImportResult, ImportFormat, ImportedWorkbook } from '@cobalt-grid/core/internal/import-file';
export type { SwipeAction, SwipeActions, SwipeActionParams } from '@cobalt-grid/dom/touch';
export type { CellRendererParams, ElementColumn, DetailRenderer, ElementFloatingFilterParams, ElementHeaderButton } from './renderers.js';
import type { CellRendererParams, DetailRenderer, EditingState } from './renderers.js';
export type { CorePart };
export type { PartAttrs, PartMethods, PartProps, CellNotesChangeDetail, ChartChangeDetail, PivotDrillDownDetail, PivotTreeMapClickDetail, ElementEmptyAreaMenu, ElementFocusOutlineParams, ElementPopups, ElementTitleBar, MergeChangeDetail, PopupContent, ElementAlignedGrid, ElementCardParams, ElementCardView, ElementPropertyGrid, PropertyChangeDetail, PropertyOption, PropertySchema, PropertySpec, PropertyType, ElementFindBarParams, ElementTooltipOptions, ElementFloatingFilterRenderParams, PinnedAreaChangeDetail, SlotFn, ElementSideBar, ElementSideBarPanel, ElementSideBarPanelParams, SideBarChangeDetail, ElementGanttView, GanttShiftDetail, GanttScheduleDetail, GanttResizeDetail, GanttLinkDetail, GanttProgressDetail, ElementGanttAllow, ElementKanbanView, ElementKanbanCardParams, ElementCalendarView, ElementBoardAllow, CardMoveDetail, ItemEditDetail, ItemCreateDetail, ItemDeleteDetail } from './ext/types.js';
export type { ChartAggregation, ChartModel, ChartTheme, ChartType } from '@cobalt-grid/core/internal/charts';
export type { ElementBulkAction, ElementBulkActionName, ElementGroupHeaderParams, ElementGroupHeaders, ElementOverlay, ElementOverlayAnchor, ElementValidateFormulaParams } from './ext/types.js';
export type { PasteMode, RangeHighlight } from '@cobalt-grid/dom/selection-tools';
export type { ChatMessage, ChatOptions, ChatReply, ChatToolCall } from '@cobalt-grid/core/internal/lazy';

/** A part of the element: those of core, and the themes other than obsidian, alpine and auto. */
export type ElementPart = CorePart | 'themes';

/** Loads parts before they are needed. With no names it loads them all. Rejects when a part cannot load. */
export async function preload(...parts: ElementPart[]): Promise<void> {
  const core = parts.filter((p): p is CorePart => p !== 'themes');
  const all = parts.length === 0;
  await Promise.all([
    all || core.length > 0 ? corePreload(...core) : undefined,
    all || parts.includes('themes') ? themesPart.preload() : undefined,
  ]);
}

const hostPart = lazyPart(() => import('./ext/host.js'));
const THEME_ROW_HEIGHT: Record<string, number> = { 'compact-terminal': 28 };
const FALLBACK_WIDTH = 960;
const FALLBACK_HEIGHT = 380;
const FALLBACK_HEADER = 38;
/** Centre columns drawn beyond the ones in view */
const COLUMN_OVERSCAN = 3;
/** The header reads the pinned shadows and the drop marks in the direction of the grid. */
const HEADER_DIR_CSS = '.wrap[dir=rtl]{--cg-dir-sign:-1}';
/** The properties that are accessors over the values the lazy parts and the touch code read */
const ACCESSORS = ['swipeActions', 'onRefresh', ...PART_PROPS];
let nextUid = 0;

interface Snapshot {
  sortModel: unknown;
  filters: unknown;
  compoundFilter: unknown;
  pageIndex: number;
  pageSize: number;
  ranges: unknown;
  active: unknown;
  widths: unknown;
  pinned: unknown;
  hidden: unknown;
  order: unknown;
  rowSel: unknown;
  groups: unknown;
  rejectionSeq: number;
  elsewhere: unknown;
}

function firstChangedKey(a: Record<string, unknown>, b: Record<string, unknown>): string | undefined {
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (a[k] !== b[k]) return k;
  return undefined;
}

// On a server there is no HTMLElement. The class still exists, over an empty base, so the
// module can be imported. It is never constructed there and nothing is registered.
const ElementBase = (typeof HTMLElement === 'undefined' ? class {} : HTMLElement) as typeof HTMLElement;

/**
 * Framework-agnostic <cobalt-grid> Custom Element.
 * Works natively in HTMX, Angular, Vue, Svelte, Solid, and plain HTML/JS.
 */
export class CobaltGridElement<T extends Record<string, unknown> = Record<string, unknown>> extends ElementBase {
  public static get observedAttributes(): string[] {
    return ['theme', 'height', 'quick-search', 'pagination', 'page-size', 'editable', 'src', 'floating-filters', 'hide-header', 'row-height', 'locale', 'currency', 'dir', 'zoom', 'zoom-control', 'row-selection', 'formula-bar', 'export-menu', 'undo-buttons', 'context-menu', 'no-fill-handle', 'group-panel', 'pull-to-refresh', 'read-only', 'row-resize', 'undo-column-changes', 'highlight-hovered-column', 'auto-height', 'track-data-mutations', 'aria-label', 'aria-labelledby', ...PART_ATTRS];
  }

  public get hideHeader(): boolean {
    return this.hasAttribute('hide-header');
  }

  public set hideHeader(value: boolean) {
    this.toggleAttribute('hide-header', Boolean(value));
  }

  /** True when no cell can be changed by the user or by code that goes through the grid's edit path. The `read-only` attribute. */
  public get readOnly(): boolean {
    return this.hasAttribute('read-only');
  }

  public set readOnly(value: boolean) {
    this.toggleAttribute('read-only', Boolean(value));
  }

  #shadow: ShadowRoot;
  #engine: GridEngine<T>;
  /** The engine the element made, which it goes back to when `engine` is cleared */
  readonly #own: GridEngine<T>;
  /** Stops the hook that loads the grouping and pivot code, which the element adds to an engine of the app */
  #unhook: (() => void) | null = null;
  #sheet = new FormulaSheet<T>();
  #formulasPending = false;
  #loadFailed: 'formulas' | 'export' | null = null;
  #unsubFormulas: (() => void) | null = null;
  #unsub: (() => void) | null = null;
  #unsubRows: (() => void) | null = null;
  #resizeObserver: ResizeObserver | null = null;
  #dirObserver: MutationObserver | null = null;
  /** Stops watching the elements `aria-labelledby` names */
  #stopName: (() => void) | null = null;
  #rtl = false;
  #editing: EditingState | null = null;
  /** The shared editors and the in-place edits, once the grid has its editing code. Until then an edit opens the element's own editor. */
  #setup: import('./editor-setup.js').EditorSetup<T> | null = null;
  /** The pointer gestures are in the view, which they are from the first time a pointer is over it */
  #gesturesOn = false;
  /** A gesture took the press that is going on, so the cell was selected by it */
  #pressTaken = false;
  /** A press a gesture took, until the click that follows it arrives */
  #pressHit: { ri: number; ci: number } | null = null;
  #pressed: { ri: number; ci: number; x: number; y: number } | null = null;
  #shellMounted = false;
  #inlineRead = false;
  #tr: Translate = createTranslator();
  #localeOverrides: Partial<LocaleText> | undefined;
  readonly #uid = `cg${nextUid++}`;

  /** The values of the properties that switch on the lazy parts, and of `swipeActions` and `onRefresh`, which the touch code reads */
  readonly #pv: { swipeActions?: SwipeActions<T>; onRefresh?: () => void | Promise<unknown> } & Record<string, unknown> = {};
  /** Null until a property or attribute of a lazy part is first set. See ext/host.ts. */
  #ph: PartHost<T> | null = null;
  /** Buttons a row shows when a finger or pen swipes it sideways. Setting it loads the touch code. */
  declare public swipeActions: SwipeActions<T> | undefined;
  /** Called when a finger pulls the grid down at the top and lets go. Setting it loads the touch code. */
  declare public onRefresh: (() => void | Promise<unknown>) | undefined;
  static {
    for (const k of ACCESSORS) {
      Object.defineProperty(this.prototype, k, {
        get(this: CobaltGridElement) {
          return this.#pv[k];
        },
        set(this: CobaltGridElement, v: never) {
          this.#pv[k] = v;
          if (k === 'swipeActions' || k === 'onRefresh') this.#touchAsk();
          else {
            if (k === 'chat' && v && this.#shellMounted) this.#syncEditing();
            if (v || this.#ph) void this.#ask(k);
          }
        },
      });
    }
    for (const k of PART_METHODS) (this.prototype as unknown as Record<string, unknown>)[k] = function (this: CobaltGridElement, ...args: unknown[]) { return this.#ask(k, args); };
  }

  /** Loads the part host the first time something switches a part on, then tells it. Resolves to what a method of a part returns. */
  #ask(name: string, args?: unknown[]): Promise<unknown> {
    if (this.#ph) return this.#ph.ask(name, args);
    return hostPart.load().then((m) => {
      if (!m) return void this.#notify(this.#ctx.t('loadFailed'));
      this.#ph ??= m.createPartHost(this as never, { ctx: this.#ctx, paint: () => this.#paint(), layout: () => this.#colLayout as never, sheet: () => (this.#syncSheet(), this.#sheet), notify: (text) => this.#notify(text), css: (css) => this.#addCss(css), undo: (label, action) => !!this.edit && (this.edit.history.pushAction(label, action), this.#ui?.sync(), true), feat: (f) => { this.#features = [...this.#features, f as never]; this.#view?.update({ features: this.#features }); } });
      return this.#ph.ask(name, args);
    });
  }

  /** Tells the touch gate, which starts the code when this device or these options want it */
  #touchAsk(): void {
    if (this.#view) this.#withSelection((s) => s.touch.ask({ ctx: this.#ctx, hooks: this.#headerHooks, viewport: this.#viewportEl, root: this.#wrapEl, layout: () => this.#colLayout, opts: this.#pv, attr: (n) => this.hasAttribute(n), addCss: (css) => this.#addCss(css) }));
  }

  #wrapEl!: HTMLDivElement;
  #searchInputEl!: HTMLInputElement;
  #clearFiltersBtn!: HTMLButtonElement;
  #columnsBtn!: HTMLButtonElement;
  #exportBtns: HTMLButtonElement[] = [];
  #toolbarEl!: HTMLDivElement;
  #gridEl!: HTMLDivElement;
  #viewportEl!: HTMLDivElement;
  #unwatchSpacing: (() => void) | null = null;
  #overlayEl!: HTMLDivElement;
  #retryBtn!: HTMLButtonElement;
  /** What to say once the row feature has loaded: the last sort or filter change made while it was pending */
  #announceLater: 'sort' | 'filter' | null = null;
  #statusRows!: HTMLSpanElement;
  #statusSelection!: HTMLSpanElement;
  #zoomLevel = 1;
  #drawnZoom = 1;
  #appliedZoom: string | null = null;
  #zoomBox!: HTMLSpanElement;
  #zoomSlider!: HTMLInputElement;
  #zoomReset!: HTMLButtonElement;
  #partNotice!: HTMLElement;
  #partNoticeTimer = 0;
  #partError!: HTMLSpanElement;
  #partErrorText!: HTMLSpanElement;
  #partRetry!: HTMLButtonElement;
  #liveEl!: HTMLDivElement;
  readonly #dragState: DragState = { key: null };
  /** Null until the header part has loaded. Until then the header is drawn as plain markup. */
  #header: HeaderView<T> | null = null;
  /** The element the header view draws into: the view's header host while the view draws the grid, else the element's own */
  #headerEl!: HTMLDivElement;
  #headerFeatureCss = false;
  #headerLoading = false;
  #colLayout: ColumnLayout<T> | null = null;
  readonly #headerHooks: HeaderHooks<T> = {
    openMenu: (col, r) => this.#withMenu((menu) => menu.openColumnMenu(col, { x: this.#rtl ? r.right : r.left, y: r.height ? r.bottom + 2 : r.bottom })),
    startRename: (key) => this.#withX((x) => x.startRename(key)),
    checkAll: (col, checked) => this.#x?.checkAll(col, checked, this.edit),
    startResize: (e, ci) => {
      const lay = this.#colLayout;
      const col = lay?.columns[ci];
      if (!lay || !col) return;
      headerPart.get()?.startColumnResize(e, { engine: this.#engine, col, width: lay.widths[ci], rightPinned: ci >= lay.centerEnd, rtl: this.#rtl, viewport: this.#viewportEl });
    },
    autoSize: (key) => this.#autosize([key]),
    toggleGroupBand: (key, keys) => this.#toggleBand(key, keys),
    draggingColumn: ((d: DragState) => ({
      get current() {
        return d.key;
      },
      set current(v: string | null) {
        d.key = v;
      },
    }))(this.#dragState),
  };
  /** Null until a grid uses a feature of the column extras part, which loads its module */
  #x: ColumnExtras<T> | null = null;
  #colLayoutKey: unknown[] = [];
  /** The shared view that draws the grid. Null until the first draw, and after the element leaves the page. */
  #view: GridView<T> | null = null;
  #slots: ElementSlots<T> | null = null;
  /** The features the view has: the row ones and the cell ones, once their parts have loaded for a grid that uses them */
  #features: Array<RenderFeature<T>> = [];
  #featureCss = { rows: false, cells: false };
  #featuresFailed = { rows: false, cells: false };
  #rowOpts: RowOptions<T> | null = null;
  #rx: RowExtras<T> | null = null;
  readonly #viewGestures: never[] = [];
  #groupPanel: GroupPanel<T> | null = null;
  #headerNav: HeaderNav<T> | null = null;
  readonly #parts = {
    renderers: lazyPart(() => import('./renderers.js')),
    chrome: lazyPart(() => import('./chrome.js')),
  };
  #chromeAsked = false;
  /** Works out the spans of the cells, which is a part. Made with the part. */
  #spanCache: import('./cell-features.js').SpanCache<T> | null = null;
  #autoMerge: string[] = [];
  #detailRenderer: DetailRenderer<T> | null = null;
  #cellRenderer: ((params: CellRendererParams<T>) => string | Node | null | undefined) | null = null;
  #detailConfig: Partial<MasterDetailConfig<T>> | undefined;
  #serverSource: ServerDataSource<T> | null = null;
  #collapsedBands: Record<string, boolean> = {};
  /** Null until pagination is first turned on, which loads its module */
  #pager: Pager<T> | null = null;
  #pagerAsked = false;
  #pagerEl!: HTMLDivElement;
  /** Null until the first menu opens, which loads its module */
  #menu: MenuController<T> | null = null;
  #extrasPending = false;
  #extrasWaiting: Array<(extras: Extras<T>) => void> = [];
  #menuWaiting: Array<(menu: MenuController<T>) => void> = [];
  #menuPending = false;
  /** A scroll asked for before the grid had drawn, which goes ahead once it has */
  #pendingScroll: { rowIndex: number; colIndex?: number } | null = null;
  /** Null until the selection module has loaded, which starts as the grid is drawn */
  #selection: SelectionController<T> | null = null;
  #selectionWaiting: Array<(selection: SelectionController<T>) => void> = [];
  private edit: EditController<T> | null = null;
  #ui: EditUi<T> | null = null;
  #editPending = false;
  #actionsEl!: HTMLDivElement;
  #statusEl!: HTMLDivElement;
  #extras: Extras<T> | null = null;
  #menuItems: ((params: ContextMenuParams<T>, defaults: MenuEntry[]) => MenuEntry[]) | undefined;
  #editableFor: { columns: unknown; any: boolean } = { columns: null, any: false };

  #lastWidth = -1;
  /** The size of the viewport the shared view was last given */
  #sizeSeen = { width: -1, height: -1 };
  #prev: Snapshot | null = null;
  #appliedRowHeight = 0;
  readonly #measure: { canvas: HTMLCanvasElement | null } = { canvas: null };

  readonly #ctx: GridContext<T>;

  constructor() {
    super();
    this.#shadow = this.attachShadow({ mode: 'open' });
    this.#engine = this.#own = new GridEngine<T>({ columns: [], rows: [] });
    this.#engine.registerPipelineHook(createLazyEnterpriseHook<T>());
    this.#ctx = {
      engine: this.#engine,
      t: (key, vars) => this.#tr(key, vars),
      num: (n, options) => n.toLocaleString(this.getAttribute('locale') || undefined, options),
      emit: (name, detail) => this.#emit(name, detail),
      evaluateCell: (r, c) => this.#evaluateCell(r, c),
      copyCell: (r, c) => this.#copyCell(r, c),
      isEditable: (col, row) => this.#isEditable(col, row),
      focusGrid: () => this.#focusGrid(),
      isRtl: () => this.#rtl,
    };
  }

  public connectedCallback(): void {
    // A property set before the element was defined sits on the instance and hides the accessor
    let preset = false;
    for (const name of ['engine', 'columns', 'rows', 'localeText', 'zoom', 'serverSide', 'renderDetailRow', 'cellRenderer', 'masterDetail', 'autoMergeColumns', 'contextMenuItems', 'selectedRowIds', 'rowOptions', ...ACCESSORS]) {
      if (Object.prototype.hasOwnProperty.call(this, name)) {
        const value = (this as Record<string, unknown>)[name];
        delete (this as Record<string, unknown>)[name];
        (this as Record<string, unknown>)[name] = value;
        if (name === 'columns' || name === 'rows') preset = true;
      }
    }
    this.#hook();
    this.#watch();
    this.#unsubFormulas = formulasPart.subscribe(() => this.#onFormulasPart());
    // It may have loaded or failed while the element was out of the page
    this.#onFormulasPart();

    // HTMX / Progressive Enhancement: hydrate declarative child <table> if present
    const childTable = this.querySelector('table');
    if (childTable && this.#engine.getState().columns.length === 0) {
      this.hydrateFromHtmlTable(childTable);
      childTable.style.display = 'none';
    }

    // Hydrate from <script type="application/json"> if present. Once only: a move in the page must not undo edits.
    let inlineError: unknown;
    // Columns or rows set before the element was defined win over the inline JSON
    if (preset) this.#inlineRead = true;
    const jsonScript = this.#inlineRead ? null : this.querySelector('script[type="application/json"]');
    if (jsonScript && jsonScript.textContent) {
      this.#inlineRead = true;
      try {
        const parsed = JSON.parse(jsonScript.textContent);
        if (Array.isArray(parsed.columns)) this.#engine.setColumns(parsed.columns);
        if (Array.isArray(parsed.rows)) this.#engine.setRows(parsed.rows);
        this.#bindLoaded();
      } catch (err) {
        inlineError = err;
      }
    }

    this.#syncAttributes();
    this.#watchName();
    this.#render();
    // A property set just after the element was added, such as `columnDragImage`, is read once the code that set it has finished
    queueMicrotask(() => this.#syncX(this.#engine.getState()));
    // It may have loaded while the element was out of the page
    if (!this.#rendererCss) this.#onRenderers();
    if (typeof MutationObserver !== 'undefined') {
      // An ancestor's dir can change without any attribute on the element changing
      this.#dirObserver = new MutationObserver(() => {
        if (this.#updateDirection()) this.#render();
      });
      this.#dirObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['dir'], subtree: true });
    }
    if (inlineError !== undefined) this.#failLoad(inlineError, null);

    if (typeof ResizeObserver !== 'undefined') {
      this.#resizeObserver = new ResizeObserver(() => this.#paint());
      this.#resizeObserver.observe(this.#viewportEl);
      this.#unwatchSpacing = headerPart.get()?.watchSpacing(this.#viewportEl) ?? null;
    }

    const src = this.getAttribute('src');
    if (src && src !== this.#loadedSrc) {
      this.loadFromUrl(src);
    }
  }

  /** Adds the hook that loads the grouping and pivot code to an engine of the app, once */
  #hook(): void {
    if (this.#engine !== this.#own && !this.#unhook) this.#unhook = this.#engine.registerPipelineHook(createLazyEnterpriseHook<T>());
  }

  /** Follows the engine, and the rows it adds and removes */
  #watch(): void {
    this.#unsub = this.#engine.subscribe(() => this.#render());
    this.#unsubRows = this.#engine.onRowsChanged((event) => {
      // Formulas on new rows are bound now, so a later insert above them cannot shift what they read
      for (const { oldId, newId } of event.replaced) this.#sheet.alias(oldId, newId);
      this.edit?.onRowsChanged(event);
      if (event.added.length > 0) {
        const s = this.#engine.getState();
        this.#sheet.setData(s.rawRows, s.columns);
        this.#sheet.bindLoaded(event.added.map((a) => a.row));
        this.#runValidation(event.added.map((a) => a.row.id));
      }
      this.#emit('cobalt-rows-changed', { ...event });
    });
  }

  public disconnectedCallback(): void {
    this.#unsub?.();
    this.#unsub = null;
    this.#unsubRows?.();
    this.#unsubRows = null;
    this.#unsubFormulas?.();
    this.#unsubFormulas = null;
    this.#unhook?.();
    this.#unhook = null;
    this.#resizeObserver?.disconnect();
    this.#resizeObserver = null;
    this.#unwatchSpacing?.();
    this.#unwatchSpacing = null;
    this.#dirObserver?.disconnect();
    this.#dirObserver = null;
    this.#stopName?.();
    this.#stopName = null;
    this.#selection?.touch.stop();
    this.#ph?.stop();
    if (this.#shellMounted) {
      this.#dropView();
      this.#menu?.close(false);
      this.#ui?.destroy();
    }
  }

  public attributeChangedCallback(name: string, oldVal: string | null, newVal: string | null): void {
    if (oldVal === newVal) return;
    if (name === 'src' && newVal) {
      // Attributes set in markup fire before connectedCallback; load only once connected
      if (this.isConnected && newVal !== this.#loadedSrc) this.loadFromUrl(newVal);
      return;
    }
    this.#syncAttributes();
    if (name === 'aria-labelledby') this.#watchName();
    if (name === 'theme' && this.#shellMounted) {
      this.#loadTheme();
      this.#askMarks();
    }
    if (PART_ATTRS.includes(name)) void this.#ask(name);
    this.#render();
  }

  /** The name of the grid: `aria-label`, or the text of the elements `aria-labelledby` names once the code that reads them has loaded */
  #gridName(): string | undefined {
    const m = this.hasAttribute('aria-labelledby') ? announcePart.get() : null;
    return (m ? m.gridName(this) : this.getAttribute('aria-label')) || undefined;
  }

  /** Follows the elements `aria-labelledby` names, and draws the grid again with their text */
  #watchName(): void {
    this.#stopName?.();
    this.#stopName = null;
    if (this.hasAttribute('aria-labelledby')) {
      void announcePart.load().then((m) => {
        if (m && this.isConnected) this.#stopName = m.watchName(this, () => this.#paint());
        this.#paint();
      });
    }
  }

  #appliedFormat = '|';
  #appliedQs: string | null = null;
  #appliedReadOnly = false;
  #appliedPagination = '';

  /** The element's `dir`, else the direction it inherits. Returns true when it changed. */
  #updateDirection(): boolean {
    let inherited: string | null = null;
    const own = this.getAttribute('dir');
    if (own !== 'rtl' && own !== 'ltr') {
      const up = this.parentElement;
      inherited = up?.closest('[dir="rtl"],[dir="ltr"]')?.getAttribute('dir') ?? (up ? getComputedStyle(up).direction : null);
    }
    const rtl = resolveDirection(own, inherited) === 'rtl';
    if (rtl === this.#rtl) return false;
    this.#rtl = rtl;
    if (this.#shellMounted) {
      this.#wrapEl.setAttribute('dir', rtl ? 'rtl' : 'ltr');
      this.#viewportEl.scrollLeft = 0;
    }
    return true;
  }

  #syncAttributes(): void {
    this.#updateDirection();
    const locale = this.getAttribute('locale') ?? undefined;
    const currency = this.getAttribute('currency') ?? undefined;
    const format = `${locale ?? ''}|${currency ?? ''}`;
    if (format !== this.#appliedFormat) {
      this.#appliedFormat = format;
      if (this.#engine === this.#own || locale || currency) this.#engine.setFormat({ locale, currency });
    }
    // Apply an attribute only when it changed, so runtime state is not reverted
    const readOnly = this.hasAttribute('read-only');
    if (readOnly !== this.#appliedReadOnly) this.#engine.setReadOnly((this.#appliedReadOnly = readOnly));
    if (this.#engine === this.#own || this.hasAttribute('track-data-mutations')) this.#engine.setTrackDataMutations(this.hasAttribute('track-data-mutations'));
    const qs = this.getAttribute('quick-search');
    if (qs !== this.#appliedQs) {
      this.#appliedQs = qs;
      if (qs !== null && qs !== this.#engine.getState().quickSearch) {
        this.#engine.setQuickSearch(qs);
      }
    }
    const pag = this.hasAttribute('pagination');
    const pageSize = Number(this.getAttribute('page-size')) || 50;
    const pagKey = `${pag}:${pageSize}`;
    if (pagKey !== this.#appliedPagination) {
      // An engine of the app keeps its own paging until an attribute asks for it
      const keep = this.#engine !== this.#own && !pag && !this.hasAttribute('page-size') && this.#appliedPagination === '';
      this.#appliedPagination = pagKey;
      const curPag = this.#engine.getState().pagination;
      if (!keep && (curPag.enabled !== pag || curPag.pageSize !== pageSize)) {
        this.#engine.setPagination({ enabled: pag, pageSize });
      }
    }
    const zoom = this.getAttribute('zoom');
    if (zoom !== this.#appliedZoom) {
      this.#appliedZoom = zoom;
      this.#zoomLevel = zoom === null ? 1 : clampZoom(parseFloat(zoom));
    }
    this.#drawZoom();
    const rowHeight = Number(this.getAttribute('row-height')) || THEME_ROW_HEIGHT[this.getAttribute('theme') ?? ''] || 36;
    if (rowHeight !== this.#appliedRowHeight) {
      const keep = this.#engine !== this.#own && !this.hasAttribute('row-height') && !THEME_ROW_HEIGHT[this.getAttribute('theme') ?? ''] && this.#appliedRowHeight === 0;
      this.#appliedRowHeight = rowHeight;
      if (!keep) this.#engine.setDefaultRowHeight(rowHeight);
    }
  }

  /** Parses a server-rendered HTML <table> (ideal for HTMX!) into Cobalt Grid columns & rows. */
  public hydrateFromHtmlTable(table: HTMLTableElement): void {
    const editable = this.hasAttribute('editable');
    const locale = this.getAttribute('locale') ?? undefined;
    const headerCells = Array.from(table.querySelectorAll('thead th, tr:first-child th'));
    const used = new Set<string>();
    const columns: ColumnDef<T>[] = headerCells.map((th, i) => {
      const title = th.textContent?.trim() || this.#tr('defaultColumnTitle', { n: i + 1 });
      const base =
        th.getAttribute('data-key') ||
        title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_|_$/g, '') ||
        `col_${i}`;
      // Two headers such as "Q1 $" and "Q1 %" must not share a key, or one column's data is lost
      let key = base;
      for (let n = 2; used.has(key); n++) key = `${base}_${n}`;
      used.add(key);
      const dataType = (th.getAttribute('data-type') as ColumnDef<T>['dataType']) || 'text';
      return { key, title, dataType, sortable: true, filterable: true, editable };
    });

    const bodyRows = Array.from(table.querySelectorAll('tbody tr')).filter((tr) => tr.querySelector('td'));
    const rows = bodyRows.map((tr, rIdx) => {
      const cells = Array.from(tr.querySelectorAll('td'));
      const rec: Record<string, unknown> = {
        id: tr.getAttribute('data-id') ?? `row-${rIdx + 1}`,
      };
      columns.forEach((col, cIdx) => {
        const text = cells[cIdx]?.textContent?.trim() ?? '';
        if (text !== '' && (col.dataType === 'number' || col.dataType === 'currency')) {
          const plain = normalizeNumberText(text.replace(/[$\u20ac\u00a3\u00a5\s]/g, ''), locale);
          const n = Number(plain.replace(/,/g, ''));
          rec[col.key] = Number.isNaN(n) ? text : n;
        } else {
          rec[col.key] = text;
        }
      });
      return rec as T;
    });

    if (columns.length > 0) this.#engine.setColumns(columns);
    if (rows.length > 0) this.#engine.setRows(rows);
    this.#bindLoaded();
  }

  #loadedSrc: string | null = null;
  #autoColumns = false;

  #loadToken = 0;
  #lastLoadError: Error | null = null;

  /** Why the last load failed, or null. A failed load keeps the rows already shown. */
  public get loadError(): Error | null {
    return this.#lastLoadError;
  }

  #failLoad(err: unknown, url: string | null): void {
    const error = err instanceof Error ? err : new Error(String(err));
    this.#lastLoadError = error;
    if (this.#shellMounted) {
      this.#render();
      this.#liveEl.textContent = this.#tr('loadError');
    }
    this.#emit('cobalt-load-error', { url, error, message: error.message });
  }

  /**
   * Loads rows from a URL. Resolves true when they are in the grid. On any failure it resolves
   * false, raises `cobalt-load-error`, sets `loadError` and shows a message in the grid.
   */
  public async loadFromUrl(url: string): Promise<boolean> {
    this.#loadedSrc = url;
    const token = ++this.#loadToken;
    try {
      const res = await fetch(url);
      if (res.ok === false) throw new Error(`The server answered ${res.status}`);
      const data = await res.json();
      // A newer load has started, so this answer is out of date
      if (token !== this.#loadToken) return false;
      if (Array.isArray(data)) {
        if (data.length > 0 && (this.#autoColumns || this.#engine.getState().columns.length === 0)) {
          const editable = this.hasAttribute('editable');
          const infer = await inferPart.load();
          // A newer load started while the code arrived
          if (token !== this.#loadToken) return false;
          const cols = infer.inferColumnsFromRows<T>(data, {
            defaults: { sortable: true, filterable: true, editable },
          });
          this.#engine.setColumns(cols);
          this.#autoColumns = true;
        }
        this.#engine.setRows(data);
      } else if (data && Array.isArray(data.rows)) {
        if (Array.isArray(data.columns)) {
          this.#engine.setColumns(data.columns);
          this.#autoColumns = false;
        }
        this.#engine.setRows(data.rows);
      } else {
        throw new Error('Expected an array of rows, or an object with a rows array');
      }
      this.#lastLoadError = null;
      this.#runValidation();
      if (this.#shellMounted) this.#render();
      this.#emit('cobalt-load', { url, rowCount: this.#engine.getState().rawRows.length });
      return true;
    } catch (err) {
      if (token !== this.#loadToken) return false;
      // So that setting the same address again tries again
      this.#loadedSrc = null;
      this.#failLoad(err, url);
      return false;
    }
  }

  // ==================== PUBLIC JS / FRAMEWORK API ====================

  public get gridEngine(): GridEngine<T> {
    return this.#engine;
  }

  /**
   * The engine the grid shows. Set one you made to draw it here, such as a view from `createTransposedView`. Set `null`
   * to go back to the engine the element made. The element never destroys an engine it was given.
   */
  public get engine(): GridEngine<T> {
    return this.#engine;
  }

  public set engine(next: GridEngine<T> | null | undefined) {
    const to = next ?? this.#own;
    if (to === this.#engine) return;
    const on = this.#unsub !== null;
    // The hook goes first, so a throw leaves the element as it was
    const hook = on && to !== this.#own ? to.registerPipelineHook(createLazyEnterpriseHook<T>()) : null;
    if (on) {
      this.#unsub?.();
      this.#unsubRows?.();
      this.#dropView();
    }
    // What the old engine's editing and parts built is made again for the new one
    this.#ui?.destroy();
    this.#extras?.destroy();
    this.#setup?.drop();
    this.#ui = this.#extras = this.#setup = this.edit = this.#rx = null;
    this.#editing = null;
    this.#ph?.reset();
    this.#unhook?.();
    this.#unhook = hook;
    // A fetch of `src` still in flight must not land in the new engine
    this.#loadToken++;
    this.#loadedSrc = null;
    // Formulas bound to the old engine's rows are dropped
    this.#sheet = new FormulaSheet<T>();
    this.#engine = this.#ctx.engine = to;
    this.#showColumns = null;
    this.#showSeen.clear();
    this.#appliedFormat = '|';
    this.#appliedReadOnly = false;
    this.#appliedQs = null;
    this.#appliedPagination = '';
    this.#appliedRowHeight = 0;
    if (!on) return;
    this.#watch();
    this.#bindLoaded();
    this.#syncAttributes();
    this.#syncEditing();
    this.#render();
  }

  /** The log of what the user did in the grid: edits, paste, fill, clear, undo, redo and row changes. Null until the editing code has loaded. */
  public get audit(): AuditGovernanceManager | null {
    return this.edit?.audit ?? null;
  }

  /** How large the sheet is drawn, from `0.5` to `2`. Toolbars and menus keep their size. */
  public get zoom(): number {
    return this.#zoomLevel;
  }

  public set zoom(zoom: number) {
    const next = clampZoom(zoom);
    const moved = next !== this.#zoomLevel;
    this.#zoomLevel = next;
    this.#drawZoom();
    if (moved) this.#emit('cobalt-zoom-change', { zoom: next });
  }

  public set columns(cols: ColumnDef<T>[]) {
    this.#autoColumns = false;
    this.#engine.setColumns(cols);
    this.#bindLoaded();
  }

  public get columns(): ColumnDef<T>[] {
    return this.#engine.getState().columns;
  }

  public set rows(rows: Array<T | GridRow<T>>) {
    this.#engine.setRows(rows);
    this.#bindLoaded();
  }

  public get rows(): GridRow<T>[] {
    return this.#engine.getState().rawRows;
  }

  /**
   * Draws the panel of an expanded master-detail row into `el`. It may return text or a node to place there, or
   * a function that cleans up when the panel is recycled. Setting it turns master-detail on.
   */
  public set renderDetailRow(fn: DetailRenderer<T> | null | undefined) {
    this.#detailRenderer = fn ?? null;
    if (this.#detailConfig?.enabled === undefined) this.#engine.setMasterDetail({ ...this.#detailConfig, enabled: this.#detailRenderer !== null });
    if (this.#shellMounted) {
      // The panels on show are drawn again, and the rows are asked again whether the app draws them
      this.#slots?.redrawPanels();
      this.#view?.invalidate(Dirty.OPTIONS | Dirty.DATA | Dirty.ROWS | Dirty.COLUMNS);
      this.#paint();
    }
  }

  public get renderDetailRow(): DetailRenderer<T> | null {
    return this.#detailRenderer;
  }

  /**
   * Draws every cell that has no `renderCell` or `mountCell` of its own, as the React grid's `renderCell` does. It returns text, a node to
   * place, or null for an empty cell. Undefined shows the cell's text. It is called again each time the cell is drawn, and for totals rows.
   */
  public set cellRenderer(fn: ((params: CellRendererParams<T>) => string | Node | null | undefined) | null | undefined) {
    this.#cellRenderer = fn ?? null;
    this.#view?.update({ renderCell: this.#cellRenderer ? this.#drawCell : undefined });
    // The function the view holds is the same one when the app swaps renderers, so the cells are asked again
    if (this.#shellMounted) {
      this.#view?.invalidate(Dirty.OPTIONS | Dirty.DATA);
      this.#paint();
    }
  }

  public get cellRenderer(): ((params: CellRendererParams<T>) => string | Node | null | undefined) | null {
    return this.#cellRenderer;
  }

  /** What the view calls for a cell when the app set `cellRenderer`: the text of the cell when the renderer has no answer, and in a group row */
  readonly #drawCell = (p: CellParams<T>): string | Node | null => {
    const out = p.row.kind === 'group' ? undefined : this.#cellRenderer?.(p);
    return out === undefined ? p.formattedValue : out;
  };

  /** Master-detail settings: `enabled`, `detailHeight` and `isRowMaster`, as the React grid's `masterDetail`. */
  public set masterDetail(config: Partial<MasterDetailConfig<T>> | undefined) {
    this.#detailConfig = config;
    this.#engine.setMasterDetail({ enabled: this.#detailRenderer !== null, ...config });
  }

  public get masterDetail(): Partial<MasterDetailConfig<T>> | undefined {
    return this.#detailConfig;
  }

  /**
   * The row options: `frozenRows`, `stickyGroupRows`, `rowCaption`, `onLoadMore`, `draftRow`, `enableRowDrag`,
   * `renderGroupRow` and the rest of the row features. They have the names of the React grid's props. Their code loads on first use.
   */
  public set rowOptions(options: RowOptions<T> | undefined) {
    this.#rowOpts = options ?? null;
    if (this.#shellMounted) this.#paint();
  }

  public get rowOptions(): RowOptions<T> | null {
    return this.#rowOpts;
  }

  /** Columns, by key, whose equal neighbouring cells are drawn as one tall cell. */
  public set autoMergeColumns(keys: string[] | undefined) {
    this.#autoMerge = keys ?? [];
    if (this.#shellMounted) this.#paint();
  }

  public get autoMergeColumns(): string[] {
    return this.#autoMerge;
  }

  /**
   * A server-side data source. The element asks it for blocks of rows as the user scrolls and shows skeleton
   * rows until they arrive. Set it before or after the element is in the page. `null` goes back to `rows`.
   */
  public set serverSide(source: ServerDataSource<T> | null | undefined) {
    this.#serverSource = source ?? null;
    this.#engine.setServerSide(this.#serverSource);
  }

  public get serverSide(): ServerDataSource<T> | null {
    return this.#serverSource;
  }

  /** Overrides for the grid's text. Accepts the same keys as the React grid's `localeText`. */
  public set localeText(overrides: Partial<LocaleText> | undefined) {
    this.#localeOverrides = overrides;
    this.#setTranslator(overrides);
    // A split language pack has its lazy half in a separate file. It is loaded now and put under the pack's own strings.
    (overrides as { [LAZY_LOCALE]?: () => Promise<Partial<LocaleText>> } | undefined)?.[LAZY_LOCALE]?.().then(
      (half) => this.#localeOverrides === overrides && this.#setTranslator({ ...half, ...overrides }),
      () => undefined
    );
  }

  #setTranslator(texts: Partial<LocaleText> | undefined): void {
    this.#tr = createTranslator(texts);
    if (this.#shellMounted) {
      // The view keeps the cells it has drawn while their keys stay the same, and their strings are not in the keys. It is made again.
      const vp = this.#viewportEl;
      const { scrollTop, scrollLeft } = vp;
      const had = this.#view !== null;
      this.#dropView();
      this.#applyLocale();
      this.#render();
      if (had && this.#view) {
        vp.scrollTop = scrollTop;
        vp.scrollLeft = scrollLeft;
        this.#scrolled();
      }
    }
  }

  public get localeText(): Partial<LocaleText> | undefined {
    return this.#localeOverrides;
  }

  public setQuickSearch(query: string): void {
    this.#engine.setQuickSearch(query);
    this.#emit('cobalt-filter-change', {
      quickSearch: query,
      filters: this.#engine.getState().filters,
    });
  }

  /** CSV text. Formatted values by default. `skipRow` and `processCell` shape the file. */
  public exportCSV(options: CsvExportOptions & ExportShape<T> = {}): string {
    const { rows, columns } = this.#shapedExport('csv', options);
    return exportToCSV(rows, columns, { ...options, formatted: options.formatted ?? true });
  }

  public exportJSON(options: JsonExportOptions & ExportShape<T> = {}): string {
    const { rows, columns } = this.#shapedExport('json', options);
    return exportToJSON(rows, columns, options);
  }

  /** Runs `fn` with the module of the exports and the file import, which loads the first time. Rejects if it cannot. */
  #more<R>(fn: (m: NonNullable<ReturnType<typeof exportMorePart.get>>, host: ExportMoreHost<T>) => R | Promise<R>, rowsFirst = true): Promise<R> {
    const loaded = exportMorePart.load();
    // The rows of a filter or sort that has not been applied yet are not the rows to write
    const rows = rowsFirst && (this.#engine.isLoadingParts() || this.#engine.getPartError()) ? this.#engine.ready() : undefined;
    return Promise.all([loaded, rows]).then(([m]) => fn(m!, { el: this, shaped: (f, o) => this.#shapedExport(f, o), notify: (text) => this.#notify(text) }));
  }

  // The methods that call the module of the exports. They are made in one loop, so each costs a name and no code.
  static {
    for (const name of ['exportJSONL', 'exportArrow', 'exportParquet', 'exportXML2003', 'exportInBackground', 'exportAs', 'print', 'importFile', 'exportXLSX', 'exportPDF'] as const) {
      (this.prototype as unknown as Record<string, unknown>)[name] = function (this: CobaltGridElement, ...args: unknown[]) {
        return this.#more((m, h) => (m.api[name] as (...a: unknown[]) => unknown)(h, ...args), name !== 'importFile');
      };
    }
  }

  /** Called before an export from `exportAs`, `print`, the buttons or the export menu. Return `false` to stop it. */
  declare public onBeforeExport?: (event: ElementExportEvent<T>) => boolean | void;

  /** Called after such an export has been written. */
  declare public onAfterExport?: (event: ElementExportEvent<T>) => void;

  /** Loads the Excel writer first if it has not loaded. Rejects if it cannot. */
  declare public exportXLSX: (options?: XlsxExportOptions<T> & ElementExportShape<T>) => Promise<Uint8Array>;

  /** Loads the PDF writer first if it has not loaded. Rejects if it cannot. */
  declare public exportPDF: (options?: PdfExportOptions<T> & ElementExportShape<T>) => Promise<Uint8Array>;

  /** JSON Lines text, one record on each line. Loads the writer first. */
  declare public exportJSONL: (options?: ElementExportShape<T>) => Promise<string>;

  /** An Arrow file. `options` is `ArrowExportOptions` plus the shaping options. */
  declare public exportArrow: (options?: ArrowExportOptions & ElementExportShape<T>) => Promise<Uint8Array>;

  /** A Parquet file. `options` is `ParquetExportOptions` plus the shaping options. */
  declare public exportParquet: (options?: ParquetExportOptions & ElementExportShape<T>) => Promise<Uint8Array>;

  /** Excel XML, the XML Spreadsheet 2003 format, as text. */
  declare public exportXML2003: (options?: ExcelXmlOptions & ElementExportShape<T>) => Promise<string>;

  /** Writes a file in chunks or on a worker, so the page keeps moving. See `exportInBackground` in core. */
  declare public exportInBackground: (options: Partial<BackgroundExportOptions> & { format: BackgroundExportOptions['format'] } & ElementExportShape<T>) => Promise<BackgroundExportResult>;

  /** Writes a file and downloads it, as an export button does, with `onBeforeExport` and `onAfterExport`. */
  declare public exportAs: (format: ElementExportFormat, options?: ElementExportOptions<T> & Record<string, unknown>) => Promise<void>;

  /** Opens the browser's print dialog for the rows and columns on show, as a plain table. */
  declare public print: (options?: ElementExportShape<T> & { title?: string }) => Promise<void>;

  /** Reads a CSV, TSV, JSON, XLSX or other file into the rows, in one undo step. Raises `cobalt-import`. */
  declare public importFile: (file: Blob, options?: GridImportOptions<T>) => Promise<GridImportResult<T>>;

  // The properties and methods of the lazy parts, which ext/triggers.ts names. Their types are in ext/types.ts.
  declare public fileImport: PartProps<T>['fileImport'];
  declare public conditionalFormats: PartProps<T>['conditionalFormats'];
  declare public colourScales: PartProps<T>['colourScales'];
  declare public cellNotes: PartProps<T>['cellNotes'];
  declare public cellMerges: PartProps<T>['cellMerges'];
  declare public titleBar: PartProps<T>['titleBar'];
  declare public popups: PartProps<T>['popups'];
  declare public emptyAreaMenu: PartProps<T>['emptyAreaMenu'];
  declare public sortTypes: PartProps<T>['sortTypes'];
  declare public postSort: PartProps<T>['postSort'];
  declare public sortWorker: PartProps<T>['sortWorker'];
  declare public naturalLanguageFilter: PartProps<T>['naturalLanguageFilter'];
  declare public aiSampleRows: PartProps<T>['aiSampleRows'];
  declare public aiTimeoutMs: PartProps<T>['aiTimeoutMs'];
  declare public enableVoiceInput: PartProps<T>['enableVoiceInput'];
  declare public renderFocusOutline: PartProps<T>['renderFocusOutline'];
  declare public chartModels: PartProps<T>['chartModels'];
  declare public showPopup: PartMethods['showPopup'];
  declare public hidePopup: PartMethods['hidePopup'];
  declare public createChart: PartMethods['createChart'];
  declare public updateChart: PartMethods['updateChart'];
  declare public removeChart: PartMethods['removeChart'];
  declare public openChartBuilder: PartMethods['openChartBuilder'];
  declare public showPivotRecords: PartMethods['showPivotRecords'];
  declare public renderFloatingFilter: PartProps<T>['renderFloatingFilter'];
  declare public pinnedMaxWidth: PartProps<T>['pinnedMaxWidth'];
  declare public renderFindBar: PartProps<T>['renderFindBar'];
  declare public searchOptions: PartProps<T>['searchOptions'];
  declare public tooltips: PartProps<T>['tooltips'];
  declare public setPinnedArea: PartMethods['setPinnedArea'];
  declare public find: PartMethods['find'];
  // Written out, since the name of a string of the language text may not be quoted in the first load
  declare public findNext: () => Promise<void>;
  declare public findPrevious: PartMethods['findPrevious'];
  declare public closeFind: PartMethods['closeFind'];
  declare public rangeHighlights: PartProps<T>['rangeHighlights'];
  declare public rangeHandle: PartProps<T>['rangeHandle'];
  declare public copyOutline: PartProps<T>['copyOutline'];
  declare public pasteMode: PartProps<T>['pasteMode'];
  declare public pasteKey: PartProps<T>['pasteKey'];
  declare public pasteSkipBlanks: PartProps<T>['pasteSkipBlanks'];
  declare public bulkActions: PartProps<T>['bulkActions'];
  declare public previewChanges: PartProps<T>['previewChanges'];
  declare public clipboardJson: PartProps<T>['clipboardJson'];
  declare public groupHeaders: PartProps<T>['groupHeaders'];
  declare public overlays: PartProps<T>['overlays'];
  declare public namedRanges: PartProps<T>['namedRanges'];
  declare public validateFormula: PartProps<T>['validateFormula'];
  declare public formulaHelp: PartProps<T>['formulaHelp'];
  declare public addRangeHighlight: PartMethods['addRangeHighlight'];
  declare public removeRangeHighlight: PartMethods['removeRangeHighlight'];
  declare public clearRangeHighlights: PartMethods['clearRangeHighlights'];
  declare public cardView: PartProps<T>['cardView'];
  declare public alignedGrids: PartProps<T>['alignedGrids'];
  declare public chat: PartProps<T>['chat'];
  declare public propertyGrid: PartProps<T>['propertyGrid'];
  declare public openChat: PartMethods['openChat'];
  declare public closeChat: PartMethods['closeChat'];
  declare public sideBar: boolean | ElementSideBar<T> | undefined;
  declare public kanbanView: PartProps<T>['kanbanView'];
  declare public calendarView: PartProps<T>['calendarView'];
  declare public devtools: PartProps<T>['devtools'];
  declare public openDevtools: PartMethods['openDevtools'];
  declare public closeDevtools: PartMethods['closeDevtools'];
  declare public openSideBar: PartMethods['openSideBar'];
  declare public closeSideBar: PartMethods['closeSideBar'];
  declare public getSideBarPanel: PartMethods['getSideBarPanel'];
  declare public ganttView: PartProps<T>['ganttView'];

  /** The selected range as tab-separated text, as Copy puts it on the clipboard. Empty when nothing is selected. */
  public copySelection(includeHeaders = false): string {
    this.#mountShell();
    const range = this.#engine.getState().selectionRanges.at(-1);
    return range ? copyText(this.#ctx, range, includeHeaders) : '';
  }

  /** Scrolls so the row at this index in the visible rows is in view. In scaled mode this maps onto the scroll bar. */
  public scrollToRow(rowIndex: number): void {
    this.#mountShell();
    this.#paint();
    if (!this.#view) {
      this.#pendingScroll = { rowIndex };
      return;
    }
    const virt = this.#engine.getVirtualizer();
    const offset = virt.getRowOffset(Math.max(0, rowIndex));
    const scale = this.#scaleNow();
    this.#viewportEl.scrollTop = scale.scaled ? offset / scale.ratio : offset;
    this.#scrolled();
  }

  /** Scrolls the minimum distance so a cell is in view. */
  public scrollToCell(rowIndex: number, colIndex: number): void {
    this.#mountShell();
    this.#paint();
    if (!this.#view) {
      this.#pendingScroll = { rowIndex, colIndex };
      return;
    }
    this.#ensureVisible(rowIndex, colIndex);
    this.#paint();
  }

  /**
   * The cell under a point in the page, or null when the point is not over a cell of the body. The first call answers null while the
   * code that works it out loads.
   */
  public getCellAtPoint(clientX: number, clientY: number): CellLocation | null {
    return this.#x?.cellAt(this.#view, clientX, clientY) ?? (this.#withX(), null);
  }

  /** The box of a cell on the page, or null when the cell is not there. The first call answers null while the code that works it out loads. */
  public getCellRect(cell: { colKey: string } & ({ rowId: RowId } | { rowIndex: number })): DOMRect | null {
    return this.#x?.cellRect(this.#view, cell) ?? (this.#withX(), null);
  }

  /**
   * A picture to show under the pointer while a header is dragged, in place of the browser's: text, an element, or null for the
   * browser's. Set it before the grid is first drawn.
   */
  public columnDragImage?: (params: { column: ColumnDef<T> }) => HTMLElement | string | null | undefined;

  /** Sizes columns to their content. Without keys, every visible column. */
  public autosizeColumns(colKeys?: string[]): void {
    this.#mountShell();
    this.#autosize(colKeys);
  }

  public openColumnMenu(colKey: string): void {
    this.#mountShell();
    const col = this.#engine.getState().visibleColumns.find((c) => c.key === colKey);
    if (!col) return;
    const cell = Array.from(this.#headerEl.querySelectorAll<HTMLElement>('[data-col-key]')).find((h) => h.dataset.colKey === colKey);
    const r = (cell ?? this.#gridEl).getBoundingClientRect();
    this.#withMenu((menu) => menu.openColumnMenu(col, { x: this.#rtl ? r.right : r.left, y: r.bottom }));
  }

  public closeMenu(): void {
    this.#menu?.close();
  }

  /** Reverses the last edit, paste, cut, clear, fill or row change. Does nothing when there is none. */
  public undo(): void {
    this.edit?.undo();
  }

  /** Does the last undone step again. Does nothing when there is none. */
  public redo(): void {
    this.edit?.redo();
  }

  public get canUndo(): boolean {
    return this.edit?.canUndo ?? false;
  }

  public get canRedo(): boolean {
    return this.edit?.canRedo ?? false;
  }

  /** Keys of the rows ticked in the checkbox column. Set it to tick rows from code. */
  public get selectedRowIds(): Set<RowId> {
    return this.#engine.getState().selectedRowIds;
  }

  public set selectedRowIds(ids: Iterable<RowId>) {
    this.#engine.setSelectedRowIds(ids);
  }

  /**
   * Replaces the cell context menu. It gets the cell and the default entries and returns the whole
   * list. Setting it turns the context menu on.
   */
  public get contextMenuItems(): ((params: ContextMenuParams<T>, defaults: MenuEntry[]) => MenuEntry[]) | undefined {
    return this.#menuItems;
  }

  public set contextMenuItems(fn: ((params: ContextMenuParams<T>, defaults: MenuEntry[]) => MenuEntry[]) | undefined) {
    this.#menuItems = fn;
    if (this.#shellMounted) this.#syncEditing();
  }

  #emit(name: string, detail: Record<string, unknown>): void {
    if (name === 'cobalt-cells-changed') this.#announcing((a) => a.changes(detail.changes as CellMutation[], detail.source as CellChangeSource));
    this.dispatchEvent(
      new CustomEvent(name, {
        detail,
        bubbles: true,
        composed: true, // Crosses Shadow DOM boundary for HTMX / Angular / Vue / Svelte
      })
    );
  }

  /** Whether a cell can be edited when the `editable` attribute is on, for the boxes the view draws. Without it the view reads the columns. */
  readonly #editable = (row: GridRow<T>, col: ColumnDef<T>): boolean => this.#isEditable(col, row);

  #isEditable(col: ColumnDef<T>, row: GridRow<T>): boolean {
    if (row.kind === 'group' || row.kind === 'detail' || row.kind === 'loading') return false;
    if (this.#engine.getState().readOnly) return false;
    if (isTreeAggregateCell(col, row, this.#engine.getState().treeData)) return false;
    // `editableWhen` is worked out by a lazy part, and until it has loaded the cell is not editable
    if (col.editableWhen !== undefined) return typeof col.editable === 'function' && col.editable(row);
    if (this.hasAttribute('editable')) return true;
    return typeof col.editable === 'function' ? col.editable(row) : Boolean(col.editable);
  }

  #focusGrid(): void {
    this.#viewportEl?.focus({ preventScroll: true });
  }

  /** Gives the formula sheet the rows and the view the engine holds now */
  #syncSheet(): GridState<T> {
    const s = this.#engine.getState();
    this.#sheet.setEpoch(this.#engine.cacheVersion);
    this.#sheet.setData(s.rawRows, s.columns);
    this.#sheet.setView(s.visibleRows, s.visibleColumns);
    return s;
  }

  /** Binds the formulas in the current rows to row and column keys */
  #bindLoaded(): void {
    const s = this.#syncSheet();
    this.#sheet.bindLoaded(s.rawRows);
    this.#runValidation();
  }

  /** Runs column validators on every row, or only on the rows given, as the React grid does */
  #runValidation(rowIds?: Array<GridRow<T>['id']>): void {
    const s = this.#engine.getState();
    const value = (row: GridRow<T>, col: ColumnDef<T>) => getCellValue(row, col);
    let errors: Record<string, ValidationResult> = {};
    if (s.columns.some((c) => c.validators && c.validators.length > 0)) {
      if (rowIds) {
        const changed: GridRow<T>[] = [];
        for (const id of new Set(rowIds)) {
          const row = this.#engine.getRowById(id);
          if (row) changed.push(row);
        }
        errors = revalidateGridRows(s.validationErrors, changed, s.columns, value);
      } else errors = validateGridRows(s.rawRows, s.columns, value);
    }
    // The warnings on cells whose text a number or date column could not read are the editing code's
    errors = this.edit?.withUnreadable(errors) ?? errors;
    if (Object.keys(errors).length > 0 || Object.keys(s.validationErrors).length > 0) this.#engine.setValidationErrors(errors);
  }

  /** Rows with every formula written as A1 text, for an export */
  /** The columns a file holds, or the ones named, in that order */
  #exportColumns(keys?: string[]): ColumnDef<T>[] {
    const s = this.#engine.getState();
    return (keys ? keys.map((k) => s.columns.find((c) => c.key === k)) : s.visibleColumns).filter((c) => c && c.exportable !== false) as ColumnDef<T>[];
  }

  /** The rows an export starts from, before `skipRow`: all, the page, or the ticked rows */
  #exportBase(mode?: string): GridRow<T>[] {
    const s = this.#syncSheet();
    const pick: Record<string, () => GridRow<T>[]> = { page: () => s.visibleRows, selected: () => s.processedRows.filter((r) => s.selectedRowIds.has(r.id)) };
    return pick[mode ?? '']?.() ?? s.processedRows;
  }

  /** `skipRow` runs before formulas become A1 text, so the references fit the rows in the file. `processCell` runs after. */
  #shapedExport(format: ExportKind, shape: ExportShape<T> & ExportSelect): { rows: GridRow<T>[]; columns: ColumnDef<T>[] } {
    const columns = this.#exportColumns(shape.columns);
    let rows = this.#exportBase(shape.rows);
    if (shape.skipRow) rows = shapeExport(rows, columns, { skipRow: shape.skipRow }, format).rows;
    rows = this.#sheet.forExport(rows, columns);
    return shape.processCell ? shapeExport(rows, columns, { processCell: shape.processCell }, format) : { rows, columns };
  }

  #evaluateCell(rowIndex: number, colIndex: number): unknown {
    const s = this.#syncSheet();
    const row = s.visibleRows[rowIndex];
    const col = s.visibleColumns[colIndex];
    if (!row || !col) return undefined;
    if (!this.#sheet.engine && formulasPart.get()) this.#attachFormulas();
    const res = this.#sheet.evaluate(row, col);
    if (res === FORMULA_PENDING) {
      this.#formulasPending = true;
      formulasPart.request();
      if (formulasPart.status() === 'failed' && this.#loadFailed !== 'formulas') queueMicrotask(() => this.#onFormulasPart());
      return FORMULA_LOADING;
    }
    return isFormulaError(res) ? res.code : res;
  }

  /** A cell for the clipboard. A formula that is not worked out yet is copied as a formula. */
  #copyCell(rowIndex: number, colIndex: number): unknown {
    const s = this.#engine.getState();
    const row = s.visibleRows[rowIndex];
    const col = s.visibleColumns[colIndex];
    if (!row || !col) return undefined;
    const value = this.#evaluateCell(rowIndex, colIndex);
    return value === FORMULA_LOADING && !this.#sheet.engine ? this.#displayValue(row, col) : value;
  }

  #attachFormulas(): void {
    const mod = formulasPart.get();
    if (mod && !this.#sheet.engine) this.#sheet.attachEngine(new mod.FormulaEngine());
  }

  /** Formulas loaded, or could not be */
  #onFormulasPart(): void {
    const status = formulasPart.status();
    if (status === 'failed') {
      if (this.#formulasPending) this.#showLoadFailed('formulas');
      return;
    }
    if (status !== 'ready') return;
    this.#attachFormulas();
    if (this.#loadFailed === 'formulas') this.#showLoadFailed(null);
    if (!this.#formulasPending) return;
    this.#formulasPending = false;
    // Every formula cell is drawn again
    this.#engine.invalidateCaches();
  }

  #showLoadFailed(part: 'formulas' | 'export' | null): void {
    if (part === this.#loadFailed) return;
    this.#loadFailed = part;
    if (!this.#shellMounted) return;
    this.#partError.hidden = part === null;
    this.#partErrorText.textContent = part === null ? '' : this.#ctx.t('loadFailed');
    this.#partRetry.textContent = this.#ctx.t('retry');
    if (part !== null) this.#liveEl.textContent = this.#ctx.t('loadFailed');
  }

  async #exportFile(format: 'xlsx' | 'pdf'): Promise<void> {
    try {
      await exportPart.load();
    } catch {
      this.#showLoadFailed('export');
      return;
    }
    if (this.#loadFailed === 'export') this.#showLoadFailed(null);
    const bytes = await (format === 'xlsx' ? this.exportXLSX() : this.exportPDF());
    this.#emit('cobalt-export', { format, byteLength: bytes.length });
    const type = format === 'xlsx' ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : 'application/pdf';
    this.#download(bytes.buffer as ArrayBuffer, type, `cobalt-grid.${format}`);
  }

  // ==================== SHELL ====================

  #download(bytes: BlobPart, type: string, name: string): void {
    if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return;
    const url = URL.createObjectURL(new Blob([bytes], { type }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    URL.revokeObjectURL(url);
  }

  #mountShell(): void {
    if (this.#shellMounted) return;
    this.#shellMounted = true;

    const wrap = el('div', 'wrap', { dir: this.#rtl ? 'rtl' : 'ltr' });
    this.#wrapEl = wrap;

    const toolbar = el('div', 'toolbar', { role: 'toolbar' });
    this.#toolbarEl = toolbar;
    const search = el('input', undefined, { type: 'search' });
    search.addEventListener('input', () => this.setQuickSearch(search.value));
    this.#searchInputEl = search;
    toolbar.appendChild(search);

    const actions = el('div', 'actions');
    this.#clearFiltersBtn = el('button', 'btn', { type: 'button' });
    this.#clearFiltersBtn.addEventListener('click', () => this.#engine.clearFilters());
    this.#columnsBtn = el('button', 'btn', { type: 'button', 'aria-haspopup': 'dialog' });
    this.#columnsBtn.addEventListener('click', () => {
      const r = this.#columnsBtn.getBoundingClientRect();
      this.#withMenu((menu) => menu.openColumnsPanel({ x: this.#rtl ? r.right : r.left, y: r.bottom + 2 }));
    });
    actions.append(this.#clearFiltersBtn, this.#columnsBtn);

    const csvBtn = el('button', 'btn', { type: 'button' });
    csvBtn.addEventListener('click', () => this.#runExport('csv'));
    const xlsxBtn = el('button', 'btn', { type: 'button' });
    xlsxBtn.addEventListener('click', () => void this.#exportFile('xlsx'));
    const pdfBtn = el('button', 'btn', { type: 'button' });
    pdfBtn.addEventListener('click', () => void this.#exportFile('pdf'));
    this.#exportBtns = [csvBtn, xlsxBtn, pdfBtn];
    actions.append(csvBtn, xlsxBtn, pdfBtn);
    toolbar.appendChild(actions);
    wrap.appendChild(toolbar);

    // The grid proper: ARIA grid with a sticky header and a virtualised body
    const grid = el('div', 'grid', { role: 'presentation' });
    // The header keys live in a module that loads the first time the grid is used
    grid.addEventListener('focusin', () => this.#loadChrome(), { once: true });
    this.#gridEl = grid;
    const viewport = el('div', 'viewport cg-viewport', { role: 'presentation' });
    this.#viewportEl = viewport;
    // The shared view puts the header in the viewport when it draws the grid
    this.#headerEl = el('div', 'cg-header', { role: 'rowgroup' });
    this.#overlayEl = el('div', 'overlay', { role: 'status' });
    this.#retryBtn = el('button', 'btn', { type: 'button' });
    this.#retryBtn.addEventListener('click', () => (this.#engine.getPartError() ? this.#engine.retryParts() : this.#engine.refreshServerSide()));
    grid.appendChild(viewport);
    // Beside the grid, because an ARIA grid may hold only rows and row groups
    const box = el('div', 'gridbox');
    box.append(grid, this.#overlayEl);
    // The bar for a part that could not load. It sits above the rows, so they stay in view.
    this.#partNotice = el('div', 'part-notice');
    this.#partNotice.hidden = true;
    wrap.append(this.#partNotice, box);

    // Empty and hidden until pagination is on, when the pager module fills it
    this.#pagerEl = el('div', 'pager');
    this.#pagerEl.hidden = true;
    wrap.appendChild(this.#pagerEl);

    const status = el('div', 'status');
    this.#statusRows = el('span');
    this.#statusSelection = el('span');
    this.#partError = el('span');
    this.#partErrorText = el('span');
    this.#partRetry = el('button', 'btn', { type: 'button' });
    this.#partRetry.addEventListener('click', () => {
      if (this.#loadFailed === 'formulas') void formulasPart.load().catch(() => undefined);
      else {
        exportPart.load().then(
          () => this.#showLoadFailed(null),
          () => undefined
        );
      }
    });
    this.#partError.append(this.#partErrorText, ' ', this.#partRetry);
    this.#partError.hidden = true;
    this.#zoomBox = el('span', 'zoom');
    this.#zoomSlider = el('input', undefined, { type: 'range', min: String(ZOOM_MIN * 100), max: String(ZOOM_MAX * 100), step: '10' });
    this.#zoomSlider.addEventListener('input', () => this.#userZoom(Number(this.#zoomSlider.value) / 100));
    this.#zoomReset = el('button', 'btn', { type: 'button' });
    this.#zoomReset.addEventListener('click', () => this.#userZoom(1));
    this.#zoomBox.append(this.#zoomSlider, this.#zoomReset);
    status.append(this.#statusRows, this.#partError, this.#statusSelection, this.#zoomBox);
    wrap.appendChild(status);

    this.#liveEl = el('div', 'sr-only', { 'aria-live': 'polite', role: 'status' });
    wrap.appendChild(this.#liveEl);

    // With the header part in already, its rules go in with the first style sheet
    const headerIn = headerPart.get();
    this.#headerFeatureCss = Boolean(headerIn);
    // The rules of the body come first: its cells are `position: relative`, and the pinned cells of the header's rules make them sticky
    this.#addCss(SHADOW_STYLES + BODY_CSS + HEADER_CSS + HEADER_DIR_CSS + (headerIn?.HEADER_FEATURE_CSS ?? ''));
    this.#startHeader();
    this.#loadTheme();
    this.#askMarks();
    this.#actionsEl = actions;
    this.#statusEl = status;
    this.#shadow.appendChild(wrap);

    this.#startSelection();
    this.#wireEvents();
    this.#applyLocale();
    this.#drawZoom();
  }

  /** Draws no selection until its module is in. It starts loading as the grid is drawn. */
  #startSelection(): void {
    const ready = selectionPart.get();
    if (ready) {
      this.#makeSelection(ready);
      return;
    }
    void selectionPart.load().then((m) => {
      if (!m) {
        this.#selectionWaiting = [];
        return this.#notify(this.#ctx.t('loadFailed'));
      }
      if (!this.#shellMounted || this.#selection) return;
      this.#makeSelection(m);
      // The editing that waited for it can go on
      this.#render();
    });
  }

  #makeSelection(m: typeof import('./selection.js')): SelectionController<T> {
    if (this.#selection) return this.#selection;
    const selection = new m.SelectionController<T>(this.#ctx, {
      scrollToCell: (r, c) => {
        this.#ensureVisible(r, c);
        this.#paint();
      },
      startEdit: (r, c, initial) => this.#startEdit(r, c, initial),
      openColumnMenu: (ci) => {
        const col = this.#engine.getState().visibleColumns[ci];
        if (col && col.suppressMenu !== true) this.openColumnMenu(col.key);
      },
      toggleRow: (r) => this.#toggleRow(r),
      toggleBoolean: (r, c) => this.#toggleBoolean(r, c),
      pageRows: () => Math.max(1, Math.floor((this.#view?.viewport().bodyHeight ?? 0) / this.#engine.getDefaultRowHeight()) - 1),
      onKey: (e) => this.#ui?.onKeyDown(e) ?? false,
    });
    this.#selection = selection;
    // What waited for the module goes on
    for (const fn of this.#selectionWaiting.splice(0)) fn(selection);
    return selection;
  }

  /** Runs `fn` with the selection controller, as soon as it has loaded. */
  #withSelection(fn: (selection: SelectionController<T>) => void): void {
    if (this.#selection) fn(this.#selection);
    else this.#selectionWaiting.push(fn);
  }

  #applyLocale(): void {
    const t = this.#ctx.t;
    this.#searchInputEl.placeholder = t('searchPlaceholder');
    this.#searchInputEl.setAttribute('aria-label', t('searchPlaceholder'));
    this.#toolbarEl.setAttribute('aria-label', t('toolbarLabel'));
    this.#clearFiltersBtn.textContent = t('clearFilters');
    this.#columnsBtn.textContent = t('columns');
    this.#exportBtns[0].textContent = t('exportCsv');
    this.#exportBtns[1].textContent = t('exportXlsx');
    this.#exportBtns[2].textContent = t('exportPdf');
    this.#zoomSlider.setAttribute('aria-label', t('zoom'));
    this.#zoomReset.title = t('zoomReset');
    this.#pager?.relabel();
    this.#header?.refresh();
    this.#ui?.relabel();
    this.#extras?.relabel();
    this.#groupPanel?.relabel();
  }

  #wireEvents(): void {
    const viewport = this.#viewportEl;
    const grid = this.#gridEl;
    viewport.addEventListener(
      'wheel',
      (e) => {
        if (!e.ctrlKey || !this.hasAttribute('zoom-control')) return;
        e.preventDefault(); // or the browser zooms the page
        this.#userZoom(wheelZoom(this.#zoomLevel, e));
      },
      { passive: false }
    );
    viewport.addEventListener(
      'scroll',
      (e) => {
        // The header, which the element draws, and the rows follow the scroll at once
        this.#scrolled(e);
        this.#emit('cobalt-scroll', { scrollTop: viewport.scrollTop, scrollLeft: viewport.scrollLeft });
      },
      { passive: true }
    );

    const hitOf = (target: EventTarget | null): { ri: number; ci: number } | null => {
      if (!(target instanceof Element)) return null;
      // The view marks its rows and cells with data-ri and data-ci alone, and its pinned rows have no data-ri
      const cell = target.closest<HTMLElement>('[data-ci]');
      const row = target.closest<HTMLElement>('.cg-row[data-ri]');
      if (!cell || !row) return null;
      return { ri: Number(row.dataset.ri), ci: Number(cell.dataset.ci) };
    };
    /** The box of a boolean cell */
    const checkOf = (target: EventTarget | null): boolean => target instanceof Element && target.closest('[data-cg-part="cellCheckbox"]') !== null;
    /** The button or label that opens or closes a group, a tree node or a detail row, and the row it is in */
    const toggleOf = (target: EventTarget | null): number | null => {
      if (!(target instanceof Element)) return null;
      const mark = target.closest<HTMLElement>('[data-cg-action^="toggle-"]');
      // A row action may be keyed `toggle-...`, and it is the actions cell's
      if (mark?.closest('.cg-actions')) return null;
      const row = mark?.closest<HTMLElement>('.cg-row[data-ri]');
      return row ? Number(row.dataset.ri) : null;
    };

    // A press in the header has no row, and so no hit.
    viewport.addEventListener('mousedown', (e) => {
      const check = checkOf(e.target);
      if ((isFormField(e.target) && !check) || toggleOf(e.target) !== null) return;
      const hit = hitOf(e.target);
      if (!hit) return;
      this.#headerNav?.clear();
      // A press the view's range gesture took has selected the cell, and goes on to follow the pointer
      const taken = this.#pressTaken;
      this.#pressTaken = false;
      if (e.button === 0 && !taken) {
        const mode = e.shiftKey ? 'extend' : e.metaKey || e.ctrlKey ? 'add' : 'replace';
        this.#withSelection((selection) => selection.select(hit.ri, hit.ci, mode));
      }
      this.#focusGrid();
      // A checkbox needs its default action to toggle
      if (!check) e.preventDefault();
    });
    // The gestures of the view follow the pointer: dragging a range, the fill handle and the edge of a row. They load when a pointer first comes over the grid.
    viewport.addEventListener('pointerover', () => this.#enableGestures());
    // The cell under a press, noted before a gesture redraws it
    viewport.addEventListener(
      'pointerdown',
      (e) => {
        const cell = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-ci]') : null;
        const row = cell?.closest<HTMLElement>('.cg-row[data-ri]');
        this.#pressHit = cell && row ? { ri: Number(row.dataset.ri), ci: Number(cell.dataset.ci) } : null;
      },
      true
    );
    viewport.addEventListener('click', (e) => {
      const target = e.target instanceof Element ? e.target : null;
      // The group label is not inside a cell
      const toggled = toggleOf(target);
      if (toggled !== null) {
        this.#toggleRow(toggled);
        this.#focusGrid(); // the button is redrawn, which would drop focus
        return;
      }
      const hit = hitOf(target);
      if (!hit) return;
      this.#pressed = null;
      // The view's box does not toggle the value itself
      if (checkOf(target)) this.#toggleBoolean(hit.ri, hit.ci);
      this.#emitClick(hit.ri, hit.ci);
    });
    viewport.addEventListener('dblclick', (e) => {
      if (isFormField(e.target) || toggleOf(e.target) !== null) return;
      const hit = hitOf(e.target);
      if (!hit) return;
      const row = this.#engine.getState().visibleRows[hit.ri];
      if (row) this.#emit('cobalt-row-dblclick', { rowId: row.id, row: row.data, rowIndex: hit.ri });
      this.#startEdit(hit.ri, hit.ci, undefined, 'dblclick');
    });

    grid.addEventListener('copy', (e) => this.#onCopy(e as ClipboardEvent));
    grid.addEventListener('keydown', (e) => {
      if (!this.#isEditing() && !this.hideHeader && this.#headerNav?.onKeyDown(e)) return;
      if (!this.#headerNav && !this.#isEditing() && !this.hideHeader && e.key === 'ArrowUp') this.#enterHeaderLate(e);
      if (this.#isEditing() || isFormField(e.target)) return;
      // The keys that move the cell would scroll the page while the module loads, and the replayed key is too late to stop that
      if (!this.#selection && /^(Arrow|Page|Home$|End$)/.test(e.key)) e.preventDefault();
      this.#withSelection((selection) => selection.onKeyDown(e));
    });
  }

  /** Gives the view its pointer gestures, once. Their code is a part, and so is the view's event code that runs them. */
  #enableGestures(): void {
    const view = this.#view;
    if (!view || this.#gesturesOn) return;
    this.#gesturesOn = true;
    // The press redraws the cell it landed on, and WebKit then sends no mousedown and takes focus off the grid, so it is given back after
    const taken = (t: boolean, e: PointerEvent): void => {
      this.#pressTaken = t;
      // A press in the header is not on a cell: it has no focus to give back, and no click to send
      if (t && !(e.target instanceof Element && e.target.closest('.cg-header'))) {
        this.#watchPress(e);
        const had = this.shadowRoot?.activeElement;
        setTimeout(() => {
          // Not when an editor, the find bar or another box has taken focus since the press
          const now = this.shadowRoot?.activeElement;
          if (!now || now === had) this.#focusGrid();
        }, 0);
      }
    };
    void gesturesPart.load().then((m) => m?.installGestures(view, this.#engine, { resized: (r) => this.#emit('cobalt-row-resized', r), taken }, this.#viewGestures));
  }

  #emitClick(ri: number, ci: number): void {
    const state = this.#engine.getState();
    const row = state.visibleRows[ri];
    if (!row) return;
    const col = state.visibleColumns[ci];
    this.#emit('cobalt-row-click', { rowId: row.id, row: row.data, rowIndex: ri });
    if (col) this.#emit('cobalt-cell-click', { rowId: row.id, rowIndex: ri, colKey: col.key, colIndex: ci, value: this.#displayValue(row, col) });
  }

  /**
   * A press a gesture took redraws the pressed cell, and the browser sends no click for a cell that is gone. When the pointer is
   * released on the cell it was pressed on and no click comes, the click is sent from here, once.
   */
  #watchPress(e: PointerEvent): void {
    const was = this.#pressHit;
    if (!was || e.button !== 0 || e.pointerType === 'touch') return;
    const at = { ...was, x: e.clientX, y: e.clientY };
    this.#pressed = at;
    const up = (u: PointerEvent): void => {
      document.removeEventListener('pointerup', up, true);
      document.removeEventListener('pointercancel', up, true);
      if (u.type === 'pointercancel' || Math.hypot(u.clientX - at.x, u.clientY - at.y) > 4) return;
      const under = this.shadowRoot?.elementFromPoint?.(u.clientX, u.clientY)?.closest<HTMLElement>('[data-ci]');
      const underRow = under?.closest<HTMLElement>('.cg-row[data-ri]');
      if (!under || !underRow || Number(underRow.dataset.ri) !== at.ri || Number(under.dataset.ci) !== at.ci) return;
      // The click follows the release at once when the browser sends it
      setTimeout(() => {
        if (this.#pressed !== at) return;
        this.#pressed = null;
        this.#emitClick(at.ri, at.ci);
      }, 0);
    };
    document.addEventListener('pointerup', up, true);
    document.addEventListener('pointercancel', up, true);
  }

  #onCopy(e: ClipboardEvent): void {
    if (isFormField(e.target)) return;
    const range = this.#engine.getState().selectionRanges.at(-1);
    if (!range) return;
    const text = copyText(this.#ctx, range, false, true);
    e.preventDefault();
    e.clipboardData?.setData('text/plain', text);
    e.clipboardData?.setData('text/html', copyHtml(this.#ctx, range, false));
    const n = normalizeRect(range);
    this.#emit('cobalt-copy', { text, rows: n.r1 - n.r0 + 1, columns: n.c1 - n.c0 + 1 });
  }

  // ==================== EDITING ====================

  #startEdit(rowIndex: number, colIndex: number, initial?: string, trigger: 'f2' | 'dblclick' = 'f2'): boolean {
    const s = this.#engine.getState();
    const row = s.visibleRows[rowIndex];
    const col = s.visibleColumns[colIndex];
    if (!row || !col || !this.#isEditable(col, row)) return false;
    // A box in a cell toggles, and never opens an editor
    if (col.dataType === 'boolean' || col.dataType === 'sparkline') return false;
    const done = this.#setup?.start(rowIndex, colIndex, initial, trigger);
    if (done !== undefined) return done;
    // The element's own editor is in the code that loads with the selection
    if (!selectionPart.get()) {
      void selectionPart.load().then(() => this.#shellMounted && this.#startEdit(rowIndex, colIndex, initial, trigger));
      return true;
    }
    this.#editing = { rowIndex, colIndex, initial };
    // The engine follows the edited row by id and holds the row order while it is open
    this.#engine.setEditingCell({ rowIndex, colIndex });
    this.#paint();
    return true;
  }

  /** True while an editor is open, the element's own or a shared one */
  #isEditing(): boolean {
    return this.#editing !== null || this.#engine.getState().editingCell !== null;
  }

  /** What the cell shows when edited: a formula as A1 text for the current view */
  #displayValue(row: GridRow<T>, col: ColumnDef<T>): unknown {
    this.#syncSheet();
    return this.#sheet.display(row, col);
  }

  #bindTyped(text: string): string {
    this.#syncSheet();
    return this.#sheet.bind(text);
  }

  /** Stores a value from the user, validates the row and tells the host. */
  #commitValue(row: GridRow<T>, col: ColumnDef<T>, typed: unknown, source: 'edit' | 'toggle' = 'edit'): void {
    if (this.edit) {
      this.edit.commit(row, col, typed, 'Cell Edit', source);
      return;
    }
    // Editing has not loaded yet, so this edit cannot be undone
    const value = typeof typed === 'string' && typed.startsWith('=') ? this.#bindTyped(typed) : typed;
    const before = row.formulas?.[col.key] ?? getCellValue(row, col);
    this.#engine.updateCell(row.id, col.key, value);
    this.#runValidation([row.id]);
    this.#emit('cobalt-cell-edit', { rowId: row.id, colKey: col.key, value });
    this.#emit('cobalt-cells-changed', { changes: [{ rowId: row.id, colKey: col.key, before, after: value }], source });
  }

  /** A cell as the formula bar and a fill see it: a formula as A1 text */
  #rawAt(rowIndex: number, colIndex: number): unknown {
    const s = this.#engine.getState();
    const row = s.visibleRows[rowIndex];
    const col = s.visibleColumns[colIndex];
    return row && col ? this.#displayValue(row, col) : undefined;
  }

  #toggleBoolean(rowIndex: number, colIndex: number): boolean {
    const s = this.#engine.getState();
    const row = s.visibleRows[rowIndex];
    const col = s.visibleColumns[colIndex];
    if (!row || !col || col.dataType !== 'boolean' || !this.#isEditable(col, row)) return false;
    const raw = getCellValue(row, col);
    if (typeof raw === 'string' && raw.startsWith('=')) return false;
    this.#commitValue(row, col, !toBoolean(raw), 'toggle');
    return true;
  }

  #makeEditor(row: GridRow<T>, col: ColumnDef<T>, rowIndex: number, colIndex: number, initial?: string): HTMLInputElement | HTMLSelectElement {
    return (selectionPart.get() as NonNullable<ReturnType<typeof selectionPart.get>>).makeLegacyEditor<T>(
      {
        engine: this.#engine,
        displayValue: (r, c) => this.#displayValue(r, c),
        commit: (r, c, value) => this.#commitValue(r, c, value),
        paint: () => this.#paint(),
        select: (r, c) => this.#selection?.select(r, c),
        focusGrid: () => this.#focusGrid(),
        batch: (fn) => (this.#view ? this.#view.hold(fn) : fn()),
        finish: () => {
          this.#editing = null;
          this.#engine.setEditingCell(null);
        },
      },
      row,
      col,
      rowIndex,
      colIndex,
      initial
    );
  }

  #toggleRow(rowIndex: number): void {
    const row = this.#engine.getState().visibleRows[rowIndex];
    if (row) this.#toggle(row);
  }

  /** Opens or closes a group, a tree node or a detail row. The view calls it for the marks it draws. */
  readonly #toggle = (row: GridRow<T>): void => {
    const s = this.#engine.getState();
    let opens: boolean;
    if (s.masterDetail.enabled && row.kind === 'data' && !row.hasChildren) {
      opens = !s.expandedMasterRows.has(row.id);
      this.#engine.toggleMasterRowExpanded(row.id);
    } else {
      // What the toggle did is read from the state after it, since a row's starting state depends on its kind and the grid's settings
      const fallback = !(row.isExpanded ?? true);
      if (row.groupKey && !s.treeData.enabled) {
        this.#engine.toggleGroupExpanded(row.groupKey);
        opens = this.#engine.getState().grouping.expandedGroups[row.groupKey] ?? fallback;
      } else {
        const key = s.treeData.enabled ? String(row.groupKey ?? row.id) : String(row.id);
        this.#engine.toggleTreeNodeExpanded(key);
        opens = this.#engine.getState().treeData.expandedIds?.[key] ?? fallback;
      }
    }
    this.#announcing((a) => a.expanded(row, opens));
  };

  /** Opens the menu of a row's `inMenu` actions under the button that was pressed. The view calls it for the actions cell. */
  readonly #actionMenu = (anchor: HTMLElement, items: ReadonlyArray<ActionMenuItem>): void => {
    const r = anchor.getBoundingClientRect();
    this.#withMenu((menu) => menu.openActionMenu(items, { x: this.#rtl ? r.right : r.left, y: r.bottom + 2 }));
  };

  // ==================== EDITING, MENUS AND THE FORMULA BAR ====================

  /** True when the element or a column lets cells be edited */
  #anyEditable(): boolean {
    const columns = this.#engine.getState().columns;
    if (this.#editableFor.columns !== columns) this.#editableFor = { columns, any: columns.some((c) => Boolean(c.editable)) };
    return this.hasAttribute('editable') || this.#editableFor.any;
  }

  #contextMenuOn(): boolean {
    return this.hasAttribute('context-menu') || this.#menuItems !== undefined;
  }

  /** A grid that can be edited, or that has a part of editing on screen, loads the editing code */
  #syncEditing(): void {
    if (this.edit || this.#editPending || editingPart.status() === 'failed') return;
    const wanted =
      this.#anyEditable() ||
      this.#contextMenuOn() ||
      Boolean(this.#pv.chat) ||
      ['row-selection', 'undo-buttons', 'export-menu', 'formula-bar'].some((name) => this.hasAttribute(name));
    if (!wanted) return;
    const attach = (mod: NonNullable<ReturnType<typeof editingPart.get>>) => {
      // It may arrive after the element has left the page. Coming back asks for it again.
      if (this.edit || !this.#shellMounted || !this.isConnected || !this.#selection) return;
      this.#attachEditing(mod);
    };
    const ready = editingPart.get();
    if (ready) {
      attach(ready);
      return;
    }
    this.#editPending = true;
    editingPart.load().then(
      (mod) => {
        this.#editPending = false;
        attach(mod);
      },
      () => {
        this.#editPending = false;
      }
    );
  }

  #attachEditing(mod: NonNullable<ReturnType<typeof editingPart.get>>): void {
    const edit = new mod.EditController<T>({
      engine: this.#engine,
      t: (key, vars) => this.#tr(key, vars),
      bind: (value) => (typeof value === 'string' && value.startsWith('=') ? this.#bindTyped(value) : value),
      rawAt: (r, c) => this.#rawAt(r, c),
      isEditable: (col, row) => this.#isEditable(col, row),
      runValidation: (ids) => this.#runValidation(ids),
      emit: (name, detail) => this.#emit(name, detail),
      notify: (text) => this.#notify(text),
      rowSelection: () => this.hasAttribute('row-selection'),
      historyChanged: () => this.#ui?.sync(),
    });
    this.edit = edit;
    this.#addCss(mod.EDIT_CSS);
    this.#ui = new mod.EditUi<T>({
      ctx: this.#ctx,
      edit,
      selection: this.#selection as SelectionController<T>,
      host: this,
      wrap: this.#wrapEl,
      grid: this.#gridEl,
      viewport: this.#viewportEl,
      body: this.#viewportEl,
      actions: this.#actionsEl,
      exportButtons: this.#exportBtns,
      status: this.#statusEl,
      getCellEl: (r, c) => this.#view?.getCellEl(r, c) ?? null,
      isEditing: () => this.#isEditing(),
      announce: (text) => {
        this.#liveEl.textContent = text;
      },
      openContextMenu: (x, y, r, c, anchor) => this.#withExtras((extras) => extras.openContextMenu(x, y, r, c, anchor)),
      openExportMenu: (anchor) => this.#withExtras((extras) => extras.openExportMenu(anchor)),
      contextMenuOn: () => this.#contextMenuOn(),
      anyEditable: () => this.#anyEditable(),
    });
    this.#ui.relabel();
    this.#render();
    this.#setup = new mod.EditorSetup<T>({
      engine: this.#engine,
      edit,
      view: () => this.#view,
      features: {
        get: () => this.#features,
        set: (next) => {
          this.#features = next;
          this.#view?.update({ features: next });
        },
      },
      addCss: (css) => this.#addCss(css),
      viewport: this.#viewportEl,
      isEditable: (col, row) => this.#isEditable(col, row),
      isEditing: () => this.#isEditing(),
      displayValue: (row, col) => this.#displayValue(row, col),
      isRtl: () => this.#rtl,
    });
  }

  /** A short notice, or the live region alone before editing has loaded */
  #notify(text: string): void {
    if (this.#ui) this.#ui.notify(text);
    else if (this.#shellMounted) this.#liveEl.textContent = text;
  }

  /** Runs `fn` with the menus and the formula bar, loading them first if they have not loaded. */
  #withExtras(fn: (extras: Extras<T>) => void): void {
    if (this.#extras) {
      fn(this.#extras);
      return;
    }
    // Asks that came while the parts load go in order once they are in
    this.#extrasWaiting.push(fn);
    if (this.#extrasPending) return;
    this.#extrasPending = true;
    Promise.all([editingPart.load(), extrasPart.load(), menuPart.load().then((m) => m ?? Promise.reject(new Error('menu'))), selectionPart.load().then((m) => m ?? Promise.reject(new Error('selection')))]).then(
      ([editing, mod, menuMod, selMod]) => {
        this.#extrasPending = false;
        const waiting = this.#extrasWaiting.splice(0);
        if (!this.isConnected) return;
        if (this.#shellMounted) {
          this.#makeMenu(menuMod);
          this.#makeSelection(selMod);
        }
        if (!this.edit && this.#shellMounted) this.#attachEditing(editing);
        if (!this.#extras && this.#shellMounted && this.edit) this.#extras = mod.createExtras(this.#extrasHost(this.edit));
        const extras = this.#extras;
        if (extras) for (const run of waiting) run(extras);
      },
      () => {
        this.#extrasPending = false;
        this.#extrasWaiting = [];
        this.#notify(this.#ctx.t('loadFailed'));
      }
    );
  }

  #extrasHost(edit: EditController<T>): ExtrasHost<T> {
    return {
      ctx: this.#ctx,
      edit,
      menu: this.#menu as MenuController<T>,
      selection: this.#selection as SelectionController<T>,
      element: this,
      addCss: (css) => this.#addCss(css),
      wrap: this.#wrapEl,
      before: this.#gridEl.parentElement as HTMLElement,
      notify: (text) => this.#notify(text),
      exportAs: (format) => this.#runExport(format),
      markdown: () => (this.#engine.isLoadingParts() || this.#engine.getPartError() ? this.#engine.ready() : Promise.resolve()).then(() => textPart.load()).then((m) => m.exportToMarkdown(this.#sheet.forExport(this.#exportBase(), this.#exportColumns()), this.#exportColumns())),
      customItems: (params, defaults) => {
        const own = this.#rx ? this.#rx.menuItems(params, defaults) : defaults;
        const all = this.#ph ? this.#ph.menu(params, own) : own;
        return this.#menuItems ? this.#menuItems(params, all) : all;
      },
      rawAt: (r, c) => this.#rawAt(r, c),
      isEditable: (col, row) => this.#isEditable(col, row),
      focusGrid: () => this.#focusGrid(),
      fillOn: () => this.#ui?.fillHandleOn() ?? false,
      swipeActions: () => this.#pv.swipeActions,
    };
  }

  /** What the row part reads from the element */
  #rowHost(): RowExtrasHost<T> {
    return {
      ctx: this.#ctx,
      view: () => this.#view,
      options: () => this.#rowOpts!,
      addCss: (css) => this.#addCss(css),
      paste: (text) => void this.edit?.pasteText(text),
      gestures: this.#viewGestures,
      toggle: this.#toggle,
    };
  }

  /** Shows or hides the formula bar, and brings it to the active cell */
  #syncExtras(state: GridState<T>): void {
    const want = this.hasAttribute('formula-bar');
    if (this.#extras) {
      this.#extras.setFormulaBar(want);
      this.#extras.sync(state);
    } else if (want && extrasPart.status() !== 'failed' && editingPart.status() !== 'failed') {
      this.#withExtras((extras) => {
        extras.setFormulaBar(true);
        extras.sync(this.#engine.getState());
      });
    }
  }

  #runExport(format: ExportFormat): void {
    if (this.#engine.isLoadingParts() || this.#engine.getPartError()) {
      this.#engine.ready().then(() => this.#runExport(format), () => this.#notify(this.#tr('loadError')));
      return;
    }
    if (this.onBeforeExport || this.onAfterExport) void this.exportAs(format);
    else if (format === 'csv' || format === 'json') {
      const content = format === 'csv' ? this.exportCSV() : this.exportJSON();
      this.#emit('cobalt-export', { format, content });
      this.#download(content, format === 'csv' ? 'text/csv' : 'application/json', `cobalt-grid.${format}`);
    } else {
      void this.#exportFile(format);
    }
  }

  /** Adds a style sheet to the shadow root, for a module that loaded after the shell was drawn. */
  #addCss(css: string): void {
    // Browsers hide the nonce attribute once read, and leave it as empty text
    addShadowCss(this.#shadow, css, this.nonce || this.getAttribute('nonce') || undefined);
  }

  #themeCss = false;
  #marksAsked = false;

  /** The high-contrast theme and a request for more contrast turn the stronger state cues on, so the part that draws them starts for either */
  #askMarks(): void {
    const more = this.getAttribute('theme') === 'high-contrast' || (typeof matchMedia === 'function' && matchMedia('(prefers-contrast: more)').matches);
    if (!more && !this.#marksAsked) return;
    const first = !this.#marksAsked;
    this.#marksAsked = true;
    void (first ? this.#ask('@display') : Promise.resolve()).then(() => this.#ask('state-marks'));
  }

  /** A theme outside the first load shows the default until its part arrives. A failed load leaves it so. */
  #loadTheme(): void {
    const theme = this.getAttribute('theme');
    if (this.#themeCss || !theme || !LATE_THEMES.includes(theme)) return;
    const add = (mod: NonNullable<ReturnType<typeof themesPart.get>>) => {
      if (this.#themeCss) return;
      this.#themeCss = true;
      this.#addCss(mod.LATE_THEME_CSS);
    };
    const ready = themesPart.get();
    if (ready) add(ready);
    else themesPart.load().then(add, () => undefined);
  }

  #rendererCss = false;
  #renderersAsked = false;
  #slotsAsked = false;

  /** The renderers module loaded: custom cells and sparklines can be drawn. The cells that showed their text draw again. */
  #onRenderers(): void {
    const m = this.#parts.renderers.get();
    if (!m || !this.#shellMounted || !this.isConnected) return;
    if (!this.#rendererCss) this.#addCss(m.RENDERER_CSS);
    this.#rendererCss = true;
    this.#slots?.redraw();
  }

  /** The renderers module, or null until it has loaded. Asking starts the load. */
  #renderers(): typeof import('./renderers.js') | null {
    const m = this.#parts.renderers.get();
    if (!m && !this.#renderersAsked) {
      this.#renderersAsked = true;
      void this.#parts.renderers.load().then(() => this.#onRenderers());
    }
    return m;
  }

  /** Makes the menu controller from its module, and adds the rules the menus use. */
  #makeMenu(m: typeof import('./menu-part.js')): MenuController<T> {
    if (!this.#menu) {
      this.#addCss(m.MENU_CSS);
      this.#menu = new m.MenuController<T>(this.#ctx, this.#shadow, this, {
        autosize: (keys) => this.#autosize(keys),
        canGroup: () => this.hasAttribute('group-panel'),
        pinnedAreas: () => {
          const layout = this.#colLayout;
          return layout && this.hasAttribute('resizable-pinned-areas') ? { layout: layout as ColumnLayout<Record<string, unknown>>, set: (side, change) => void this.setPinnedArea(side, change) } : null;
        },
        withExtras: (fn) => this.#withX(fn),
      });
    }
    return this.#menu;
  }

  /** Loads the column extras when the grid uses one of their features, and tells them the grid changed */
  #syncX(state: GridState<T>): void {
    if (this.#x) this.#x.sync();
    else if (state.quickSearch || headerPart.get()?.extrasNeeded(state, this)) this.#withX();
    if (!this.#slotsAsked && headerPart.get()?.slotsNeeded(state)) {
      this.#slotsAsked = true;
      void this.#ask('@headerSlots');
    }
  }

  /** Runs `fn` with the column extras, loading their module first when this is the first use. */
  #withX(fn?: (x: ColumnExtras<T>) => void): void {
    const m = columnExtrasPart.get();
    if (!m) return void columnExtrasPart.load().then((p) => p && this.isConnected && this.#withX(fn));
    if (!this.#x) {
      this.#x = new m.ColumnExtras<T>(this, this.#ctx);
      this.#addCss(m.EXTRAS_CSS);
    }
    this.#x.sync();
    fn?.(this.#x);
  }

  /** Runs `fn` with the menu controller, loading its module first when this is the first menu. */
  #withMenu(fn: (menu: MenuController<T>) => void): void {
    if (this.#menu) return fn(this.#menu);
    const ready = menuPart.get();
    if (ready) return fn(this.#makeMenu(ready));
    this.#menuWaiting.push(fn);
    if (this.#menuPending) return;
    this.#menuPending = true;
    void menuPart.load().then((m) => {
      this.#menuPending = false;
      const waiting = this.#menuWaiting.splice(0);
      if (!this.#shellMounted || !this.isConnected) return;
      if (m) {
        const menu = this.#makeMenu(m);
        for (const run of waiting) run(menu);
      } else this.#notify(this.#ctx.t('loadFailed'));
    });
  }

  /** Draws the pagination bar. Its module loads the first time pagination is on. */
  #syncPager(state: GridState<T>): void {
    if (this.#pager) return this.#pager.update(state);
    if (!state.pagination.enabled) return;
    const m = pagerPart.get();
    if (m) {
      this.#addCss(m.PAGER_CSS);
      this.#pager = new m.Pager<T>(this.#ctx, this.#pagerEl);
      return this.#pager.update(state);
    }
    if (this.#pagerAsked) return;
    this.#pagerAsked = true;
    void pagerPart.load().then((p) => {
      if (!p) return this.#notify(this.#ctx.t('loadFailed'));
      if (this.#shellMounted && !this.#pager) this.#syncPager(this.#engine.getState());
    });
  }

  /** Loads the group bands, the header keys and the group panel the first time one is needed. */
  #loadChrome(): void {
    if (this.#chromeAsked) return;
    this.#chromeAsked = true;
    void menuPart.load();
    void this.#parts.chrome.load().then((m) => {
      if (!m || !this.#shellMounted || !this.isConnected) {
        // Loaded after the element left the page, so asked for again when it comes back
        if (m) this.#chromeAsked = false;
        return;
      }
      this.#addCss(m.CHROME_CSS);
      const navHooks: HeaderNavHooks<T> = {
        layout: () => this.#colLayout,
        floatingFilters: () => this.hasAttribute('floating-filters'),
        collapsed: () => this.#collapsedBands,
        toggleBand: (key, keys) => this.#toggleBand(key, keys),
        groupKeys: (key, level) => this.#groupKeys(key, level),
        openMenu: (colKey, anchor, below) => {
          const col = this.#engine.getState().visibleColumns.find((c) => c.key === colKey);
          if (!col) return;
          const r = below?.getBoundingClientRect();
          this.#withMenu((menu) => menu.openColumnMenu(col, r ? { x: this.#rtl ? r.right : r.left, y: r.bottom } : anchor));
        },
        announce: (text) => {
          this.#liveEl.textContent = text;
        },
        focusGrid: () => this.#focusGrid(),
        selectCell: (r, c) => this.#selection?.select(r, c),
        scrollToColumn: (ci) => this.#ensureColumnVisible(ci),
        changed: () => this.#paint(),
        idOf: (level, ci) => `${this.#uid}-hdr-${level}-${ci}`,
        byId: (id) => this.#shadow.getElementById(id),
        isGrid: (target) => target === this.#viewportEl,
      };
      this.#headerNav = new m.HeaderNav<T>(this.#ctx, navHooks);
      this.#groupPanel = new m.GroupPanel<T>(this.#ctx, this.#dragState);
      this.#gridEl.parentElement?.before(this.#groupPanel.el);
      this.#render();
    });
  }

  /** Arrow Up before the header keys have loaded: wait for them, then go into the header. */
  #enterHeaderLate(e: KeyboardEvent): void {
    const a = this.#engine.getState().activeCell;
    if (!a || a.rowIndex !== 0 || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    e.preventDefault();
    this.#loadChrome();
    void this.#parts.chrome.load().then(() => this.#headerNav?.enter());
  }

  /** Collapses a group band to its first column, or opens it again. */
  /** The names draw with the first body. The interactive header loads next, and takes over the same markup. */
  #startHeader(): void {
    if (this.#header) return;
    const start = (m: NonNullable<ReturnType<typeof headerPart.get>>): void => {
      if (this.#header) return;
      this.#header = m.createHeaderView<T>(this.#headerEl);
      this.#unwatchSpacing ??= m.watchSpacing(this.#viewportEl);
      if (!this.#headerFeatureCss) {
        this.#headerFeatureCss = true;
        this.#addCss(m.HEADER_FEATURE_CSS);
      }
    };
    const have = headerPart.get();
    if (have) return start(have);
    // A double click on a header before its code has loaded opens the rename box once it has
    if (this.#headerLoading) return;
    this.#headerLoading = true;
    let early: string | null = null;
    // On the shadow root: the header host is replaced when the view takes over the grid
    const host = this.shadowRoot!;
    const remember = (e: Event): void => {
      early = (e.target as Element).closest?.('[role="columnheader"][data-col-key]')?.getAttribute('data-col-key') ?? null;
    };
    host.addEventListener('dblclick', remember);
    void headerPart.load().then((m) => {
      this.#headerLoading = false;
      host.removeEventListener('dblclick', remember);
      if (!m) return;
      start(m);
      if (this.#shellMounted) {
        this.#paint();
        this.#syncX(this.#engine.getState());
      }
      // After the header has drawn, since the view may replace the header host on its first paint
      const key = early;
      if (key && this.#engine.getState().visibleColumns.some((c) => c.key === key && c.renameable)) {
        requestAnimationFrame(() => this.isConnected && this.#headerHooks.startRename?.(key));
      }
    }).catch(() => {
      this.#headerLoading = false;
      host.removeEventListener('dblclick', remember);
    });
  }

  /** The columns as the header lays them out. Kept while the columns, their widths and pins stay the same. */
  #columnLayout(state: GridState<T>, lead: number): ColumnLayout<T> {
    const caps = this.#ph?.caps;
    const key = [state.visibleColumns, state.resolvedWidths, state.columnWidths, state.pinnedColumns, lead, this.#rowOpts?.enableRowDrag, caps?.left, caps?.right];
    if (!this.#colLayout || key.some((v, i) => v !== this.#colLayoutKey[i])) {
      this.#colLayoutKey = key;
      this.#colLayout = computeColumnLayout(state, 150, this.#rowOpts?.enableRowDrag === true, lead > 0, 0, lead > 0, undefined, undefined, caps);
    }
    return this.#colLayout;
  }

  #groupKeys(key: string, level: number): string[] {
    return columnsInGroup(this.#engine.getState().columns, key, level);
  }

  #toggleBand(key: string, keys: string[]): void {
    const next = this.#collapsedBands[key] !== true;
    this.#collapsedBands = { ...this.#collapsedBands, [key]: next };
    const all = this.#engine.getState().columns;
    // A group with `columnGroupShow` columns swaps those. Any other keeps its first column.
    if (all.some((c) => c.columnGroupShow) && this.#parts.chrome.get()?.toggleGroupShow(this.#engine, all, key, next)) return;
    this.#engine.setColumnsHidden(keys.slice(1), next);
  }

  #showColumns: unknown = null;
  #showSeen = new Set<string>();

  /** Puts each `columnGroupShow` column in its group's state the first time it appears */
  #syncGroupShow(state: GridState<T>): void {
    if (state.columns === this.#showColumns) return;
    this.#showColumns = state.columns;
    if (!state.columns.some((c) => c.columnGroupShow)) return;
    void this.#parts.chrome.load().then((m) => m?.startGroupShow(this.#engine, this.#engine.getState().columns, this.#showSeen, this.#collapsedBands));
  }

  // ==================== ZOOM ====================

  #drawZoom(): void {
    if (!this.#shellMounted) return;
    const zoom = this.#zoomLevel;
    const before = this.#scaleNow();
    const top = before.scaled ? before.virtualTop : this.#viewportEl.scrollTop;
    const moved = zoom !== this.#drawnZoom;
    this.#drawnZoom = zoom;
    if (zoom === 1) this.#viewportEl.style.removeProperty('zoom');
    else this.#viewportEl.style.setProperty('zoom', String(zoom));
    this.#zoomBox.hidden = !this.hasAttribute('zoom-control');
    this.#zoomSlider.value = String(Math.round(zoom * 100));
    const text = this.#ctx.num(zoom, { style: 'percent' });
    this.#zoomSlider.setAttribute('aria-valuetext', text);
    this.#zoomReset.textContent = text;
    if (!moved) return;
    this.#paint();
    // The scroll bar can map onto the rows differently now, so they are put back where they were
    this.#viewportEl.scrollTop = top / this.#scaleNow().ratio;
    this.#scrolled();
  }

  /** A zoom the user asked for, which the page is told about */
  #userZoom(zoom: number): void {
    this.zoom = zoom;
  }

  // ==================== COLUMN SIZING ====================

  #autosize(colKeys?: string[]): void {
    this.#withTools((tools) => tools.autosizeColumns(this.#engine, this.#gridEl, colKeys, this.#measure));
  }

  /** Runs `fn` with the module for the rarely used methods, which loads the first time one is called. */
  #withTools(fn: (tools: typeof import('./tools.js')) => void): void {
    const ready = toolsPart.get();
    if (ready) return fn(ready);
    void toolsPart.load().then((m) => {
      if (m) fn(m);
      else this.#notify(this.#ctx.t('loadFailed'));
    });
  }

  // ==================== RENDER ====================

  #viewportSize(): { width: number; height: number } {
    const vp = this.#viewportEl;
    const attrHeight = parseFloat(this.getAttribute('height') ?? '');
    return {
      width: Math.min(vp.clientWidth || FALLBACK_WIDTH, MAX_VIEWPORT_PX),
      height: Math.min(vp.clientHeight || (Number.isFinite(attrHeight) ? attrHeight : FALLBACK_HEIGHT), MAX_VIEWPORT_PX),
    };
  }

  /** Brings a cell into view with the least scrolling. */
  #ensureVisible(rowIndex: number, colIndex: number): void {
    this.#view?.scrollToCell(rowIndex, colIndex);
  }

  /** The row scale of the view, or the plain one before the view has drawn */
  #scaleNow(): RowScale {
    return this.#view ? this.#view.viewport().scale : { scaled: false, canvasHeight: 0, virtualTop: 0, rebase: 0, shift: 0, ratio: 1 };
  }

  /** Scrolls sideways the least distance that shows a column. */
  #ensureColumnVisible(colIndex: number): void {
    const vp = this.#viewportEl;
    const layout = this.#colLayout;
    if (!layout || colIndex < layout.leftCount || colIndex >= layout.centerEnd) return;
    const viewW = Math.max(0, vp.clientWidth - layout.leading - layout.leftWidth - layout.rightWidth - layout.trailing);
    const left = layout.centerOffsets[colIndex];
    const right = left + layout.widths[colIndex];
    const at = toLogicalScrollLeft(vp.scrollLeft, this.#rtl, vp);
    if (left < at) vp.scrollLeft = toNativeScrollLeft(left, this.#rtl, vp);
    else if (viewW > 0 && right > at + viewW) vp.scrollLeft = toNativeScrollLeft(right - viewW, this.#rtl, vp);
  }

  /** Draws what is in view. Cheap enough to run on every scroll event. */
  #paint(): void {
    if (!this.#shellMounted) return;
    let state = this.#engine.getState();
    const { width } = this.#viewportSize();
    if (width !== this.#lastWidth) {
      this.#lastWidth = width;
      const before = state.version;
      this.#engine.setViewportWidth(width);
      state = this.#engine.getState();
      if (state.version !== before) return; // the engine notified, and the nested render painted
    }
    this.#paintShared(state);
  }

  // ==================== THE SHARED VIEW ====================

  /** What a cell shows: its value, and a formula's result */
  readonly #cellValue = (ri: number, ci: number): unknown => {
    const s = this.#engine.getState();
    const row = s.visibleRows[ri];
    const col = s.visibleColumns[ci];
    if (!row || !col) return undefined;
    const raw = getCellValue(row, col);
    return typeof raw === 'string' && raw.startsWith('=') ? this.#evaluateCell(ri, ci) : raw;
  };

  #viewOptions(state: GridState<T>, layout: ColumnLayout<T>, focus: Parameters<HeaderNav<T>['idOf']>[0] | null): ViewOptions<T> {
    const { width, height } = this.#viewportSize();
    this.#sizeSeen = { width, height };
    const base: ViewOptions<T> = {
      gridId: this.#uid,
      rowHeight: this.#engine.getDefaultRowHeight(),
      rowOverscan: this.#engine.getRowOverscan(),
      columnOverscan: COLUMN_OVERSCAN,
      defaultColumnWidth: 150,
      zoom: this.#zoomLevel,
      dir: this.#rtl ? 'rtl' : 'ltr',
      hideHeader: this.hideHeader,
      testIds: false,
      hostAttrs: { 'aria-label': this.#gridName() },
      t: this.#ctx.t as ViewOptions<T>['t'],
      rowDrag: false,
      rowDragRight: false,
      rowSelect: layout.hasRowSelect,
      rowSelectRight: false,
      readOnly: state.readOnly,
      layout,
      initialSize: { width, height },
      activeDescendant: focus && this.#headerNav ? this.#headerNav.idOf(focus) : null,
      // An editor or a focused cell whose row scrolls out of view goes with it
      keepRows: false,
      fillHandle: this.#ui?.fillHandleOn() ? 'fill' : false,
      rowResize: this.hasAttribute('row-resize'),
      cellValue: this.#cellValue,
      locale: this.getAttribute('locale') || undefined,
      cellEditable: this.hasAttribute('editable') ? this.#editable : undefined,
      toggleExpand: this.#toggle,
      toggleDetail: this.#toggle,
      cellButtons: this.#x?.buttons,
      actionMenu: this.#actionMenu,
      change: this.#changeOption(state),
      spans: this.#autoMerge.length > 0 || state.visibleColumns.some((c) => c.colSpan || c.rowSpan) ? this.#spanOption(state) : undefined,
      ...this.#rx?.viewOptions(state, layout, this.#slots),
    };
    return this.#ph ? this.#ph.options(base, state) : base;
  }

  #changeFn: ViewOptions<T>['change'];

  /** The marks of changes a server has not accepted. None without any, so the view keeps its quick way of drawing. */
  #changeOption(state: GridState<T>): ViewOptions<T>['change'] {
    const p = state.pendingChanges;
    if (![p.cells, p.rows, p.rejections, p.elsewhere].some((m) => Object.keys(m).length > 0)) return undefined;
    return (this.#changeFn ??= cellFeaturesPart.get()?.changeSource<T>(() => this.#engine.getState().pendingChanges, this.#ctx.t));
  }

  /** The spans of the cells for the view. Undefined while the cell features have not loaded, which is drawn again when they have. */
  #spanOption(state: GridState<T>): ViewOptions<T>['spans'] {
    const mod = cellFeaturesPart.get();
    if (!mod) return undefined;
    return (this.#spanCache ??= new mod.SpanCache<T>()).option(state, this.#autoMerge);
  }

  /**
   * Asks for the parts of the features this grid uses, and puts the ones that are in into the list the view draws with. Returns false while
   * a part is on its way: the grid is drawn when it arrives, so a grouped grid is never drawn as plain rows.
   */
  #syncFeatures(state: GridState<T>): boolean {
    if (state.columns.some((c) => c.cellClassRules || c.editableWhen !== undefined)) void this.#ask('columns');
    const needRows = rowsNeeded(state) || Boolean(this.#rowOpts?.rowCaption);
    const needExtras = !this.#rx && this.#rowOpts !== null;
    const needCells = cellsNeeded(state, this.#autoMerge.length > 0 || Boolean(this.#ph?.cells));
    const waiting: Array<Promise<unknown>> = [];
    if (needRows && !rowFeaturesPart.get() && !this.#featuresFailed.rows) waiting.push(rowFeaturesPart.load().then((m) => void (m ? undefined : (this.#featuresFailed.rows = true))));
    if (needCells && !cellFeaturesPart.get() && !this.#featuresFailed.cells) waiting.push(cellFeaturesPart.load().then((m) => void (m ? undefined : (this.#featuresFailed.cells = true))));
    if (needExtras && !rowExtrasPart.get() && !this.#featuresFailed.rows) waiting.push(rowExtrasPart.load().then((m) => void (m ? undefined : (this.#featuresFailed.rows = true))));
    if (waiting.length > 0) {
      void Promise.all(waiting).then(() => {
        if (this.#featuresFailed.rows || this.#featuresFailed.cells) this.#notify(this.#ctx.t('loadFailed'));
        if (this.#shellMounted && this.isConnected) this.#paint();
      });
      return false;
    }
    const extras = rowExtrasPart.get();
    if (extras && needExtras) this.#rx = extras.createRowExtras(this.#rowHost(), this);
    // A grid keeps a feature it has used, so one that is not needed for a moment is not taken away and put back
    const rows = rowFeaturesPart.get();
    if (rows && needRows && !this.#featureCss.rows) {
      this.#featureCss.rows = true;
      this.#addCss(rows.ROW_FEATURES_CSS);
      this.#features = [...this.#features, ...(rows.rowFeatures<T>() as RenderFeature<T>[])];
      this.#view?.update({ features: this.#features });
    }
    const cells = cellFeaturesPart.get();
    if (cells && needCells && !this.#featureCss.cells) {
      this.#featureCss.cells = true;
      this.#addCss(cells.CELL_FEATURES_CSS);
      this.#features = [...(cells.cellFeatures as unknown as RenderFeature<T>[]), ...this.#features];
      this.#view?.update({ features: this.#features });
    }
    return true;
  }

  /** Makes the view in the viewport: the header goes into its header host, and the rows and the pinned rows are the view's */
  #enterShared(state: GridState<T>): GridView<T> {
    const vp = this.#viewportEl;
    vp.replaceChildren();
    const layout = this.#columnLayout(state, this.#ui?.leadWidth() ?? 0);
    const slots = new ElementSlots<T>({
      makeEditor: (row, col, ri, ci) => this.#makeEditor(row, col, ri, ci, this.#editing?.initial),
      // Only the element's own editor is a slot. A shared editor is placed by the view's editor feature.
      editing: () => {
        const at = this.#editing ? this.#engine.getState().editingCell : null;
        return at ? (this.#engine.getState().visibleColumns[at.colIndex]?.key ?? null) : null;
      },
      renderers: () => this.#renderers(),
      expanded: (master) => this.#engine.getState().expandedMasterRows.has(master as never),
      detail: () => this.#detailRenderer,
      t: this.#ctx.t as Translate,
    });
    this.#slots = slots;
    // The role, the focus and the keys of the grid are the viewport's, as in the React grid
    for (const name of ['role', 'tabindex', 'aria-multiselectable', 'aria-rowcount', 'aria-colcount', 'aria-activedescendant']) this.#gridEl.removeAttribute(name);
    this.#gridEl.setAttribute('role', 'presentation');
    vp.removeAttribute('role');
    const view = createSharedView<T>({
      host: vp,
      engine: this.#engine,
      options: this.#viewOptions(state, layout, null),
      slots,
      features: this.#features,
      overlayRoot: this.#wrapEl,
      renderCell: this.#cellRenderer ? this.#drawCell : undefined,
      onFill: (source, target) => this.edit?.smartFill(source, target),
      onRowResized: (resized) => this.#emit('cobalt-row-resized', resized),
      gestures: this.#viewGestures,
    });
    this.#gesturesOn = false;
    this.#view = view;
    // The header draws into the view's header host now
    this.#header?.destroy();
    this.#header = null;
    this.#headerEl = view.dom.headerHost as HTMLDivElement;
    this.#startHeader();
    this.#touchAsk();
    return view;
  }

  /** Lets the view go, with everything it holds: the element is leaving the page, and the view is made again when it is back */
  #dropView(): void {
    const view = this.#view;
    if (!view) return;
    this.#view = null;
    this.#rx?.detach();
    view.destroy();
    this.#slots?.releaseAll();
    this.#slots = null;
    this.#header?.destroy();
    this.#header = null;
  }

  /** Draws the header, as markup until the header part has loaded and then through it. `colStart` to `colEnd` are the centre columns drawn. */
  #drawHeader(state: GridState<T>, layout: ColumnLayout<T>, colStart: number, colEnd: number, focus: Parameters<HeaderNav<T>['idOf']>[0] | null, floating: boolean): void {
    const input = {
      state,
      layout,
      colStart,
      colEnd,
      gridId: this.#uid,
      t: this.#ctx.t as unknown as HeaderTranslate,
      showFloatingFilters: floating,
      enableColumnMenu: true,
      collapsedGroups: this.#collapsedBands,
      focus,
      engine: this.#engine,
    };
    if (this.#header) {
      this.#header.update({ ...input, rtl: this.#rtl, hooks: this.#headerHooks, features: headerPart.get()?.headerFeatures as never, text: headerPart.get() as never, ...this.#ph?.header });
    } else {
      // The select-all box is drawn unticked. The interactive header counts the selection when it takes over.
      const select = layout.hasRowSelect ? { checked: false, indeterminate: false, single: this.#engine.getSelectionMode() === 'single' } : null;
      drawStaticHeader<T>(this.#headerEl, { ...input, select, groupKeys: (key, level) => this.#groupKeys(key, level) });
    }
  }

  /** Draws the header into the view's header host, with the centre columns the view draws */
  #drawSharedHeader(state: GridState<T>): void {
    if (!this.#view || this.hideHeader) return;
    const vp = this.#viewportEl;
    const layout = this.#columnLayout(state, this.#ui?.leadWidth() ?? 0);
    const { width } = this.#viewportSize();
    const [colStart, colEnd] = computeCenterColumnRange(layout, toLogicalScrollLeft(vp.scrollLeft, this.#rtl, vp), width, COLUMN_OVERSCAN);
    if (!this.#chromeAsked && layout.bandRows > 0) this.#loadChrome();
    this.#drawHeader(state, layout, colStart, colEnd, this.#headerNav?.target ?? null, this.hasAttribute('floating-filters'));
  }

  /** The viewport moved. The header and the rows follow at once, as the element's own body does. */
  #scrolled(e: Event = new Event('scroll')): void {
    const view = this.#view;
    if (!view) return;
    // A viewport the page resized without a resize event of its own is measured again
    const { width, height } = this.#viewportSize();
    if (width !== this.#sizeSeen.width || height !== this.#sizeSeen.height) this.#paint();
    else this.#drawSharedHeader(this.#engine.getState());
    view.dispatch('scroll', e);
    view.flush();
    this.#checkEditor();
    this.#loadVisible(this.#engine.getState());
  }

  /** An editor whose cell was recycled or scrolled away is gone, so leave edit mode or the keyboard stays dead */
  #checkEditor(): void {
    const at = this.#editing;
    if (at && this.#view && !this.#view.getCellEl(at.rowIndex, at.colIndex)?.querySelector('.cell-input')) {
      this.#editing = null;
      this.#engine.setEditingCell(null);
    }
  }

  /** Draws the grid with the shared view: the header here, and the rows and the pinned rows there */
  #paintShared(state: GridState<T>): void {
    if (!this.#syncFeatures(state)) return;
    // An element out of the page draws no view: it would mount custom cells that nothing then lets go of
    if (!this.#view && !this.isConnected) return;
    const hideHeader = this.hideHeader;
    if (hideHeader && this.#headerNav?.target) this.#headerNav.clear();
    const created = this.#view === null;
    const view = this.#view ?? this.#enterShared(state);
    const layout = this.#columnLayout(state, this.#ui?.leadWidth() ?? 0);
    this.#colLayout = layout;
    this.#drawSharedHeader(state);
    const focus = hideHeader ? null : (this.#headerNav?.target ?? null);
    // The header was drawn after the view first measured it, so the view measures again
    if (created) view.invalidate(Dirty.SIZE);
    view.update({ options: this.#viewOptions(state, layout, focus) });
    this.#slots?.sweep();
    this.#rx?.paint(state, layout);
    this.#ui?.paint(state);
    // The view paints after the element on an engine change, so the editor is looked for once that is done
    if (this.#editing) queueMicrotask(() => this.#checkEditor());
    this.#loadVisible(state);
    this.#setup?.sync(state);
    const pending = this.#pendingScroll;
    if (pending) {
      this.#pendingScroll = null;
      if (pending.colIndex === undefined) this.scrollToRow(pending.rowIndex);
      else this.scrollToCell(pending.rowIndex, pending.colIndex);
    }
  }

  /** A server grid asks for the blocks of the rows in view */
  #loadVisible(state: GridState<T>): void {
    const view = this.#view;
    if (view && state.serverSide.enabled && state.visibleRows.length > 0) this.#engine.ensureRowsLoaded(view.viewport().rowStart, view.viewport().rowEnd);
  }

  #render(): void {
    this.#mountShell();
    const state = this.#engine.getState();
    const t = this.#ctx.t;
    const height = this.getAttribute('height') || '380px';
    this.#wrapEl.style.height = height;
    if (this.#searchInputEl.value !== state.quickSearch) this.#searchInputEl.value = state.quickSearch;

    const rowCount = state.visibleRows.length;
    const hideHeader = this.hideHeader;
        this.#clearFiltersBtn.hidden = !(state.filters.length > 0 || state.compoundFilter || state.quickSearch);
    this.#syncPager(state);
    this.#ui?.sync();
    this.#syncEditing();
    this.#syncX(state);

    // A row feature that has not loaded its code has no rows to show yet, which is not an empty grid
    const waiting = this.#engine.isLoadingParts();
    if (!waiting && this.#announceLater) {
      const kind = this.#announceLater;
      this.#announceLater = null;
      this.#liveEl.textContent = kind === 'sort' ? this.#sortText(state) : this.#tr('announceFiltered', { n: state.filteredRowCount });
    }
    const partError = this.#engine.getPartError();
    const empty = rowCount === 0 && !state.serverSide.enabled && !waiting && !partError;
    const failed = this.#lastLoadError !== null && state.totalRowCount === 0;
    const ss = state.serverSide;
    const blockError = ss.enabled ? ss.error : null;
    this.#syncPartNotice(partError !== null && blockError === null);
    // Rows that wait for the filter and sort code show as they are, so the loading overlay is only for a grid with nothing to show
    const firstLoad = (ss.enabled && ss.initialLoad && blockError === null) || (waiting && rowCount === 0);
    this.#overlayEl.hidden = !(empty || blockError !== null || firstLoad);
    this.#overlayEl.style.top = `${this.#view?.viewport().headerHeight || (hideHeader ? 0 : FALLBACK_HEADER)}px`;
    if (this.hasAttribute('group-panel')) this.#loadChrome();
    this.#syncGroupShow(state);
    if (this.#groupPanel) {
      this.#groupPanel.el.hidden = !this.hasAttribute('group-panel');
      if (!this.#groupPanel.el.hidden) this.#groupPanel.update(state);
    }
    this.#overlayEl.setAttribute('role', blockError !== null ? 'alert' : 'status');
    if (blockError !== null) {
      this.#retryBtn.textContent = t('retry');
      const msg = el('span');
      msg.textContent = `${t('loadError')}: ${blockError}`;
      this.#overlayEl.replaceChildren(msg, this.#retryBtn);
    } else {
      this.#overlayEl.textContent = firstLoad ? t('loading') : !empty ? '' : failed ? t('loadError') : t(state.totalRowCount === 0 ? 'noRows' : 'noMatches');
    }

    this.#statusRows.replaceChildren();
    const strong = el('strong');
    strong.textContent = this.#ctx.num(state.filteredRowCount) + (state.serverSide.moreRows ? '+' : '');
    this.#statusRows.append(`${t('rows')}: `, strong, ` / ${this.#ctx.num(state.totalRowCount)}${state.serverSide.moreRows ? '+' : ''}`);
    this.#statusSelection.textContent = this.#selection?.summary(state) ?? '';

    this.#paint();
    this.#syncExtras(state);
    this.#ph?.render(state);
    this.#afterRender(state);
  }

  /** Shows the bar for a part that could not load, and hides it when it has. It is an alert once, then a status. */
  #syncPartNotice(failed: boolean): void {
    const bar = this.#partNotice;
    if (bar.hidden !== failed) return;
    bar.hidden = !failed;
    clearTimeout(this.#partNoticeTimer);
    if (!failed) return bar.removeAttribute('role');
    const retry = el('button', 'btn', { type: 'button' });
    retry.textContent = this.#ctx.t('retry');
    retry.addEventListener('click', () => this.#engine.retryParts());
    const msg = el('span');
    msg.textContent = this.#ctx.t('loadFailed');
    bar.replaceChildren(msg, retry);
    bar.setAttribute('role', 'alert');
    this.#partNoticeTimer = window.setTimeout(() => bar.setAttribute('role', 'status'), 1000);
  }

  #announcer: Announcer<T> | null = null;

  /** Runs `fn` with the code that says edits, selections and refused changes, which downloads the first time something is said */
  #announcing(fn: (a: Announcer<T>) => void): void {
    void announcePart.load().then((m) => m && fn((this.#announcer ??= new m.Announcer<T>(() => this.#liveEl, () => this.#engine, () => this.#ctx.t))));
  }

  #sortText(state: GridState<T>): string {
    const t = this.#ctx.t;
    const first = state.sortModel[0];
    if (!first) return t('announceSortCleared');
    return t('announceSorted', {
      col: state.columns.find((c) => c.key === first.colKey)?.title ?? first.colKey,
      dir: t(first.direction === 'asc' ? 'ascending' : 'descending'),
    });
  }

  /** Compares with the last render and raises an event for each kind of change a host may care about. */
  #afterRender(state: GridState<T>): void {
    const snap: Snapshot = {
      sortModel: state.sortModel,
      filters: state.filters,
      compoundFilter: state.compoundFilter,
      pageIndex: state.pagination.pageIndex,
      pageSize: state.pagination.pageSize,
      ranges: state.selectionRanges,
      active: state.activeCell,
      widths: state.columnWidths,
      pinned: state.pinnedColumns,
      hidden: state.hiddenColumns,
      order: state.columnOrder,
      rowSel: state.selectedRowIds,
      groups: groupSnapshot(state),
      rejectionSeq: state.pendingChanges.rejectionSeq,
      elsewhere: state.pendingChanges.elsewhere,
    };
    const prev = this.#prev;
    this.#prev = snap;
    if (!prev) return;
    const t = this.#ctx.t;

    if (prev.sortModel !== snap.sortModel) {
      this.#emit('cobalt-sort-change', { sortModel: state.sortModel });
      // A sort that has not been applied yet is said when the code has arrived
      if (this.#engine.isLoadingParts()) this.#announceLater = 'sort';
      else this.#liveEl.textContent = this.#sortText(state);
    }
    if (prev.filters !== snap.filters || prev.compoundFilter !== snap.compoundFilter) {
      this.#emit('cobalt-filter-change', { quickSearch: state.quickSearch, filters: state.filters });
      // The count of a filter that has not been applied yet is not the answer, so it is said when the code has arrived
      if (this.#engine.isLoadingParts()) this.#announceLater = 'filter';
      else this.#liveEl.textContent = t('announceFiltered', { n: state.filteredRowCount });
      for (const change of columnFilterChanges(prev.filters as ColumnFilter[], state.filters)) this.#emit('cobalt-column-filter-change', { colKey: change.colKey, filter: change.filter });
    }
    for (const { groupKey, level, open } of groupToggles(prev.groups as GroupSnapshot, groupSnapshot(state))) {
      this.#emit(open ? 'cobalt-group-open' : 'cobalt-group-close', { groupKey, level });
    }
    if (prev.pageIndex !== snap.pageIndex || prev.pageSize !== snap.pageSize) {
      this.#emit('cobalt-page-change', {
        pageIndex: state.pagination.pageIndex,
        pageSize: state.pagination.pageSize,
        pageCount: state.pageCount,
      });
    }
    // Not when the engine only re-anchored the same cell after rows or columns moved
    const was = prev.active as CellAddress | null;
    const followed = was && state.activeCell && was.rowId !== undefined && was.rowId === state.activeCell.rowId && was.colKey === state.activeCell.colKey;
    if (prev.active !== snap.active && !followed && this.#headerNav?.target) this.#headerNav.clear();
    if (prev.ranges !== snap.ranges || prev.rejectionSeq !== snap.rejectionSeq || prev.elsewhere !== snap.elsewhere) this.#announcing((a) => a.sync());
    if (prev.ranges !== snap.ranges || prev.active !== snap.active) {
      this.#emit('cobalt-selection-change', { activeCell: state.activeCell, ranges: state.selectionRanges as CellRange[] });
    }
    if (prev.widths !== snap.widths) {
      this.#emit('cobalt-column-change', {
        change: 'width',
        colKey: firstChangedKey(prev.widths as Record<string, unknown>, state.columnWidths),
      });
    }
    if (prev.pinned !== snap.pinned) {
      this.#emit('cobalt-column-change', {
        change: 'pin',
        colKey: firstChangedKey(prev.pinned as Record<string, unknown>, state.pinnedColumns),
      });
    }
    if (prev.hidden !== snap.hidden) {
      const before = prev.hidden as Set<string>;
      const colKey = [...state.hiddenColumns, ...before].find((k) => state.hiddenColumns.has(k) !== before.has(k));
      this.#emit('cobalt-column-change', { change: 'visibility', colKey });
    }
    if (prev.order !== snap.order) this.#emit('cobalt-column-change', { change: 'order' });
    if (prev.rowSel !== snap.rowSel) this.#emit('cobalt-row-selection-change', { selectedRowIds: Array.from(state.selectedRowIds) });
  }
}

export function defineCobaltGridElement(tagName = 'cobalt-grid'): void {
  if (typeof customElements !== 'undefined' && !customElements.get(tagName)) {
    customElements.define(tagName, CobaltGridElement);
  }
}

// Auto-register when imported in a browser environment
defineCobaltGridElement();
