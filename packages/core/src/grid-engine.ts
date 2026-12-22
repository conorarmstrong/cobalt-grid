import {
  COMPONENT_FILTER_OPERATOR,
  filterConditions,
  filterStructureProblem,
  filterValueKey,
  type FilterProblem,
  formatCellValue,
  getCellValue,
  naturalCollator,
  paginateRows,
  type FilterRowsOptions,
  type QuickSearchCache,
} from './data-pipeline.js';
import { fieldPathsOverlap, setFieldValue } from './field-path.js';
import { relativeFilterDay } from './relative-day.js';
import { withContext } from './column-context.js';
import { nextInSortCycle, resolveSortCycle } from './column-defaults.js';
import { columnLayoutOf, COLUMN_RESET_PARTS } from './internal/column-reset.js';
import { canMoveColumnTo, movedColumnOrder } from './internal/column-locks.js';
import { isMultiSortGesture, limitSortColumns, type MultiSortKey, type SortGesture } from './internal/sort-rules.js';
import { fitWidths } from './column-fit.js';
import type { FilterFacets } from './filter-facets.js';
import { planRowMoves, replayRowMoves } from './internal/row-order.js';
import { createHold, heldRows, holdIsCurrent, type OrderHold } from './deferred-order.js';
import {
  changeKey,
  emptyPendingChanges,
  markConfirmed,
  withElsewhere,
  markPending,
  markRejected,
  copyPendingChanges,
  withRenamedRow,
  withoutElsewhere,
  withoutRejection,
  type ChangedElsewhere,
  type ChangeReason,
  type ChangeTarget,
} from './pending-changes.js';
import type { EnterpriseLabels } from './enterprise-rows.js';
import type { ServerSideRowModel } from './server-model.js';
import type { ServerHost } from './server-engine.js';
import { querySignature } from './server-total.js';
import { cellFormatsPart, columnEditsPart, enterprisePart, formulasPart, inferPart, pipelinePart, queuePart } from './internal/lazy-parts.js';

import type { ServerFetchOptions, ServerFetchResult } from './server-export.js';
import { PIVOT_GROUP_PREFIX } from './pivot-prefix.js';
import { parsePivotDateKey } from './pivot-date-key.js';
import type { ServerEdits, ServerEditHost } from './server-edits.js';
import { withGrandTotal } from './totals.js';
import type { TransactionQueue } from './transaction-queue.js';
import { isDevelopment } from './internal/dev.js';
import { trackData, untrackData } from './row-tracking.js';
import type { DevCheckInput } from './dev-warnings.js';

import { extractRangeValues } from './range-values.js';
import { fillAddress, fillRanges, reanchorSelection } from './selection-anchor.js';
import { groupMemberKey, sameMembersKey, type GroupMembers, type GroupMembersKey } from './group-member-key.js';
import { normaliseSelectAllScope, selectAllQuery } from './select-all.js';
import { getNestedChildren, hasNestedTreeSource } from './internal/tree-helpers.js';
import {
  CellAddress,
  CellRange,
  CellUpdate,
  ColumnDef,
  ColumnFilter,
  ColumnKey,
  ColumnResetPart,
  CompoundFilter,
  GroupFilter,
  PivotFilter,
  FilterOperator,
  GridOptions,
  GridRow,
  GridState,
  PinPosition,
  PivotConfig,
  QuickSearchOptions,
  RangeValuesOptions,
  RowDropPosition,
  RowId,
  RowKeyError,
  RowsChangedEvent,
  RowTransaction,
  RowTransactionResult,
  SerializedGridState,
  StateExtraKey,
  AggregationFnName,
  ServerBlockRequest,
  SelectAllScope,
  ServerDataSource,
  SortDirection,
  SortModelItem,
  TreeDataConfig,
  TreeFilterMode,
  ValidationResult,
  isGridRow,
  type PinnedAreas,
} from './types.js';
import { GridVirtualizer } from './virtualizer.js';
import {
  HistoryManager,
  placeRows,
  type HistoryAction,
  type HistoryEntry,
  type HistoryEvent,
  type HistoryEventListener,
  type RowChange,
  type StaleCheck,
} from './history.js';
import { ListenerSet } from './internal/listener-set.js';
import type { ColumnEdits } from './internal/column-edits.js';


// This repo's own bundles set `__COBALT_DEV__` through `define`, so esbuild drops the development code at build time.
// Anywhere else it is not declared and `isDevelopment()` decides.
declare const __COBALT_DEV__: boolean | undefined;

export type GridListener<T = Record<string, unknown>> = (state: GridState<T>) => void;
export type GridStateSelector<T = Record<string, unknown>, R = unknown> = (state: GridState<T>) => R;
export type GridSelectorListener<R> = (next: R, prev: R) => void;
export type GridSelectorEqualityFn<R> = (a: R, b: R) => boolean;
export type RowsChangedListener<T = Record<string, unknown>> = (event: RowsChangedEvent<T>) => void;

/** Tree work that sits in the code that loads when tree data is used, so the grid does not carry it. */
export interface TreeOps<T = Record<string, unknown>> {
  /** The ids of the open nodes that share a parent with `nodeId` */
  siblings(rows: GridRow<T>[], nodeId: string): string[];
  /** `getRowId` is the grid's own, which names the rows that load */
  load(engine: GridEngine<T>, nodeId: string, getRowId?: (data: T, index: number) => RowId): Promise<void>;
  refresh(engine: GridEngine<T>, nodeId?: string): void;
  /** Starts the loads that open nodes are waiting for */
  kick(engine: GridEngine<T>, getRowId?: (data: T, index: number) => RowId): void;
  /** A node was opened: loads it, or tries again after a failure */
  opened(engine: GridEngine<T>, nodeId: string, getRowId?: (data: T, index: number) => RowId): void;
  stateOf(engine: GridEngine<T>, nodeId: string): { status: 'idle' | 'loading' | 'loaded' | 'error'; error?: unknown };
}
/** The part of the grid options that sort rows. */
type SortOptions<T> = Pick<GridOptions<T>, 'sortTypes' | 'postSort' | 'sortWorker'>;

export interface RowPipelineHook<T = Record<string, unknown>> {
  transformRows?: (rows: GridRow<T>[], state: GridState<T>, options?: SortOptions<T>, refresh?: () => void) => GridRow<T>[];
  /** Filters in a worker when `sortWorker.filter` is on. Gives nothing when the page should filter. */
  filterRows?: (rows: GridRow<T>[], state: GridState<T>, options: SortOptions<T>, refresh: () => void, searchCache?: QuickSearchCache) => GridRow<T>[] | undefined;
  /** Widens the rows a filter matched, as `treeData.filterMode` asks. Without a hook that has it, matches stay as they are. */
  treeFilter?: (all: GridRow<T>[], matched: GridRow<T>[], tree: TreeDataConfig<T>) => GridRow<T>[];
  transformColumns?: (columns: ColumnDef<T>[], state: GridState<T>) => ColumnDef<T>[];
  /** The tree features that load later with the grouping code: accordion siblings and `treeData.getChildren`. */
  treeOps?: TreeOps<T>;
  /** The pinned grand totals row for the rows that reach the pipeline, or null for none. */
  grandTotal?: (rows: GridRow<T>[], state: GridState<T>) => GridRow<T> | null;
  /** The pinned grand totals row for values the server worked out, by column key, or null for none. */
  serverGrandTotal?: (values: Record<ColumnKey, unknown>, state: GridState<T>) => GridRow<T> | null;
  /** Sorts with named sort types, orders by search match and runs `postSort`. Gives nothing while its code loads. */
  sortRows?: (rows: GridRow<T>[], state: GridState<T>, options: SortOptions<T>, refresh: () => void) => GridRow<T>[] | undefined;
  /**
   * True when `filterRows` and `sortRows` of the hook do all the filtering and sorting for this state, with the hook's own code. The grid then
   * does not wait for the filter and sort part. Such a hook gives rows from both, never nothing, whenever this is true.
   */
  handlesFilterSort?: (state: GridState<T>) => boolean;
  /** For a hook that loads its code later: calls `notify` when it has, and returns a way to stop. */
  onReady?: (notify: () => void) => () => void;
  /** True while the hook is waiting for its code, so the rows are not yet the ones to show */
  pending?: (state: GridState<T>) => boolean;
}

/** 2 added the compound filter, the tree state, column totals and every pivot setting. Older saved states still restore. */
const STATE_SCHEMA_VERSION = 2;

const AGG_FN_NAMES: ReadonlySet<string> = new Set([
  'sum', 'avg', 'min', 'max', 'count', 'first', 'last', 'distinctCount', 'median', 'stdDev', 'variance', 'range', 'uniqueValues',
]);

/** A copy that shares no arrays, dates or objects with the original. Functions are kept as they are. */
function cloneValue<V>(v: V): V {
  if (Array.isArray(v)) return v.map(cloneValue) as unknown as V;
  if (v instanceof Date) return new Date(v.getTime()) as unknown as V;
  if (isRecord(v)) {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) setOwn(out, k, cloneValue(x));
    return out as V;
  }
  return v;
}

// Set by bundlers and Node. Not there in a plain browser page, where nothing is logged.

/**
 * Column keys and ids come from data and saved views, so a key can be `constructor` or `__proto__`.
 * Reading `map['constructor']` on a plain object gives a function, and writing `map['__proto__']`
 * changes the prototype, so maps keyed by them are read and written through these two.
 */
const hasOwn = (map: object, key: string): boolean => Object.prototype.hasOwnProperty.call(map, key);
function own<V>(map: Record<string, V> | undefined, key: string): V | undefined {
  return map && hasOwn(map, key) ? map[key] : undefined;
}
function setOwn<V>(map: Record<string, V>, key: string, value: V): void {
  Object.defineProperty(map, key, { value, writable: true, enumerable: true, configurable: true });
}

function validPageSize(n: unknown): n is number {
  return Number.isInteger(n) && (n as number) >= 1 && (n as number) <= 10000;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** One filter that does nothing useful, from `getFilterProblems`. */
export interface FilterProblemReport {
  colKey: ColumnKey;
  operator: FilterOperator | (string & {});
  reason: FilterProblem;
}

/** What `restoreState` left out of a saved state, and why. */
export interface RestoreReport {
  dropped: Array<{ path: string; reason: string }>;
}

/** Pauses before each new try at loading a part that failed. After the last the grid keeps the error. */
const PART_RETRY_MS = [400, 1500, 4000];

function isMissingKey(id: unknown): boolean {
  return id === undefined || id === null || id === '';
}

function normaliseSelectionLimit(value: number | undefined | null): number | null {
  if (value === undefined || value === null || !Number.isFinite(value)) return null;
  return Math.max(0, Math.floor(value));
}

/**
 * Cobalt Grid — Core Reactive Engine (100% framework-agnostic).
 * Works directly in Vanilla JS, HTMX, Angular, Vue, Svelte, Solid, and React.
 */
/** What an engine that shares the history of another needs from it. */
export interface SharedHistory {
  canUndo(): boolean;
  canRedo(): boolean;
  undo(isStale?: StaleCheck): HistoryEntry | null;
  redo(isStale?: StaleCheck): HistoryEntry | null;
  changedExternallySince(rowId: RowId, colKey: ColumnKey, stamp: number): boolean;
}

export class GridEngine<T = Record<string, unknown>> {
  /** Tells Vue never to wrap the engine in a Proxy, which its private fields do not survive. */
  readonly __v_skip = true;
  #state: GridState<T>;
  #listeners = new Set<GridListener<T>>();
  #rowListeners = new Set<RowsChangedListener<T>>();
  #queuedRowEvents: RowsChangedEvent<T>[] = [];
  #defaultRowHeight: number;
  #rowHeightResolver: ((row: GridRow<T>, index: number) => number | undefined) | null = null;
  #rowHeightFn: ((row: GridRow<T>) => number | undefined) | null = null;
  /** Heights people set by dragging a row's edge. They win over every other height. */
  #userRowHeights = new Map<RowId, number>();
  #rowOverscan = 6;
  /** Rows a person pinned. They stay in the data and leave the scrolling rows. */
  #userPins = new Map<RowId, 'top' | 'bottom'>();
  /** Server-side grids: the row as it was when pinned, kept for when its block leaves the cache. */
  #serverPinned = new Map<RowId, GridRow<T>>();
  /** Where rows stay pinned while they are selected, or null */
  #pinSelected: 'top' | 'bottom' | null = null;
  /** The rows now in the pinned zones because of `userPins` or `pinSelected` */
  #appliedPins = new Set<RowId>();
  #rowSpacing = 0;
  #selectionMode: 'single' | 'multiple' = 'multiple';
  #maxSelectedRows: number | null = null;
  #maxSelectedCells: number | null = null;
  #rowSelectableFn: ((row: GridRow<T>) => boolean) | null = null;
  #selectableVersion = 0;
  #selectAllScope: SelectAllScope = 'filtered';
  #groupSelectsChildren = false;
  /** Totals the user chose for a column, over the column's own `aggFunc`. Null is no total. */
  #aggOverrides = new Map<ColumnKey, AggregationFnName | null>();
  /** Titles the user typed, by column. Replaced, never changed, so a reader can compare it by identity. */
  #titles: ReadonlyMap<ColumnKey, string> = new Map();
  /** The widths the user gave pinned areas. Replaced, never changed. */
  #pinnedAreas: PinnedAreas = {};
  /** Rows after filter and sort, before grouping, and what the group runs were built from */
  #sortedRows: GridRow<T>[] = [];
  #groupMembers: { key: GroupMembersKey<T>; members: GroupMembers<T> } | null = null;
  #groupStates: { selected: Set<RowId>; version: number; members: GroupMembers<T>; states: Map<string, 'none' | 'some' | 'all'> } | null = null;
  /** Bumped by any change of the selection, so a slow answer for select-all does not undo it */
  #selectionEpoch = 0;
  #defaultColumnWidth: number;
  #getRowId?: (data: T, index: number) => RowId;
  #strictRowKeys: boolean;
  #trackData: boolean;
  #touchedRoots = new Set<object>();
  #touchQueued = false;
  #deferReordering: boolean;
  /** Rows put back by undo or redo during a hold, waiting to be placed by the sort */
  #returning = new Set<RowId>();
  #holdRowsWhileEditing: boolean;
  /** Held row order, or null when rows sort and filter freely */
  #held: OrderHold<T> | null = null;
  #virtualizer: GridVirtualizer<T>;
  #pipelineHooks: RowPipelineHook<T>[] = [];

  /** Columns whose width the user (or API) set explicitly; these opt out of flex */
  #userSizedColumns = new Set<ColumnKey>();
  #viewportWidth = 0;
  #sortCycle: GridOptions<T>['sortCycle'];
  #multiSortKey: MultiSortKey | undefined;
  #maxSortColumns: number | undefined;
  #fitMode: GridOptions<T>['fitColumns'];
  #fitOnce = false;

  /** rowId -> index into rawRows, rebuilt lazily when rawRows is replaced */
  #rowIndexMap: Map<RowId, number> | null = null;
  #rowIndexMapFor: GridRow<T>[] | null = null;

  /** Memoized pipeline stages, keyed by input identity */
  #stageCache: {
    fRaw?: GridRow<T>[];
    fHidden?: Set<RowId>;
    fCols?: ColumnDef<T>[];
    fFilters?: ColumnFilter[];
    fCompound?: CompoundFilter | null;
    fSearch?: string;
    fVer?: number;
    fOptions?: FilterRowsOptions<T>;
    fDay?: string;
    fTreeEnabled?: boolean;
    fTreeFilterMode?: TreeFilterMode;
    fTreeFilter?: RowPipelineHook<T>['treeFilter'];
    fTreeGetDataPath?: TreeDataConfig<T>['getDataPath'];
    fTreeIdField?: TreeDataConfig<T>['idField'];
    fTreeParentIdField?: TreeDataConfig<T>['parentIdField'];
    fTreeChildrenField?: TreeDataConfig<T>['childrenField'];
    fTreeGetSubRows?: TreeDataConfig<T>['getSubRows'];
    filtered?: GridRow<T>[];
    sIn?: GridRow<T>[];
    sModel?: SortModelItem[];
    sCols?: ColumnDef<T>[];
    sVer?: number;
    sorted?: GridRow<T>[];
  } = {};
  /** `sortTypes` and `postSort`, for the hook that sorts with them. `#sortVer` changes when they or the hook do. */
  #sortOptions: SortOptions<T> = {};
  #sortVer = 0;
  /** Sorts again, for a hook whose answer arrived later */
  #refreshSort = (): void => {
    this.#sortVer++;
    this.recompute(true);
  };
  #searchCache: QuickSearchCache = new WeakMap();
  #facetMemo: {
    rawRows: GridRow<T>[];
    hiddenRowIds: Set<RowId>;
    columns: ColumnDef<T>[];
    filters: ColumnFilter[];
    compound: CompoundFilter | null;
    search: string;
    options: FilterRowsOptions<T> | undefined;
    day: string;
    byColumn: Map<ColumnKey, FilterFacets>;
  } | null = null;
  #searchCacheCols: ColumnDef<T>[] | null = null;
  #searchCacheOptions: FilterRowsOptions<T> | undefined;

  #batchDepth = 0;
  #pendingRows = false;
  #pendingCols = false;
  #pendingEmit = false;

  #ssrm: ServerSideRowModel<T> | null = null;
  #serverSource: ServerDataSource<T> | null = null;
  #serverEdits: ServerEdits<T> | null = null;
  #ssrmBlockSize = 100;
  #ssrmBlocks = new Set<number>();
  #ssrmPending = new Set<number>();
  #format: { locale?: string; currency?: string } = {};
  #context: unknown;
  /** Set once a context is given, so the column callbacks are wrapped to receive it */
  #bindContext = false;
  #baseColumns: ColumnDef<T>[] = [];
  #propColumns: ColumnDef<T>[] = [];
  #columnEdits: ColumnEdits | null = null;
  /** True when columns were omitted or empty, so they are inferred from incoming rows */
  #autoColumns = false;
  #ssrmInflight = 0;
  #ssrmLastRange: [number, number] = [0, 0];
  #ssrmQuerySig = '';
  #ssrmEpoch = 0;
  #ssrmUnsub: (() => void) | null = null;
  #txQueue: TransactionQueue<T> | null = null;
  #txWait: number;
  #history: HistoryManager;
  #undoListeners = new ListenerSet<HistoryEvent>();
  #redoListeners = new ListenerSet<HistoryEvent>();

  /**
   * `holdPipeline` is for a page that hydrates server markup the server wrote without the filter and sort part, though it has loaded
   * here. The first rows are then the pending ones, until `releasePipeline()` lays them out as they are.
   */
  constructor(options: GridOptions<T>, holdPipeline?: boolean) {
    this.#holdPipeline = holdPipeline === true;
    this.#history = new HistoryManager(options.maxUndoHistory ?? 100, () => this.#emit());
    this.#txWait = options.asyncTransactionWaitMillis ?? 50;
    this.#defaultRowHeight = options.defaultRowHeight ?? 36;
    if (options.rowOverscan !== undefined) this.#rowOverscan = options.rowOverscan === 'all' ? Infinity : Math.max(0, Math.floor(Number(options.rowOverscan)) || 0);
    this.#rowHeightFn = options.getRowHeight ?? null;
    this.#rowSpacing = Math.max(0, Math.round(options.rowSpacing ?? 0));
    this.#selectionMode = options.selectionMode === 'single' ? 'single' : 'multiple';
    this.#maxSelectedRows = normaliseSelectionLimit(options.maxSelectedRows);
    this.#maxSelectedCells = normaliseSelectionLimit(options.maxSelectedCells);
    this.#rowSelectableFn = options.isRowSelectable ?? null;
    this.#selectAllScope = normaliseSelectAllScope(options.selectAllScope);
    this.#groupSelectsChildren = options.groupSelectsChildren === true;
    this.#format = { locale: options.locale, currency: options.currency };
    this.#context = options.context;
    this.#bindContext = options.context !== undefined;
    this.#sortCycle = options.sortCycle;
    this.#multiSortKey = options.multiSortKey;
    this.#maxSortColumns = options.maxSortColumns;
    this.#fitMode = options.fitColumns;
    this.#defaultColumnWidth = options.defaultColumnWidth ?? 150;
    this.#getRowId = options.getRowId;
    this.#strictRowKeys = options.strictRowKeys ?? false;
    this.#trackData = options.trackDataMutations === true;
    this.#deferReordering = options.deferReordering ?? false;
    this.#sortOptions = options;
    this.#holdRowsWhileEditing = options.holdRowsWhileEditing ?? true;

    const treeData: TreeDataConfig<T> = {
      ...options.treeData,
      enabled: options.treeData?.enabled ?? false,
      getDataPath: options.treeData?.getDataPath,
      idField: options.treeData?.idField,
      parentIdField: options.treeData?.parentIdField,
      childrenField: options.treeData?.childrenField,
      getSubRows: options.treeData?.getSubRows,
      expandedIds: options.treeData?.expandedIds ?? {},
      defaultExpanded: options.treeData?.defaultExpanded ?? true,
      expandLevel: options.treeData?.expandLevel,
      aggregate: options.treeData?.aggregate ?? false,
      filterMode: options.treeData?.filterMode,
    };

    const rawRows = this.#normalizeRows(options.rows ?? [], undefined, 0, treeData);
    this.#assertUniqueKeys(rawRows);
    this.#autoRowIndex = this.#nextAutoIndex;
    const pinnedTopRows = this.#normalizeRows(options.pinnedTopRows ?? [], 'pinned-top');
    const pinnedBottomRows = this.#normalizeRows(options.pinnedBottomRows ?? [], 'pinned-bottom');

    const hasExplicitColumns = Array.isArray(options.columns) && options.columns.length > 0;
    this.#autoColumns = !hasExplicitColumns;
    const initialColumns = hasExplicitColumns
      ? options.columns!
      : rawRows.length > 0
        ? (inferPart.get()?.inferColumnsFromRows<T>(rawRows) ?? this.#askInfer())
        : [];
    this.#baseColumns = initialColumns;
    this.#propColumns = initialColumns;

    const columnOrder = initialColumns.map((c) => c.key);
    const columnWidths: Record<ColumnKey, number> = {};
    const hiddenColumns = new Set<ColumnKey>();
    const pinnedColumns: Record<ColumnKey, PinPosition> = {};

    for (const col of initialColumns) {
      if (col.width !== undefined) setOwn(columnWidths, col.key, col.width);
      if (col.hidden) hiddenColumns.add(col.key);
      if (col.pinned) setOwn(pinnedColumns, col.key, col.pinned);
    }

    this.#state = {
      rawRows,
      processedRows: rawRows,
      visibleRows: rawRows,
      pinnedTopRows,
      pinnedBottomRows,
      columns: this.#withFormat(initialColumns),
      visibleColumns: [],
      columnOrder,
      columnWidths,
      hasCellFormats: this.#formatted,
      hiddenColumns,
      hiddenRowIds: options.hiddenRowIds ? new Set(options.hiddenRowIds) : new Set<RowId>(),
      pinnedColumns,
      sortModel: options.sortModel ? [...options.sortModel] : [],
      filters: options.filters ? [...options.filters] : [],
      compoundFilter: options.compoundFilter ?? null,
      quickSearch: options.quickSearch ?? '',
      pagination: {
        enabled: options.pagination?.enabled ?? false,
        pageIndex: options.pagination?.pageIndex ?? 0,
        pageSize: options.pagination?.pageSize ?? 50,
      },
      grouping: {
        ...options.grouping,
        columns: options.grouping?.columns ?? [],
        expandedGroups: options.grouping?.expandedGroups ?? {},
        defaultExpanded: options.grouping?.defaultExpanded ?? true,
      },
      treeData,
      pivot: {
        // Settings with no default pass as they are
        ...options.pivot,
        enabled: options.pivot?.enabled ?? false,
        rowGroupColumns: options.pivot?.rowGroupColumns ?? [],
        pivotColumns: options.pivot?.pivotColumns ?? [],
        valueColumns: options.pivot?.valueColumns ?? [],
        showRowTotals: options.pivot?.showRowTotals ?? true,
        showGrandTotal: options.pivot?.showGrandTotal ?? true,
        expandedGroups: options.pivot?.expandedGroups ?? {},
        defaultExpanded: options.pivot?.defaultExpanded ?? true,
      },
      masterDetail: {
        enabled: options.masterDetail?.enabled ?? false,
        detailHeight: options.masterDetail?.detailHeight ?? 220,
        isRowMaster: options.masterDetail?.isRowMaster,
        getDetailHeight: options.masterDetail?.getDetailHeight,
        singleOpen: options.masterDetail?.singleOpen,
        autoDetailHeight: options.masterDetail?.autoDetailHeight,
      },
      expandedMasterRows: new Set<RowId>(),
      selectedRowIds: new Set<RowId>(),
      activeCell: null,
      selectionRanges: [],
      editingCell: null,
      readOnly: Boolean(options.readOnly),
      validationErrors: {},
      pendingChanges: emptyPendingChanges(),
      totalRowCount: rawRows.length,
      filteredRowCount: rawRows.length,
      reorderHeld: false,
      reorderHeldCount: 0,
      pageCount: 1,
      version: 0,
      dataVersion: 0,
      resolvedWidths: {},
      serverSide: {
        enabled: Boolean(options.serverSide),
        loading: Boolean(options.serverSide),
        initialLoad: Boolean(options.serverSide),
        error: null,
      },
      totals: { groupTotals: options.groupTotals ?? null, grandTotal: options.grandTotal ?? null },
    };
    if (options.ignoreAccents || options.searchOptions || options.externalFilter || options.isBlank) {
      this.#state.filterOptions = {
        ignoreAccents: options.ignoreAccents,
        search: options.searchOptions,
        external: options.externalFilter,
        isBlank: options.isBlank,
      };
    }

    if (options.serverSide) this.#startServer(options.serverSide);

    this.#virtualizer = new GridVirtualizer<T>({
      rowCount: 0,
      defaultRowHeight: this.#defaultRowHeight,
      columns: [],
      columnWidths: this.#state.columnWidths,
      pinnedColumns: this.#state.pinnedColumns,
      defaultColumnWidth: this.#defaultColumnWidth,
    });

    this.recompute(false);
    this.#warnFilterProblems();
    this.#devCheck(['columns', 'rows', 'tree', 'grouping', 'sort']);
    if (this.#ssrm) this.ensureRowsLoaded(0, this.#ssrmBlockSize - 1);
  }

  /** Checks for settings that look wrong, in development only. The checks load on demand and never throw. */
  #devCheck(parts: DevCheckInput<T>['parts']): void {
    if (typeof __COBALT_DEV__ !== 'undefined' ? __COBALT_DEV__ : isDevelopment()) {
      import('./dev-warnings.js')
        .then((m) => m.checkDevelopment({ state: this.#state, hasGetRowId: this.#getRowId !== undefined, parts }))
        .catch(() => undefined);
    }
  }

  /** Release subscriptions (server-side row model). */
  public destroy(): void {
    this.#destroyed = true;
    this.#txDestroyed = true;
    this.#txFlushAsked = false;
    this.#txQueue?.cancel(new Error('The grid was destroyed before the queued transaction ran'));
    this.#ssrmUnsub?.();
    this.#ssrmUnsub = null;
    this.#listeners.clear();
    this.#rowListeners.clear();
    this.#undoListeners.clear();
    this.#redoListeners.clear();
  }

  /**
   * Re-attach after `destroy()`. Lets a host that tears down and sets up again
   * (React StrictMode effects, a custom element moved in the DOM) reuse the engine.
   */
  public attach(): void {
    this.#destroyed = false;
    if (this.#ssrm && !this.#ssrmUnsub) {
      this.#ssrmUnsub = this.#ssrm.subscribe(() => this.recompute(true, 'rows'));
      this.recompute(true, 'rows');
    }
  }

  /**
   * Swap the server-side data source, or pass null to go back to client-side rows. Blocks already
   * fetched are dropped, and answers still in flight are ignored. The first block loads at once.
   */
  public setServerSide(source: ServerDataSource<T> | null): void {
    this.#ssrm?.disconnect();
    this.#ssrmUnsub?.();
    this.#ssrmUnsub = null;
    this.#ssrm = null;
    this.#serverSource = null;
    this.#ssrmBlocks.clear();
    this.#ssrmPending.clear();
    this.#ssrmEpoch++;
    this.#ssrmInflight = 0;
    this.#ssrmQuerySig = '';
    this.#ssrmLastRange = [0, 0];
    this.#state.serverSide = { enabled: source !== null, loading: source !== null, initialLoad: source !== null, error: null };
    // Edits belong to the source they were made on
    this.#serverEdits = null;
    this.#state.pendingChanges = emptyPendingChanges();
    this.#serverStarting = null;
    if (source) this.#startServer(source);
    this.recompute(true, 'rows');
    if (this.#ssrm) this.ensureRowsLoaded(0, this.#ssrmBlockSize - 1);
  }

  #serverStarting: ServerDataSource<T> | null = null;

  /**
   * Makes the row model for a data source. It loads with the first server-side grid, so when it
   * has not loaded yet the grid shows its loading state and takes the source when the part arrives.
   */
  #startServer(source: ServerDataSource<T>): void {
    const mod = enterprisePart.get();
    if (mod) {
      this.#attachServer(source, mod);
      return;
    }
    this.#serverStarting = source;
    enterprisePart.load().then(
      (loaded) => {
        if (this.#serverStarting !== source) return;
        this.#serverStarting = null;
        this.#attachServer(source, loaded);
        this.recompute(true, 'rows');
        this.ensureRowsLoaded(0, this.#ssrmBlockSize - 1);
      },
      (error: unknown) => {
        if (this.#serverStarting !== source) return;
        this.#serverStarting = null;
        this.#state.serverSide = { ...this.#state.serverSide, loading: false, error: error instanceof Error ? error.message : String(error) };
        this.recompute(true, 'rows');
      }
    );
  }

  #attachServer(source: ServerDataSource<T>, mod: NonNullable<ReturnType<typeof enterprisePart.get>>): void {
    this.#ssrm = this.#makeServerModel(source, mod);
    this.#ssrmBlockSize = this.#ssrm.getBlockSize();
    this.#ssrmUnsub = this.#ssrm.subscribe(() => this.recompute(true, 'rows'));
  }

  /** The row model for a data source, and the route for edits when the source takes them. */
  #makeServerModel(source: ServerDataSource<T>, mod: NonNullable<ReturnType<typeof enterprisePart.get>>): ServerSideRowModel<T> {
    this.#serverSource = source;
    const model = new mod.ServerSideRowModel<T>(source, {
      getRowId: this.#getRowId,
      strictRowKeys: this.#strictRowKeys,
      fieldFor: (colKey) => this.#state.columns.find((c) => c.key === colKey)?.field ?? colKey,
      decorate: (row) => (this.#serverEdits ? this.#serverEdits.decorate(row) : row),
      labels: () => (this.#pipelineHooks.find((h) => 'getLabels' in h) as { getLabels?: () => EnterpriseLabels | undefined } | undefined)?.getLabels?.(),
    });
    if (source.updateRows || source.addRows || source.removeRows) this.#serverEdits = new mod.ServerEdits<T>(source, this.#serverEditHost());
    if (source.updateRows) this.#state.serverSide = { ...this.#state.serverSide, editable: true };
    return model;
  }

  /** Change the master-detail settings after the grid was made. */
  public setMasterDetail(config: Partial<GridState<T>['masterDetail']>): void {
    this.#state.masterDetail = { ...this.#state.masterDetail, ...config };
    this.recompute(true, 'rows');
  }

  #cacheEpoch = 0;

  /**
   * Counts calls to `invalidateCaches`. A formula cache keeps its results while the rows are the
   * same objects, so it drops them when this number moves.
   */
  public get cacheVersion(): number {
    return this.#cacheEpoch;
  }

  /**
   * Drop the memoised filter, sort and search results and run the pipeline again.
   * Call this when something the engine cannot see has changed: a `valueGetter`
   * or `comparator` that reads outside state, or row data mutated in place.
   */
  public invalidateCaches(): void {
    this.#cacheEpoch++;
    this.#applyColumnsInternal(this.#propColumns);
    this.#stageCache = {};
    this.#held = null;
    this.#searchCache = new WeakMap();
    this.#rowIndexMap = null;
    this.#touchData();
    this.recompute(true);
  }

  /**
   * Tell the engine that the data of these rows was changed in place. The rows are re-read, and
   * filter, sort, search, totals and formulas run again, which costs a pass over all rows. Rows
   * that are not in the grid are ignored. Returns how many rows were refreshed. With
   * `trackDataMutations` the engine calls this itself after a write to a row's data.
   */
  public refreshRows(rowIds: Iterable<RowId>): number {
    const s = this.#state;
    const ids = new Set(rowIds);
    let n = 0;
    const swap = (list: GridRow<T>[]) => (list.some((r) => ids.has(r.id)) ? list.map((r) => (ids.has(r.id) ? (n++, { ...r }) : r)) : list);
    s.rawRows = swap(s.rawRows);
    s.pinnedTopRows = swap(s.pinnedTopRows);
    s.pinnedBottomRows = swap(s.pinnedBottomRows);
    if (n === 0) return 0;
    this.#rowIndexMap = null;
    this.#cacheEpoch++;
    this.#stageCache = {};
    this.#searchCache = new WeakMap();
    this.#touchData();
    this.recompute(true, 'rows');
    return n;
  }

  /** Next index used to derive ids for rows that carry none (`row-N`) */
  #autoRowIndex = 0;
  /** Where auto ids should resume after the last `#normalizeRows` pass */
  #nextAutoIndex = 0;

  /**
   * `row-N` for a keyless row, moved past any id already taken. `taken` holds the ids
   * seen so far in this pass; `existing` the ids of rows already in the grid.
   */
  #autoId(index: number, taken: Set<RowId>, existing: Map<RowId, number> | undefined, floor: { next: number }): RowId {
    let n = index;
    let id: RowId = `row-${n}`;
    while (taken.has(id) || existing?.has(id)) {
      n = Math.max(n + 1, floor.next);
      id = `row-${n}`;
    }
    floor.next = Math.max(floor.next, n + 1);
    taken.add(id);
    return id;
  }

  /** Adds every explicit key in a batch to `taken`, so an auto id never claims a key that comes later */
  #takeExplicitKeys(items: Array<T | GridRow<T>>, taken: Set<RowId>, treeConfig?: TreeDataConfig<T>): void {
    const idField = treeConfig?.idField;
    const seen = new WeakSet<object>();
    const stack = [...items];
    while (stack.length > 0) {
      const item = stack.pop()!;
      if (item !== null && typeof item === 'object') {
        if (seen.has(item)) continue;
        seen.add(item);
      }
      let data: unknown = item;
      if (isGridRow<T>(item)) {
        taken.add(item.id);
        data = item.data;
      } else {
        const record = item as Record<string, unknown>;
        const key = (idField ? record?.[idField] : undefined) ?? record?.id;
        if (key !== undefined && key !== null) taken.add(key as RowId);
      }
      const kids = treeConfig ? getNestedChildren(data as T, treeConfig) : undefined;
      if (kids) stack.push(...kids);
    }
  }

  /**
   * Turns `trackDataMutations` on or off after the engine was made, for the rows it holds now and for the rows it gets later. The custom
   * element calls it for its `track-data-mutations` attribute, which is read when the element is in the page and not when it is made.
   */
  public setTrackDataMutations(on: boolean): void {
    if (this.#trackData === on) return;
    this.#trackData = on;
    const s = this.#state;
    const held = s.rawRows.length + s.pinnedTopRows.length + s.pinnedBottomRows.length;
    if (held === 0) return;
    const swap = (list: GridRow<T>[]) => list.map((r) => (on ? this.#tracked(r) : { ...r, data: untrackData(r.data) }));
    s.rawRows = swap(s.rawRows);
    s.pinnedTopRows = swap(s.pinnedTopRows);
    s.pinnedBottomRows = swap(s.pinnedBottomRows);
    this.#rowIndexMap = null;
    this.#cacheEpoch++;
    this.#stageCache = {};
    this.#searchCache = new WeakMap();
    this.#touchData();
    this.recompute(true, 'rows');
  }

  /** `#normalizeRowsPlain`, then each row's data wrapped to report writes when `trackDataMutations` is on */
  #normalizeRows(
    items: Array<T | GridRow<T>>,
    kindOverride?: GridRow<T>['kind'],
    indexOffset = 0,
    treeConfig: TreeDataConfig<T> | undefined = this.#state?.treeData,
    existing?: Map<RowId, number>
  ): GridRow<T>[] {
    const rows = this.#normalizeRowsPlain(items, kindOverride, indexOffset, treeConfig, existing);
    if (this.#sawFormats && !this.#formatted) this.#useFormats();
    return this.#trackData ? rows.map((r) => this.#tracked(r)) : rows;
  }

  /** A row given in the `GridRow` form had cell formats. Noted as rows are read, since a second pass over them would show in the load time. */
  #sawFormats = false;
  #formatted = false;

  /** A row has cell formats. Number format codes are read by the formula code, so it is loaded, and the rows are drawn again with it. */
  #useFormats(): void {
    this.#formatted = true;
    // The constructor makes the state after its rows, and reads the flag there
    if (this.#state) this.#state.hasCellFormats = true;
    cellFormatsPart.request();
    if (formulasPart.get()) return;
    formulasPart.load().then(
      () => this.refreshRows([...this.#state.rawRows, ...this.#state.pinnedTopRows, ...this.#state.pinnedBottomRows].filter((r) => r.formats).map((r) => r.id)),
      () => undefined
    );
  }

  #tracked(row: GridRow<T>): GridRow<T> {
    return this.#trackData ? { ...row, data: trackData(row.data, this.#onTouched) } : row;
  }

  #onTouched = (root: object): void => {
    this.#touchedRoots.add(root);
    if (this.#touchQueued) return;
    this.#touchQueued = true;
    queueMicrotask(() => {
      const s = this.#state;
      const roots = this.#touchedRoots;
      this.#touchQueued = false;
      this.#touchedRoots = new Set();
      this.refreshRows([...s.rawRows, ...s.pinnedTopRows, ...s.pinnedBottomRows].filter((r) => roots.has(r.data as object)).map((r) => r.id));
    });
  };

  #normalizeRowsPlain(
    items: Array<T | GridRow<T>>,
    kindOverride?: GridRow<T>['kind'],
    indexOffset = 0,
    treeConfig: TreeDataConfig<T> | undefined = this.#state?.treeData,
    existing?: Map<RowId, number>
  ): GridRow<T>[] {
    const strict = this.#strictRowKeys && !kindOverride;
    if (!kindOverride && treeConfig && hasNestedTreeSource(treeConfig)) {
      const idField = treeConfig.idField;
      const out: GridRow<T>[] = [];
      const seenData = new WeakSet<object>();
      let nextIndex = indexOffset;
      const taken = new Set<RowId>();
      let scanned = false;
      const floor = { next: indexOffset };
      const stack: Array<{ item: T | GridRow<T>; parentId: RowId | null }> = [];
      for (let i = items.length - 1; i >= 0; i--) {
        stack.push({ item: items[i], parentId: null });
      }
      while (stack.length > 0) {
        const { item, parentId } = stack.pop()!;
        const index = nextIndex++;
        let row: GridRow<T>;
        if (isGridRow<T>(item)) {
          if (strict && isMissingKey(item.id)) throw this.#missingKeyError(index);
          if (item.formats) this.#sawFormats = true;
          row = { ...item, parentId: item.parentId !== undefined ? item.parentId : parentId };
        } else {
          const record = item as Record<string, unknown>;
          const rawKey = this.#getRowId
            ? this.#getRowId(item, index)
            : (((idField ? record[idField] : undefined) ?? record.id) as RowId | undefined);
          if (strict && isMissingKey(rawKey)) throw this.#missingKeyError(index);
          if (!this.#getRowId && (rawKey === undefined || rawKey === null) && !scanned) {
            scanned = true;
            this.#takeExplicitKeys(items, taken, treeConfig);
          }
          const id = this.#getRowId || (rawKey !== undefined && rawKey !== null) ? (rawKey as RowId) : this.#autoId(index, taken, existing, floor);
          row = {
            id,
            data: item,
            kind: 'data',
            parentId,
          };
        }
        const dataObj = row.data !== null && typeof row.data === 'object' ? (row.data as object) : null;
        if (dataObj) {
          if (seenData.has(dataObj)) continue;
          seenData.add(dataObj);
        }
        out.push(row);
        const kids = getNestedChildren(row.data, treeConfig);
        if (kids) {
          for (let i = kids.length - 1; i >= 0; i--) {
            stack.push({ item: kids[i], parentId: row.id });
          }
        }
      }
      this.#nextAutoIndex = Math.max(nextIndex, floor.next);
      return out;
    }

    const taken = new Set<RowId>();
    let scanned = false;
    const floor = { next: indexOffset + items.length };
    const mapped = items.map((item, i) => {
      const index = i + indexOffset;
      if (isGridRow<T>(item)) {
        if (strict && isMissingKey(item.id)) throw this.#missingKeyError(index);
        if (item.formats) this.#sawFormats = true;
        return kindOverride ? { ...item, kind: kindOverride } : { ...item };
      }
      const record = item as Record<string, unknown>;
      const key = this.#getRowId ? this.#getRowId(item, index) : (record.id as RowId | undefined);
      if (strict && isMissingKey(key)) throw this.#missingKeyError(index);
      if (!this.#getRowId && (key === undefined || key === null) && !scanned) {
        scanned = true;
        this.#takeExplicitKeys(items, taken);
      }
      // Explicit keys were taken by the scan before the first auto id, and #autoId takes its own
      const id = this.#getRowId ? key as RowId : key ?? this.#autoId(index, taken, existing, floor);
      return {
        id,
        data: item,
        kind: kindOverride ?? 'data',
      };
    });
    this.#nextAutoIndex = floor.next;
    return mapped;
  }

  /**
   * Expands any nested child rows inside `rows` when nested-list tree mode is turned on
   * after rows were already loaded. Rows already present in `rows` are preserved without duplication.
   */
  #expandNestedRawRows(rows: GridRow<T>[], treeConfig: TreeDataConfig<T>): GridRow<T>[] {
    const existingData = new Set<unknown>();
    for (const r of rows) existingData.add(r.data);
    const idField = treeConfig.idField;
    const strict = this.#strictRowKeys;
    const seenData = new WeakSet<object>();
    let nextIndex = Math.max(this.#autoRowIndex, rows.length);
    // Filled on the first keyless child only, so keyed data costs nothing
    const taken = new Set<RowId>();
    let scanned = false;
    const floor = { next: nextIndex };
    let changed = false;
    const out: GridRow<T>[] = [];

    for (const r of rows) {
      const dataObj = r.data !== null && typeof r.data === 'object' ? (r.data as object) : null;
      if (dataObj) seenData.add(dataObj);
      const linked = r.parentId === undefined ? { ...r, parentId: null } : r;
      if (linked !== r) changed = true;
      out.push(linked);

      const kids = getNestedChildren(linked.data, treeConfig);
      if (!kids) continue;
      const stack: Array<{ data: T; parentId: RowId }> = [];
      for (let i = kids.length - 1; i >= 0; i--) {
        if (!existingData.has(kids[i])) stack.push({ data: kids[i], parentId: linked.id });
      }
      while (stack.length > 0) {
        const { data, parentId } = stack.pop()!;
        const obj = data !== null && typeof data === 'object' ? (data as object) : null;
        if (obj) {
          if (seenData.has(obj)) continue;
          seenData.add(obj);
        }
        const index = nextIndex++;
        const record = data as Record<string, unknown>;
        const rawKey = this.#getRowId
          ? this.#getRowId(data, index)
          : (((idField ? record[idField] : undefined) ?? record.id) as RowId | undefined);
        if (strict && isMissingKey(rawKey)) throw this.#missingKeyError(index);
        if (!this.#getRowId && (rawKey === undefined || rawKey === null) && !scanned) {
          scanned = true;
          this.#takeExplicitKeys(rows, taken, treeConfig);
        }
        const id = this.#getRowId || (rawKey !== undefined && rawKey !== null) ? (rawKey as RowId) : this.#autoId(index, taken, undefined, floor);
        const childRow: GridRow<T> = { id, data, kind: 'data', parentId };
        existingData.add(data);
        out.push(childRow);
        changed = true;
        const grandKids = getNestedChildren(data, treeConfig);
        if (grandKids) {
          for (let i = grandKids.length - 1; i >= 0; i--) {
            if (!existingData.has(grandKids[i])) stack.push({ data: grandKids[i], parentId: childRow.id });
          }
        }
      }
    }

    this.#autoRowIndex = Math.max(this.#autoRowIndex, nextIndex, floor.next);
    return changed ? out : rows;
  }

  #missingKeyError(index: number): RowKeyError {
    return new RowKeyError(
      'missing-key',
      `Row at position ${index} has no key. Strict row keys are on, so set getRowId or give every row an id.`,
      undefined,
      index
    );
  }

  /**
   * Strict mode only. Throws if two rows in `rows` share a key, or if a key is
   * already held by a row in `existing` that `ignore` does not release.
   */
  #assertUniqueKeys(
    rows: GridRow<T>[],
    existing?: Map<RowId, number>,
    ignore?: Set<RowId> | null
  ): void {
    if (!this.#strictRowKeys) return;
    const seen = new Set<RowId>();
    rows.forEach((r, index) => {
      if (seen.has(r.id) || (existing?.has(r.id) && !ignore?.has(r.id))) {
        throw new RowKeyError(
          'duplicate-key',
          `Row key ${String(r.id)} is already in use. Strict row keys are on, so every key must be unique.`,
          r.id,
          index
        );
      }
      seen.add(r.id);
    });
  }

  /** Register an extensible pipeline hook (used by Grouping, Tree, Pivot, Master-Detail, Formulas). */
  /** True while a row feature that is turned on is still loading its code, so the grid has no rows to show yet. */
  public isLoadingParts(): boolean {
    return (!this.#ssrm && !this.#partError && (this.#pipelineWaiting() || this.#inferPending())) || this.#pipelineHooks.some((h) => h.pending?.(this.#state) === true);
  }

  /** The error of a part that could not be loaded after several tries, or null. The rows show as they are, unfiltered and unsorted, until `retryParts` works. */
  public getPartError(): Error | null {
    return this.#partError;
  }

  #partError: Error | null = null;
  #destroyed = false;

  /** Tries again to load a part that could not be loaded. Does nothing when none failed. */
  public retryParts(): void {
    if (!this.#partError) return;
    this.#partError = null;
    this.#pipelineAsked = false;
    this.#inferAsked = false;
    this.#emit();
    this.recompute(true, 'all');
  }

  /**
   * Resolves when no part the grid needs is still loading, so the rows are filtered, sorted and the columns read. Rejects with the
   * error when a part could not be loaded. Wait for it before reading rows for an export or a select-all.
   */
  public ready(): Promise<void> {
    if (this.#destroyed) return Promise.resolve();
    if (this.#pipelineWaiting()) this.#askPipeline();
    if (this.#inferPending()) this.#askInfer();
    const done = (): boolean => !this.#pipelineWaiting() && !this.#inferPending() && !this.isLoadingParts();
    if (this.#partError) return Promise.reject(this.#partError);
    if (done()) return Promise.resolve();
    return new Promise<void>((resolve, reject) => {
      const stop = this.subscribe(() => {
        if (this.#partError) {
          stop();
          reject(this.#partError);
        } else if (done()) {
          stop();
          resolve();
        }
      });
    });
  }

  /** True while the columns are to be read from the rows and the code that reads them has not arrived. */
  #inferPending(): boolean {
    return this.#autoColumns && this.#state.columns.length === 0 && this.#state.rawRows.length > 0 && !inferPart.get();
  }

  /** Loads a part, and tries again after a pause when that fails. After the last try the error is kept and subscribers are told. */
  #loadPart(load: () => Promise<unknown>, done: () => void, reset: () => void, attempt = 0): void {
    load().then(
      () => {
        if (!this.#destroyed) done();
      },
      (cause: unknown) => {
        if (this.#destroyed) return;
        if (attempt < PART_RETRY_MS.length) {
          setTimeout(() => this.#loadPart(load, done, reset, attempt + 1), PART_RETRY_MS[attempt]);
          return;
        }
        reset();
        this.#partError = cause instanceof Error ? cause : new Error(String(cause));
        this.#emit();
      }
    );
  }

  /** True when a filter, a quick search, a test of your own or a sort is on, which is when the filter and sort code is needed. */
  #needsPipeline(): boolean {
    const s = this.#state;
    const c = s.compoundFilter;
    return s.sortModel.length > 0 || s.filters.length > 0 || (c !== null && c.conditions.length > 0) || s.quickSearch.trim() !== '' || Boolean(s.filterOptions?.external);
  }

  /** True while rows need the filter and sort code and it has not arrived. Such rows are pending: neither filtered nor sorted yet. */
  #pipelineWaiting(): boolean {
    return (!pipelinePart.get() || this.#holdPipeline) && this.#needsPipeline() && !this.#ownHook();
  }

  /** The hook that filters and sorts this state with its own code, so the filter and sort part is not needed */
  #ownHook(): RowPipelineHook<T> | undefined {
    return this.#pipelineHooks.find((h) => h.handlesFilterSort?.(this.#state));
  }

  /** True when the filter and sort part laid out the rows now, which a page that hydrates their markup needs loaded too. */
  public pipelineApplied(): boolean {
    return this.#needsPipeline() && !this.#pipelineWaiting() && !this.#ownHook();
  }

  /** Lays the rows out as they are, when the constructor held the filter and sort part back. */
  public releasePipeline(): void {
    if (!this.#holdPipeline) return;
    this.#holdPipeline = false;
    this.recompute(true);
  }

  #holdPipeline: boolean;
  #pipelineAsked = false;

  /** Loads the filter and sort code once, and lays the rows out again when it has arrived. A failed load is tried again at the next change. */
  #askPipeline(): void {
    if (this.#pipelineAsked || this.#holdPipeline) return;
    this.#pipelineAsked = true;
    this.#loadPart(
      () => pipelinePart.load(),
      () => this.#refreshSort(),
      () => {
        this.#pipelineAsked = false;
      }
    );
  }

  /** The rows that pass the filters. They are all of them when no filter code has loaded, which is only so when none is asked for. */
  #applyFilters(rows: GridRow<T>[]): GridRow<T>[] {
    const s = this.#state;
    const part = pipelinePart.get();
    return (part ? part.applyFilters(rows, s.columns, s.filters, s.compoundFilter, s.quickSearch, this.#searchCache, s.filterOptions) : this.#ownHook()?.filterRows?.(rows, s, this.#sortOptions, this.#refreshSort, this.#searchCache)) ?? rows;
  }

  /** The rows in the order of the sort model. Unsorted when no sort code has loaded, which is only so when there is no sort. */
  #sortPlain(rows: GridRow<T>[]): GridRow<T>[] {
    const s = this.#state;
    const part = pipelinePart.get();
    return (part ? part.sortRows(rows, s.columns, s.sortModel) : this.#ownHook()?.sortRows?.(rows, s, this.#sortOptions, this.#refreshSort)) ?? rows;
  }

  public registerPipelineHook(hook: RowPipelineHook<T>): () => void {
    this.#pipelineHooks.push(hook);
    const stopReady = hook.onReady?.(this.#refreshSort);
    this.#sortVer++;
    try {
      this.recompute(true);
    } catch (err) {
      // A hook that throws on registration must not stay in the pipeline.
      stopReady?.();
      this.#pipelineHooks = this.#pipelineHooks.filter((h) => h !== hook);
      this.recompute(true);
      throw err;
    }
    return () => {
      stopReady?.();
      this.#pipelineHooks = this.#pipelineHooks.filter((h) => h !== hook);
      this.recompute(true);
    };
  }

  public getState(): GridState<T> {
    return this.#state;
  }

  /** Call `fn` for every row in the grid, filtered out or not, in data order. Return `false` to stop. */
  public forEachRow(fn: (row: GridRow<T>, index: number) => boolean | void): void {
    this.#each(this.#state.rawRows, fn);
  }

  /** As `forEachRow`, for the rows that pass the filters, in sorted order, before paging. Skips rows a server has not sent. */
  public forEachFilteredRow(fn: (row: GridRow<T>, index: number) => boolean | void): void {
    this.#each(this.#state.processedRows, fn);
  }

  /** As `forEachRow`, for the page that is shown. Skips rows a server has not sent. */
  public forEachVisibleRow(fn: (row: GridRow<T>, index: number) => boolean | void): void {
    this.#each(this.#state.visibleRows, fn);
  }

  #each(rows: ReadonlyArray<GridRow<T> | undefined>, fn: (row: GridRow<T>, index: number) => boolean | void): void {
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      if (row && fn(row, i) === false) return;
    }
  }

  /** Turn the grid-level read-only switch on or off. See `GridOptions.readOnly`. */
  public setReadOnly(readOnly: boolean): void {
    if (readOnly === this.#state.readOnly) return;
    this.#state.readOnly = readOnly;
    this.#emit();
  }

  public getVirtualizer(): GridVirtualizer<T> {
    return this.#virtualizer;
  }

  public subscribe(listener: GridListener<T>): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  /**
   * Subscribe to a selected slice of the grid's state. `listener(next, prev)` runs only when
   * `equalityFn(next, prev)` returns `false` (`Object.is` by default). Returns an unsubscribe function.
   */
  public subscribeSelector<R>(
    selector: GridStateSelector<T, R>,
    listener: GridSelectorListener<R>,
    equalityFn: GridSelectorEqualityFn<R> = Object.is
  ): () => void {
    let prev = selector(this.#state);
    return this.subscribe((state) => {
      const next = selector(state);
      if (!equalityFn(next, prev)) {
        const previous = prev;
        prev = next;
        listener(next, previous);
      }
    });
  }

  /**
   * The engine whose undo history this one uses, or null when it has its own. `createTransposedView` sets it
   * to its source, so the grid that shows the view undoes and redoes the source's steps.
   */
  public historySource: SharedHistory | null = null;

  /** Returns the engine's undo/redo `HistoryManager`. */
  public getHistory(): HistoryManager {
    return this.#history;
  }

  /**
   * Push a custom undoable action onto the grid's undo stack.
   * Undoing invokes `action.undo()`, redoing invokes `action.redo()`, and both fire `onUndo`/`onRedo`.
   */
  public pushUndoAction(label: string, action: HistoryAction): HistoryEntry {
    const entry = this.#history.pushAction(label, action);
    this.#emit();
    return entry;
  }

  /** Whether there is an entry available to undo. */
  public canUndo(): boolean {
    return this.#history.canUndo();
  }

  /** Whether there is an entry available to redo. */
  public canRedo(): boolean {
    return this.#history.canRedo();
  }

  /**
   * Undo the latest history entry, applying its custom action, row changes, or cell mutations,
   * and firing `onUndo` listeners. Returns the undone entry, or `null` when the stack is empty.
   */
  public undo(isStale?: StaleCheck): HistoryEntry | null {
    const entry = this.#history.undo(isStale, true);
    if (!entry) return null;
    if (entry.mutations.length === 0 && !entry.rowChanges?.length && !entry.action) return entry;
    try {
      entry.action?.undo();
      if (entry.rowChanges?.length) {
        this.#applyHistoryRowChanges(entry.rowChanges, false, 'undo');
      }
      if (entry.mutations.length > 0) {
        const updates: CellUpdate[] = [];
        for (let i = entry.mutations.length - 1; i >= 0; i--) {
          const m = entry.mutations[i];
          updates.push({ rowId: m.rowId, colKey: m.colKey, value: m.before });
        }
        this.updateCells(updates);
        entry.stamp = this.trackExternalChanges(entry.mutations);
      } else if (entry.action) {
        this.#emit();
      }
    } catch (err) {
      this.#history.cancelUndo(entry);
      throw err;
    }
    this.#history.emitApplied('undo', entry);
    this.#dispatchHistoryEvent('undo', entry);
    return entry;
  }

  /**
   * Redo the latest undone history entry, applying its custom action, row changes, or cell mutations,
   * and firing `onRedo` listeners. Returns the redone entry, or `null` when the stack is empty.
   */
  public redo(isStale?: StaleCheck): HistoryEntry | null {
    const entry = this.#history.redo(isStale, true);
    if (!entry) return null;
    if (entry.mutations.length === 0 && !entry.rowChanges?.length && !entry.action) return entry;
    try {
      if (entry.rowChanges?.length) {
        this.#applyHistoryRowChanges(entry.rowChanges, true, 'redo');
      }
      if (entry.mutations.length > 0) {
        this.updateCells(
          entry.mutations.map((m) => ({ rowId: m.rowId, colKey: m.colKey, value: m.after }))
        );
        entry.stamp = this.trackExternalChanges(entry.mutations);
      }
      // Last, since the formats of a paste go on rows it added
      entry.action?.redo();
      if (entry.action && entry.mutations.length === 0) this.#emit();
    } catch (err) {
      this.#history.cancelRedo(entry);
      throw err;
    }
    this.#history.emitApplied('redo', entry);
    this.#dispatchHistoryEvent('redo', entry);
    return entry;
  }

  /** Subscribe to undo events emitted after an undo step is applied. Returns an unsubscribe function. */
  public onUndo(listener: HistoryEventListener): () => void {
    return this.#undoListeners.add(listener);
  }

  /** Subscribe to redo events emitted after a redo step is applied. Returns an unsubscribe function. */
  public onRedo(listener: HistoryEventListener): () => void {
    return this.#redoListeners.add(listener);
  }

  /**
   * Emit an undo or redo event to `onUndo` / `onRedo` listeners after an external coordinator
   * (such as `useCobaltGrid`) has finished applying the history step.
   */
  public notifyHistoryEvent(direction: 'undo' | 'redo', entry: HistoryEntry): void {
    if (entry.action && entry.mutations.length === 0 && !entry.rowChanges?.length) {
      this.#emit();
    }
    this.#dispatchHistoryEvent(direction, entry);
  }

  #dispatchHistoryEvent(direction: 'undo' | 'redo', entry: HistoryEntry): void {
    const listeners = direction === 'undo' ? this.#undoListeners : this.#redoListeners;
    if (listeners.size === 0) return;
    const event: HistoryEvent = {
      direction,
      entry,
      isAction: Boolean(entry.action),
      undoCount: this.#history.getUndoCount(),
      redoCount: this.#history.getRedoCount(),
    };
    listeners.emit(event);
  }

  #applyHistoryRowChanges(changes: RowChange[], forward: boolean, source: 'undo' | 'redo'): void {
    const adds = changes.filter((c): c is Extract<RowChange, { kind: 'add' }> => c.kind === 'add');
    const removes = changes.filter((c): c is Extract<RowChange, { kind: 'remove' }> => c.kind === 'remove');
    const moves = changes.filter((c): c is Extract<RowChange, { kind: 'move' }> => c.kind === 'move');
    const toRemove = forward ? removes : adds;
    const toInsert = forward ? adds : removes;

    const ids = toRemove.map((c) => c.row.id).filter((id) => this.getRowById(id));
    if (ids.length > 0) this.removeRows(ids, source);
    const entries = placeRows(
      this.#state.rawRows,
      toInsert.filter((c) => !this.getRowById(c.row.id))
    );
    if (entries.length > 0) this.insertRows(entries, source);
    if (moves.length > 1) {
      // More than one move, such as `moveRows`: replay them on the order in one pass and tell once
      const ordered = forward ? moves : moves.slice().reverse();
      const raw = this.#state.rawRows;
      const plan = replayRowMoves(
        raw.map((r) => r.id),
        ordered.map((m) => ({ rowId: m.rowId, to: forward ? m.toIndex : m.fromIndex, hint: forward ? m.fromIndex : m.toIndex }))
      );
      if (plan.steps.length > 0) {
        const byId = this.#getRowIndexMap();
        this.#held = null;
        this.#state.rawRows = plan.order.map((id) => raw[byId.get(id)!]);
        this.#touchData();
        this.recompute(true, 'rows');
        this.#emitRowsChanged({ source, added: [], removed: [], moved: plan.steps, replaced: [] });
      }
      return;
    }
    for (const m of forward ? moves : moves.slice().reverse()) {
      const raw = this.#state.rawRows;
      const at = forward ? m.toIndex : m.fromIndex;
      const target = raw[Math.min(at, raw.length - 1)];
      if (target) this.moveRow(m.rowId, target.id, source);
    }
  }

  /**
   * Listen for rows being added, removed, moved or re-keyed. Cell edits are not
   * reported. Inside `batch` the event is held until the batch has been applied.
   * `setRows` replaces the whole data set and does not fire.
   */
  public onRowsChanged(listener: RowsChangedListener<T>): () => void {
    this.#rowListeners.add(listener);
    return () => {
      this.#rowListeners.delete(listener);
    };
  }

  #emitRowsChanged(event: RowsChangedEvent<T>): void {
    if (this.#rowListeners.size === 0) return;
    if (
      event.added.length === 0 &&
      event.removed.length === 0 &&
      event.moved.length === 0 &&
      event.replaced.length === 0
    ) {
      return;
    }
    if (this.#batchDepth > 0) {
      this.#queuedRowEvents.push(event);
      return;
    }
    // One listener that throws must not stop the others or fail a mutation already applied
    let failure: unknown;
    let failed = false;
    for (const listener of Array.from(this.#rowListeners)) {
      try {
        listener(event);
      } catch (err) {
        if (!failed) failure = err;
        failed = true;
      }
    }
    if (failed) {
      queueMicrotask(() => {
        throw failure;
      });
    }
  }

  #emit(): void {
    if (this.#batchDepth > 0) {
      this.#pendingEmit = true;
      return;
    }
    this.#state = { ...this.#state, version: this.#state.version + 1 };
    for (const listener of this.#listeners) {
      listener(this.#state);
    }
  }

  /**
   * Run several mutations and pay for one pipeline pass and one notification.
   * Batches nest; work is flushed when the outermost batch returns.
   */
  public batch<R>(fn: () => R): R {
    this.#batchDepth++;
    try {
      return fn();
    } finally {
      this.#batchDepth--;
      if (this.#batchDepth === 0) {
        this.#batchPending = null;
        const rows = this.#pendingRows;
        const cols = this.#pendingCols;
        const emit = this.#pendingEmit;
        this.#pendingRows = this.#pendingCols = this.#pendingEmit = false;
        if (rows) this.recompute(true, 'all');
        else if (cols) this.recompute(true, 'columns');
        else if (emit) this.#emit();
        const queued = this.#queuedRowEvents;
        this.#queuedRowEvents = [];
        for (const event of queued) this.#emitRowsChanged(event);
      }
    }
  }

  /**
   * Re-derive state. `scope` limits the work:
   * - 'columns': column order, pinning, flex widths, virtualizer columns (no row work)
   * - 'rows': filter, sort, pipeline hooks, pagination. Column layout is re-derived
   *   afterwards as well, because pivot hooks create columns from the row pass; that
   *   step is cheap.
   * - 'all' (default): both
   */
  public recompute(notify = true, scope: 'all' | 'rows' | 'columns' = 'all'): void {
    if (this.#batchDepth > 0) {
      if (scope !== 'columns') this.#pendingRows = true;
      if (scope !== 'rows') this.#pendingCols = true;
      if (notify) this.#pendingEmit = true;
      return;
    }

    if (scope !== 'columns') this.#recomputeRows();
    // Columns run after rows because pivot hooks derive columns from the row pass
    this.#recomputeColumns();
    this.#reanchorSelection();
    if (this.#held && !this.#state.editingCell && !this.#deferReordering && !this.#ssrm) {
      // The editor closed because its row went, so nothing is left to hold rows for
      this.#held = null;
      this.#recomputeRows();
      this.#recomputeColumns();
      this.#reanchorSelection();
    }

    if (notify) {
      this.#emit();
    }
    if (this.#state.treeData.getChildren && this.#state.treeData.enabled) this.#treeOps()?.kick(this, this.#getRowId);
  }

  #processedIds: Set<RowId> | null = null;
  #anchoredRows: GridRow<T>[] | null = null;
  #anchoredCols: ColumnDef<T>[] | null = null;

  /**
   * Keep the active cell, the editing cell and the selection ranges on the same
   * records and columns after rows or columns changed. See reanchorSelection.
   * Skipped for the server-side model, whose rows load in blocks.
   */
  #reanchorSelection(): void {
    const s = this.#state;
    // While the rows wait for the filter and sort code they are not the rows the selection is of
    if (this.#ssrm || this.#pipelineWaiting()) return;
    if (this.#anchoredRows === s.visibleRows && this.#anchoredCols === s.visibleColumns) return;
    this.#anchoredRows = s.visibleRows;
    this.#anchoredCols = s.visibleColumns;
    if (!s.activeCell && !s.editingCell && s.selectionRanges.length === 0) return;
    const out = reanchorSelection({
      activeCell: s.activeCell,
      editingCell: s.editingCell,
      selectionRanges: s.selectionRanges,
      rows: s.visibleRows,
      cols: s.visibleColumns,
      isElsewhere: s.pagination.enabled
        ? (id) => {
            this.#processedIds ??= new Set(s.processedRows.map((r) => r.id));
            return this.#processedIds.has(id);
          }
        : undefined,
    });
    this.#processedIds = null;
    s.activeCell = out.activeCell;
    s.editingCell = out.editingCell;
    s.selectionRanges = this.#maxSelectedCells === null ? out.selectionRanges : this.#limitSelectionRanges(out.selectionRanges);
  }

  #pinOf(col: ColumnDef<T>): PinPosition {
    const explicit = own(this.#state.pinnedColumns, col.key);
    return explicit !== undefined ? explicit : col.pinned ?? null;
  }

  /** The columns of a pivot the server made: the row columns, then what the server said it made. */
  #serverPivotColumns(): ColumnDef<T>[] {
    const rows = this.#state.pivot.rowGroupColumns.map((key) => ({ key, title: this.getColumn(key)?.title ?? key, width: 160, pinned: 'left' as const, sortable: true }));
    const made = (this.#ssrm?.getPivotColumns() ?? []).map(({ valueColumn: _v, pivotValues: _p, kind, ...c }) => ({ ...c, width: 130, align: 'right' as const, sortable: true, ...(kind === 'total' ? { pinned: 'right' as const } : {}) }));
    return [...rows, ...made];
  }

  #recomputeColumns(): void {
    const s = this.#state;
    const colMap = new Map<ColumnKey, ColumnDef<T>>();
    for (const col of s.columns) colMap.set(col.key, col);

    const ordered: ColumnDef<T>[] = [];
    const seen = new Set<ColumnKey>();
    for (const key of s.columnOrder) {
      const col = colMap.get(key);
      if (col && !seen.has(key)) {
        seen.add(key);
        if (!s.hiddenColumns.has(key)) ordered.push(col);
      }
    }
    // Include any new columns not yet in columnOrder
    for (const col of s.columns) {
      if (!seen.has(col.key) && !s.hiddenColumns.has(col.key)) ordered.push(col);
    }

    let visibleColumns = ordered;
    if (this.#isServerPivot()) {
      visibleColumns = this.#serverPivotColumns();
    } else {
      for (const hook of this.#pipelineHooks) {
        if (hook.transformColumns) {
          visibleColumns = hook.transformColumns(visibleColumns, s);
        }
      }
    }
    // Hiding a column the pivot made, as a closed column group does
    this.#pivotAll = s.pivot.enabled ? visibleColumns : null;
    if (s.pivot.enabled && s.hiddenColumns.size > 0) {
      const own = new Set(s.columns.map((c) => c.key));
      const shown = visibleColumns.filter((c) => own.has(c.key) || !s.hiddenColumns.has(c.key));
      if (shown.length !== visibleColumns.length) visibleColumns = shown;
    }

    // Visual order is always: pinned-left, center, pinned-right
    const left: ColumnDef<T>[] = [];
    const center: ColumnDef<T>[] = [];
    const right: ColumnDef<T>[] = [];
    for (const col of visibleColumns) {
      const pin = this.#pinOf(col);
      if (pin === 'left') left.push(col);
      else if (pin === 'right') right.push(col);
      else center.push(col);
    }
    if (left.length > 0 || right.length > 0) {
      visibleColumns = [...left, ...center, ...right];
    }

    // Resolve widths: explicit widths first, then distribute spare space to flex columns
    const resolved: Record<ColumnKey, number> = {};
    let fixedTotal = 0;
    let flexTotal = 0;
    const flexCols: ColumnDef<T>[] = [];
    for (const col of visibleColumns) {
      const flexes =
        this.#viewportWidth > 0 && (col.flex ?? 0) > 0 && !this.#userSizedColumns.has(col.key);
      if (flexes) {
        flexCols.push(col);
        flexTotal += col.flex as number;
      } else {
        const w = own(s.columnWidths, col.key) ?? col.width ?? this.#defaultColumnWidth;
        setOwn(resolved, col.key, w);
        fixedTotal += w;
      }
    }
    if (flexCols.length > 0) {
      const spare = Math.max(0, this.#viewportWidth - fixedTotal);
      let used = 0;
      flexCols.forEach((col, i) => {
        const min = col.minWidth ?? 60;
        const max = col.maxWidth ?? Infinity;
        let w = Math.floor((spare * (col.flex as number)) / flexTotal);
        if (i === flexCols.length - 1) w = Math.max(w, spare - used);
        w = Math.max(min, Math.min(max, w));
        used += w;
        setOwn(resolved, col.key, w);
      });
    }

    if ((this.#fitMode === 'width' || this.#fitOnce) && this.#viewportWidth > 0 && flexCols.length === 0) {
      // Columns the user sized keep their width. The rest scale to fill what is left.
      const scalable = visibleColumns.filter((c) => c.resizable !== false && !this.#userSizedColumns.has(c.key));
      if (scalable.length > 0) {
        const keys = new Set(scalable.map((c) => c.key));
        let others = 0;
        for (const c of visibleColumns) if (!keys.has(c.key)) others += own(resolved, c.key) ?? 0;
        const fitted = fitWidths(
          scalable.map((c) => ({ width: own(resolved, c.key) ?? this.#defaultColumnWidth, min: c.minWidth ?? 48, max: c.maxWidth ?? Infinity })),
          this.#viewportWidth - others
        );
        scalable.forEach((c, i) => setOwn(resolved, c.key, fitted[i]));
      }
    }

    // Keep the previous identities when nothing changed, so a data edit does not invalidate
    // memoised layout and rows downstream
    const prevCols = s.visibleColumns;
    if (prevCols.length === visibleColumns.length && prevCols.every((c, i) => c === visibleColumns[i])) {
      visibleColumns = prevCols;
    }
    const prevWidths = s.resolvedWidths;
    const widthKeys = Object.keys(resolved);
    if (widthKeys.length === Object.keys(prevWidths).length && widthKeys.every((k) => prevWidths[k] === resolved[k])) {
      s.resolvedWidths = prevWidths;
    } else {
      s.resolvedWidths = resolved;
    }
    s.visibleColumns = visibleColumns;

    this.#virtualizer.updateColumns(
      visibleColumns,
      resolved,
      s.pinnedColumns,
      this.#defaultColumnWidth
    );
  }

  /** Stages 1 and 2, memoised on input identity */
  #runFilterSort(): { filtered: GridRow<T>[]; sorted: GridRow<T>[] } {
    const s = this.#state;
    const c = this.#stageCache;
    // Until the filter and sort code has arrived the rows show as they are, unfiltered and unsorted. Nothing is kept, so they are laid out again when it has.
    if (this.#pipelineWaiting()) {
      this.#askPipeline();
      const raw = s.hiddenRowIds.size > 0 ? s.rawRows.filter((r) => !s.hiddenRowIds.has(r.id)) : s.rawRows;
      return { filtered: raw, sorted: raw };
    }

    // Stage 1: filter (memoized on input identity)
    let filtered: GridRow<T>[];
    // A `relative` filter counts from today, so its result is good for one day only
    const day = relativeFilterDay(s.filters, s.compoundFilter, s.filterOptions);
    const t = s.treeData;
    const treeFilter = t.enabled && t.filterMode && t.filterMode !== 'strict' ? this.#pipelineHooks.find((h) => h.treeFilter)?.treeFilter : undefined;
    // A filter in a worker answers later, and the answer is a new version
    const fv = this.#sortOptions.sortWorker?.filter ? this.#sortVer : 0;
    if (
      c.filtered &&
      c.fDay === day &&
      c.fRaw === s.rawRows &&
      c.fHidden === s.hiddenRowIds &&
      c.fCols === s.columns &&
      c.fFilters === s.filters &&
      c.fCompound === s.compoundFilter &&
      c.fSearch === s.quickSearch &&
      c.fOptions === s.filterOptions &&
      c.fVer === fv &&
      c.fTreeEnabled === t.enabled &&
      c.fTreeFilterMode === t.filterMode &&
      c.fTreeFilter === treeFilter &&
      c.fTreeGetDataPath === t.getDataPath &&
      c.fTreeIdField === t.idField &&
      c.fTreeParentIdField === t.parentIdField &&
      c.fTreeChildrenField === t.childrenField &&
      c.fTreeGetSubRows === t.getSubRows
    ) {
      filtered = c.filtered;
    } else {
      this.#syncSearchCache();
      const sourceRows = s.hiddenRowIds.size > 0 ? s.rawRows.filter((r) => !s.hiddenRowIds.has(r.id)) : s.rawRows;
      filtered =
        this.#pipelineHooks.find((h) => h.filterRows)?.filterRows?.(sourceRows, s, this.#sortOptions, this.#refreshSort, this.#searchCache) ??
        this.#applyFilters(sourceRows);
      if (treeFilter) filtered = treeFilter(sourceRows, filtered, t);
      c.fRaw = s.rawRows;
      c.fHidden = s.hiddenRowIds;
      c.fCols = s.columns;
      c.fFilters = s.filters;
      c.fCompound = s.compoundFilter;
      c.fSearch = s.quickSearch;
      c.fOptions = s.filterOptions;
      c.fVer = fv;
      c.fDay = day;
      c.fTreeEnabled = t.enabled;
      c.fTreeFilterMode = t.filterMode;
      c.fTreeFilter = treeFilter;
      c.fTreeGetDataPath = t.getDataPath;
      c.fTreeIdField = t.idField;
      c.fTreeParentIdField = t.parentIdField;
      c.fTreeChildrenField = t.childrenField;
      c.fTreeGetSubRows = t.getSubRows;
      c.filtered = filtered;
    }

    // Stage 2: sort (memoized)
    let sorted: GridRow<T>[];
    if (c.sorted && c.sIn === filtered && c.sModel === s.sortModel && c.sCols === s.columns && c.sVer === this.#sortVer) {
      sorted = c.sorted;
    } else {
      sorted = this.#pipelineHooks.find((h) => h.sortRows)?.sortRows?.(filtered, s, this.#sortOptions, this.#refreshSort) ?? this.#sortPlain(filtered);
      c.sIn = filtered;
      c.sModel = s.sortModel;
      c.sCols = s.columns;
      c.sVer = this.#sortVer;
      c.sorted = sorted;
    }
    return { filtered, sorted };
  }

  /** Drops the cached search text when the columns or the options it was made with have changed */
  #syncSearchCache(): void {
    const s = this.#state;
    // Fuzzy search loads its code the first time it is asked for, and filters again when it has arrived
    if (s.filterOptions?.search?.mode === 'fuzzy' && !enterprisePart.get()) enterprisePart.load().then(() => this.refreshFilters(), () => undefined);
    if (this.#searchCacheCols !== s.columns || this.#searchCacheOptions !== s.filterOptions) {
      this.#searchCache = new WeakMap();
      this.#searchCacheCols = s.columns;
      this.#searchCacheOptions = s.filterOptions;
    }
  }

  #filterRowsNow(rows: GridRow<T>[]): GridRow<T>[] {
    const s = this.#state;
    const source = s.hiddenRowIds.size > 0 ? rows.filter((r) => !s.hiddenRowIds.has(r.id)) : rows;
    const filtered = this.#applyFilters(source);
    const t = s.treeData;
    const treeFilter = t.enabled && t.filterMode && t.filterMode !== 'strict' ? this.#pipelineHooks.find((h) => h.treeFilter)?.treeFilter : undefined;
    if (!treeFilter) return filtered;
    // Tree filter modes need the whole tree, so match every row, then keep those asked about
    const all = s.hiddenRowIds.size > 0 ? s.rawRows.filter((r) => !s.hiddenRowIds.has(r.id)) : s.rawRows;
    const matched = this.#applyFilters(all);
    const keep = new Set<RowId>();
    for (const r of treeFilter(all, matched, t)) keep.add(r.id);
    return source.filter((r) => keep.has(r.id));
  }

  /** The hold if it still applies, otherwise null with the hold dropped */
  #currentHold(): OrderHold<T> | null {
    const h = this.#held;
    if (!h) return null;
    const s = this.#state;
    if (!holdIsCurrent(h, s) || (!this.#deferReordering && !s.editingCell)) {
      this.#held = null;
      return null;
    }
    return h;
  }

  /**
   * Call before a change that could move or filter rows. Starts a hold from the
   * order shown now when one is wanted, and marks `ids` as changed. A change with no
   * ids still starts the hold, for rows that are about to arrive.
   */
  #noteOrderChange(ids: Iterable<RowId>): void {
    if (this.#ssrm || this.#pipelineWaiting()) return;
    if (!this.#held) {
      if (!this.#deferReordering && !(this.#holdRowsWhileEditing && this.#state.editingCell)) return;
      const s = this.#state;
      this.#held = createHold(this.#runFilterSort().sorted, s.rawRows, s);
    }
    for (const id of ids) this.#held.changed.add(id);
  }

  /**
   * Settle every held row into its sorted and filtered place. Does nothing when no
   * rows are held.
   */
  public refreshOrder(): void {
    if (!this.#held) return;
    this.#held = null;
    this.recompute(true, 'rows');
  }

  /** Turn the hold-until-refresh option on or off. Turning it off settles held rows. */
  public setDeferReordering(on: boolean): void {
    if (this.#deferReordering === on) return;
    this.#deferReordering = on;
    if (!on) this.refreshOrder();
  }

  #recomputeRows(): void {
    if (this.#ssrm) {
      this.#held = null;
      this.#state.reorderHeld = false;
      this.#state.reorderHeldCount = 0;
      this.#recomputeServerRows();
      this.#applyServerGrandTotal();
      // A pinned row is a copy in the pinned zone. The row stays in its place in the result.
      if (this.#userPins.size > 0 || this.#appliedPins.size > 0) this.#applyPins(this.#pinnedNow());
      return;
    }
    const s = this.#state;

    // A hold is of rows that were laid out, so it waits while the rows are pending
    const hold = this.#pipelineWaiting() ? null : this.#currentHold();
    let filtered: GridRow<T>[];
    let sorted: GridRow<T>[];
    if (hold) {
      // The held view is built apart from the memoised stages and never writes to them
      const sortModel = s.sortModel;
      sorted = filtered = heldRows(
        hold,
        s.rawRows,
        this.#getRowIndexMap(),
        (rows) => this.#filterRowsNow(rows),
        // sortRows is stable, so the returning row comes first only when it sorts strictly before
        sortModel.length > 0 && this.#returning.size > 0
          ? { ids: this.#returning, sortsBefore: (row, held) => this.#sortPlain([held, row])[0] === row }
          : undefined
      );
    } else {
      ({ filtered, sorted } = this.#runFilterSort());
    }
    s.reorderHeld = hold !== null;
    s.reorderHeldCount = hold ? hold.changed.size : 0;

    // Stage 3: pipeline hooks (grouping / tree / pivot / master-detail)
    this.#sortedRows = sorted;
    let processed = sorted;
    for (const hook of this.#pipelineHooks) {
      if (hook.transformRows) {
        processed = hook.transformRows(processed, s, this.#sortOptions, this.#refreshSort);
      }
    }

    // Stage 4: paginate
    const { pageRows: page, pageCount, clampedPageIndex } = paginateRows(processed, s.pagination);

    this.#applyGrandTotal(sorted);
    const pins = this.#pinnedNow();
    this.#applyPins(pins);
    const pageRows = pins ? page.filter((r) => !pins.ids.has(r.id)) : page;
    s.processedRows = processed;
    s.visibleRows = pageRows;
    s.totalRowCount = s.rawRows.length;
    s.filteredRowCount = filtered.length;
    s.pageCount = pageCount;
    if (s.pagination.pageIndex !== clampedPageIndex && !this.#pipelineWaiting()) {
      s.pagination = { ...s.pagination, pageIndex: clampedPageIndex };
    }

    let hasCustomHeights = false;
    for (let i = 0; i < pageRows.length; i++) {
      if (pageRows[i].height !== undefined) {
        hasCustomHeights = true;
        break;
      }
    }
    this.#applyRowHeights(pageRows, hasCustomHeights);
  }

  #applyRowHeights(pageRows: GridRow<T>[], hasCustomHeights: boolean): boolean {
    const resolve = this.#rowHeightResolver;
    const fn = this.#rowHeightFn;
    const gap = this.#rowSpacing;
    const base = this.#defaultRowHeight;
    const user = this.#userRowHeights;
    return this.#virtualizer.updateRows(
      pageRows.length,
      base + gap,
      resolve || fn || user.size > 0
        ? (i) => {
            const row = pageRows[i];
            const own = row ? (user.get(row.id) ?? row.height ?? fn?.(row)) : undefined;
            const h = own !== undefined && Number.isFinite(own) && own > 0 ? own : undefined;
            return (h ?? (row && resolve ? resolve(row, i) : undefined) ?? base) + gap;
          }
        : hasCustomHeights
          ? (i) => (pageRows[i]?.height ?? base) + gap
          : undefined,
      this.#rowOverscan
    );
  }

  /**
   * The height a row is given by its own `height` or by `getRowHeight`, before any measured
   * automatic height. Undefined when neither sets one.
   */
  public getFixedRowHeight(row: GridRow<T>): number | undefined {
    const h = this.#userRowHeights.get(row.id) ?? row.height ?? this.#rowHeightFn?.(row);
    return h !== undefined && Number.isFinite(h) && h > 0 ? h : undefined;
  }

  /**
   * Set or clear the `getRowHeight` function. Listeners are told only when a row ended up with
   * another height, so a function made again on every render costs one pass and no redraw.
   */
  public setRowHeightFn(fn: ((row: GridRow<T>) => number | undefined) | null): void {
    if (fn === this.#rowHeightFn) return;
    this.#rowHeightFn = fn;
    const rows = this.#state.visibleRows;
    if (this.#applyRowHeights(rows, rows.some((r) => r.height !== undefined))) this.#emit();
  }

  /** Set the space between rows, in pixels. */
  public setRowSpacing(spacing: number): void {
    const next = Math.max(0, Math.round(spacing) || 0);
    if (next === this.#rowSpacing) return;
    this.#rowSpacing = next;
    if (this.#ssrm) {
      this.recompute(true, 'rows');
      return;
    }
    const rows = this.#state.visibleRows;
    this.#applyRowHeights(rows, rows.some((r) => r.height !== undefined));
    this.#emit();
  }

  /**
   * Gives a row the height a person chose, or with `null` takes it back to the height it had before.
   * A chosen height wins over `row.height`, `getRowHeight` and automatic height. It is kept by row id
   * and is not undone. Does nothing for a row from a server. Returns false when nothing changed.
   */
  public setRowHeight(rowId: RowId, height: number | null): boolean {
    if (this.#ssrm) return false;
    const next = height === null ? undefined : Math.max(12, Math.round(height));
    if (next !== undefined && !Number.isFinite(next)) return false;
    if (this.#userRowHeights.get(rowId) === next) return false;
    if (next === undefined) this.#userRowHeights.delete(rowId);
    else this.#userRowHeights.set(rowId, next);
    const rows = this.#state.visibleRows;
    this.#applyRowHeights(rows, rows.some((r) => r.height !== undefined));
    this.#emit();
    return true;
  }

  /** The heights set with `setRowHeight`, by row id. */
  public getRowHeightOverrides(): ReadonlyMap<RowId, number> {
    return this.#userRowHeights;
  }

  /** Sets how many rows are drawn beyond the visible ones. `'all'` draws every row. */
  public setRowOverscan(overscan: number | 'all'): void {
    const next = overscan === 'all' ? Infinity : Math.max(0, Math.floor(Number(overscan)) || 0);
    if (next === this.#rowOverscan) return;
    this.#rowOverscan = next;
    this.refreshRowHeights();
  }

  /** Rows drawn beyond the visible ones. `Infinity` when every row is drawn. */
  public getRowOverscan(): number {
    return this.#rowOverscan;
  }

  public getRowHeightFn(): ((row: GridRow<T>) => number | undefined) | null {
    return this.#rowHeightFn;
  }

  public getRowSpacing(): number {
    return this.#rowSpacing;
  }

  /**
   * Supply measured row heights (automatic row height). The resolver gets each row and returns
   * its height, or undefined to use the default. A row's own `height` always wins. Pass null to
   * go back to the uniform fast path. Call `refreshRowHeights` after the answers change.
   */
  public setRowHeightResolver(resolver: ((row: GridRow<T>, index: number) => number | undefined) | null): void {
    if (resolver === this.#rowHeightResolver) return;
    this.#rowHeightResolver = resolver;
    this.refreshRowHeights();
  }

  /** Rebuild the row offsets from the resolver and notify listeners. No filter or sort work. */
  public refreshRowHeights(): void {
    const rows = this.#state.visibleRows;
    this.#applyRowHeights(rows, rows.some((r) => r.height !== undefined));
    this.#emit();
  }

  // ==================== SERVER-SIDE ROW MODEL ====================

  /** The server-side code, which has loaded by the time a grid has a row model. */
  #serverApi(): NonNullable<ReturnType<typeof enterprisePart.get>>['serverRows'] {
    return (enterprisePart.get() as NonNullable<ReturnType<typeof enterprisePart.get>>).serverRows;
  }

  /** What the server-side code reads and writes in the engine, as accessors over the engine's own fields. */
  #serverHostObj: ServerHost<T> | null = null;

  #serverHost(): ServerHost<T> {
    if (this.#serverHostObj) return this.#serverHostObj;
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const e = this;
    return (this.#serverHostObj = {
      get state() { return e.#state; },
      set state(v) { e.#state = v; },
      get ssrm() { return e.#ssrm; },
      set ssrm(v) { e.#ssrm = v; },
      get serverSource() { return e.#serverSource; },
      set serverSource(v) { e.#serverSource = v; },
      get ssrmBlockSize() { return e.#ssrmBlockSize; },
      set ssrmBlockSize(v) { e.#ssrmBlockSize = v; },
      get ssrmBlocks() { return e.#ssrmBlocks; },
      set ssrmBlocks(v) { e.#ssrmBlocks = v; },
      get ssrmPending() { return e.#ssrmPending; },
      set ssrmPending(v) { e.#ssrmPending = v; },
      get ssrmInflight() { return e.#ssrmInflight; },
      set ssrmInflight(v) { e.#ssrmInflight = v; },
      get ssrmLastRange() { return e.#ssrmLastRange; },
      set ssrmLastRange(v) { e.#ssrmLastRange = v; },
      get ssrmQuerySig() { return e.#ssrmQuerySig; },
      set ssrmQuerySig(v) { e.#ssrmQuerySig = v; },
      get ssrmEpoch() { return e.#ssrmEpoch; },
      set ssrmEpoch(v) { e.#ssrmEpoch = v; },
      get ssrmPage() { return e.#ssrmPage; },
      set ssrmPage(v) { e.#ssrmPage = v; },
      get virtualizer() { return e.#virtualizer; },
      set virtualizer(v) { e.#virtualizer = v; },
      get defaultRowHeight() { return e.#defaultRowHeight; },
      set defaultRowHeight(v) { e.#defaultRowHeight = v; },
      get rowSpacing() { return e.#rowSpacing; },
      set rowSpacing(v) { e.#rowSpacing = v; },
      applyRowHeights: (rows) => {
        e.#applyRowHeights(rows, rows.some((r) => r.height !== undefined));
      },
      emit: () => e.#emit(),
      recompute: (notify, scope) => e.recompute(notify, scope),
      isServerGrouped: () => e.#isServerGrouped(),
      isServerPivot: () => e.#isServerPivot(),
      isServerGroupOpen: (k) => e.#isServerGroupOpen(k),
      setServerMore: (m) => e.#setServerMore(m),
      setServerPrevious: (o) => e.#setServerPrevious(o),
      serverPaged: () => e.#serverPaged(),
    });
  }

  #serverQuery(): Omit<ServerBlockRequest, 'startRow' | 'endRow'> {
    return this.#serverApi().serverQuery(this.#serverHost());
  }

  /** Server-side mode with tree data: rows load lazily, one level per open row. */
  #isServerTree(): boolean {
    return this.#ssrm !== null && this.#serverSource?.tree !== undefined && this.#state.treeData.enabled;
  }

  /** Server-side mode with a pivot the server works out: the data source says it can, and the pivot has values. */
  #isServerPivot(): boolean {
    const p = this.#state.pivot;
    return this.#ssrm !== null && this.#serverSource?.pivot === true && p.enabled && p.valueColumns.length > 0;
  }

  /** Server-side mode with group columns or tree data: levels load lazily, one for each open group or row. */
  #isServerGrouped(): boolean {
    return this.#ssrm !== null && !this.#isServerPivot() && (this.#state.grouping.columns.length > 0 || this.#isServerTree());
  }

  /**
   * Server-side groups start closed. Only a group set to true in `expandedGroups` is open. A tree row
   * is open when `treeData.expandedIds` has its id set to true.
   */
  #isServerGroupOpen = (groupKey: string): boolean =>
    this.#isServerTree() ? this.#state.treeData.expandedIds?.[groupKey] === true : this.#state.grouping.expandedGroups[groupKey] === true;



  /** Record whether the server has more rows than it has said, so the UI can show `n+`. */
  #setServerMore(more: boolean): void {
    if (Boolean(this.#state.serverSide.moreRows) === more) return;
    const { moreRows: _was, ...rest } = this.#state.serverSide;
    this.#state.serverSide = more ? { ...rest, moreRows: true } : rest;
  }

  /** Record whether rows of the last query are on show, so cells can be drawn as not final. */
  #setServerPrevious(on: boolean): void {
    if (Boolean(this.#state.serverSide.showingPrevious) === on) return;
    const { showingPrevious: _was, ...rest } = this.#state.serverSide;
    this.#state.serverSide = on ? { ...rest, showingPrevious: true } : rest;
  }

  /** Server-side paging is on: the data source asks for it, the pager is on and the rows are flat. */
  #serverPaged(): boolean {
    return this.#ssrm !== null && this.#serverSource?.paging !== undefined && this.#state.pagination.enabled && !this.#isServerGrouped();
  }

  /** The page last asked for, so a failed page is not asked for again by every recompute. */
  #ssrmPage = -1;


  #recomputeServerRows(): void {
    this.#serverApi().recomputeServerRows(this.#serverHost());
  }

  /**
   * Server-side mode: make sure the blocks covering [startRow, endRow] are
   * loaded or loading. Safe to call on every scroll frame; requests are
   * de-duplicated and cached.
   */
  public ensureRowsLoaded(startRow: number, endRow: number): void {
    if (this.#ssrm) this.#serverApi().ensureViewRowsLoaded(this.#serverHost(), startRow, endRow);
  }


  /**
   * Server-side mode: read every row for the sort, filters and search now in use, from the data
   * source, a block after another. Rows go in no cache and the grid is not touched. Use it for an
   * export of all rows. With `maxRows` the result may stop short and say so.
   */
  public fetchServerRows(options?: ServerFetchOptions): Promise<ServerFetchResult<T>> {
    const source = this.#serverSource;
    if (!source) return Promise.reject(new Error('The grid has no server-side data source'));
    const getRowId = this.#getRowId;
    const query = this.#serverQuery();
    return enterprisePart.load().then((mod) => mod.fetchAllServerRows(source, query, getRowId, options));
  }

  /** Server-side mode: drop every cached block and refetch the current viewport. */
  public refreshServerSide(): void {
    if (!this.#ssrm) return;
    this.#ssrmQuerySig = '\u0000refresh';
    this.#serverSource?.cache?.clear?.();
    this.#ssrm.invalidate();
  }

  /**
   * Server-side mode: replace fields of a loaded row, found by key, without a refetch.
   * Returns false when no cached block holds the row.
   */
  public updateServerRow(rowId: RowId, patch: Partial<T>): boolean {
    return this.#ssrm ? this.#ssrm.updateRow(rowId, patch) : false;
  }

  /**
   * Server-side mode: mark cached blocks stale, all of them when `blocks` is omitted.
   * Stale blocks keep showing their old rows. Those in view refetch at once, the rest
   * when they next come into view. The scroll position is not touched.
   */
  public markServerBlocksStale(blocks?: number[]): void {
    if (this.#ssrm) this.#serverApi().markServerBlocksStale(this.#serverHost(), blocks);
  }

  /**
   * Server-side grouping: mark group levels stale. Each path is the group values of a row
   * that changed, outermost group column first. The levels on the way to it are marked, from
   * the outermost down to the rows of its innermost group, because every count along the path
   * changes. With no paths, every level is marked. Stale levels keep their old rows and
   * refetch when in view.
   */
  public markServerGroupsStale(paths?: unknown[][]): void {
    if (this.#ssrm) this.#serverApi().markServerGroupsStale(this.#serverHost(), paths);
  }

  /**
   * Server-side grouping or tree data: refetch one branch. `path` is the group values, or the row
   * ids for tree data, down to the group or row. Its levels and the levels above it are marked
   * stale. Other branches keep their rows. An empty path is every level.
   */
  public refreshServerBranch(path: unknown[]): void {
    if (this.#ssrm) this.#serverApi().refreshServerBranch(this.#serverHost(), path);
  }

  /** Server-side mode: correct the total row count, for example after a pushed add or remove. */
  public setServerTotalRows(total: number): void {
    this.#ssrm?.setTotalRows(total);
  }

  /** Server-side mode: block cache statistics for diagnostics and dashboards. */
  public getServerSideInfo(): {
    blockSize: number;
    cachedBlocks: number;
    pendingBlocks: number;
    staleBlocks: number;
  } {
    return {
      blockSize: this.#ssrmBlockSize,
      cachedBlocks: this.#ssrm ? this.#ssrm.getCachedBlockCount() : 0,
      pendingBlocks: this.#ssrmPending.size,
      staleBlocks: this.#ssrm ? this.#ssrm.getStaleBlockCount() : 0,
    };
  }

  public isServerSide(): boolean {
    return this.#ssrm !== null;
  }

  /** Which edits the server-side data source accepts: `updateRows`, `addRows` and `removeRows`. */
  public serverEditing(): { update: boolean; add: boolean; remove: boolean } {
    const e = this.#serverEdits;
    return { update: Boolean(e?.canUpdate), add: Boolean(e?.canAdd), remove: Boolean(e?.canRemove) };
  }

  /** Takes rows out of the selection. The set is replaced, so whoever compares sets sees the change. */
  #unselect(ids: RowId[]): void {
    const old = this.#state.selectedRowIds;
    if (!ids.some((id) => old.has(id))) return;
    const next = new Set(old);
    for (const id of ids) next.delete(id);
    this.#state.selectedRowIds = next;
  }

  #serverEditHost(): ServerEditHost<T> {
    const ssrm = (): ServerSideRowModel<T> => this.#ssrm as ServerSideRowModel<T>;
    return {
      findRow: (id) => ssrm().findRow(id),
      mapRow: (id, fn) => ssrm().mapRow(id, fn),
      column: (key) => this.getColumn(key),
      readCell: (row, col) => getCellValue(row, col),
      writeCell: (row, col, value) => this.#writeCell(row, col, value),
      batch: (fn) => this.batch(fn),
      markPending: (t) => this.markPending(t),
      confirm: (t) => this.confirmChange(t),
      reject: (t, reason) => this.rejectChange(t, reason),
      affectsOrder: (col) => this.#editMayReorder(col, col.key),
      updated: (reorder) => {
        // A cached answer from before the edit would bring the old value back
        this.#serverSource?.cache?.clear?.();
        // Group counts and totals move with any edit. A flat grid only needs it for sort and filter
        if (this.#isServerGrouped()) this.markServerGroupsStale();
        else if (reorder) this.markServerBlocksStale();
        // A block asked for before this edit was saved may answer with the value before it
        else this.#ssrm?.markInFlightStale();
      },
      rowsChanged: (total) => {
        this.#serverSource?.cache?.clear?.();
        if (total !== undefined) this.setServerTotalRows(total);
        if (this.#isServerGrouped()) this.markServerGroupsStale();
        else this.markServerBlocksStale();
      },
      removed: (ids) => {
        this.#unselect(ids);
      },
    };
  }

  // ==================== LAYOUT ====================

  /** Width available to columns; drives `flex` column sizing. */
  public setViewportWidth(width: number): void {
    const next = Math.max(0, Math.floor(width));
    if (next === this.#viewportWidth) return;
    this.#viewportWidth = next;
    const hasFlex = this.#fitMode === 'width' || this.#state.columns.some((c) => (c.flex ?? 0) > 0);
    if (hasFlex) this.recompute(true, 'columns');
  }

  /** The `fitColumns` mode in force. */
  public getFitColumns(): GridOptions<T>['fitColumns'] {
    return this.#fitMode;
  }

  /** Change `fitColumns`. `'width'` scales columns to the viewport, whatever their own widths. */
  public setFitColumns(mode: GridOptions<T>['fitColumns']): void {
    if (mode === this.#fitMode) return;
    this.#fitMode = mode;
    this.recompute(true, 'columns');
  }

  /**
   * Scale the columns that can be resized so that they fill the viewport once. The widths are kept
   * as set widths until the next resize or `setColumns`, and do not count as the user's own.
   * Columns the user resized and columns with `flex` keep their width.
   */
  public fitColumnsToWidth(): void {
    if (this.#viewportWidth <= 0) return;
    this.#fitOnce = true;
    try {
      this.#recomputeColumns();
    } finally {
      this.#fitOnce = false;
    }
    const widths = { ...this.#state.columnWidths };
    for (const col of this.#state.visibleColumns) {
      if (this.#userSizedColumns.has(col.key) || (col.flex ?? 0) > 0) continue;
      const w = own(this.#state.resolvedWidths, col.key);
      if (w !== undefined) setOwn(widths, col.key, w);
    }
    this.#state.columnWidths = widths;
    this.recompute(true, 'columns');
  }

  /** True when the user, or `setColumnWidth`, set this column's width. */
  public isColumnSizedByUser(colKey: ColumnKey): boolean {
    return this.#userSizedColumns.has(colKey);
  }

  /**
   * Set a column's width as a fit and not as the user's choice, so `fitColumns` and flex still
   * apply to it later. A column the user sized is left alone.
   */
  public setFittedWidth(colKey: ColumnKey, width: number): void {
    if (this.#userSizedColumns.has(colKey)) return;
    const col = this.#state.columns.find((c) => c.key === colKey);
    const clamped = Math.max(col?.minWidth ?? 48, Math.min(col?.maxWidth ?? 1200, Math.round(width)));
    if (own(this.#state.columnWidths, colKey) === clamped) return;
    this.#state.columnWidths = { ...this.#state.columnWidths, [colKey]: clamped };
    this.recompute(true, 'columns');
  }

  public setDefaultRowHeight(height: number): void {
    const next = Math.max(12, Math.round(height));
    if (next === this.#defaultRowHeight) return;
    this.#defaultRowHeight = next;
    this.recompute(true, 'rows');
  }

  public getDefaultRowHeight(): number {
    return this.#defaultRowHeight;
  }

  public getColumnWidth(colKey: ColumnKey): number {
    return (
      own(this.#state.resolvedWidths, colKey) ??
      own(this.#state.columnWidths, colKey) ??
      this.#defaultColumnWidth
    );
  }

  // ==================== ROW LOOKUP ====================

  #getRowIndexMap(): Map<RowId, number> {
    const raw = this.#state.rawRows;
    if (!this.#rowIndexMap || this.#rowIndexMapFor !== raw) {
      const map = new Map<RowId, number>();
      for (let i = 0; i < raw.length; i++) map.set(raw[i].id, i);
      this.#rowIndexMap = map;
      this.#rowIndexMapFor = raw;
    }
    return this.#rowIndexMap;
  }

  /** O(1) row lookup by id. */
  public getRowById(rowId: RowId): GridRow<T> | undefined {
    const idx = this.#getRowIndexMap().get(rowId);
    // A server-side grid that can be edited finds the rows it has loaded
    if (idx === undefined && this.#serverEdits) return this.#ssrm?.findRow(rowId);
    return idx === undefined ? undefined : this.#state.rawRows[idx];
  }

  public getColumn(colKey: ColumnKey): ColumnDef<T> | undefined {
    return this.#state.columns.find((c) => c.key === colKey);
  }

  /**
   * Reads a rectangular range of cell values from the current visible rows and columns as a 2D
   * array (`rows x cols`). Reversed ranges are normalized and indices are clamped to the visible
   * grid bounds (returning `[]` when completely out of bounds or empty).
   */
  public getRangeValues(range: CellRange, options: RangeValuesOptions<T> = {}): unknown[][] {
    const rows = this.#state.visibleRows;
    const cols = this.#state.visibleColumns;
    const headers = options.includeHeaders ? cols.map((c) => c.title) : undefined;
    const resolve = options.getValue;
    const formatted = options.formatted === true;
    const raw = options.raw === true;
    return extractRangeValues(
      range,
      (r, c) => {
        const row = rows[r];
        const col = cols[c];
        if (!row || !col) return undefined;
        const val = resolve
          ? resolve(row, col, r, c)
          : raw
            ? (row.formulas?.[col.key] ?? getCellValue(row, col))
            : getCellValue(row, col);
        return formatted ? formatCellValue(val, row, col) : val;
      },
      { headers, rowCount: rows.length, colCount: cols.length }
    );
  }

  /**
   * Distinct raw values of a column (for set filters), in natural sort order.
   * Blank cells are reported once as `null`.
   */
  public getDistinctValues(colKey: ColumnKey, limit = 5000): unknown[] {
    const col = this.getColumn(colKey);
    if (!col) return [];
    const seen = new Set<unknown>();
    const dates = new Map<unknown, Date>();
    let hasBlank = false;
    const rows = this.#state.rawRows;
    const hidden = this.#state.hiddenRowIds;
    const customBlank = col.isBlank ?? col.filterParams?.isBlank ?? this.#state.filterOptions?.isBlank;
    for (let i = 0; i < rows.length && seen.size + dates.size < limit; i++) {
      if (hidden.size > 0 && hidden.has(rows[i].id)) continue;
      const v = getCellValue(rows[i], col);
      const blank = customBlank
        ? customBlank(v)
        : v === null || v === undefined || v === '' || v !== v;
      if (blank) hasBlank = true;
      else if (v instanceof Date) {
        const key = filterValueKey(v, col);
        if (!Number.isNaN(v.getTime()) && !dates.has(key)) dates.set(key, v);
      } else if (typeof v !== 'object') seen.add(v);
    }
    const collator = naturalCollator(col.locale, col.sortCollation);
    const out: unknown[] = Array.from(seen).sort((a, b) =>
      typeof a === 'number' && typeof b === 'number'
        ? a - b
        : typeof a === 'bigint' && typeof b === 'bigint'
          ? a < b ? -1 : a > b ? 1 : 0
          : collator.compare(String(a), String(b))
    );
    out.push(...Array.from(dates.values()).sort((a, b) => a.getTime() - b.getTime()));
    if (hasBlank) out.unshift(null);
    return out;
  }

  /**
   * How many rows hold each value of a column, and its smallest and largest value, among the rows
   * that pass every other filter, quick search and `externalFilter`. A server-side grid has none of this and gets empty counts.
   */
  public getFilterFacets(colKey: ColumnKey): FilterFacets {
    const col = this.getColumn(colKey);
    if (!col || this.#ssrm) return { counts: new Map(), min: null, max: null };
    const s = this.#state;
    // The same rows, columns, filters, search and options give the same counts, so a panel that asks per column pays once
    const m = this.#facetMemo;
    // A `relative` filter counts from today, so its counts are good for one day only
    const day = relativeFilterDay(s.filters, s.compoundFilter, s.filterOptions);
    if (!m || m.day !== day || m.rawRows !== s.rawRows || m.hiddenRowIds !== s.hiddenRowIds || m.columns !== s.columns || m.filters !== s.filters || m.compound !== s.compoundFilter || m.search !== s.quickSearch || m.options !== s.filterOptions) {
      this.#facetMemo = { rawRows: s.rawRows, hiddenRowIds: s.hiddenRowIds, columns: s.columns, filters: s.filters, compound: s.compoundFilter, search: s.quickSearch, options: s.filterOptions, day, byColumn: new Map() };
    }
    const memo = this.#facetMemo!;
    const hit = memo.byColumn.get(colKey);
    if (hit) return hit;
    this.#syncSearchCache();
    const sourceRows = s.hiddenRowIds.size > 0 ? s.rawRows.filter((r) => !s.hiddenRowIds.has(r.id)) : s.rawRows;
    const pipeline = pipelinePart.get();
    // The counts need the filter code. Until it has loaded they are empty and are not kept, and they are asked for again when it has.
    if (!pipeline) {
      this.#askPipeline();
      return { counts: new Map(), min: null, max: null };
    }
    const facets = pipeline.computeFacets(sourceRows, s.columns, s.filters, s.compoundFilter, s.quickSearch, s.filterOptions, col, this.#searchCache);
    memo.byColumn.set(colKey, facets);
    return facets;
  }

  // ==================== DATA MUTATIONS ====================

  #touchData(): void {
    this.#state.dataVersion++;
  }

  public setRows(rows: Array<T | GridRow<T>>): void {
    const normalized = this.#normalizeRows(rows);
    this.#assertUniqueKeys(normalized);
    if (this.#formatted) this.#keepFormats(rows, normalized);
    const keep = new Set<RowId>();
    for (const r of normalized) keep.add(r.id);
    this.#held = null;
    this.#state.rawRows = normalized;
    if (this.#state.treeData.getChildren) this.#state.treeData = { ...this.#state.treeData, loadState: {} };
    this.#autoRowIndex = this.#nextAutoIndex;
    const pinned = new Set<RowId>();
    for (const r of this.#state.pinnedTopRows) pinned.add(r.id);
    for (const r of this.#state.pinnedBottomRows) pinned.add(r.id);
    const gone = [...this.#state.selectedRowIds].filter((id) => !keep.has(id) && !pinned.has(id));
    this.#unselect(gone);
    for (const id of this.#state.expandedMasterRows) if (!keep.has(id)) this.#state.expandedMasterRows.delete(id);
    const colsUpdated = this.#autoColumns && normalized.length > 0 && this.#applyInferred(normalized);
    this.#devCheck(['rows']);
    // Row data objects are shared with the caller, not copied. A caller that mutated
    // them in place and passed them again must not get stale cached search text.
    this.#searchCache = new WeakMap();
    this.#touchData();
    this.recompute(true, colsUpdated ? 'all' : 'rows');
  }

  /** A plain record that comes back under its own key keeps the formats of its cells, as an app that holds its rows passes them again after each edit */
  #keepFormats(items: Array<T | GridRow<T>>, rows: GridRow<T>[]): void {
    const wrapped = new Set<unknown>(items.filter((i) => isGridRow<T>(i)).map((i) => untrackData((i as GridRow<T>).data)));
    const old = new Map(this.#state.rawRows.filter((r) => r.formats).map((r) => [r.id, r.formats]));
    if (old.size === 0) return;
    for (const r of rows) {
      const own = this.#getRowId !== undefined || (r.data as { id?: unknown }).id != null;
      if (own && !r.formats && !wrapped.has(untrackData(r.data)) && old.has(r.id)) r.formats = old.get(r.id);
    }
  }

  public addRow(row: T | GridRow<T>, index?: number, source = 'api'): GridRow<T> {
    if (this.#serverEdits?.canAdd) {
      return this.#serverEdits.add([isGridRow<T>(row) ? row.data : row], index);
    }
    // Offset so a row without an id never collides with an existing `row-N`
    const normalizedList = this.#normalizeRows([row], undefined, this.#autoRowIndex, undefined, this.#getRowIndexMap());
    const normalized = normalizedList[0];
    this.#assertUniqueKeys(normalizedList, this.#getRowIndexMap());
    this.#autoRowIndex = Math.max(this.#autoRowIndex, this.#nextAutoIndex);
    this.#noteOrderChange([]);
    const next = this.#state.rawRows.slice();
    let at: number;
    if (index === undefined || index < 0 || index >= next.length) {
      at = next.length;
      next.push(...normalizedList);
    } else {
      at = index;
      next.splice(index, 0, ...normalizedList);
    }
    this.#state.rawRows = next;
    const colsUpdated = this.#autoColumns && this.#state.columns.length === 0 && next.length > 0 && this.#applyInferred(next);
    this.#touchData();
    this.recompute(true, colsUpdated ? 'all' : 'rows');
    this.#emitRowsChanged({
      source,
      added: normalizedList.map((r, i) => ({ row: r, index: at + i })),
      removed: [],
      moved: [],
      replaced: [],
    });
    return normalized;
  }

  /**
   * Put rows back at known positions, for example to undo a remove. `index` is the
   * position in `rawRows` after the change, as in `RowsChangedEvent.added`. Rows are
   * placed in ascending index order. Fires one `onRowsChanged` event.
   */
  public insertRows(entries: Array<{ row: GridRow<T>; index: number }>, source = 'api'): void {
    if (entries.length === 0) return;
    this.#assertUniqueKeys(
      entries.map((e) => e.row),
      this.#getRowIndexMap()
    );
    const sorted = entries.slice().sort((a, b) => a.index - b.index);
    const next = this.#state.rawRows.slice();
    const added: Array<{ row: GridRow<T>; index: number }> = [];
    for (const { row, index } of sorted) {
      const at = index < 0 || index > next.length ? next.length : index;
      next.splice(at, 0, row);
      added.push({ row, index: at });
    }
    this.#state.rawRows = next;
    if (this.#held && (source === 'undo' || source === 'redo')) for (const a of added) this.#returning.add(a.row.id);
    const colsUpdated = this.#autoColumns && this.#state.columns.length === 0 && next.length > 0 && this.#applyInferred(next);
    this.#touchData();
    this.recompute(true, colsUpdated ? 'all' : 'rows');
    this.#returning.clear();
    this.#emitRowsChanged({ source, added, removed: [], moved: [], replaced: [] });
  }

  public removeRows(rowIds: RowId[], source = 'api'): void {
    if (this.#serverEdits?.canRemove) {
      this.#serverEdits.remove(rowIds);
      return;
    }
    const idSet = new Set(rowIds);
    const removed: Array<{ row: GridRow<T>; index: number }> = [];
    const kept: GridRow<T>[] = [];
    this.#state.rawRows.forEach((r, index) => {
      if (idSet.has(r.id)) removed.push({ row: r, index });
      else kept.push(r);
    });
    if (removed.length === 0) return;
    this.#state.rawRows = kept;
    this.#unselect(rowIds);
    for (const id of rowIds) {
      this.#state.expandedMasterRows.delete(id);
    }
    this.#touchData();
    this.recompute(true, 'rows');
    this.#emitRowsChanged({ source, added: [], removed, moved: [], replaced: [] });
  }

  public moveRow(fromRowId: RowId, toRowId: RowId, source = 'api'): boolean {
    if (fromRowId === toRowId) return false;
    const map = this.#getRowIndexMap();
    const fromIdx = map.get(fromRowId);
    const toIdx = map.get(toRowId);
    if (fromIdx === undefined || toIdx === undefined) return false;
    this.#held = null;
    const next = this.#state.rawRows.slice();
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    this.#state.rawRows = next;
    this.#touchData();
    this.recompute(true, 'rows');
    this.#emitRowsChanged({
      source,
      added: [],
      removed: [],
      moved: [{ rowId: fromRowId, fromIndex: fromIdx, toIndex: toIdx }],
      replaced: [],
    });
    return true;
  }

  /**
   * Queue a transaction and apply it, with the others queued meanwhile, after
   * `asyncTransactionWaitMillis` (default 50). They run in order inside one batch, so a burst costs
   * one pipeline pass and one notification. The promise gives this transaction's own result, or
   * rejects with its own `RowKeyError`; one bad transaction does not stop the rest.
   */
  public queueTransaction(tx: RowTransaction<T>): Promise<RowTransactionResult<T>> {
    if (this.#liveHold) return new Promise((ok, no) => this.#liveHold!.push(() => this.queueTransaction(tx).then(ok, no)));
    if (this.#txQueue) return this.#txQueue.add(tx);
    const mod = queuePart.get();
    if (mod) return this.#makeTxQueue(mod).add(tx);
    // The queue is code that loads with the first transaction. Each one waits for the same load, so they keep their order.
    this.#txLoading++;
    return queuePart.load().then(
      (loaded) => {
        if (this.#txDestroyed) {
          this.#txLoading--;
          throw new Error('The grid was destroyed before the queued transaction ran');
        }
        const queue = this.#txQueue ?? this.#makeTxQueue(loaded);
        const result = queue.add(tx);
        // A flush asked for while the code loaded applies everything that was waiting for it
        if (--this.#txLoading === 0 && this.#txFlushAsked) {
          this.#txFlushAsked = false;
          queue.flush();
        }
        return result;
      },
      (cause: unknown) => {
        if (--this.#txLoading === 0) this.#txFlushAsked = false;
        throw cause;
      }
    );
  }

  #txLoading = 0;
  #txFlushAsked = false;
  #txDestroyed = false;

  #makeTxQueue(mod: NonNullable<ReturnType<typeof queuePart.get>>): TransactionQueue<T> {
    return (this.#txQueue = new mod.TransactionQueue<T>(
      () => this.#txWait,
      (items) => {
        this.batch(() => {
          for (const { tx: t, done } of items) {
            try {
              done(this.#applyTransactionNow(t));
            } catch (e) {
              done(e instanceof Error ? e : new Error(String(e)));
            }
          }
        });
      }
    ));
  }

  #liveHold: Array<() => void> | null = null;

  /**
   * Hold live updates: `queueTransaction`, `applyExternalUpdate` and `applyTransaction` with `live: true`. They wait,
   * in order, until `resumeLiveUpdates`. The user's own edits and other calls still apply at once.
   */
  public pauseLiveUpdates(): void {
    this.#liveHold ??= [];
  }

  /** Apply the held updates in the order they came, as one batch. Returns how many were held. */
  public resumeLiveUpdates(): number {
    const held = this.#liveHold ?? [];
    this.#liveHold = null;
    // Each held update runs even if one before it throws. A replayed queued transaction is applied at once, so
    // updates keep the order they came in. The first error is thrown after all have run.
    let failed: { error: unknown } | undefined;
    this.batch(() => {
      for (const run of held) {
        try {
          run();
          if (this.#txQueue && this.#txQueue.size > 0) this.#txQueue.flush();
        } catch (error) {
          failed ??= { error };
        }
      }
    });
    if (failed) throw failed.error;
    return held.length;
  }

  /** Whether `pauseLiveUpdates` is in effect, and how many updates it holds. No event is raised when this changes. */
  public getLiveUpdates(): { paused: boolean; held: number } {
    return { paused: !!this.#liveHold, held: this.#liveHold?.length ?? 0 };
  }

  /** Apply the queued transactions now instead of waiting. Does nothing when none are queued. */
  public flushTransactions(): void {
    if (this.#txQueue) this.#txQueue.flush();
    else if (this.#txLoading > 0) this.#txFlushAsked = true;
  }

  /**
   * Moves rows next to a target row, keeping their order. One `onRowsChanged` event holds every
   * move, so it is one undo step. Returns false, and changes nothing, when the target is missing
   * or one of the rows, or when rows come from a server (their order is the server's).
   */
  public moveRows(rowIds: RowId[], targetRowId: RowId, position: RowDropPosition, source = 'api'): boolean {
    if (this.#ssrm) return false;
    const raw = this.#state.rawRows;
    const plan = planRowMoves(
      raw.map((r) => r.id),
      rowIds,
      targetRowId,
      position
    );
    if (!plan) return false;
    if (plan.steps.length === 0) return true;
    const byId = this.#getRowIndexMap();
    this.#held = null;
    this.#state.rawRows = plan.order.map((id) => raw[byId.get(id)!]);
    this.#touchData();
    this.recompute(true, 'rows');
    this.#emitRowsChanged({ source, added: [], removed: [], moved: plan.steps, replaced: [] });
    return true;
  }

  /**
   * Apply adds, updates and removes in one pass. This is the fast path for
   * streaming data: thousands of updates per call cost a single pipeline run.
   * Updates run first, then removes, then adds. In strict mode a bad key throws
   * before anything is changed.
   */
  public applyTransaction(tx: RowTransaction<T>): RowTransactionResult<T> {
    if (this.#liveHold && tx.live) {
      this.#liveHold.push(() => void this.applyTransaction(tx));
      return { added: [], updated: [], removed: [], unmatchedUpdates: [], unmatchedRemoves: [] };
    }
    // A queued transaction must not be overtaken by one applied now
    if (this.#txQueue && this.#txQueue.size > 0) this.#txQueue.flush();
    return this.#applyTransactionNow(tx);
  }

  #applyTransactionNow(tx: RowTransaction<T>): RowTransactionResult<T> {
    const result: RowTransactionResult<T> = {
      added: [],
      updated: [],
      removed: [],
      unmatchedUpdates: [],
      unmatchedRemoves: [],
    };
    const removeSet = tx.remove && tx.remove.length > 0 ? new Set(tx.remove) : null;

    // Normalise first so a bad key throws before any state moves
    let addRows =
      tx.add && tx.add.length > 0
        ? this.#normalizeRows(tx.add, undefined, this.#autoRowIndex, undefined, this.#getRowIndexMap())
        : [];
    const nextAuto = addRows.length > 0 ? this.#nextAutoIndex : this.#autoRowIndex;
    if (tx.formats && tx.formats.size > 0) {
      for (const r of addRows) r.formats = tx.formats.get(untrackData(r.data)) ?? r.formats;
      if (!this.#formatted) this.#useFormats();
    }
    const updateRows = tx.update && tx.update.length > 0 ? this.#normalizeRows(tx.update) : [];
    const addCount = addRows.length;

    if (addRows.length > 0) {
      if (tx.upsert) {
        const existing = this.#getRowIndexMap();
        const fresh: GridRow<T>[] = [];
        const freshAt = new Map<RowId, number>();
        for (const r of addRows) {
          const at = freshAt.get(r.id);
          if (at !== undefined) {
            fresh[at] = tx.merge ? { ...fresh[at], data: { ...fresh[at].data, ...r.data } } : r;
          } else if (existing.has(r.id) && !removeSet?.has(r.id)) {
            updateRows.push(r);
          } else {
            freshAt.set(r.id, fresh.length);
            fresh.push(r);
          }
        }
        addRows = fresh;
      } else {
        this.#assertUniqueKeys(addRows, this.#getRowIndexMap(), removeSet);
      }
    }

    if (addRows.length > 0 || updateRows.length > 0) {
      const map = this.#getRowIndexMap();
      this.#noteOrderChange(updateRows.filter((u) => map.has(u.id)).map((u) => u.id));
    }

    let next = this.#state.rawRows;
    let copied = false;
    const ensureCopy = () => {
      if (!copied) {
        next = next.slice();
        copied = true;
      }
    };
    const removedAt: Array<{ row: GridRow<T>; index: number }> = [];
    const addedAt: Array<{ row: GridRow<T>; index: number }> = [];

    if (updateRows.length > 0) {
      const map = this.#getRowIndexMap();
      for (const u of updateRows) {
        const idx = map.get(u.id);
        if (idx === undefined) {
          result.unmatchedUpdates.push(u.id);
          continue;
        }
        ensureCopy();
        const current = next[idx];
        const data = tx.merge ? ({ ...current.data, ...u.data } as T) : u.data;
        const merged: GridRow<T> = u.formats ? { ...current, data, formats: u.formats } : { ...current, data };
        next[idx] = merged;
        result.updated.push(merged);
      }
      // Positions are unchanged so far, so the index map stays valid for the new array.
      // Removes and adds below shift positions and invalidate it again.
      if (copied) this.#rowIndexMapFor = next;
    }

    if (removeSet) {
      const kept: GridRow<T>[] = [];
      next.forEach((r, index) => {
        if (removeSet.has(r.id)) {
          result.removed.push(r);
          removedAt.push({ row: r, index });
        } else kept.push(r);
      });
      const matched = new Set(result.removed.map((r) => r.id));
      for (const id of removeSet) if (!matched.has(id)) result.unmatchedRemoves.push(id);
      if (result.removed.length > 0) {
        next = kept;
        copied = true;
        this.#unselect(result.removed.map((r) => r.id));
        for (const r of result.removed) {
          this.#state.expandedMasterRows.delete(r.id);
        }
      }
    }

    if (addCount > 0) this.#autoRowIndex = Math.max(this.#autoRowIndex, nextAuto);
    if (addRows.length > 0) {
      ensureCopy();
      let start: number;
      if (tx.addIndex === undefined || tx.addIndex < 0 || tx.addIndex >= next.length) {
        start = next.length;
        for (const r of addRows) next.push(r);
      } else {
        start = tx.addIndex;
        next = next.slice(0, tx.addIndex).concat(addRows, next.slice(tx.addIndex));
      }
      addRows.forEach((row, i) => addedAt.push({ row, index: start + i }));
      result.added = addRows;
    }

    if (copied) {
      if (result.removed.length > 0 || result.added.length > 0) {
        // Positions changed (and `next` may be the array the index map was stamped with)
        this.#rowIndexMap = null;
        this.#rowIndexMapFor = null;
      }
      this.#state.rawRows = next;
      const colsUpdated = this.#autoColumns && this.#state.columns.length === 0 && next.length > 0 && this.#applyInferred(next);
      this.#touchData();
      this.recompute(true, colsUpdated ? 'all' : 'rows');
      this.#emitRowsChanged({
        source: tx.source ?? 'transaction',
        added: addedAt,
        removed: removedAt,
        moved: [],
        replaced: [],
      });
    }
    return result;
  }

  /**
   * Swap a row key in place, for example when a server replies with the real key for
   * a row created under a temporary one. The row keeps its position and data.
   * Selection, expanded master rows, the active cell, the editing cell, selection
   * ranges, validation errors and tree expansion follow the new key. With
   * `treeData.parentIdField` and no `idField`, children whose parent field holds the
   * old key are rewritten to the new key. Returns false if `oldId` is not a row.
   * Throws `RowKeyError` if `newId` is already taken.
   */
  public replaceRowId(oldId: RowId, newId: RowId, source = 'api'): boolean {
    if (oldId === newId) return false;
    const map = this.#getRowIndexMap();
    const idx = map.get(oldId);
    if (idx === undefined) return false;
    if (map.has(newId)) {
      throw new RowKeyError(
        'duplicate-key',
        `Cannot replace row key ${String(oldId)} with ${String(newId)}: that key is already in use.`,
        newId
      );
    }
    const s = this.#state;
    const nextRows = s.rawRows.slice();
    nextRows[idx] = { ...nextRows[idx], id: newId };
    for (let i = 0; i < nextRows.length; i++) {
      if (nextRows[i].parentId === oldId) nextRows[i] = { ...nextRows[i], parentId: newId };
    }
    if (s.hiddenRowIds.has(oldId)) {
      const hidden = new Set(s.hiddenRowIds);
      hidden.delete(oldId);
      hidden.add(newId);
      s.hiddenRowIds = hidden;
    }

    const tree = s.treeData;
    if (tree.enabled && !tree.getDataPath && tree.parentIdField && !tree.idField) {
      const field = tree.parentIdField;
      const old = String(oldId);
      for (let i = 0; i < nextRows.length; i++) {
        const data = nextRows[i].data as Record<string, unknown>;
        const parent = data[field];
        if (parent !== null && parent !== undefined && String(parent) === old) {
          nextRows[i] = { ...nextRows[i], data: { ...data, [field]: newId } as T };
        }
      }
    }

    const held = this.#held;
    if (held) {
      // The row keeps its held place under its new key
      const at = held.order.indexOf(oldId);
      if (at !== -1) held.order[at] = newId;
      if (held.known.delete(oldId)) held.known.add(newId);
      if (held.changed.delete(oldId)) held.changed.add(newId);
    }
    s.rawRows = nextRows;
    map.delete(oldId);
    map.set(newId, idx);
    this.#rowIndexMapFor = nextRows;

    if (s.selectedRowIds.has(oldId)) {
      const next = new Set(s.selectedRowIds);
      next.delete(oldId);
      next.add(newId);
      s.selectedRowIds = next;
    }
    if (s.expandedMasterRows.has(oldId)) {
      const next = new Set(s.expandedMasterRows);
      next.delete(oldId);
      next.add(newId);
      s.expandedMasterRows = next;
    }

    const pin = this.#userPins.get(oldId);
    if (pin !== undefined) {
      this.#userPins.delete(oldId);
      this.#userPins.set(newId, pin);
    }
    const userHeight = this.#userRowHeights.get(oldId);
    if (userHeight !== undefined) {
      this.#userRowHeights.delete(oldId);
      this.#userRowHeights.set(newId, userHeight);
    }

    const swap = (a: CellAddress): CellAddress => (a.rowId === oldId ? { ...a, rowId: newId } : a);
    if (s.activeCell) s.activeCell = swap(s.activeCell);
    if (s.editingCell) s.editingCell = swap(s.editingCell);
    if (s.selectionRanges.some((r) => r.start.rowId === oldId || r.end.rowId === oldId)) {
      s.selectionRanges = s.selectionRanges.map((r) => ({ start: swap(r.start), end: swap(r.end) }));
    }

    const prefix = `${String(oldId)}::`;
    const errorKeys = Object.keys(s.validationErrors).filter(
      (k) => k.startsWith(prefix) && s.columns.some((c) => c.key === k.slice(prefix.length))
    );
    if (errorKeys.length > 0) {
      const errors = { ...s.validationErrors };
      for (const k of errorKeys) {
        errors[`${String(newId)}::${k.slice(prefix.length)}`] = errors[k];
        delete errors[k];
      }
      s.validationErrors = errors;
    }

    s.pendingChanges = withRenamedRow(s.pendingChanges, oldId, newId);
    const externalPrefix = `${String(oldId)}::`;
    for (const [k, v] of [...this.#externalAt]) {
      if (!k.startsWith(externalPrefix)) continue;
      this.#externalAt.delete(k);
      this.#externalAt.set(`${String(newId)}::${k.slice(externalPrefix.length)}`, v);
    }

    const treeKey = String(oldId);
    const expandedIds = tree.expandedIds;
    if (expandedIds && treeKey in expandedIds && (tree.getDataPath || !tree.idField)) {
      const { [treeKey]: expanded, ...rest } = expandedIds;
      s.treeData = { ...tree, expandedIds: { ...rest, [String(newId)]: expanded } };
    }

    this.#touchData();
    this.recompute(true, 'rows');
    this.#emitRowsChanged({
      source,
      added: [],
      removed: [],
      moved: [],
      replaced: [{ oldId, newId }],
    });
    return true;
  }

  /** `raw` writes through the field or dot path and skips the column's `valueSetter`. */
  #writeCell(source: GridRow<T>, col: ColumnDef<T>, value: unknown, raw = false): GridRow<T> {
    // A written value replaces any formula held for the cell, otherwise the formula still wins on screen
    let row = source;
    if (row.formulas && col.key in row.formulas) {
      const { [col.key]: _dropped, ...rest } = row.formulas;
      row = { ...row, formulas: rest };
    }
    const data = col.valueSetter && !raw ? col.valueSetter(row, value) : setFieldValue(row.data, col.field ?? col.key, value);
    return this.#tracked({ ...row, data });
  }

  /**
   * True when writing this column could change what a sort or filter reads: the
   * column has a `valueSetter`, or a sorted or filtered column has a `valueGetter` or
   * `comparator`, or reads a field that overlaps the written one.
   */
  #editReachesSortOrFilter(col: ColumnDef<T>): boolean {
    const s = this.#state;
    const writtenField = col.field ?? col.key;
    const t = s.treeData;
    // A tree filter mode decides membership from the tree structure, which getDataPath and
    // getSubRows read from the whole row
    const treeReads =
      t.enabled &&
      Boolean(t.filterMode) &&
      t.filterMode !== 'strict' &&
      (Boolean(t.getDataPath) ||
        Boolean(t.getSubRows) ||
        [t.idField, t.parentIdField, t.childrenField].some((f) => f !== undefined && fieldPathsOverlap(f, writtenField)));
    // A custom filter test receives the whole row
    const customTest = (f: { colKey: ColumnKey; operator: string }) => {
      const c = s.columns.find((cc) => cc.key === f.colKey);
      return (
        c !== undefined &&
        ((f.operator === COMPONENT_FILTER_OPERATOR && Boolean(c.filterTest)) ||
          (c.filterOperators ?? []).some((o) => typeof o === 'object' && o.key === f.operator))
      );
    };
    const customFilter = s.filters.some(
      (f) => customTest(f) || (f.extraConditions ?? []).some((x) => customTest({ ...x, colKey: f.colKey }))
    );
    return (
      treeReads ||
      customFilter ||
      Boolean(col.valueSetter) ||
      s.columns.some((cc) => {
        const used =
          s.sortModel.some((m) => m.colKey === cc.key) || s.filters.some((f) => f.colKey === cc.key);
        if (!used) return false;
        if (cc.valueGetter || cc.comparator) return true;
        return fieldPathsOverlap(cc.field ?? cc.key, writtenField);
      })
    );
  }

  /** True when an edit to this column could move a row or change whether it passes the filter */
  #editMayReorder(col: ColumnDef<T>, colKey: ColumnKey): boolean {
    const s = this.#state;
    return (
      this.#editReachesSortOrFilter(col) ||
      Boolean(s.quickSearch.trim()) ||
      Boolean(s.filterOptions?.external) ||
      Boolean(s.compoundFilter && s.compoundFilter.conditions.length > 0) ||
      s.filters.some((f) => f.colKey === colKey) ||
      s.sortModel.some((m) => m.colKey === colKey)
    );
  }

  public updateCell(rowId: RowId, colKey: ColumnKey, value: unknown): boolean {
    if (this.#serverEdits?.canUpdate) return this.#serverEdits.edit([{ rowId, colKey, value }]) > 0;
    const s = this.#state;
    const rowIdx = this.#getRowIndexMap().get(rowId);
    if (rowIdx === undefined) return false;
    const col = s.columns.find((c) => c.key === colKey);
    if (!col) return false;

    const prevRaw = s.rawRows;
    const currentRow = prevRaw[rowIdx];
    if (this.#editMayReorder(col, colKey)) this.#noteOrderChange([rowId]);
    const nextRow = this.#writeCell(currentRow, col, value);
    const nextRows = prevRaw.slice();
    nextRows[rowIdx] = nextRow;
    s.rawRows = nextRows;
    this.#rowIndexMapFor = nextRows;
    this.#touchData();

    // Fast path: when the edit cannot change filter or sort results, patch the
    // memoized stages in place instead of re-filtering and re-sorting everything.
    const c = this.#stageCache;
    // Any column the filter or sort reads from could be affected by this edit if it
    // has a valueGetter or comparator (they see whole rows), or reads the same field
    // as the edited column. A valueSetter may rewrite arbitrary fields.
    const derivedCols = this.#editReachesSortOrFilter(col);
    const canPatch =
      this.#batchDepth === 0 &&
      !this.#ssrm &&
      c.filtered !== undefined &&
      c.sorted !== undefined &&
      c.fRaw === prevRaw &&
      c.sIn === c.filtered &&
      !derivedCols &&
      !s.quickSearch.trim() &&
      !this.#sortOptions.postSort &&
      !s.filterOptions?.external &&
      !(s.compoundFilter && s.compoundFilter.conditions.length > 0) &&
      !s.filters.some((f) => f.colKey === colKey) &&
      !s.sortModel.some((m) => m.colKey === colKey);

    if (canPatch) {
      const oldFiltered = c.filtered as GridRow<T>[];
      const oldSorted = c.sorted as GridRow<T>[];
      let newFiltered: GridRow<T>[];
      if (oldFiltered === prevRaw) {
        newFiltered = nextRows;
      } else {
        const fi = oldFiltered.indexOf(currentRow);
        newFiltered = oldFiltered;
        if (fi !== -1) {
          newFiltered = oldFiltered.slice();
          newFiltered[fi] = nextRow;
        }
      }
      let newSorted: GridRow<T>[];
      if (oldSorted === oldFiltered) {
        newSorted = newFiltered;
      } else {
        const si = oldSorted.indexOf(currentRow);
        newSorted = oldSorted;
        if (si !== -1) {
          newSorted = oldSorted.slice();
          newSorted[si] = nextRow;
        }
      }
      c.fRaw = nextRows;
      c.filtered = newFiltered;
      c.sIn = newFiltered;
      c.sorted = newSorted;
    }

    this.recompute(true, 'rows');
    return true;
  }

  /** Apply many cell edits with a single pipeline pass. Returns how many were applied. */
  public updateCells(updates: CellUpdate[]): number {
    if (updates.length === 0) return 0;
    if (this.#serverEdits?.canUpdate) return this.#serverEdits.edit(updates);
    const s = this.#state;
    const map = this.#getRowIndexMap();
    const colMap = new Map<ColumnKey, ColumnDef<T>>();
    for (const col of s.columns) colMap.set(col.key, col);
    const nextRows = s.rawRows.slice();
    let applied = 0;
    for (const u of updates) {
      const idx = map.get(u.rowId);
      const col = colMap.get(u.colKey);
      if (idx === undefined || !col) continue;
      if (this.#editMayReorder(col, u.colKey)) this.#noteOrderChange([u.rowId]);
      nextRows[idx] = this.#writeCell(nextRows[idx], col, u.value);
      applied++;
    }
    if (applied === 0) return 0;
    s.rawRows = nextRows;
    this.#rowIndexMapFor = nextRows;
    this.#touchData();
    this.recompute(true, 'rows');
    return applied;
  }

  public setPinnedTopRows(rows: Array<T | GridRow<T>>): void {
    this.#state.pinnedTopRows = withGrandTotal(this.#normalizeRows(rows, 'pinned-top'), this.#grandRow?.kind === 'pinned-top' ? this.#grandRow : null, 'top');
    if (this.#appliedPins.size > 0) this.#applyPins(this.#pinnedNow());
    this.#emit();
  }

  public setPinnedBottomRows(rows: Array<T | GridRow<T>>): void {
    this.#state.pinnedBottomRows = withGrandTotal(this.#normalizeRows(rows, 'pinned-bottom'), this.#grandRow?.kind === 'pinned-bottom' ? this.#grandRow : null, 'bottom');
    if (this.#appliedPins.size > 0) this.#applyPins(this.#pinnedNow());
    this.#emit();
  }

  /** The grand totals row now pinned, if any. It sits in `pinnedTopRows` or `pinnedBottomRows` with `total: 'grand'`. */
  #grandRow: GridRow<T> | null = null;

  /** Pin the grand totals row the server gave, or take it out. Server-side grids only. */
  #applyServerGrandTotal(): void {
    const s = this.#state;
    const values = (s.totals.grandTotal || s.pivot.enabled) && this.#ssrm ? this.#ssrm.getGrandTotal() : null;
    let grand: GridRow<T> | null = null;
    if (values) for (const hook of this.#pipelineHooks) if (hook.serverGrandTotal) grand = hook.serverGrandTotal(values, s) ?? grand;
    if (grand === this.#grandRow) return;
    this.#grandRow = grand;
    s.pinnedTopRows = withGrandTotal(s.pinnedTopRows, grand?.kind === 'pinned-top' ? grand : null, 'top');
    s.pinnedBottomRows = withGrandTotal(s.pinnedBottomRows, grand?.kind === 'pinned-bottom' ? grand : null, 'bottom');
  }

  #applyGrandTotal(rows: GridRow<T>[]): void {
    const s = this.#state;
    let grand: GridRow<T> | null = null;
    if (s.totals.grandTotal) {
      for (const hook of this.#pipelineHooks) if (hook.grandTotal) grand = hook.grandTotal(rows, s) ?? grand;
    }
    this.#grandRow = grand;
    s.pinnedTopRows = withGrandTotal(s.pinnedTopRows, grand?.kind === 'pinned-top' ? grand : null, 'top');
    s.pinnedBottomRows = withGrandTotal(s.pinnedBottomRows, grand?.kind === 'pinned-bottom' ? grand : null, 'bottom');
  }

  /** Show or hide group totals rows and the grand totals row. Omit a key to leave it as it is. */
  public setTotals(totals: Partial<GridState<T>['totals']>): void {
    const next = { ...this.#state.totals, ...totals };
    if (next.groupTotals === this.#state.totals.groupTotals && next.grandTotal === this.#state.totals.grandTotal) return;
    this.#state.totals = next;
    this.recompute(true, 'rows');
  }

  public getCellValue(row: GridRow<T>, colKey: ColumnKey): unknown {
    const col = this.#state.columns.find((c) => c.key === colKey);
    if (!col) return undefined;
    return getCellValue(row, col);
  }

  public formatCellValue(row: GridRow<T>, colKey: ColumnKey): string {
    const col = this.#state.columns.find((c) => c.key === colKey);
    if (!col) return '';
    return formatCellValue(getCellValue(row, col), row, col);
  }

  // ==================== SORTING ====================

  public setSortModel(sortModel: SortModelItem[]): void {
    this.#state.sortModel = [...sortModel];
    this.recompute(true, 'rows');
  }

  /** The sort cycle for a column: its own `sortCycle`, else the grid's, else asc, desc, off. */
  public getSortCycle(colKey?: ColumnKey): ReadonlyArray<SortDirection | null> {
    return resolveSortCycle(colKey === undefined ? undefined : this.#state.columns.find((c) => c.key === colKey), this.#sortCycle);
  }

  /** Change the grid's `sortCycle`. Columns that set their own keep it. */
  public setSortCycle(cycle: GridOptions<T>['sortCycle']): void {
    this.#sortCycle = cycle;
  }

  /** Change `multiSortKey` and `maxSortColumns`. */
  public setMultiSort(rule: { key?: MultiSortKey; max?: number }): void {
    this.#multiSortKey = rule.key;
    this.#maxSortColumns = rule.max;
  }

  /** True when a click or key press with these modifiers adds to a multi-column sort, under `multiSortKey`. */
  public isMultiSortGesture(e: SortGesture): boolean {
    return isMultiSortGesture(this.#multiSortKey, e);
  }

  public toggleSort(colKey: ColumnKey, multi = false): void {
    // The rule has the last word, so a caller that always passes true still gets a single sort under 'never'
    if (this.#multiSortKey === 'never') multi = false;
    else if (this.#multiSortKey === 'always') multi = true;
    const existingIdx = this.#state.sortModel.findIndex((s) => s.colKey === colKey);
    let next: SortModelItem[] = multi ? [...this.#state.sortModel] : [];
    const cycle = this.getSortCycle(colKey);

    if (existingIdx === -1) {
      // Off is a step too, so a cycle such as ['desc', null] starts at its first direction
      const first = nextInSortCycle(cycle, null);
      if (first) next.push({ colKey, direction: first });
    } else {
      const existing = this.#state.sortModel[existingIdx];
      const nextDir: SortDirection | null = nextInSortCycle(cycle, existing.direction);
      if (multi) {
        if (nextDir === null) {
          next.splice(existingIdx, 1);
        } else {
          next[existingIdx] = { ...existing, direction: nextDir };
        }
      } else {
        next = nextDir ? [{ ...existing, direction: nextDir }] : [];
      }
    }

    this.#state.sortModel = multi ? limitSortColumns(next, this.#maxSortColumns) : next;
    this.recompute(true, 'rows');
  }

  // ==================== FILTERING & SEARCH ====================

  public setQuickSearch(query: string): void {
    this.#state.quickSearch = query;
    this.#state.pagination = { ...this.#state.pagination, pageIndex: 0 };
    this.recompute(true);
  }

  /** Changes how filters and quick search match, then filters again. Leave a setting out to go back to its default. */
  public setFilterOptions(options: {
    ignoreAccents?: boolean;
    searchOptions?: QuickSearchOptions;
    externalFilter?: ((row: GridRow<T>) => boolean) | null;
    isBlank?: ((value: unknown) => boolean) | null;
  }): void {
    const prev = this.#state.filterOptions;
    const next: FilterRowsOptions<T> = {
      ignoreAccents: options.ignoreAccents,
      search: options.searchOptions,
      external: options.externalFilter,
      isBlank: options.isBlank ?? undefined,
    };
    const same = prev
      ? prev.ignoreAccents === next.ignoreAccents &&
        prev.search === next.search &&
        prev.external === next.external &&
        prev.isBlank === next.isBlank
      : !next.ignoreAccents && !next.search && !next.external && !next.isBlank;
    if (same) return;
    this.#state.filterOptions =
      next.ignoreAccents || next.search || next.external || next.isBlank ? next : undefined;
    this.#state.pagination = { ...this.#state.pagination, pageIndex: 0 };
    this.recompute(true);
  }

  /**
   * Changes the named sort types and the step after sorting, then sorts again. A setting left out
   * goes back to none, except `sortWorker`, which stays unless it is given. Call it again after something `postSort` reads has changed.
   */
  public setSortOptions(options: { sortTypes?: GridOptions<T>['sortTypes']; postSort?: GridOptions<T>['postSort']; sortWorker?: GridOptions<T>['sortWorker'] }): void {
    // The worker stays as it is unless it is given: it is mostly set with the grid
    this.#sortOptions = { ...options, sortWorker: 'sortWorker' in options ? options.sortWorker : this.#sortOptions.sortWorker };
    this.#sortVer++;
    this.recompute(true);
  }

  /** Runs `externalFilter` again. Call it after something the function reads has changed. */
  public refreshExternalFilter(): void {
    const prev = this.#state.filterOptions;
    if (!prev?.external) return;
    this.#state.filterOptions = { ...prev };
    this.recompute(true);
  }

  /** Re-runs filters and facets with the current filter options without resetting pagination. */
  public refreshFilters(): void {
    const prev = this.#state.filterOptions;
    if (!prev) return;
    this.#state.filterOptions = { ...prev };
    this.recompute(true);
  }

  public setFilters(filters: ColumnFilter[]): void {
    this.#state.filters = [...filters];
    this.#state.pagination = { ...this.#state.pagination, pageIndex: 0 };
    this.recompute(true);
    this.#warnFilterProblems();
  }

  public setColumnFilter(filter: ColumnFilter | null, colKey?: ColumnKey): void {
    const key = filter?.colKey ?? colKey;
    if (!key) return;
    const without = this.#state.filters.filter((f) => f.colKey !== key);
    if (filter) {
      without.push(filter);
    }
    this.setFilters(without);
  }

  public setCompoundFilter(compoundFilter: CompoundFilter | null): void {
    this.#state.compoundFilter = compoundFilter;
    this.#state.pagination = { ...this.#state.pagination, pageIndex: 0 };
    this.recompute(true);
    this.#warnFilterProblems();
  }

  /**
   * The filters that do nothing useful: an unknown column or operator, a regex that is invalid,
   * too long or refused as unsafe, or a `between` with a bound that cannot be read. It covers
   * column filters and the conditions of the compound filter. Nothing throws, so this is how to
   * find out. In development each distinct problem is also logged once with `console.warn`.
   */
  public getFilterProblems(): FilterProblemReport[] {
    const out: FilterProblemReport[] = [];
    const pipeline = pipelinePart.get();
    const check = (f: ColumnFilter) => {
      // Each condition of a multi-condition filter is reported with its own operator
      for (const part of filterConditions(f) ?? [{ ...f, extraConditions: undefined }]) {
        // Without the filter code only an unknown column or operator is found. The rest is found when it has loaded.
        const reason = pipeline ? pipeline.validateFilter(part, this.#state.columns) : filterStructureProblem(part, this.#state.columns);
        if (reason) out.push({ colKey: f.colKey, operator: part.operator, reason });
      }
    };
    const walk = (c: CompoundFilter) => {
      for (const cond of c.conditions) {
        if ('logic' in cond) walk(cond);
        else check(cond);
      }
    };
    for (const f of this.#state.filters) check(f);
    if (this.#state.compoundFilter) walk(this.#state.compoundFilter);
    return out;
  }

  #warnedFilterProblems = new Set<string>();

  #warnFilterProblems(): void {
    if (typeof __COBALT_DEV__ !== 'undefined' ? !__COBALT_DEV__ : !isDevelopment()) return;
    if (this.#state.filters.length === 0 && !this.#state.compoundFilter) return;
    // The checks of a regex or a range are in the filter code, so they are made when it has loaded
    if (!pipelinePart.get()) {
      pipelinePart.load().then(() => this.#warnFilterProblems(), () => undefined);
      return;
    }
    for (const p of this.getFilterProblems()) {
      const id = `${p.colKey}\u0000${p.operator}\u0000${p.reason}`;
      if (this.#warnedFilterProblems.has(id)) continue;
      this.#warnedFilterProblems.add(id);
      console.warn(`[cobalt-grid] The ${p.operator} filter on "${p.colKey}" does nothing useful: ${p.reason}.`);
    }
  }

  public clearFilters(): void {
    this.#state.filters = [];
    this.#state.compoundFilter = null;
    this.#state.quickSearch = '';
    this.#state.pagination = { ...this.#state.pagination, pageIndex: 0 };
    this.recompute(true);
  }

  // ==================== PAGINATION ====================

  public setPagination(partial: Partial<GridState<T>['pagination']>): void {
    const next = { ...partial };
    if (next.pageSize !== undefined) {
      // The same limit `restoreState` holds a saved page size to. A number that is not finite is ignored.
      if (typeof next.pageSize !== 'number' || !Number.isFinite(next.pageSize)) delete next.pageSize;
      else if (!validPageSize(next.pageSize)) next.pageSize = Math.min(10000, Math.max(1, Math.floor(next.pageSize)));
    }
    this.#state.pagination = { ...this.#state.pagination, ...next };
    this.recompute(true);
  }

  public setPageIndex(pageIndex: number): void {
    this.setPagination({ pageIndex });
  }

  public setPageSize(pageSize: number): void {
    if (typeof pageSize !== 'number' || !Number.isFinite(pageSize)) return;
    this.setPagination({ pageSize, pageIndex: 0 });
  }

  // ==================== COLUMNS ====================

  /** Columns with the grid's locale and currency filled in where they set none of their own. */
  #withFormat(columns: ColumnDef<T>[]): ColumnDef<T>[] {
    const { locale, currency } = this.#format;
    let formatted = !locale && !currency ? [...columns] : columns.map((c) => ({ ...c, locale: c.locale ?? locale, currency: c.currency ?? currency }));
    if (this.#aggOverrides.size > 0) {
      formatted = formatted.map((c) => {
        if (!this.#aggOverrides.has(c.key)) return c;
        const fn = this.#aggOverrides.get(c.key);
        const { aggFunc: _own, ...rest } = c;
        return fn ? { ...rest, aggFunc: fn } : rest;
      });
    }
    if (this.#bindContext) formatted = formatted.map((c) => withContext(c, () => this.#context));
    formatted = formatted.map((c) => {
      const title = this.#titles.get(c.key) ?? c.headerValueGetter?.({ column: c, context: this.#context });
      return typeof title === 'string' ? { ...c, title } : c;
    });
    if (formatted.some((c) => c.cacheValue)) {
      formatted = formatted.map((c) => {
        const get = c.valueGetter;
        if (!c.cacheValue || !get) return c;
        // A row is replaced when it changes, so its entry goes with it. New columns, from `invalidateCaches`, start over.
        const memo = new WeakMap<GridRow<T>, unknown>();
        return { ...c, valueGetter: (row: GridRow<T>) => (memo.has(row) ? memo.get(row) : (memo.set(row, get(row)), memo.get(row))) };
      });
    }
    // An actions column holds no data, so it cannot be sorted or filtered
    return formatted.map((c) => (c.dataType === 'actions' && (c.sortable !== false || c.filterable !== false) ? { ...c, sortable: false, filterable: false } : c));
  }

  /** The `context` option, as it is now. */
  public getContext(): unknown {
    return this.#context;
  }

  /** Change the `context` the column callbacks are given. Rows are worked out again. */
  public setContext(context: unknown): void {
    if (Object.is(context, this.#context)) return;
    this.#context = context;
    if (context !== undefined) this.#bindContext = true;
    // New columns, so the sorted and filtered rows are not taken from a memo made with the old context
    if (this.#bindContext) this.#refreshColumns();
  }

  /** The locale and currency set for the whole grid. */
  public getFormat(): { locale?: string; currency?: string } {
    return { ...this.#format };
  }

  /** Change the locale and currency for the whole grid. Leave one out to go back to the default. */
  public setFormat(format: { locale?: string; currency?: string }): void {
    if (format.locale === this.#format.locale && format.currency === this.#format.currency) return;
    this.#format = { locale: format.locale, currency: format.currency };
    this.#refreshColumns();
  }

  /**
   * Sets the total a column shows on group rows, in totals rows and in the grand total, over its `aggFunc`.
   * `null` shows none. `undefined` goes back to the column's own `aggFunc`. Kept until the engine goes.
   */
  public setColumnAggFunc(colKey: ColumnKey, aggFunc: AggregationFnName | null | undefined): void {
    if (!this.#baseColumns.some((c) => c.key === colKey)) return;
    if (aggFunc === undefined) this.#aggOverrides.delete(colKey);
    else this.#aggOverrides.set(colKey, aggFunc);
    this.#refreshColumns();
  }

  /** The width and collapsed state the user gave each pinned area. The same object until one changes. */
  public getPinnedAreas(): PinnedAreas {
    return this.#pinnedAreas;
  }

  /**
   * Sets the width and collapsed state of the pinned areas, as the handles on them do. A side left out has none.
   * Saved by `serializeState` as `pinnedAreas`. React grids with `pinnedMaxWidth` or `resizablePinnedAreas` follow it.
   */
  public setPinnedAreas(areas: PinnedAreas): void {
    const clean: PinnedAreas = {};
    for (const side of ['left', 'right'] as const) {
      const a = areas[side];
      if (a && (a.collapsed || a.width !== null)) clean[side] = { width: a.width, collapsed: Boolean(a.collapsed) };
    }
    if (JSON.stringify(clean) === JSON.stringify(this.#pinnedAreas)) return;
    this.#pinnedAreas = clean;
    this.#emit();
  }

  /** The titles users typed for columns, by column. The same map until one changes. */
  public getColumnTitles(): ReadonlyMap<ColumnKey, string> {
    return this.#titles;
  }

  /**
   * Gives a column the title a user typed, over `title` and `headerValueGetter`. `null` or an empty
   * text goes back to them. Kept when the columns are set again, and saved by `serializeState` as `columnTitles`.
   */
  public setColumnTitle(colKey: ColumnKey, title: string | null): void {
    if (!this.#baseColumns.some((c) => c.key === colKey)) return;
    const next = new Map(this.#titles);
    if (title?.trim()) next.set(colKey, title.trim());
    else next.delete(colKey);
    this.#titles = next;
    this.#refreshColumns();
  }

  /** The columns users added, duplicated and removed, or null while there are none. The same object until they change. */
  public getColumnEdits(): ColumnEdits | null {
    return this.#columnEdits;
  }

  /**
   * Sets the columns users added and removed over the columns of the app, and keeps them when the columns are set
   * again. `null` is none. `addColumn`, `duplicateColumn` and `removeColumn` use it, with undo.
   */
  public setColumnEdits(edits: ColumnEdits | null): void {
    this.#columnEdits = edits;
    this.#applyColumnsInternal(this.#propColumns);
    this.recompute(true);
  }

  #refreshColumns(): void {
    this.#applyColumnsInternal(this.#baseColumns, false);
    this.recompute(true);
  }

  #inferAsked = false;
  #queuedRestores: Array<{ snapshot: Partial<SerializedGridState>; options?: { only?: Array<keyof SerializedGridState> } }> = [];

  /** Asks for the code that reads columns from rows, once. Gives no columns, which stand until it has loaded. */
  #askInfer(): ColumnDef<T>[] {
    if (this.#inferAsked) return [];
    this.#inferAsked = true;
    this.#loadPart(
      () => inferPart.load(),
      () => {
        // Rows that came while it loaded are read as they are now. Columns set in the meantime stand.
        const mod = inferPart.get()!;
        const rows = this.#state.rawRows;
        if (this.#autoColumns && this.#state.columns.length === 0 && rows.length > 0) {
          this.#applyColumnsInternal(mod.inferColumnsFromRows<T>(rows));
          this.recompute(true, 'all');
        }
        // Saved state that came while the columns were being read applies now that they are there
        const queued = this.#queuedRestores.splice(0);
        for (const q of queued) this.restoreState(q.snapshot, q.options);
        if (queued.length > 0) this.#emit();
      },
      () => {
        this.#inferAsked = false;
        const queued = this.#queuedRestores.splice(0);
        for (const q of queued) this.restoreState(q.snapshot, q.options);
      }
    );
    return [];
  }

  /** Reads columns from rows and applies them, or waits for the code that does, which applies them when it has loaded. */
  #applyInferred(rows: GridRow<T>[]): boolean {
    const mod = inferPart.get();
    if (!mod) {
      this.#askInfer();
      return false;
    }
    return this.#applyColumnsInternal(mod.inferColumnsFromRows<T>(rows));
  }

  #applyColumnsInternal(given: ColumnDef<T>[], fromProps = true): boolean {
    const s = this.#state;
    if (fromProps) this.#propColumns = given;
    let columns = given;
    if (fromProps && this.#columnEdits) {
      const part = columnEditsPart.get();
      if (part) columns = part.withColumnEdits(given, this.#columnEdits);
      else void columnEditsPart.load().then(() => this.setColumnEdits(this.#columnEdits));
    }
    this.#baseColumns = columns;
    s.columns = this.#withFormat(columns);
    // Keep the user's ordering for columns that still exist; append new ones
    const incoming = new Set(columns.map((c) => c.key));
    const kept = s.columnOrder.filter((k) => incoming.has(k));
    const keptSet = new Set(kept);
    const sameSet = kept.length === columns.length;
    s.columnOrder = sameSet
      ? kept
      : [...kept, ...columns.map((c) => c.key).filter((k) => !keptSet.has(k))];
    const widths = { ...s.columnWidths };
    for (const col of columns) {
      if (col.width !== undefined && !this.#userSizedColumns.has(col.key)) setOwn(widths, col.key, col.width);
    }
    s.columnWidths = widths;
    return true;
  }

  public setColumns(columns: ColumnDef<T>[]): void {
    // An empty list means infer columns from the rows, as at creation
    this.#autoColumns = columns.length === 0;
    this.#devCheck(['columns', 'grouping', 'sort']);
    const rows = this.#state.rawRows;
    // Without the code that reads columns the grid has none until it has loaded
    if (columns.length === 0 && rows.length > 0 && inferPart.get()) this.#applyInferred(rows);
    else {
      this.#applyColumnsInternal(columns);
      if (columns.length === 0 && rows.length > 0) this.#askInfer();
    }
    this.recompute(true);
  }

  public setColumnWidth(colKey: ColumnKey, width: number): void {
    const col = this.#state.columns.find((c) => c.key === colKey);
    const min = col?.minWidth ?? 48;
    const max = col?.maxWidth ?? 1200;
    const clamped = Math.max(min, Math.min(max, Math.round(width)));
    this.#userSizedColumns.add(colKey);
    if (this.#state.columnWidths[colKey] === clamped && this.#state.resolvedWidths[colKey] === clamped) {
      return;
    }
    this.#state.columnWidths = { ...this.#state.columnWidths, [colKey]: clamped };
    this.recompute(true, 'columns');
  }

  public setColumnPinned(colKey: ColumnKey, pin: PinPosition): void {
    this.#state.pinnedColumns = { ...this.#state.pinnedColumns, [colKey]: pin };
    this.recompute(true, 'columns');
  }

  public setColumnHidden(colKey: ColumnKey, hidden: boolean): void {
    const next = new Set(this.#state.hiddenColumns);
    if (hidden) next.add(colKey);
    else next.delete(colKey);
    this.#state.hiddenColumns = next;
    this.recompute(true, 'columns');
  }

  /**
   * Move a column next to another. Without `position` the column takes the
   * target's slot (it lands after the target when moving right, before it when
   * moving left). Pass 'before' or 'after' to place it exactly.
   */
  public moveColumn(fromKey: ColumnKey, toKey: ColumnKey, position?: 'before' | 'after'): void {
    if (fromKey === toKey) return;
    const order = movedColumnOrder(this.#state.columnOrder, fromKey, toKey, position);
    if (!order) return;
    this.#state.columnOrder = order;
    // A column dropped onto a pinned (or unpinned) column adopts that zone
    const target = this.#state.columns.find((c) => c.key === toKey);
    const moved = this.#state.columns.find((c) => c.key === fromKey);
    if (target && moved && this.#pinOf(target) !== this.#pinOf(moved)) {
      this.#state.pinnedColumns = { ...this.#state.pinnedColumns, [fromKey]: this.#pinOf(target) };
    }
    this.recompute(true, 'columns');
  }

  /**
   * Puts the column layout back as the column definitions give it: their order, `width`, `hidden`
   * and `pinned`. Name `parts` to reset only those: `'order'`, `'widths'`, `'visibility'`, `'pinning'`.
   * Sorting, filters and grouping are not touched. A width the user set stops counting as theirs.
   */
  public resetColumns(parts?: ColumnResetPart[]): void {
    const want = new Set<ColumnResetPart>(parts ?? COLUMN_RESET_PARTS);
    const layout = columnLayoutOf(this.#baseColumns);
    const s = this.#state;
    if (want.has('order')) s.columnOrder = layout.order;
    if (want.has('widths')) {
      s.columnWidths = layout.widths;
      this.#userSizedColumns = new Set();
    }
    if (want.has('visibility')) s.hiddenColumns = layout.hidden;
    if (want.has('pinning')) s.pinnedColumns = layout.pinned;
    this.recompute(true, 'columns');
  }

  /**
   * Whether a person may move a column there: `reorderable`, `lockPosition` and `lockPinned` allow it.
   * `moveColumn` does not check, so code can always move columns.
   */
  public canMoveColumn(fromKey: ColumnKey, toKey: ColumnKey, position?: 'before' | 'after'): boolean {
    return canMoveColumnTo(this.#state.columnOrder, this.#state.columns, (c) => this.#pinOf(c), fromKey, toKey, position);
  }

  // ==================== SELECTION & EDITING STATE ====================

  /** Fill rowId and colKey from the indexes so the address follows its row and column. */
  #fill(address: CellAddress): CellAddress {
    return fillAddress(address, this.#state.visibleRows, this.#state.visibleColumns);
  }

  #effectiveMaxSelectedRows(): number | null {
    if (this.#selectionMode === 'single') {
      return this.#maxSelectedRows === null ? 1 : Math.min(1, this.#maxSelectedRows);
    }
    return this.#maxSelectedRows;
  }

  #limitSelectionRanges(ranges: CellRange[]): CellRange[] {
    const max = this.#maxSelectedCells;
    if (max === null) return ranges;
    if (max === 0) return ranges.length === 0 ? ranges : [];
    if (ranges.length === 0) return ranges;
    let remaining = max;
    let trimmed = false;
    const out: CellRange[] = [];
    for (const range of ranges) {
      if (remaining <= 0) {
        trimmed = true;
        break;
      }
      const rowSpan = Math.abs(range.end.rowIndex - range.start.rowIndex) + 1;
      const colSpan = Math.abs(range.end.colIndex - range.start.colIndex) + 1;
      const count = rowSpan * colSpan;
      if (count <= remaining) {
        out.push(range);
        remaining -= count;
      } else {
        trimmed = true;
        const clampedCols = Math.min(colSpan, remaining);
        const clampedRows = Math.min(rowSpan, Math.max(1, Math.floor(remaining / clampedCols)));
        const rowDir = range.end.rowIndex >= range.start.rowIndex ? 1 : -1;
        const colDir = range.end.colIndex >= range.start.colIndex ? 1 : -1;
        const endRow = range.start.rowIndex + rowDir * (clampedRows - 1);
        const endCol = range.start.colIndex + colDir * (clampedCols - 1);
        out.push({
          start: range.start,
          end: this.#fill({ rowIndex: endRow, colIndex: endCol }),
        });
        break;
      }
    }
    return trimmed ? out : ranges;
  }

  public setActiveCell(address: CellAddress | null): void {
    const filled = address ? this.#fill(address) : null;
    this.#state.activeCell = filled;
    if (filled) {
      this.#state.selectionRanges = this.#limitSelectionRanges([{ start: filled, end: filled }]);
    }
    this.#emit();
  }

  public setSelectionRanges(ranges: CellRange[]): void {
    const filled = fillRanges(ranges, this.#state.visibleRows, this.#state.visibleColumns);
    this.#state.selectionRanges = this.#limitSelectionRanges(filled);
    this.#emit();
  }

  #externalSeq = 0;
  #externalAt = new Map<string, number>();

  public setEditingCell(address: CellAddress | null): void {
    const prev = this.#state.editingCell;
    this.#state.editingCell = address ? this.#fill(address) : null;
    const next = this.#state.editingCell;
    if (prev && prev.rowId !== undefined && prev.colKey !== undefined && (!next || next.rowId !== prev.rowId || next.colKey !== prev.colKey)) {
      const { rowId, colKey } = prev;
      const key = changeKey(rowId, colKey);
      // A commit follows this call at once and takes the held value. If nobody takes it, the
      // edit was cancelled, so the value that arrived while it was open is shown.
      if (key in this.#state.pendingChanges.elsewhere) {
        queueMicrotask(() => this.#settleChangedElsewhere({ rowId, colKey }));
      }
    }
    // Ending the edit settles held rows
    if (!address && this.#held) this.recompute(true, 'rows');
    else this.#emit();
  }

  /** True when a row may be selected: not a group or detail row, and `isRowSelectable` allows it. */
  public isRowSelectable(row: GridRow<T> | undefined): boolean {
    if (!row || row.kind === 'group' || row.kind === 'detail') return false;
    return this.#rowSelectableFn ? this.#rowSelectableFn(row) !== false : true;
  }

  /** Without `isRowSelectable` every id is allowed. A row the engine does not hold, such as an unloaded server row, is too. */
  #idSelectable(rowId: RowId): boolean {
    if (!this.#rowSelectableFn) return true;
    // A lookup by id. The visible rows of a server grid are sparse, and a scan would visit every hole.
    const row = this.getRowById(rowId) ?? this.#ssrm?.findRow(rowId);
    return row ? this.isRowSelectable(row) : true;
  }

  /** Changes whenever `isRowSelectable` is replaced, for callers that cache counts of selectable rows. */
  public getSelectableVersion(): number {
    return this.#selectableVersion;
  }

  public getSelectAllScope(): SelectAllScope {
    return this.#selectAllScope;
  }

  /** The rows select-all covers: the filtered rows before grouping, tree and pivot (the loaded rows with a server source), the rows of the page, or all non-hidden rows whatever the filters. */
  public getSelectAllRows(): GridRow<T>[] {
    const s = this.#state;
    if (this.#selectAllScope === 'page') return s.visibleRows;
    if (this.#selectAllScope === 'all') {
      return s.hiddenRowIds.size > 0 ? s.rawRows.filter((r) => !s.hiddenRowIds.has(r.id)) : s.rawRows;
    }
    return this.#ssrm ? s.processedRows : this.#sortedRows;
  }

  // ==================== HIDDEN ROWS ====================

  /** Replace the set of hidden row IDs without modifying filters. */
  public setHiddenRowIds(rowIds: Iterable<RowId>): void {
    const next = new Set<RowId>(rowIds);
    const prev = this.#state.hiddenRowIds;
    if (next.size === prev.size) {
      let same = true;
      for (const id of next) {
        if (!prev.has(id)) {
          same = false;
          break;
        }
      }
      if (same) return;
    }
    this.#state.hiddenRowIds = next;
    this.recompute(true, 'rows');
  }

  /** Hide one or more rows by ID without modifying filters. */
  public hideRows(rowIds: Iterable<RowId>): void {
    const prev = this.#state.hiddenRowIds;
    let changed = false;
    const next = new Set<RowId>(prev);
    for (const id of rowIds) {
      if (!next.has(id)) {
        next.add(id);
        changed = true;
      }
    }
    if (!changed) return;
    this.#state.hiddenRowIds = next;
    this.recompute(true, 'rows');
  }

  /**
   * Show previously hidden rows by ID without modifying filters.
   * When called with no argument, shows all hidden rows.
   */
  public showRows(rowIds?: Iterable<RowId>): void {
    const prev = this.#state.hiddenRowIds;
    if (prev.size === 0) return;
    if (rowIds === undefined) {
      this.#state.hiddenRowIds = new Set<RowId>();
      this.recompute(true, 'rows');
      return;
    }
    let changed = false;
    const next = new Set<RowId>(prev);
    for (const id of rowIds) {
      if (next.delete(id)) changed = true;
    }
    if (!changed) return;
    this.#state.hiddenRowIds = next;
    this.recompute(true, 'rows');
  }

  /** Returns a copy of the currently hidden row IDs. */
  public getHiddenRowIds(): Set<RowId> {
    return new Set(this.#state.hiddenRowIds);
  }

  /** True when the given row ID is currently hidden. */
  public isRowHidden(rowId: RowId): boolean {
    return this.#state.hiddenRowIds.has(rowId);
  }

  /** The rows under a group or tree parent, built once for the rows, columns and grouping it came from. */
  #membersFor(): GroupMembers<T> {
    const s = this.#state;
    const key: GroupMembersKey<T> = { sorted: this.#sortedRows, columns: s.columns, groupColumns: s.grouping.columns, tree: s.treeData };
    if (!this.#groupMembers || !sameMembersKey(this.#groupMembers.key, key)) this.#groupMembers = { key, members: enterprisePart.get()?.buildGroupMembers(key) ?? { rows: [], runs: new Map() } };
    return this.#groupMembers.members;
  }

  #groupRun(row: GridRow<T>): [number, number] | null {
    if (!this.#groupSelectsChildren || this.#selectionMode !== 'multiple' || this.#ssrm) return null;
    const key = groupMemberKey(row, this.#state.treeData.enabled);
    return key === null ? null : (this.#membersFor().runs.get(key) ?? null);
  }

  /**
   * The data rows under a group row, however deep and whether the group is open or closed, in the
   * order they sort in and after the filter. Under a tree parent, its leaf descendants. Empty for any
   * other row and for server-side groups.
   */
  public getGroupRows(row: GridRow<T>): GridRow<T>[] {
    const tree = this.#state.treeData.enabled;
    const key = this.#ssrm ? null : groupMemberKey(row, tree);
    const run = key === null ? undefined : this.#membersFor().runs.get(key);
    const rows = run ? this.#membersFor().rows.slice(run[0], run[1]) : [];
    // Under a tree parent these are its leaf descendants, the rows an aggregate is made from
    return tree ? rows.filter((r) => !r.hasChildren) : rows;
  }

  /**
   * With `groupSelectsChildren`: whether the rows under a group, or a tree parent and its descendants,
   * are all selected, some, or none. Null for any other row, when the option is off, in single mode
   * and for server-side groups. A group with no row that may be selected reads as none.
   */
  public getGroupSelection(row: GridRow<T>): 'none' | 'some' | 'all' | null {
    const run = this.#groupRun(row);
    if (!run) return null;
    const members = this.#membersFor();
    const cache = this.#groupStates;
    const states =
      cache && cache.selected === this.#state.selectedRowIds && cache.version === this.#selectableVersion && cache.members === members
        ? cache.states
        : new Map<string, 'none' | 'some' | 'all'>();
    if (states !== cache?.states) this.#groupStates = { selected: this.#state.selectedRowIds, version: this.#selectableVersion, members, states };
    const key = groupMemberKey(row, this.#state.treeData.enabled) as string;
    let result = states.get(key);
    if (!result) {
      let total = 0;
      let on = 0;
      for (let i = run[0]; i < run[1]; i++) {
        const r = members.rows[i];
        if (!this.isRowSelectable(r)) continue;
        total++;
        if (this.#state.selectedRowIds.has(r.id)) on++;
      }
      result = on === 0 ? 'none' : on === total ? 'all' : 'some';
      states.set(key, result);
    }
    return result;
  }

  /**
   * With `groupSelectsChildren`: selects every row under a group, or a tree parent and its descendants,
   * or clears them when they are all selected. Pass `selected` to force one. Returns false, and does
   * nothing, when the row is not such a parent.
   */
  public toggleGroupSelection(row: GridRow<T>, selected?: boolean): boolean {
    const run = this.#groupRun(row);
    if (!run) return false;
    const members = this.#membersFor();
    const limit = this.#effectiveMaxSelectedRows();
    let on = selected;
    if (on === undefined) {
      // Select only when a selectable child is unselected and the limit still lets it in
      on = false;
      if (limit === null || this.#state.selectedRowIds.size < limit) {
        for (let i = run[0]; i < run[1]; i++) {
          const r = members.rows[i];
          if (this.isRowSelectable(r) && !this.#state.selectedRowIds.has(r.id)) {
            on = true;
            break;
          }
        }
      }
    }
    const next = new Set(this.#state.selectedRowIds);
    for (let i = run[0]; i < run[1]; i++) {
      const r = members.rows[i];
      if (!this.isRowSelectable(r)) continue;
      if (on) {
        if (limit !== null && !next.has(r.id) && next.size >= limit) break;
        next.add(r.id);
      } else {
        next.delete(r.id);
      }
    }
    if (next.size === this.#state.selectedRowIds.size && [...next].every((id) => this.#state.selectedRowIds.has(id))) return true;
    this.#state.selectedRowIds = next;
    this.#selectionEpoch++;
    this.#selectionChanged();
    return true;
  }

  public getSelectionMode(): 'single' | 'multiple' {
    return this.#selectionMode;
  }

  public getMaxSelectedRows(): number | null {
    return this.#maxSelectedRows;
  }

  public getMaxSelectedCells(): number | null {
    return this.#maxSelectedCells;
  }

  /** Change how many rows or cells may be selected, and which. Existing selections are trimmed if they exceed a new limit. */
  public setSelectionOptions(options: {
    selectionMode?: 'single' | 'multiple';
    isRowSelectable?: ((row: GridRow<T>) => boolean) | null;
    selectAllScope?: SelectAllScope;
    groupSelectsChildren?: boolean;
    maxSelectedRows?: number | null;
    maxSelectedCells?: number | null;
  }): void {
    let changed = false;
    if ('groupSelectsChildren' in options) {
      const next = options.groupSelectsChildren === true;
      if (next !== this.#groupSelectsChildren) changed = true;
      this.#groupSelectsChildren = next;
    }
    if ('selectAllScope' in options) {
      const next = normaliseSelectAllScope(options.selectAllScope);
      if (next !== this.#selectAllScope) changed = true;
      this.#selectAllScope = next;
    }
    if ('isRowSelectable' in options && (options.isRowSelectable ?? null) !== this.#rowSelectableFn) {
      this.#rowSelectableFn = options.isRowSelectable ?? null;
      this.#selectableVersion++;
      changed = true;
    }
    if ('maxSelectedRows' in options) {
      const nextMaxRows = normaliseSelectionLimit(options.maxSelectedRows);
      // A new limit changes what select-all covers, so a view of it must refresh
      if (nextMaxRows !== this.#maxSelectedRows) changed = true;
      this.#maxSelectedRows = nextMaxRows;
    }
    if ('maxSelectedCells' in options) {
      const nextMaxCells = normaliseSelectionLimit(options.maxSelectedCells);
      if (nextMaxCells !== this.#maxSelectedCells) {
        this.#maxSelectedCells = nextMaxCells;
        if (nextMaxCells !== null && this.#state.selectionRanges.length > 0) {
          const limited = this.#limitSelectionRanges(this.#state.selectionRanges);
          if (limited !== this.#state.selectionRanges) {
            this.#state.selectionRanges = limited;
            changed = true;
          }
        }
      }
    }
    const mode = options.selectionMode === 'single' ? 'single' : 'multiple';
    if ('selectionMode' in options && mode !== this.#selectionMode) {
      this.#selectionMode = mode;
      changed = true;
    }
    const rowLimit = this.#effectiveMaxSelectedRows();
    if (rowLimit !== null && this.#state.selectedRowIds.size > rowLimit) {
      const trimmed = new Set<RowId>();
      for (const id of this.#state.selectedRowIds) {
        if (trimmed.size >= rowLimit) break;
        trimmed.add(id);
      }
      this.#state.selectedRowIds = trimmed;
      this.#selectionEpoch++;
      changed = true;
    }
    if (changed) this.#selectionChanged();
  }

  public toggleRowSelection(rowId: RowId, selected?: boolean): void {
    const next = new Set(this.#state.selectedRowIds);
    const shouldSelect = selected ?? !next.has(rowId);
    if (shouldSelect) {
      if (!this.#idSelectable(rowId)) return;
      const limit = this.#effectiveMaxSelectedRows();
      if (this.#selectionMode === 'single') {
        if (limit === 0) return;
        next.clear();
        next.add(rowId);
      } else {
        if (!next.has(rowId)) {
          if (limit !== null && next.size >= limit) return;
          next.add(rowId);
        }
      }
    } else {
      next.delete(rowId);
    }
    this.#state.selectedRowIds = next;
    this.#selectionEpoch++;
    this.#selectionChanged();
  }

  public selectAllRows(selected: boolean): void {
    // The rows of a filter that has not been applied yet are not the rows to select, so it waits for them
    // If that code could not load, the rows shown are not the filtered rows, so nothing is selected until Retry works
    if (selected && !this.#ssrm && this.#pipelineWaiting()) {
      if (this.#partError) return;
      this.#askPipeline();
      this.ready().then(() => this.selectAllRows(selected), () => undefined);
      return;
    }
    const all = selected && this.#selectionMode === 'multiple';
    const limit = this.#effectiveMaxSelectedRows();
    const next = new Set<RowId>();
    if (all) {
      for (const r of this.getSelectAllRows()) {
        if (limit !== null && next.size >= limit) break;
        if (this.isRowSelectable(r)) next.add(r.id);
      }
    }
    this.#state.selectedRowIds = next;
    const epoch = ++this.#selectionEpoch;
    this.#selectionChanged();
    if (all && (limit === null || next.size < limit)) this.#selectUnloadedRows(epoch);
  }

  /**
   * Server-side rows: asks the data source for the id of every row that matches, so rows not loaded
   * yet are selected too. Rows already selected stay. A change of the selection, or of the query,
   * while the answer is on its way drops it.
   */
  #selectUnloadedRows(epoch: number): void {
    const source = this.#serverSource;
    if (!source?.getRowIds || this.#selectAllScope === 'page' || this.#isServerGrouped()) return;
    const query = selectAllQuery(this.#serverQuery(), this.#selectAllScope);
    const sig = querySignature(this.#serverQuery());
    const serverEpoch = this.#ssrmEpoch;
    source.getRowIds(query).then(
      (ids) => {
        if (epoch !== this.#selectionEpoch || serverEpoch !== this.#ssrmEpoch || sig !== querySignature(this.#serverQuery())) return;
        const limit = this.#effectiveMaxSelectedRows();
        const next = new Set(this.#state.selectedRowIds);
        for (const id of ids) {
          if (limit !== null && next.size >= limit) break;
          if (this.#idSelectable(id)) next.add(id);
        }
        this.#state.selectedRowIds = next;
        this.#selectionEpoch++;
        this.#selectionChanged();
      },
      () => undefined
    );
  }

  public setSelectedRowIds(rowIds: Iterable<RowId>): void {
    const limit = this.#effectiveMaxSelectedRows();
    const next = new Set<RowId>();
    for (const id of rowIds) {
      if (limit !== null && next.size >= limit) break;
      if (!this.#idSelectable(id)) continue;
      next.add(id);
    }
    this.#state.selectedRowIds = next;
    this.#selectionEpoch++;
    this.#selectionChanged();
  }

  /** Rows that follow the selection into the pinned zone need the rows worked out again. */
  #selectionChanged(): void {
    if (this.#pinSelected && !this.#ssrm) this.recompute(true, 'rows');
    else this.#emit();
  }

  /**
   * Pins rows to the top or bottom, or with `null` unpins them. A pinned row stays in the data, in
   * `rawRows`, `processedRows`, exports and selection, and leaves `visibleRows` for the pinned zone,
   * where it is read-only and ignores sort and filter. Rows keep the order they were pinned in.
   * Returns how many rows changed. With server-side rows only a row that has loaded can be pinned. The pinned
   * row is a copy in the zone, and the row stays in its place in the result.
   */
  public pinRows(rowIds: RowId[], position: 'top' | 'bottom' | null): number {
    let changed = 0;
    for (const id of rowIds) {
      if (position === null) {
        this.#serverPinned.delete(id);
        if (this.#userPins.delete(id)) changed++;
      } else if (this.#userPins.get(id) !== position && (this.#ssrm ? this.#ssrm.findRow(id) : this.getRowById(id))) {
        if (this.#ssrm) this.#serverPinned.set(id, this.#ssrm.findRow(id) as GridRow<T>);
        this.#userPins.delete(id);
        this.#userPins.set(id, position);
        changed++;
      }
    }
    if (changed > 0) this.recompute(true, 'rows');
    return changed;
  }

  /** The rows pinned with `pinRows`, with where each is pinned. Rows pinned by selection are not in it. */
  public getPinnedRowIds(): ReadonlyMap<RowId, 'top' | 'bottom'> {
    return this.#userPins;
  }

  /** Where a row is pinned by `pinRows` or by `setPinSelectedRows`, or undefined. */
  public getRowPin(rowId: RowId): 'top' | 'bottom' | undefined {
    return this.#userPins.get(rowId) ?? (this.#pinSelected && this.#state.selectedRowIds.has(rowId) ? this.#pinSelected : undefined);
  }

  /**
   * Keeps selected rows pinned to the top or bottom while they are selected, or with `null` stops.
   * Every selection change then works the rows out again, so on a very large grid this costs a pass
   * over the rows each time.
   */
  public setPinSelectedRows(position: 'top' | 'bottom' | null): void {
    if (position === this.#pinSelected) return;
    this.#pinSelected = position;
    this.recompute(true, 'rows');
  }

  /** The rows to pin now, in order, or null when none. */
  #pinnedNow(): { top: GridRow<T>[]; bottom: GridRow<T>[]; ids: Set<RowId> } | null {
    const sel = this.#pinSelected && this.#state.selectedRowIds.size > 0 ? this.#state.selectedRowIds : null;
    if (this.#userPins.size === 0 && !sel) return null;
    const top: GridRow<T>[] = [];
    const bottom: GridRow<T>[] = [];
    const ids = new Set<RowId>();
    const add = (id: RowId, where: 'top' | 'bottom') => {
      const row = this.#ssrm ? (this.#ssrm.findRow(id) ?? this.#serverPinned.get(id)) : this.getRowById(id);
      if (!row || ids.has(id)) return;
      ids.add(id);
      (where === 'top' ? top : bottom).push(row);
    };
    for (const [id, where] of this.#userPins) add(id, where);
    if (sel && this.#pinSelected) {
      const at = this.#getRowIndexMap();
      const chosen = [...sel].filter((id) => at.has(id)).sort((a, b) => at.get(a)! - at.get(b)!);
      for (const id of chosen) add(id, this.#pinSelected);
    }
    return ids.size === 0 ? null : { top, bottom, ids };
  }

  /** Puts the pinned rows in the zones, after the pinned rows of the options and the grand total. */
  #applyPins(pins: { top: GridRow<T>[]; bottom: GridRow<T>[]; ids: Set<RowId> } | null): void {
    const s = this.#state;
    const prev = this.#appliedPins;
    if (!pins && prev.size === 0) return;
    const strip = (rows: GridRow<T>[]) => (prev.size > 0 ? rows.filter((r) => r.total || !prev.has(r.id)) : rows);
    const topBase = strip(s.pinnedTopRows);
    const bottomBase = strip(s.pinnedBottomRows);
    const topGrand = topBase.filter((r) => r.total === 'grand');
    const bottomGrand = bottomBase.filter((r) => r.total === 'grand');
    s.pinnedTopRows = [...topGrand, ...topBase.filter((r) => r.total !== 'grand'), ...(pins?.top ?? [])];
    s.pinnedBottomRows = [...bottomBase.filter((r) => r.total !== 'grand'), ...(pins?.bottom ?? []), ...bottomGrand];
    this.#appliedPins = pins ? pins.ids : new Set();
  }

  /** Show or hide several columns with one layout pass. */
  public setColumnsHidden(colKeys: ColumnKey[], hidden: boolean): void {
    const next = new Set(this.#state.hiddenColumns);
    for (const k of colKeys) {
      if (hidden) next.add(k);
      else next.delete(k);
    }
    this.#state.hiddenColumns = next;
    this.recompute(true, 'columns');
  }

  public setValidationErrors(errors: Record<string, ValidationResult>): void {
    this.#state.validationErrors = { ...errors };
    this.#emit();
  }

  // ==================== PENDING, CONFIRMED AND REJECTED ====================

  /** The copy of `pendingChanges` the batch now running may change */
  #batchPending: GridState<T>['pendingChanges'] | null = null;

  /** Puts a copy of the pending changes in the state, to be changed. A batch makes one copy however many cells it marks. */
  #pendingChangesCopy(): GridState<T>['pendingChanges'] {
    if (this.#batchPending && this.#batchPending === this.#state.pendingChanges) return this.#batchPending;
    const copy = copyPendingChanges(this.#state.pendingChanges);
    this.#state.pendingChanges = copy;
    this.#batchPending = this.#batchDepth > 0 ? copy : null;
    return copy;
  }

  /**
   * Mark a cell (with `colKey`) or a whole row as changed optimistically and not yet
   * accepted by a server. Clears an earlier rejection for the same target.
   */
  public markPending(target: ChangeTarget): void {
    markPending(this.#pendingChangesCopy(), target);
    this.#emit();
  }

  /** The server accepted the change. Clears the pending mark and any rejection. */
  public confirmChange(target: ChangeTarget): void {
    markConfirmed(this.#pendingChangesCopy(), target);
    this.#emit();
  }

  /**
   * The server refused the change. Clears the pending mark and records the reason.
   * Give `restore` to write the server's value back into the cell. A row target keeps its
   * reason even when the row has been removed, as for a refused add.
   */
  public rejectChange(target: ChangeTarget, reason: ChangeReason, restore?: { value: unknown }): void {
    this.batch(() => {
      if (restore && target.colKey !== undefined) this.updateCell(target.rowId, target.colKey, restore.value);
      markRejected(this.#pendingChangesCopy(), target, reason);
      this.#emit();
    });
  }

  // ==================== CHANGES FROM OUTSIDE ====================

  /**
   * Write cell values that arrived from outside the user's own edits, such as a server
   * push. A value for the cell whose editor is open is not written: the editor keeps the
   * user's text and the value is remembered in `pendingChanges.elsewhere` with `version`.
   * Cells tracked by `trackExternalChanges` are marked as changed from outside.
   * A pushed value is data, not a user edit: it is written as given through the column's
   * `field` or dot path, and the column's `valueSetter` does not run.
   * Returns false when the engine holds no such row.
   */
  public applyExternalUpdate(
    rowId: RowId,
    fields: Record<ColumnKey, unknown>,
    options: { version?: number; source?: string } = {}
  ): boolean {
    if (!this.getRowById(rowId)) return false;
    if (this.#liveHold) {
      this.#liveHold.push(() => void this.applyExternalUpdate(rowId, fields, options));
      return true;
    }
    const editing = this.#state.editingCell;
    let draft: GridRow<T> | undefined;
    let written = 0;
    let held = false;
    for (const [colKey, value] of Object.entries(fields)) {
      const key = changeKey(rowId, colKey);
      if (this.#externalAt.has(key)) this.#externalAt.set(key, ++this.#externalSeq);
      if (editing && editing.rowId === rowId && editing.colKey === colKey) {
        const heldRow = this.getRowById(rowId);
        this.#state.pendingChanges = withElsewhere(this.#state.pendingChanges, {
          rowId,
          colKey,
          value,
          version: options.version,
          mine: heldRow ? this.getCellValue(heldRow, colKey) : undefined,
        });
        held = true;
      } else {
        // Written through the column's field, so a `field` that differs from the key or a dot path lands where the cell reads it
        const col = this.#state.columns.find((c) => c.key === colKey);
        const base = this.getRowById(rowId) as GridRow<T>;
        draft = col ? this.#writeCell(draft ?? base, col, value, true) : { ...(draft ?? base), data: { ...(draft ?? base).data, [colKey]: value } as T };
        written++;
      }
    }
    if (held) this.#emit();
    if (written === 0 || !draft) return true;
    const res = this.applyTransaction({
      update: [{ id: rowId, data: draft.data, kind: 'data' } as unknown as GridRow<T>],
      source: options.source,
    });
    return res.unmatchedUpdates.length === 0;
  }

  /** The value held back from an open editor for this cell, if any. */
  public getChangedElsewhere(target: { rowId: RowId; colKey: ColumnKey }): ChangedElsewhere | undefined {
    return this.#state.pendingChanges.elsewhere[changeKey(target.rowId, target.colKey)];
  }

  /** Remove and return the held value for a cell. The caller decides what the cell shows. */
  public takeChangedElsewhere(target: { rowId: RowId; colKey: ColumnKey }): ChangedElsewhere | undefined {
    const entry = this.getChangedElsewhere(target);
    if (!entry) return undefined;
    this.#state.pendingChanges = withoutElsewhere(this.#state.pendingChanges, target);
    this.#emit();
    return entry;
  }

  #settleChangedElsewhere(target: { rowId: RowId; colKey: ColumnKey }): void {
    const editing = this.#state.editingCell;
    if (editing && editing.rowId === target.rowId && editing.colKey === target.colKey) return;
    const entry = this.takeChangedElsewhere(target);
    if (!entry) return;
    // The user committed a value of their own. It stands, so the held one is dropped.
    const row = this.getRowById(entry.rowId);
    if (row && !Object.is(this.getCellValue(row, entry.colKey), entry.mine)) return;
    this.updateCell(entry.rowId, entry.colKey, entry.value);
  }

  /**
   * Start noting when these cells change from outside, and return a stamp for
   * `changedExternallySince`. Undo history uses this to tell whether someone else has
   * changed a cell since the user edited it.
   */
  public trackExternalChanges(cells: Array<{ rowId: RowId; colKey: ColumnKey }>): number {
    for (const c of cells) {
      const key = changeKey(c.rowId, c.colKey);
      if (!this.#externalAt.has(key)) this.#externalAt.set(key, 0);
    }
    return this.#externalSeq;
  }

  /** True when a tracked cell was changed from outside after `stamp` was taken. */
  public changedExternallySince(rowId: RowId, colKey: ColumnKey, stamp: number): boolean {
    return (this.#externalAt.get(changeKey(rowId, colKey)) ?? 0) > stamp;
  }

  /** Forget the recorded rejection for a cell or row. */
  public clearRejection(target: ChangeTarget): void {
    const next = withoutRejection(this.#state.pendingChanges, target);
    if (next === this.#state.pendingChanges) return;
    this.#state.pendingChanges = next;
    this.#emit();
  }

  // ==================== ENTERPRISE STATE MUTATORS ====================

  public setGrouping(grouping: Partial<GridState<T>['grouping']>): void {
    this.#state.grouping = { ...this.#state.grouping, ...grouping };
    this.#devCheck(['grouping']);
    this.recompute(true);
  }

  public toggleGroupExpanded(groupKey: string): void {
    if (groupKey.startsWith(PIVOT_GROUP_PREFIX) && this.#state.pivot.enabled) {
      const open = this.#state.pivot.expandedGroups?.[groupKey] ?? this.#state.pivot.defaultExpanded ?? true;
      this.setPivot({ expandedGroups: { ...this.#state.pivot.expandedGroups, [groupKey]: !open } });
      return;
    }
    const serverGroups = this.#isServerGrouped();
    const current = serverGroups
      ? this.#isServerGroupOpen(groupKey)
      : // As it is drawn, which `expandLevel` decides for groups nobody has opened or closed
        this.#state.processedRows.find((r) => r.kind === 'group' && r.groupKey === groupKey)?.isExpanded ??
        this.#state.grouping.expandedGroups[groupKey] ??
        this.#state.grouping.defaultExpanded ??
        true;
    this.#state.grouping = {
      ...this.#state.grouping,
      expandedGroups: {
        ...this.#state.grouping.expandedGroups,
        [groupKey]: !current,
      },
    };
    this.recompute(true);
    // Opening a server-side group shows skeleton rows at once and loads its first blocks
    if (serverGroups && !current) this.ensureRowsLoaded(...this.#ssrmLastRange);
  }

  public setTreeData(treeData: Partial<GridState<T>['treeData']>): void {
    const wasServerTree = this.#isServerTree();
    const prevNested = hasNestedTreeSource(this.#state.treeData);
    const prevChildrenField = this.#state.treeData.childrenField;
    const prevGetSubRows = this.#state.treeData.getSubRows;
    const prevTreeData = this.#state.treeData;
    const prevRawRows = this.#state.rawRows;
    const prevAutoIndex = this.#autoRowIndex;
    this.#state.treeData = { ...this.#state.treeData, ...treeData };
    const nextNested = hasNestedTreeSource(this.#state.treeData);
    if (
      nextNested &&
      (!prevNested ||
        prevChildrenField !== this.#state.treeData.childrenField ||
        prevGetSubRows !== this.#state.treeData.getSubRows)
    ) {
      try {
        const expanded = this.#expandNestedRawRows(this.#state.rawRows, this.#state.treeData);
        if (expanded !== this.#state.rawRows) {
          this.#assertUniqueKeys(expanded);
          this.#state.rawRows = expanded;
          this.#touchData();
        }
      } catch (e) {
        this.#state.treeData = prevTreeData;
        this.#state.rawRows = prevRawRows;
        this.#autoRowIndex = prevAutoIndex;
        throw e;
      }
    }
    this.#devCheck(['tree']);
    // Turning a server-side tree on or off changes what is asked for, though the query is the same
    if (wasServerTree !== this.#isServerTree()) {
      this.refreshServerSide();
      return;
    }
    this.recompute(true);
  }

  public toggleTreeNodeExpanded(nodeId: string): void {
    const expandedIds = this.#state.treeData.expandedIds ?? {};
    const serverTree = this.#isServerTree();
    // A server-side tree starts closed, and opening a row loads its children
    const current = serverTree
      ? own(expandedIds, nodeId) === true
      : (own(expandedIds, nodeId) ?? this.#state.processedRows.find((r) => String(r.id) === nodeId)?.isExpanded ?? this.#state.treeData.defaultExpanded ?? true);
    const next = { ...expandedIds, [nodeId]: !current };
    // One branch open at a time: opening a node closes the open nodes beside it
    const ops = this.#treeOps();
    if (!current && this.#state.treeData.accordion) for (const id of ops?.siblings(this.#state.processedRows, nodeId) ?? []) next[id] = false;
    this.#state.treeData = { ...this.#state.treeData, expandedIds: next };
    this.recompute(true);
    if (!current) ops?.opened(this, nodeId, this.#getRowId);
    if (serverTree && !current) this.ensureRowsLoaded(...this.#ssrmLastRange);
  }

  /**
   * With `treeData.getChildren`: loads the children of a node, under its parent. Does nothing for a
   * node that has loaded, or is loading. It asks again for a node whose last try failed. Never
   * rejects: a failure shows on the row, as `childrenError`, and in `getTreeChildrenState`.
   */
  public loadTreeChildren(nodeId: string): Promise<void> {
    return this.#treeOps()?.load(this, nodeId, this.#getRowId) ?? Promise.resolve();
  }

  /**
   * With `treeData.getChildren`: forgets what it loaded under a node and loads it again when the node
   * is open. Without an id, every node. The rows it added go, and new rows come in their place.
   */
  public refreshTreeChildren(nodeId?: string): void {
    this.#treeOps()?.refresh(this, nodeId);
  }

  /** Where a node's `getChildren` stands: `idle` before it has been asked, then `loading`, `loaded` or `error`. */
  public getTreeChildrenState(nodeId: string): { status: 'idle' | 'loading' | 'loaded' | 'error'; error?: unknown } {
    return this.#treeOps()?.stateOf(this, nodeId) ?? { status: 'idle' };
  }

  #treeOps(): TreeOps<T> | undefined {
    return this.#pipelineHooks.find((h) => h.treeOps)?.treeOps;
  }

  /** Opens every group, or every tree node. Not for server-side groups, whose keys are not known. */
  public expandAll(): void {
    this.expandToLevel(Infinity);
  }

  /** Closes every group, or every tree node. */
  public collapseAll(): void {
    this.expandToLevel(0);
  }

  /**
   * Opens the groups, or tree nodes, nested less than `level` deep and closes the rest. `1` shows
   * the top level opened. Applies to tree data when it is on, else to row groups. Every group
   * the user opened or closed before is reset. Server-side groups only close.
   */
  public expandToLevel(level: number): void {
    if (typeof level !== 'number' || Number.isNaN(level)) return;
    const n = Math.max(0, Math.floor(level));
    const expandLevel = n === Infinity ? undefined : n;
    // Server-side groups and trees open one level at a time, so nothing is known to open
    if (this.#isServerGrouped() && n > 0) return;
    if (this.#state.treeData.enabled) {
      this.#state.treeData = { ...this.#state.treeData, expandedIds: {}, defaultExpanded: n > 0, expandLevel };
    } else {
      this.#state.grouping = { ...this.#state.grouping, expandedGroups: {}, defaultExpanded: n > 0, expandLevel };
    }
    this.recompute(true);
  }

  public setPivot(pivot: Partial<GridState<T>['pivot']>): void {
    const merged = { ...this.#state.pivot, ...pivot };
    // A column with pivotable: false is left out. The code is in the part that loads with the pivot, so until it has loaded the settings wait for it.
    const part = enterprisePart.get();
    if (!part && this.#baseColumns.some((c) => c.pivotable === false)) enterprisePart.load().then(() => this.setPivot({}), () => undefined);
    this.#state.pivot = part ? part.withoutUnpivotable(merged, this.#baseColumns) : merged;
    this.recompute(true);
  }

  #pivotAll: ColumnDef<T>[] | null = null;

  /**
   * Every column the pivot makes, including ones hidden by a closed column group. Empty when the
   * pivot is off.
   */
  public getPivotColumns(): ColumnDef<T>[] {
    return this.#state.pivot.enabled && this.#pivotAll ? this.#pivotAll : [];
  }

  /** Open or close every row group of a pivot that has `rowSubtotals`. */
  public setPivotRowsExpanded(open: boolean): void {
    this.setPivot({ expandedGroups: {}, defaultExpanded: open });
  }

  public toggleMasterRowExpanded(rowId: RowId, expanded?: boolean): void {
    const open = this.#state.expandedMasterRows.has(rowId);
    const want = expanded ?? !open;
    if (want === open) return;
    const next = this.#state.masterDetail.singleOpen ? new Set<RowId>() : new Set(this.#state.expandedMasterRows);
    if (want) next.add(rowId);
    else next.delete(rowId);
    this.#state.expandedMasterRows = next;
    this.recompute(true);
  }

  /** Replaces the open detail rows. Keeps only the first id with `masterDetail.singleOpen`. Does nothing when the set is the same. */
  public setExpandedMasterRows(rowIds: Iterable<RowId>): void {
    let next = new Set(rowIds);
    if (this.#state.masterDetail.singleOpen && next.size > 1) next = new Set([next.values().next().value as RowId]);
    const now = this.#state.expandedMasterRows;
    if (next.size === now.size && [...next].every((id) => now.has(id))) return;
    this.#state.expandedMasterRows = next;
    this.recompute(true);
  }

  /**
   * Gives a detail row the height its content needs, by master row id, or with `null` takes it back
   * to `getDetailHeight` or `detailHeight`. The React grid calls it when `masterDetail.autoDetailHeight` is on.
   */
  public setDetailHeight(masterRowId: RowId, height: number | null): void {
    if (height !== null && !Number.isFinite(height)) return;
    const prev = this.#state.masterDetail.measuredHeights;
    const next = Math.max(24, Math.ceil(height ?? 0));
    if (height === null ? !prev?.has(masterRowId) : prev?.get(masterRowId) === next) return;
    const map = new Map(prev);
    if (height === null) map.delete(masterRowId);
    else map.set(masterRowId, next);
    this.#state.masterDetail = { ...this.#state.masterDetail, measuredHeights: map };
    this.recompute(true, 'rows');
  }

  // ==================== STATE PERSISTENCE ====================

  #extras: Partial<Pick<SerializedGridState, StateExtraKey>> = {};

  /**
   * The saved data of a part that lives outside the engine, such as the pivot layouts or the chart
   * models. `serializeState` includes it and `restoreState` sets it, unchecked: the part that owns
   * it checks it when it reads it.
   */
  public getStateExtra<K extends StateExtraKey>(key: K): SerializedGridState[K] {
    return this.#extras[key] as SerializedGridState[K];
  }

  /** Sets what `getStateExtra` gives, and tells subscribers, so `persistState` saves it. `undefined` takes it away. */
  public setStateExtra<K extends StateExtraKey>(key: K, value: SerializedGridState[K]): void {
    if (value === undefined) delete this.#extras[key];
    else this.#extras[key] = value;
    this.#emit();
  }

  public serializeState(): SerializedGridState {
    return {
      version: STATE_SCHEMA_VERSION,
      columnOrder: [...this.#state.columnOrder],
      columnWidths: { ...this.#state.columnWidths },
      userSizedColumns: Array.from(this.#userSizedColumns),
      hiddenColumns: Array.from(this.#state.hiddenColumns),
      pinnedColumns: { ...this.#state.pinnedColumns },
      sortModel: this.#state.sortModel.map((m) => ({ ...m })),
      filters: this.#state.filters.map(cloneValue),
      compoundFilter: cloneValue(this.#state.compoundFilter),
      quickSearch: this.#state.quickSearch,
      pagination: { ...this.#state.pagination },
      grouping: {
        columns: [...this.#state.grouping.columns],
        expandedGroups: { ...this.#state.grouping.expandedGroups },
        defaultExpanded: this.#state.grouping.defaultExpanded,
        expandLevel: this.#state.grouping.expandLevel,
        groupOrder: cloneValue(this.#state.grouping.groupOrder),
        groupFilter: cloneValue(this.#state.grouping.groupFilter),
      },
      treeData: cloneValue({
        expandedIds: this.#state.treeData.expandedIds,
        defaultExpanded: this.#state.treeData.defaultExpanded,
        expandLevel: this.#state.treeData.expandLevel,
      }),
      pivot: (({ processColumn: _fn, ...rest }) => ({
        ...cloneValue(rest),
        rowGroupColumns: [...rest.rowGroupColumns],
        pivotColumns: [...rest.pivotColumns],
        valueColumns: rest.valueColumns.map((v) => ({ ...v })),
      }))(this.#state.pivot),
      columnTotals: Object.fromEntries(this.#aggOverrides),
      columnTitles: Object.fromEntries(this.#titles),
      ...(this.#pinnedAreas.left || this.#pinnedAreas.right ? { pinnedAreas: cloneValue(this.#pinnedAreas) } : {}),
      ...(this.#columnEdits && { columnEdits: cloneValue(this.#columnEdits) }),
      ...(this.#state.hiddenRowIds.size > 0 ? { hiddenRowIds: Array.from(this.#state.hiddenRowIds) } : {}),
      ...this.#extras,
    };
  }

  /** A compound filter with the conditions that are not valid left out, or null when none is left. */
  #cleanCompound(c: unknown, path: string, drop: (path: string, reason: string) => void): CompoundFilter | null {
    if (!isRecord(c) || (c.logic !== 'AND' && c.logic !== 'OR') || !Array.isArray(c.conditions)) {
      drop(path, 'not a compound filter');
      return null;
    }
    const conditions: CompoundFilter['conditions'] = [];
    c.conditions.forEach((item: unknown, i) => {
      const at = `${path}.conditions[${i}]`;
      if (isRecord(item) && 'conditions' in item) {
        const inner = this.#cleanCompound(item, at, drop);
        if (inner) conditions.push(inner);
      } else if (!isRecord(item)) drop(at, 'not an object');
      else {
        const problem = filterStructureProblem(item as unknown as ColumnFilter, this.#state.columns);
        if (problem === 'unknownColumn' || problem === 'unknownOperator') drop(at, problem);
        else conditions.push(cloneValue(item as unknown as ColumnFilter));
      }
    });
    return { logic: c.logic, conditions };
  }

  /**
   * Applies a saved state. A saved view can come from storage or a server, so it is checked first:
   * columns must exist, filter operators and sort directions must be known, the page size must be a
   * whole number from 1 to 10000 and widths must be finite and above zero. What is not valid is left
   * out, the rest is applied, and what was left out is returned.
   */
  public restoreState(snapshot: Partial<SerializedGridState>, options?: { only?: Array<keyof SerializedGridState> }): RestoreReport {
    // The columns are read from the rows by code that loads. Until it has, a saved sort, filter, pin or order has no column to apply to, so it waits.
    if (this.#inferPending() && !this.#partError) {
      this.#queuedRestores.push({ snapshot, options });
      this.#askInfer();
      return { dropped: [] };
    }
    // A state written by serializeState names every setting, so a setting it leaves out was unset. A hand-made one may leave out any.
    const whole = isRecord(snapshot) && typeof snapshot.version === 'number';
    // Only the named parts of a saved layout are applied
    if (options?.only && isRecord(snapshot)) {
      const part: Record<string, unknown> = {};
      for (const k of options.only) if (k in snapshot) part[k] = (snapshot as Record<string, unknown>)[k];
      snapshot = part as Partial<SerializedGridState>;
    }
    const dropped: RestoreReport['dropped'] = [];
    const drop = (path: string, reason: string) => void dropped.push({ path, reason });
    if (!isRecord(snapshot)) {
      drop('state', 'not an object');
      return { dropped };
    }
    if (snapshot.version !== undefined) {
      if (typeof snapshot.version !== 'number') drop('version', 'not a number');
      else if (snapshot.version > STATE_SCHEMA_VERSION) drop('version', 'saved by a newer version, so only the parts this version knows were applied');
    }
    // What a throw while recomputing puts back. Every part of the state is replaced, not changed, so a shallow copy is enough.
    const backup = { state: { ...this.#state }, userSized: this.#userSizedColumns, aggOverrides: this.#aggOverrides };
    const parts = [this.#titles, this.#pinnedAreas, this.#columnEdits, this.#baseColumns, this.#propColumns] as const;
    if (snapshot.columnEdits !== undefined || (whole && !options?.only && this.#columnEdits)) {
      // Reading saved edits needs a part that loads on demand. A grid that has not loaded it applies them once it has.
      const edits = snapshot.columnEdits;
      const part = columnEditsPart.get();
      if (!edits || part) this.setColumnEdits(edits && part ? part.cleanColumnEdits(edits, drop) : null);
      else void columnEditsPart.load().then((m) => this.setColumnEdits(m.cleanColumnEdits(edits, () => undefined)));
    }
    const known = new Set(this.#state.columns.map((c) => c.key));
    const keyList = (path: string, v: unknown, ok: (k: string) => boolean = (k) => known.has(k)): ColumnKey[] | undefined => {
      if (!Array.isArray(v)) {
        drop(path, 'not a list');
        return undefined;
      }
      const kept = [...new Set(v.filter((k): k is string => typeof k === 'string' && ok(k)))];
      if (kept.length !== v.length) drop(path, 'unknown or repeated column');
      return kept;
    };
    const isFlag = (v: unknown): v is boolean => typeof v === 'boolean';
    // A field of a pivot is a column, or a part of a date column
    const field = (k: string): boolean => {
      const base = known.has(k) ? k : (parsePivotDateKey(k)?.colKey ?? '');
      return known.has(base) && this.#baseColumns.find((c) => c.key === base)?.pivotable !== false;
    };

    const order = snapshot.columnOrder !== undefined ? keyList('columnOrder', snapshot.columnOrder) : undefined;
    // A column the saved order does not name, such as one added since, goes last so it can still be moved
    if (order) {
      const named = new Set(order);
      this.#state.columnOrder = [...order, ...this.#state.columnOrder.filter((k) => !named.has(k))];
    }

    if (snapshot.columnWidths !== undefined) {
      if (!isRecord(snapshot.columnWidths)) drop('columnWidths', 'not an object');
      else {
        const widths = { ...this.#state.columnWidths };
        for (const [k, w] of Object.entries(snapshot.columnWidths)) {
          if (!known.has(k)) drop(`columnWidths.${k}`, 'unknown column');
          else if (typeof w !== 'number' || !Number.isFinite(w) || w <= 0) drop(`columnWidths.${k}`, 'width must be a number above zero');
          else setOwn(widths, k, w);
        }
        this.#state.columnWidths = widths;
      }
    }
    const sized = snapshot.userSizedColumns !== undefined ? keyList('userSizedColumns', snapshot.userSizedColumns) : undefined;
    if (sized) this.#userSizedColumns = new Set(sized);
    const hidden = snapshot.hiddenColumns !== undefined ? keyList('hiddenColumns', snapshot.hiddenColumns) : undefined;
    if (hidden) this.#state.hiddenColumns = new Set(hidden);

    if (snapshot.hiddenRowIds !== undefined) {
      if (!Array.isArray(snapshot.hiddenRowIds)) drop('hiddenRowIds', 'not a list');
      else {
        const kept = [...new Set(snapshot.hiddenRowIds.filter((id): id is RowId => typeof id === 'string' || typeof id === 'number'))];
        if (kept.length !== snapshot.hiddenRowIds.length) drop('hiddenRowIds', 'invalid or repeated row id');
        this.#state.hiddenRowIds = new Set(kept);
      }
    } else if (whole) {
      this.#state.hiddenRowIds = new Set();
    }

    if (snapshot.pinnedColumns !== undefined) {
      if (!isRecord(snapshot.pinnedColumns)) drop('pinnedColumns', 'not an object');
      else {
        const pins: Record<ColumnKey, PinPosition> = {};
        for (const [k, pin] of Object.entries(snapshot.pinnedColumns)) {
          if (!known.has(k)) drop(`pinnedColumns.${k}`, 'unknown column');
          else if (pin !== 'left' && pin !== 'right' && pin !== null) drop(`pinnedColumns.${k}`, 'unknown pin position');
          else setOwn(pins, k, pin);
        }
        this.#state.pinnedColumns = pins;
      }
    }

    if (snapshot.sortModel !== undefined) {
      if (!Array.isArray(snapshot.sortModel)) drop('sortModel', 'not a list');
      else {
        const model: SortModelItem[] = [];
        snapshot.sortModel.forEach((item: unknown, i) => {
          if (!isRecord(item) || typeof item.colKey !== 'string' || !known.has(item.colKey)) drop(`sortModel[${i}]`, 'unknown column');
          else if (item.direction !== 'asc' && item.direction !== 'desc') drop(`sortModel[${i}]`, 'unknown sort direction');
          else {
            const clean: SortModelItem = { colKey: item.colKey, direction: item.direction };
            if (item.nullsPosition === 'first' || item.nullsPosition === 'last') clean.nullsPosition = item.nullsPosition;
            model.push(clean);
          }
        });
        this.#state.sortModel = model;
      }
    }

    if (snapshot.filters !== undefined) {
      if (!Array.isArray(snapshot.filters)) drop('filters', 'not a list');
      else {
        const kept: ColumnFilter[] = [];
        snapshot.filters.forEach((f: unknown, i) => {
          if (!isRecord(f)) return drop(`filters[${i}]`, 'not an object');
          const problem = filterStructureProblem(f as unknown as ColumnFilter, this.#state.columns);
          // A regex that is refused stays, and is reported by getFilterProblems. It matches nothing.
          if (problem === 'unknownColumn' || problem === 'unknownOperator') drop(`filters[${i}]`, problem);
          else kept.push(cloneValue(f as unknown as ColumnFilter));
        });
        this.#state.filters = kept;
        // Filters are a whole set, so a saved set with no compound filter has none
        // A restore of named parts that includes only `filters` leaves the compound filter as it is
        if (snapshot.compoundFilter === undefined && !options?.only) this.#state.compoundFilter = null;
      }
    }

    if (snapshot.compoundFilter !== undefined) {
      if (snapshot.compoundFilter === null) this.#state.compoundFilter = null;
      else {
        const clean = this.#cleanCompound(snapshot.compoundFilter, 'compoundFilter', drop);
        this.#state.compoundFilter = clean;
      }
    }

    if (snapshot.quickSearch !== undefined) {
      if (typeof snapshot.quickSearch === 'string') this.#state.quickSearch = snapshot.quickSearch;
      else drop('quickSearch', 'not text');
    }

    if (snapshot.pagination !== undefined) {
      const pg = snapshot.pagination as unknown;
      if (!isRecord(pg)) drop('pagination', 'not an object');
      else {
        const next = { ...this.#state.pagination };
        if (pg.enabled !== undefined) {
          if (isFlag(pg.enabled)) next.enabled = pg.enabled;
          else drop('pagination.enabled', 'not true or false');
        }
        if (pg.pageIndex !== undefined) {
          if (Number.isInteger(pg.pageIndex) && (pg.pageIndex as number) >= 0) next.pageIndex = pg.pageIndex as number;
          else drop('pagination.pageIndex', 'must be a whole number from 0');
        }
        if (pg.pageSize !== undefined) {
          if (validPageSize(pg.pageSize)) next.pageSize = pg.pageSize;
          else drop('pagination.pageSize', 'must be a whole number from 1 to 10000');
        }
        this.#state.pagination = next;
      }
    }

    if (snapshot.grouping !== undefined) {
      const g = snapshot.grouping as unknown;
      if (!isRecord(g)) drop('grouping', 'not an object');
      else {
        const next = { ...this.#state.grouping };
        const cols = g.columns !== undefined ? keyList('grouping.columns', g.columns) : undefined;
        if (cols) next.columns = cols;
        if (g.expandedGroups !== undefined) {
          if (!isRecord(g.expandedGroups)) drop('grouping.expandedGroups', 'not an object');
          else {
            const open: Record<string, boolean> = {};
            for (const [k, v] of Object.entries(g.expandedGroups)) {
              if (isFlag(v)) setOwn(open, k, v);
              else drop(`grouping.expandedGroups.${k}`, 'not true or false');
            }
            next.expandedGroups = open;
          }
        }
        if (g.defaultExpanded !== undefined) {
          if (isFlag(g.defaultExpanded)) next.defaultExpanded = g.defaultExpanded;
          else drop('grouping.defaultExpanded', 'not true or false');
        }
        if (g.expandLevel === null || (g.expandLevel === undefined && whole)) delete next.expandLevel;
        else if (g.expandLevel !== undefined) {
          if (Number.isInteger(g.expandLevel) && (g.expandLevel as number) >= 0) next.expandLevel = g.expandLevel as number;
          else drop('grouping.expandLevel', 'not a whole number of 0 or more');
        }
        if (g.groupOrder === null || (g.groupOrder === undefined && whole)) delete next.groupOrder;
        else if (g.groupOrder !== undefined) {
          const o = g.groupOrder;
          if (isRecord(o) && Object.values(o).every((v) => Array.isArray(v) && v.every((x) => typeof x === 'string'))) next.groupOrder = cloneValue(o) as Record<string, string[]>;
          else drop('grouping.groupOrder', 'not lists of text');
        }
        if (g.groupFilter === null || (g.groupFilter === undefined && whole)) delete next.groupFilter;
        else if (g.groupFilter !== undefined) {
          const f = g.groupFilter as unknown;
          if (Array.isArray(f) && f.every((x) => isRecord(x) && typeof x.colKey === 'string' && typeof x.operator === 'string')) next.groupFilter = cloneValue(f) as GroupFilter[];
          else drop('grouping.groupFilter', 'not a list of conditions');
        }
        this.#state.grouping = next;
      }
    }

    if (snapshot.treeData !== undefined) {
      const t = snapshot.treeData as unknown;
      if (!isRecord(t)) drop('treeData', 'not an object');
      else {
        const next = { ...this.#state.treeData };
        if (t.expandedIds !== undefined) {
          if (!isRecord(t.expandedIds)) drop('treeData.expandedIds', 'not an object');
          else {
            const open: Record<string, boolean> = {};
            for (const [k, v] of Object.entries(t.expandedIds)) {
              if (isFlag(v)) setOwn(open, k, v);
              else drop(`treeData.expandedIds.${k}`, 'not true or false');
            }
            next.expandedIds = open;
          }
        } else if (whole) delete next.expandedIds;
        if (t.defaultExpanded !== undefined) {
          if (isFlag(t.defaultExpanded)) next.defaultExpanded = t.defaultExpanded;
          else drop('treeData.defaultExpanded', 'not true or false');
        } else if (whole) delete next.defaultExpanded;
        if (t.expandLevel === null || (t.expandLevel === undefined && whole)) delete next.expandLevel;
        else if (t.expandLevel !== undefined) {
          if (Number.isInteger(t.expandLevel) && (t.expandLevel as number) >= 0) next.expandLevel = t.expandLevel as number;
          else drop('treeData.expandLevel', 'not a whole number of 0 or more');
        }
        this.#state.treeData = next;
      }
    }

    if (snapshot.columnTotals !== undefined) {
      if (!isRecord(snapshot.columnTotals)) drop('columnTotals', 'not an object');
      else {
        const totals = new Map<ColumnKey, AggregationFnName | null>();
        for (const [k, fn] of Object.entries(snapshot.columnTotals)) {
          if (!known.has(k)) drop(`columnTotals.${k}`, 'unknown column');
          else if (fn !== null && !(typeof fn === 'string' && AGG_FN_NAMES.has(fn))) drop(`columnTotals.${k}`, 'unknown aggregation');
          else totals.set(k, fn as AggregationFnName | null);
        }
        this.#aggOverrides = totals;
        const auto = this.#autoColumns;
        this.setColumns(this.#propColumns);
        this.#autoColumns = auto;
      }
    }

    if (snapshot.columnTitles !== undefined) {
      if (!isRecord(snapshot.columnTitles)) drop('columnTitles', 'not an object');
      else {
        const titles = new Map<ColumnKey, string>();
        for (const [k, v] of Object.entries(snapshot.columnTitles)) {
          if (known.has(k) && typeof v === 'string' && v) titles.set(k, v);
          else drop(`columnTitles.${k}`, 'unknown column or not a title');
        }
        this.#titles = titles;
        this.#applyColumnsInternal(this.#propColumns);
      }
    }

    if (snapshot.pinnedAreas !== undefined || (whole && !options?.only && (this.#pinnedAreas.left || this.#pinnedAreas.right))) {
      const next: PinnedAreas = {};
      for (const side of ['left', 'right'] as const) {
        const a = (snapshot.pinnedAreas as Record<string, unknown> | undefined)?.[side] as { width?: unknown; collapsed?: unknown } | undefined;
        if (a === undefined) continue;
        const w = a?.width ?? null;
        if (isRecord(a) && (w === null || (typeof w === 'number' && w >= 0)) && (a.collapsed === undefined || typeof a.collapsed === 'boolean')) next[side] = { width: w, collapsed: a.collapsed === true };
        else drop(`pinnedAreas.${side}`, 'not a width and a collapsed flag');
      }
      this.setPinnedAreas(next);
    }

    if (snapshot.pivot !== undefined) {
      const pv = snapshot.pivot as unknown;
      if (!isRecord(pv)) drop('pivot', 'not an object');
      else {
        const next = { ...this.#state.pivot };
        for (const flag of ['enabled', 'showRowTotals', 'showGrandTotal'] as const) {
          if (pv[flag] === undefined) continue;
          if (isFlag(pv[flag])) next[flag] = pv[flag] as boolean;
          else drop(`pivot.${flag}`, 'not true or false');
        }
        for (const list of ['rowGroupColumns', 'pivotColumns'] as const) {
          const kept = pv[list] !== undefined ? keyList(`pivot.${list}`, pv[list], field) : undefined;
          if (kept) next[list] = kept;
        }
        if (pv.valueColumns !== undefined) {
          if (!Array.isArray(pv.valueColumns)) drop('pivot.valueColumns', 'not a list');
          else {
            const values: PivotConfig['valueColumns'] = [];
            pv.valueColumns.forEach((v: unknown, i) => {
              if (!isRecord(v) || typeof v.colKey !== 'string' || !field(v.colKey) || typeof v.aggFunc !== 'string' || !AGG_FN_NAMES.has(v.aggFunc)) {
                drop(`pivot.valueColumns[${i}]`, 'unknown column or aggregation');
              } else values.push(cloneValue(v) as unknown as PivotConfig['valueColumns'][number]);
            });
            next.valueColumns = values;
          }
        }
        const choice = <K extends 'sortColumns' | 'rowSubtotals' | 'columnSubtotals' | 'layout' | 'grandTotalRow' | 'grandTotalColumn'>(key: K, allowed: ReadonlyArray<NonNullable<PivotConfig[K]>>) => {
          const v = pv[key];
          if (v === undefined || v === null) {
            if (whole || v === null) delete next[key];
          } else if (allowed.includes(v as NonNullable<PivotConfig[K]>)) next[key] = v as PivotConfig[K];
          else drop(`pivot.${key}`, `not ${allowed.map((a) => `'${String(a)}'`).join(' or ')}`);
        };
        choice('sortColumns', ['asc', 'desc']);
        choice('rowSubtotals', ['top', 'bottom']);
        choice('columnSubtotals', ['start', 'end']);
        choice('layout', ['compact', 'outline', 'tabular']);
        choice('grandTotalRow', ['top', 'bottom']);
        choice('grandTotalColumn', ['left', 'right']);
        if (pv.filterColumns != null) {
          const kept = keyList('pivot.filterColumns', pv.filterColumns, field);
          if (kept) next.filterColumns = kept;
        } else if (whole || pv.filterColumns === null) delete next.filterColumns;
        const heat = pv.heatMap;
        if (heat == null) {
          if (whole || heat === null) delete next.heatMap;
        } else if (isFlag(heat) || (isRecord(heat) && (heat.colours === undefined || (Array.isArray(heat.colours) && heat.colours.length - 2 < 2 && heat.colours.length > 1)) && [undefined, 'table', 'column'].includes(heat.scope as string))) {
          next.heatMap = cloneValue(heat) as PivotConfig['heatMap'];
        } else drop('pivot.heatMap', 'not true, false or an object with two or three colours and a scope');
        if (pv.defaultExpanded !== undefined) {
          if (isFlag(pv.defaultExpanded)) next.defaultExpanded = pv.defaultExpanded;
          else drop('pivot.defaultExpanded', 'not true or false');
        } else if (whole) delete next.defaultExpanded;
        if (pv.expandedGroups !== undefined) {
          if (!isRecord(pv.expandedGroups)) drop('pivot.expandedGroups', 'not an object');
          else {
            const open: Record<string, boolean> = {};
            for (const [k, v] of Object.entries(pv.expandedGroups)) {
              if (isFlag(v)) setOwn(open, k, v);
              else drop(`pivot.expandedGroups.${k}`, 'not true or false');
            }
            next.expandedGroups = open;
          }
        } else if (whole) delete next.expandedGroups;
        if (pv.filters !== undefined) {
          if (!Array.isArray(pv.filters)) drop('pivot.filters', 'not a list');
          else {
            const kept: PivotFilter[] = [];
            pv.filters.forEach((f: unknown, i) => {
              if (!isRecord(f) || typeof f.colKey !== 'string' || !field(f.colKey)) drop(`pivot.filters[${i}]`, 'unknown column');
              else if (f.values !== undefined && !(Array.isArray(f.values) && f.values.every((v) => typeof v === 'string'))) drop(`pivot.filters[${i}].values`, 'not a list of text');
              else if (f.label !== undefined && !(isRecord(f.label) && typeof f.label.operator === 'string' && typeof f.label.value === 'string')) drop(`pivot.filters[${i}].label`, 'needs an operator and a text value');
              else if (f.top !== undefined && !(isRecord(f.top) && typeof f.top.n === 'number' && Number.isFinite(f.top.n) && (f.top.by === undefined || typeof f.top.by === 'number') && (f.top.bottom === undefined || isFlag(f.top.bottom)))) drop(`pivot.filters[${i}].top`, 'needs a finite n');
              else if (f.total !== undefined && !isRecord(f.total)) drop(`pivot.filters[${i}].total`, 'not an object');
              else kept.push(cloneValue(f) as unknown as PivotFilter);
            });
            next.filters = kept;
          }
        } else if (whole) delete next.filters;
        this.#state.pivot = next;
      }
    }

    const extras = this.#extras;
    this.#extras = { ...extras };
    for (const key of ['pivotLayouts', 'chartModels'] as const) if (snapshot[key] !== undefined) this.#extras[key] = snapshot[key] as never;
    try {
      this.recompute(true);
    } catch (err) {
      // A saved view that cannot be shown leaves the grid as it was
      this.#extras = extras;
      Object.assign(this.#state, backup.state);
      this.#userSizedColumns = backup.userSized;
      this.#aggOverrides = backup.aggOverrides;
      [this.#titles, this.#pinnedAreas, this.#columnEdits, this.#baseColumns, this.#propColumns] = parts as unknown as [ReadonlyMap<ColumnKey, string>, PinnedAreas, ColumnEdits | null, ColumnDef<T>[], ColumnDef<T>[]];
      this.recompute(true);
      drop('state', `could not be applied: ${err instanceof Error ? err.message : String(err)}`);
      return { dropped };
    }
    this.#warnFilterProblems();
    return { dropped };
  }
}
