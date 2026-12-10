import {
  filterRows,
  formatCellValue,
  getCellValue,
  paginateRows,
  sortRows,
  type QuickSearchCache,
} from './data-pipeline.js';
import { ServerSideRowModel } from './enterprise-engine.js';
import {
  CellAddress,
  CellRange,
  CellUpdate,
  ColumnDef,
  ColumnFilter,
  ColumnKey,
  CompoundFilter,
  GridOptions,
  GridRow,
  GridState,
  PinPosition,
  RowId,
  RowKeyError,
  RowsChangedEvent,
  RowTransaction,
  RowTransactionResult,
  SerializedGridState,
  ServerAggregate,
  ServerBlockRequest,
  SortDirection,
  SortModelItem,
  ValidationResult,
  isGridRow,
} from './types.js';
import { GridVirtualizer } from './virtualizer.js';

export type GridListener<T = Record<string, unknown>> = (state: GridState<T>) => void;
export type RowsChangedListener<T = Record<string, unknown>> = (event: RowsChangedEvent<T>) => void;

export interface RowPipelineHook<T = Record<string, unknown>> {
  transformRows?: (rows: GridRow<T>[], state: GridState<T>) => GridRow<T>[];
  transformColumns?: (columns: ColumnDef<T>[], state: GridState<T>) => ColumnDef<T>[];
}

const STATE_SCHEMA_VERSION = 1;

function isMissingKey(id: unknown): boolean {
  return id === undefined || id === null || id === '';
}

/**
 * Cobalt Grid — Core Reactive Engine (100% framework-agnostic).
 * Works directly in Vanilla JS, HTMX, Angular, Vue, Svelte, Solid, and React.
 */
export class GridEngine<T = Record<string, unknown>> {
  private state: GridState<T>;
  private listeners = new Set<GridListener<T>>();
  private rowListeners = new Set<RowsChangedListener<T>>();
  private queuedRowEvents: RowsChangedEvent<T>[] = [];
  private defaultRowHeight: number;
  private rowHeightResolver: ((row: GridRow<T>, index: number) => number | undefined) | null = null;
  private defaultColumnWidth: number;
  private getRowId?: (data: T, index: number) => RowId;
  private strictRowKeys: boolean;
  private virtualizer: GridVirtualizer<T>;
  private pipelineHooks: RowPipelineHook<T>[] = [];

  /** Columns whose width the user (or API) set explicitly; these opt out of flex */
  private userSizedColumns = new Set<ColumnKey>();
  private viewportWidth = 0;

  /** rowId -> index into rawRows, rebuilt lazily when rawRows is replaced */
  private rowIndexMap: Map<RowId, number> | null = null;
  private rowIndexMapFor: GridRow<T>[] | null = null;

  /** Memoized pipeline stages, keyed by input identity */
  private stageCache: {
    fRaw?: GridRow<T>[];
    fCols?: ColumnDef<T>[];
    fFilters?: ColumnFilter[];
    fCompound?: CompoundFilter | null;
    fSearch?: string;
    filtered?: GridRow<T>[];
    sIn?: GridRow<T>[];
    sModel?: SortModelItem[];
    sCols?: ColumnDef<T>[];
    sorted?: GridRow<T>[];
  } = {};
  private searchCache: QuickSearchCache = new WeakMap();
  private searchCacheCols: ColumnDef<T>[] | null = null;

  private batchDepth = 0;
  private pendingRows = false;
  private pendingCols = false;
  private pendingEmit = false;

  private ssrm: ServerSideRowModel<T> | null = null;
  private ssrmBlockSize = 100;
  private ssrmBlocks = new Set<number>();
  private ssrmPending = new Set<number>();
  private ssrmInflight = 0;
  private ssrmLastRange: [number, number] = [0, 0];
  private ssrmQuerySig = '';
  private ssrmEpoch = 0;
  private ssrmUnsub: (() => void) | null = null;

  constructor(options: GridOptions<T>) {
    this.defaultRowHeight = options.defaultRowHeight ?? 36;
    this.defaultColumnWidth = options.defaultColumnWidth ?? 150;
    this.getRowId = options.getRowId;
    this.strictRowKeys = options.strictRowKeys ?? false;

    const rawRows = this.normalizeRows(options.rows ?? []);
    this.assertUniqueKeys(rawRows);
    this.autoRowIndex = rawRows.length;
    const pinnedTopRows = this.normalizeRows(options.pinnedTopRows ?? [], 'pinned-top');
    const pinnedBottomRows = this.normalizeRows(options.pinnedBottomRows ?? [], 'pinned-bottom');

    const columnOrder = options.columns.map((c) => c.key);
    const columnWidths: Record<ColumnKey, number> = {};
    const hiddenColumns = new Set<ColumnKey>();
    const pinnedColumns: Record<ColumnKey, PinPosition> = {};

    for (const col of options.columns) {
      if (col.width !== undefined) columnWidths[col.key] = col.width;
      if (col.hidden) hiddenColumns.add(col.key);
      if (col.pinned) pinnedColumns[col.key] = col.pinned;
    }

    this.state = {
      rawRows,
      processedRows: rawRows,
      visibleRows: rawRows,
      pinnedTopRows,
      pinnedBottomRows,
      columns: [...options.columns],
      visibleColumns: [],
      columnOrder,
      columnWidths,
      hiddenColumns,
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
        columns: options.grouping?.columns ?? [],
        expandedGroups: options.grouping?.expandedGroups ?? {},
        defaultExpanded: options.grouping?.defaultExpanded ?? true,
      },
      treeData: {
        enabled: options.treeData?.enabled ?? false,
        getDataPath: options.treeData?.getDataPath,
        idField: options.treeData?.idField,
        parentIdField: options.treeData?.parentIdField,
        expandedIds: options.treeData?.expandedIds ?? {},
        defaultExpanded: options.treeData?.defaultExpanded ?? true,
        aggregate: options.treeData?.aggregate ?? false,
      },
      pivot: {
        enabled: options.pivot?.enabled ?? false,
        rowGroupColumns: options.pivot?.rowGroupColumns ?? [],
        pivotColumns: options.pivot?.pivotColumns ?? [],
        valueColumns: options.pivot?.valueColumns ?? [],
        showRowTotals: options.pivot?.showRowTotals ?? true,
        showGrandTotal: options.pivot?.showGrandTotal ?? true,
      },
      masterDetail: {
        enabled: options.masterDetail?.enabled ?? false,
        detailHeight: options.masterDetail?.detailHeight ?? 220,
        isRowMaster: options.masterDetail?.isRowMaster,
      },
      expandedMasterRows: new Set<RowId>(),
      selectedRowIds: new Set<RowId>(),
      activeCell: null,
      selectionRanges: [],
      editingCell: null,
      validationErrors: {},
      totalRowCount: rawRows.length,
      filteredRowCount: rawRows.length,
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
    };

    if (options.serverSide) {
      this.ssrm = new ServerSideRowModel<T>(options.serverSide, {
        getRowId: options.getRowId,
        strictRowKeys: this.strictRowKeys,
        fieldFor: (colKey) => this.state.columns.find((c) => c.key === colKey)?.field ?? colKey,
      });
      this.ssrmBlockSize = options.serverSide.blockSize ?? 100;
      this.ssrmUnsub = this.ssrm.subscribe(() => this.recompute(true, 'rows'));
    }

    this.virtualizer = new GridVirtualizer<T>({
      rowCount: 0,
      defaultRowHeight: this.defaultRowHeight,
      columns: [],
      columnWidths: this.state.columnWidths,
      pinnedColumns: this.state.pinnedColumns,
      defaultColumnWidth: this.defaultColumnWidth,
    });

    this.recompute(false);
    if (this.ssrm) this.ensureRowsLoaded(0, this.ssrmBlockSize - 1);
  }

  /** Release subscriptions (server-side row model). */
  public destroy(): void {
    this.ssrmUnsub?.();
    this.ssrmUnsub = null;
    this.listeners.clear();
    this.rowListeners.clear();
  }

  /**
   * Re-attach after `destroy()`. Lets a host that tears down and sets up again
   * (React StrictMode effects, a custom element moved in the DOM) reuse the engine.
   */
  public attach(): void {
    if (this.ssrm && !this.ssrmUnsub) {
      this.ssrmUnsub = this.ssrm.subscribe(() => this.recompute(true, 'rows'));
      this.recompute(true, 'rows');
    }
  }

  /**
   * Drop the memoised filter, sort and search results and run the pipeline again.
   * Call this when something the engine cannot see has changed: a `valueGetter`
   * or `comparator` that reads outside state, or row data mutated in place.
   */
  public invalidateCaches(): void {
    this.stageCache = {};
    this.searchCache = new WeakMap();
    this.rowIndexMap = null;
    this.touchData();
    this.recompute(true);
  }

  /** Next index used to derive ids for rows that carry none (`row-N`) */
  private autoRowIndex = 0;

  private normalizeRows(
    items: Array<T | GridRow<T>>,
    kindOverride?: GridRow<T>['kind'],
    indexOffset = 0
  ): GridRow<T>[] {
    return items.map((item, i) => {
      const index = i + indexOffset;
      const strict = this.strictRowKeys && !kindOverride;
      if (isGridRow<T>(item)) {
        if (strict && isMissingKey(item.id)) throw this.missingKeyError(index);
        return kindOverride ? { ...item, kind: kindOverride } : { ...item };
      }
      const record = item as Record<string, unknown>;
      const key = this.getRowId ? this.getRowId(item, index) : (record.id as RowId | undefined);
      if (strict && isMissingKey(key)) throw this.missingKeyError(index);
      const id = this.getRowId ? key as RowId : key ?? `row-${index}`;
      return {
        id,
        data: item,
        kind: kindOverride ?? 'data',
      };
    });
  }

  private missingKeyError(index: number): RowKeyError {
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
  private assertUniqueKeys(
    rows: GridRow<T>[],
    existing?: Map<RowId, number>,
    ignore?: Set<RowId> | null
  ): void {
    if (!this.strictRowKeys) return;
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
  public registerPipelineHook(hook: RowPipelineHook<T>): () => void {
    this.pipelineHooks.push(hook);
    try {
      this.recompute(true);
    } catch (err) {
      // A hook that throws on registration must not stay in the pipeline.
      this.pipelineHooks = this.pipelineHooks.filter((h) => h !== hook);
      this.recompute(true);
      throw err;
    }
    return () => {
      this.pipelineHooks = this.pipelineHooks.filter((h) => h !== hook);
      this.recompute(true);
    };
  }

  public getState(): GridState<T> {
    return this.state;
  }

  public getVirtualizer(): GridVirtualizer<T> {
    return this.virtualizer;
  }

  public subscribe(listener: GridListener<T>): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * Listen for rows being added, removed, moved or re-keyed. Cell edits are not
   * reported. Inside `batch` the event is held until the batch has been applied.
   * `setRows` replaces the whole data set and does not fire.
   */
  public onRowsChanged(listener: RowsChangedListener<T>): () => void {
    this.rowListeners.add(listener);
    return () => {
      this.rowListeners.delete(listener);
    };
  }

  private emitRowsChanged(event: RowsChangedEvent<T>): void {
    if (this.rowListeners.size === 0) return;
    if (
      event.added.length === 0 &&
      event.removed.length === 0 &&
      event.moved.length === 0 &&
      event.replaced.length === 0
    ) {
      return;
    }
    if (this.batchDepth > 0) {
      this.queuedRowEvents.push(event);
      return;
    }
    // One listener that throws must not stop the others or fail a mutation already applied
    let failure: unknown;
    let failed = false;
    for (const listener of Array.from(this.rowListeners)) {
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

  private emit(): void {
    if (this.batchDepth > 0) {
      this.pendingEmit = true;
      return;
    }
    this.state = { ...this.state, version: this.state.version + 1 };
    for (const listener of this.listeners) {
      listener(this.state);
    }
  }

  /**
   * Run several mutations and pay for one pipeline pass and one notification.
   * Batches nest; work is flushed when the outermost batch returns.
   */
  public batch<R>(fn: () => R): R {
    this.batchDepth++;
    try {
      return fn();
    } finally {
      this.batchDepth--;
      if (this.batchDepth === 0) {
        const rows = this.pendingRows;
        const cols = this.pendingCols;
        const emit = this.pendingEmit;
        this.pendingRows = this.pendingCols = this.pendingEmit = false;
        if (rows) this.recompute(true, 'all');
        else if (cols) this.recompute(true, 'columns');
        else if (emit) this.emit();
        const queued = this.queuedRowEvents;
        this.queuedRowEvents = [];
        for (const event of queued) this.emitRowsChanged(event);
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
    if (this.batchDepth > 0) {
      if (scope !== 'columns') this.pendingRows = true;
      if (scope !== 'rows') this.pendingCols = true;
      if (notify) this.pendingEmit = true;
      return;
    }

    if (scope !== 'columns') this.recomputeRows();
    // Columns run after rows because pivot hooks derive columns from the row pass
    this.recomputeColumns();

    if (notify) {
      this.emit();
    }
  }

  private pinOf(col: ColumnDef<T>): PinPosition {
    const explicit = this.state.pinnedColumns[col.key];
    return explicit !== undefined ? explicit : col.pinned ?? null;
  }

  private recomputeColumns(): void {
    const s = this.state;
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
    for (const hook of this.pipelineHooks) {
      if (hook.transformColumns) {
        visibleColumns = hook.transformColumns(visibleColumns, s);
      }
    }

    // Visual order is always: pinned-left, center, pinned-right
    const left: ColumnDef<T>[] = [];
    const center: ColumnDef<T>[] = [];
    const right: ColumnDef<T>[] = [];
    for (const col of visibleColumns) {
      const pin = this.pinOf(col);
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
        this.viewportWidth > 0 && (col.flex ?? 0) > 0 && !this.userSizedColumns.has(col.key);
      if (flexes) {
        flexCols.push(col);
        flexTotal += col.flex as number;
      } else {
        const w = s.columnWidths[col.key] ?? col.width ?? this.defaultColumnWidth;
        resolved[col.key] = w;
        fixedTotal += w;
      }
    }
    if (flexCols.length > 0) {
      const spare = Math.max(0, this.viewportWidth - fixedTotal);
      let used = 0;
      flexCols.forEach((col, i) => {
        const min = col.minWidth ?? 60;
        const max = col.maxWidth ?? Infinity;
        let w = Math.floor((spare * (col.flex as number)) / flexTotal);
        if (i === flexCols.length - 1) w = Math.max(w, spare - used);
        w = Math.max(min, Math.min(max, w));
        used += w;
        resolved[col.key] = w;
      });
    }

    s.visibleColumns = visibleColumns;
    s.resolvedWidths = resolved;

    this.virtualizer.updateColumns(
      visibleColumns,
      resolved,
      s.pinnedColumns,
      this.defaultColumnWidth
    );
  }

  private recomputeRows(): void {
    if (this.ssrm) {
      this.recomputeServerRows();
      return;
    }
    const s = this.state;
    const c = this.stageCache;

    // Stage 1: filter (memoized on input identity)
    let filtered: GridRow<T>[];
    if (
      c.filtered &&
      c.fRaw === s.rawRows &&
      c.fCols === s.columns &&
      c.fFilters === s.filters &&
      c.fCompound === s.compoundFilter &&
      c.fSearch === s.quickSearch
    ) {
      filtered = c.filtered;
    } else {
      if (this.searchCacheCols !== s.columns) {
        this.searchCache = new WeakMap();
        this.searchCacheCols = s.columns;
      }
      filtered = filterRows(
        s.rawRows,
        s.columns,
        s.filters,
        s.compoundFilter,
        s.quickSearch,
        this.searchCache
      );
      c.fRaw = s.rawRows;
      c.fCols = s.columns;
      c.fFilters = s.filters;
      c.fCompound = s.compoundFilter;
      c.fSearch = s.quickSearch;
      c.filtered = filtered;
    }

    // Stage 2: sort (memoized)
    let sorted: GridRow<T>[];
    if (c.sorted && c.sIn === filtered && c.sModel === s.sortModel && c.sCols === s.columns) {
      sorted = c.sorted;
    } else {
      sorted = sortRows(filtered, s.columns, s.sortModel);
      c.sIn = filtered;
      c.sModel = s.sortModel;
      c.sCols = s.columns;
      c.sorted = sorted;
    }

    // Stage 3: pipeline hooks (grouping / tree / pivot / master-detail)
    let processed = sorted;
    for (const hook of this.pipelineHooks) {
      if (hook.transformRows) {
        processed = hook.transformRows(processed, s);
      }
    }

    // Stage 4: paginate
    const { pageRows, pageCount, clampedPageIndex } = paginateRows(processed, s.pagination);

    s.processedRows = processed;
    s.visibleRows = pageRows;
    s.totalRowCount = s.rawRows.length;
    s.filteredRowCount = filtered.length;
    s.pageCount = pageCount;
    if (s.pagination.pageIndex !== clampedPageIndex) {
      s.pagination = { ...s.pagination, pageIndex: clampedPageIndex };
    }

    let hasCustomHeights = false;
    for (let i = 0; i < pageRows.length; i++) {
      if (pageRows[i].height !== undefined) {
        hasCustomHeights = true;
        break;
      }
    }
    this.applyRowHeights(pageRows, hasCustomHeights);
  }

  private applyRowHeights(pageRows: GridRow<T>[], hasCustomHeights: boolean): void {
    const resolve = this.rowHeightResolver;
    this.virtualizer.updateRows(
      pageRows.length,
      this.defaultRowHeight,
      resolve
        ? (i) => {
            const row = pageRows[i];
            return row?.height ?? (row ? resolve(row, i) : undefined) ?? this.defaultRowHeight;
          }
        : hasCustomHeights
          ? (i) => pageRows[i]?.height ?? this.defaultRowHeight
          : undefined
    );
  }

  /**
   * Supply measured row heights (automatic row height). The resolver gets each row and returns
   * its height, or undefined to use the default. A row's own `height` always wins. Pass null to
   * go back to the uniform fast path. Call `refreshRowHeights` after the answers change.
   */
  public setRowHeightResolver(resolver: ((row: GridRow<T>, index: number) => number | undefined) | null): void {
    if (resolver === this.rowHeightResolver) return;
    this.rowHeightResolver = resolver;
    if (!this.ssrm) this.refreshRowHeights();
  }

  /** Rebuild the row offsets from the resolver and notify listeners. No filter or sort work. */
  public refreshRowHeights(): void {
    if (this.ssrm) return;
    const rows = this.state.visibleRows;
    this.applyRowHeights(rows, rows.some((r) => r.height !== undefined));
    this.emit();
  }

  // ==================== SERVER-SIDE ROW MODEL ====================

  private serverQuery(): Omit<ServerBlockRequest, 'startRow' | 'endRow'> {
    const s = this.state;
    const query: Omit<ServerBlockRequest, 'startRow' | 'endRow'> = {
      sortModel: s.sortModel,
      filters: s.filters,
      quickSearch: s.quickSearch,
      groupColumns: s.grouping.columns,
    };
    if (s.grouping.columns.length > 0) {
      // Columns with a built-in aggregate the server can compute show it on their group rows
      const aggregates: ServerAggregate[] = [];
      for (const c of s.columns) {
        const fn = c.aggFunc;
        if (fn === 'sum' || fn === 'avg' || fn === 'min' || fn === 'max' || fn === 'count') aggregates.push({ colKey: c.key, fn });
      }
      if (aggregates.length > 0) query.aggregates = aggregates;
    }
    return query;
  }

  /** Server-side mode with group columns: groups load lazily, one level per open group. */
  private isServerGrouped(): boolean {
    return this.ssrm !== null && this.state.grouping.columns.length > 0;
  }

  /** Server-side groups start closed. Only a group set to true in `expandedGroups` is open. */
  private isServerGroupOpen = (groupKey: string): boolean => this.state.grouping.expandedGroups[groupKey] === true;

  private recomputeServerGroups(): void {
    const ssrm = this.ssrm as ServerSideRowModel<T>;
    const s = this.state;
    const query = this.serverQuery();
    const sig = JSON.stringify(query);
    const queryChanged = sig !== this.ssrmQuerySig;
    const refreshing = this.ssrmQuerySig === '\u0000refresh';
    if (queryChanged) {
      this.ssrmEpoch++;
      this.ssrmQuerySig = sig;
      this.ssrmBlocks.clear();
      this.ssrmPending.clear();
      ssrm.groups.setQuery(query);
    }
    const { rows } = ssrm.groups.layout(this.isServerGroupOpen);
    s.processedRows = rows;
    s.visibleRows = rows;
    s.totalRowCount = rows.length;
    s.filteredRowCount = rows.length;
    s.pageCount = 1;
    this.virtualizer.updateRows(rows.length, this.defaultRowHeight, undefined);
    if (queryChanged) {
      const [a, b] = this.ssrmLastRange;
      const span = Math.max(this.ssrmBlockSize - 1, b - a);
      const from = refreshing ? a : 0;
      this.ssrmLastRange = [from, from + span];
      this.ensureRowsLoaded(from, from + span);
    }
  }

  private ensureServerGroupsLoaded(startRow: number, endRow: number): void {
    const ssrm = this.ssrm as ServerSideRowModel<T>;
    this.ssrmLastRange = [startRow, endRow];
    const epoch = this.ssrmEpoch;
    const load = ssrm.groups.ensureRangeLoaded(startRow, endRow, this.serverQuery(), this.isServerGroupOpen);
    if (!load) return;
    this.ssrmInflight++;
    if (!this.state.serverSide.loading) {
      this.state.serverSide = { ...this.state.serverSide, loading: true, error: null };
      this.emit();
    }
    const done = (error: string | null) => {
      this.ssrmInflight = Math.max(0, this.ssrmInflight - 1);
      if (epoch !== this.ssrmEpoch) {
        // Answer for an old query: drop it, but do not leave the loading flag on
        if (this.ssrmInflight === 0 && this.state.serverSide.loading) {
          this.state.serverSide = { ...this.state.serverSide, loading: false };
          this.emit();
        }
        return;
      }
      this.state.serverSide = {
        enabled: true,
        loading: this.ssrmInflight > 0,
        initialLoad: error ? this.state.serverSide.initialLoad : false,
        error,
      };
      this.recompute(true, 'rows');
      // A level marked stale while in flight arrives stale: fetch it again if it is in view
      if (!error && ssrm.groups.getStaleBlockCount() > 0) this.ensureRowsLoaded(...this.ssrmLastRange);
    };
    load.then(
      () => done(null),
      (err: unknown) => done(err instanceof Error ? err.message : String(err))
    );
  }

  private recomputeServerRows(): void {
    if (this.isServerGrouped()) {
      this.recomputeServerGroups();
      return;
    }
    const ssrm = this.ssrm as ServerSideRowModel<T>;
    const s = this.state;

    const sig = JSON.stringify(this.serverQuery());
    const queryChanged = sig !== this.ssrmQuerySig;
    const refreshing = this.ssrmQuerySig === '\u0000refresh';
    if (queryChanged) {
      // New epoch: responses to requests issued before this point are stale, even if a
      // refresh brings back the very same query signature.
      this.ssrmEpoch++;
      this.ssrmQuerySig = sig;
      this.ssrmBlocks.clear();
      this.ssrmPending.clear();
    }

    const total = ssrm.getTotalRows();
    // Sparse array: unloaded rows are holes and render as skeleton rows
    const rows: GridRow<T>[] = new Array(total);
    if (!queryChanged) {
      for (const b of Array.from(this.ssrmBlocks)) {
        const start = b * this.ssrmBlockSize;
        if (ssrm.getRow(start) === null) {
          // Evicted from the LRU cache (or empty): forget it so it can be refetched
          if (!this.ssrmPending.has(b)) this.ssrmBlocks.delete(b);
          continue;
        }
        const end = Math.min(total, start + this.ssrmBlockSize);
        for (let i = start; i < end; i++) {
          const row = ssrm.getRow(i);
          if (row) rows[i] = row;
        }
      }
    }

    s.processedRows = rows;
    s.visibleRows = rows;
    s.totalRowCount = total;
    s.filteredRowCount = total;
    s.pageCount = 1;
    this.virtualizer.updateRows(total, this.defaultRowHeight, undefined);

    if (queryChanged) {
      const [a, b] = this.ssrmLastRange;
      const span = Math.max(this.ssrmBlockSize - 1, b - a);
      // A refresh keeps the user's place; a new query starts from the top (the grid
      // requests the real viewport once it re-renders)
      const from = refreshing ? a : 0;
      this.ssrmLastRange = [from, from + span];
      this.ensureRowsLoaded(from, from + span);
    }
  }

  /**
   * Server-side mode: make sure the blocks covering [startRow, endRow] are
   * loaded or loading. Safe to call on every scroll frame; requests are
   * de-duplicated and cached.
   */
  public ensureRowsLoaded(startRow: number, endRow: number): void {
    const ssrm = this.ssrm;
    if (!ssrm) return;
    if (this.isServerGrouped()) {
      this.ensureServerGroupsLoaded(startRow, endRow);
      return;
    }
    this.ssrmLastRange = [startRow, endRow];
    const first = Math.max(0, Math.floor(startRow / this.ssrmBlockSize));
    const last = Math.max(first, Math.floor(endRow / this.ssrmBlockSize));
    const requested: number[] = [];
    for (let b = first; b <= last; b++) {
      const refetch = ssrm.isBlockStale(b) && !this.ssrmPending.has(b);
      if (!this.ssrmBlocks.has(b) || refetch) {
        this.ssrmBlocks.add(b);
        this.ssrmPending.add(b);
        requested.push(b);
      }
    }
    if (requested.length === 0) return;

    const epoch = this.ssrmEpoch;
    this.ssrmInflight++;
    if (!this.state.serverSide.loading) {
      this.state.serverSide = { ...this.state.serverSide, loading: true, error: null };
      this.emit();
    }
    const done = (error: string | null) => {
      this.ssrmInflight = Math.max(0, this.ssrmInflight - 1);
      if (epoch !== this.ssrmEpoch) {
        // Stale response for an old query: drop the data, but if it was the last
        // request still in flight the loading flag must not stay stuck on.
        if (this.ssrmInflight === 0 && this.state.serverSide.loading) {
          this.state.serverSide = { ...this.state.serverSide, loading: false };
          this.emit();
        }
        return;
      }
      for (const b of requested) this.ssrmPending.delete(b);
      if (error) {
        // A stale block keeps its old rows and stays tracked, so it is retried when next in view
        for (const b of requested) if (!ssrm.isBlockStale(b)) this.ssrmBlocks.delete(b);
      }
      this.state.serverSide = {
        enabled: true,
        loading: this.ssrmInflight > 0,
        initialLoad: error ? this.state.serverSide.initialLoad : false,
        error,
      };
      this.recompute(true, 'rows');
      // A block marked stale while in flight arrives stale: fetch it again if it is in view
      if (!error && ssrm.getStaleBlockCount() > 0) this.ensureRowsLoaded(...this.ssrmLastRange);
    };
    ssrm.ensureRangeLoaded(startRow, endRow, this.serverQuery()).then(
      () => done(null),
      (err: unknown) => done(err instanceof Error ? err.message : String(err))
    );
  }

  /** Server-side mode: drop every cached block and refetch the current viewport. */
  public refreshServerSide(): void {
    if (!this.ssrm) return;
    this.ssrmQuerySig = '\u0000refresh';
    this.ssrm.invalidate();
  }

  /**
   * Server-side mode: replace fields of a loaded row, found by key, without a refetch.
   * Returns false when no cached block holds the row.
   */
  public updateServerRow(rowId: RowId, patch: Partial<T>): boolean {
    return this.ssrm ? this.ssrm.updateRow(rowId, patch) : false;
  }

  /**
   * Server-side mode: mark cached blocks stale, all of them when `blocks` is omitted.
   * Stale blocks keep showing their old rows. Those in view refetch at once, the rest
   * when they next come into view. The scroll position is not touched.
   */
  public markServerBlocksStale(blocks?: number[]): void {
    const ssrm = this.ssrm;
    if (!ssrm) return;
    ssrm.markStale(blocks);
    if (ssrm.getStaleBlockCount() === 0) return;
    const [a, b] = this.ssrmLastRange;
    this.ensureRowsLoaded(a, b);
  }

  /**
   * Server-side grouping: mark group levels stale. Each path is the group values of a row
   * that changed, outermost group column first. The levels on the way to it are marked, from
   * the outermost down to the rows of its innermost group, because every count along the path
   * changes. With no paths, every level is marked. Stale levels keep their old rows and
   * refetch when in view.
   */
  public markServerGroupsStale(paths?: unknown[][]): void {
    const ssrm = this.ssrm;
    if (!ssrm || !this.isServerGrouped()) return;
    ssrm.groups.markStale(paths);
    if (ssrm.groups.getStaleBlockCount() === 0) return;
    const [a, b] = this.ssrmLastRange;
    this.ensureRowsLoaded(a, b);
  }

  /** Server-side mode: correct the total row count, for example after a pushed add or remove. */
  public setServerTotalRows(total: number): void {
    this.ssrm?.setTotalRows(total);
  }

  /** Server-side mode: block cache statistics for diagnostics and dashboards. */
  public getServerSideInfo(): {
    blockSize: number;
    cachedBlocks: number;
    pendingBlocks: number;
    staleBlocks: number;
  } {
    return {
      blockSize: this.ssrmBlockSize,
      cachedBlocks: this.ssrm ? this.ssrm.getCachedBlockCount() : 0,
      pendingBlocks: this.ssrmPending.size,
      staleBlocks: this.ssrm ? this.ssrm.getStaleBlockCount() : 0,
    };
  }

  public isServerSide(): boolean {
    return this.ssrm !== null;
  }

  // ==================== LAYOUT ====================

  /** Width available to columns; drives `flex` column sizing. */
  public setViewportWidth(width: number): void {
    const next = Math.max(0, Math.floor(width));
    if (next === this.viewportWidth) return;
    this.viewportWidth = next;
    const hasFlex = this.state.columns.some((c) => (c.flex ?? 0) > 0);
    if (hasFlex) this.recompute(true, 'columns');
  }

  public setDefaultRowHeight(height: number): void {
    const next = Math.max(12, Math.round(height));
    if (next === this.defaultRowHeight) return;
    this.defaultRowHeight = next;
    this.recompute(true, 'rows');
  }

  public getDefaultRowHeight(): number {
    return this.defaultRowHeight;
  }

  public getColumnWidth(colKey: ColumnKey): number {
    return (
      this.state.resolvedWidths[colKey] ??
      this.state.columnWidths[colKey] ??
      this.defaultColumnWidth
    );
  }

  // ==================== ROW LOOKUP ====================

  private getRowIndexMap(): Map<RowId, number> {
    const raw = this.state.rawRows;
    if (!this.rowIndexMap || this.rowIndexMapFor !== raw) {
      const map = new Map<RowId, number>();
      for (let i = 0; i < raw.length; i++) map.set(raw[i].id, i);
      this.rowIndexMap = map;
      this.rowIndexMapFor = raw;
    }
    return this.rowIndexMap;
  }

  /** O(1) row lookup by id. */
  public getRowById(rowId: RowId): GridRow<T> | undefined {
    const idx = this.getRowIndexMap().get(rowId);
    return idx === undefined ? undefined : this.state.rawRows[idx];
  }

  public getColumn(colKey: ColumnKey): ColumnDef<T> | undefined {
    return this.state.columns.find((c) => c.key === colKey);
  }

  /**
   * Distinct raw values of a column (for set filters), in natural sort order.
   * Blank cells are reported once as `null`.
   */
  public getDistinctValues(colKey: ColumnKey, limit = 5000): unknown[] {
    const col = this.getColumn(colKey);
    if (!col) return [];
    const seen = new Set<unknown>();
    const dates = new Map<number, Date>();
    let hasBlank = false;
    const rows = this.state.rawRows;
    for (let i = 0; i < rows.length && seen.size + dates.size < limit; i++) {
      const v = getCellValue(rows[i], col);
      if (v === null || v === undefined || v === '' || v !== v) hasBlank = true;
      else if (v instanceof Date) {
        const time = v.getTime();
        if (time === time && !dates.has(time)) dates.set(time, v);
      } else if (typeof v !== 'object') seen.add(v);
    }
    const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
    const out: unknown[] = Array.from(seen).sort((a, b) =>
      typeof a === 'number' && typeof b === 'number' ? a - b : collator.compare(String(a), String(b))
    );
    for (const time of Array.from(dates.keys()).sort((a, b) => a - b)) out.push(dates.get(time));
    if (hasBlank) out.unshift(null);
    return out;
  }

  // ==================== DATA MUTATIONS ====================

  private touchData(): void {
    this.state.dataVersion++;
  }

  public setRows(rows: Array<T | GridRow<T>>): void {
    const normalized = this.normalizeRows(rows);
    this.assertUniqueKeys(normalized);
    this.state.rawRows = normalized;
    this.autoRowIndex = rows.length;
    // Row data objects are shared with the caller, not copied. A caller that mutated
    // them in place and passed them again must not get stale cached search text.
    this.searchCache = new WeakMap();
    this.touchData();
    this.recompute(true, 'rows');
  }

  public addRow(row: T | GridRow<T>, index?: number, source = 'api'): GridRow<T> {
    // Offset so a row without an id never collides with an existing `row-N`
    const [normalized] = this.normalizeRows([row], undefined, this.autoRowIndex);
    this.assertUniqueKeys([normalized], this.getRowIndexMap());
    this.autoRowIndex++;
    const next = this.state.rawRows.slice();
    let at: number;
    if (index === undefined || index < 0 || index >= next.length) {
      at = next.length;
      next.push(normalized);
    } else {
      at = index;
      next.splice(index, 0, normalized);
    }
    this.state.rawRows = next;
    this.touchData();
    this.recompute(true, 'rows');
    this.emitRowsChanged({
      source,
      added: [{ row: normalized, index: at }],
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
    this.assertUniqueKeys(
      entries.map((e) => e.row),
      this.getRowIndexMap()
    );
    const sorted = entries.slice().sort((a, b) => a.index - b.index);
    const next = this.state.rawRows.slice();
    const added: Array<{ row: GridRow<T>; index: number }> = [];
    for (const { row, index } of sorted) {
      const at = index < 0 || index > next.length ? next.length : index;
      next.splice(at, 0, row);
      added.push({ row, index: at });
    }
    this.state.rawRows = next;
    this.touchData();
    this.recompute(true, 'rows');
    this.emitRowsChanged({ source, added, removed: [], moved: [], replaced: [] });
  }

  public removeRows(rowIds: RowId[], source = 'api'): void {
    const idSet = new Set(rowIds);
    const removed: Array<{ row: GridRow<T>; index: number }> = [];
    const kept: GridRow<T>[] = [];
    this.state.rawRows.forEach((r, index) => {
      if (idSet.has(r.id)) removed.push({ row: r, index });
      else kept.push(r);
    });
    this.state.rawRows = kept;
    for (const id of rowIds) {
      this.state.selectedRowIds.delete(id);
      this.state.expandedMasterRows.delete(id);
    }
    this.touchData();
    this.recompute(true, 'rows');
    this.emitRowsChanged({ source, added: [], removed, moved: [], replaced: [] });
  }

  public moveRow(fromRowId: RowId, toRowId: RowId, source = 'api'): boolean {
    if (fromRowId === toRowId) return false;
    const map = this.getRowIndexMap();
    const fromIdx = map.get(fromRowId);
    const toIdx = map.get(toRowId);
    if (fromIdx === undefined || toIdx === undefined) return false;
    const next = this.state.rawRows.slice();
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    this.state.rawRows = next;
    this.touchData();
    this.recompute(true, 'rows');
    this.emitRowsChanged({
      source,
      added: [],
      removed: [],
      moved: [{ rowId: fromRowId, fromIndex: fromIdx, toIndex: toIdx }],
      replaced: [],
    });
    return true;
  }

  /**
   * Apply adds, updates and removes in one pass. This is the fast path for
   * streaming data: thousands of updates per call cost a single pipeline run.
   * Updates run first, then removes, then adds. In strict mode a bad key throws
   * before anything is changed.
   */
  public applyTransaction(tx: RowTransaction<T>): RowTransactionResult<T> {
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
      tx.add && tx.add.length > 0 ? this.normalizeRows(tx.add, undefined, this.autoRowIndex) : [];
    const updateRows = tx.update && tx.update.length > 0 ? this.normalizeRows(tx.update) : [];
    const addCount = addRows.length;

    if (addRows.length > 0) {
      if (tx.upsert) {
        const existing = this.getRowIndexMap();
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
        this.assertUniqueKeys(addRows, this.getRowIndexMap(), removeSet);
      }
    }

    let next = this.state.rawRows;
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
      const map = this.getRowIndexMap();
      for (const u of updateRows) {
        const idx = map.get(u.id);
        if (idx === undefined) {
          result.unmatchedUpdates.push(u.id);
          continue;
        }
        ensureCopy();
        const current = next[idx];
        const data = tx.merge ? ({ ...current.data, ...u.data } as T) : u.data;
        const merged: GridRow<T> = { ...current, data };
        next[idx] = merged;
        result.updated.push(merged);
      }
      // Positions are unchanged so far, so the index map stays valid for the new array.
      // Removes and adds below shift positions and invalidate it again.
      if (copied) this.rowIndexMapFor = next;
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
        for (const r of result.removed) {
          this.state.selectedRowIds.delete(r.id);
          this.state.expandedMasterRows.delete(r.id);
        }
      }
    }

    if (addCount > 0) this.autoRowIndex += addCount;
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
        this.rowIndexMap = null;
        this.rowIndexMapFor = null;
      }
      this.state.rawRows = next;
      this.touchData();
      this.recompute(true, 'rows');
      this.emitRowsChanged({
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
    const map = this.getRowIndexMap();
    const idx = map.get(oldId);
    if (idx === undefined) return false;
    if (map.has(newId)) {
      throw new RowKeyError(
        'duplicate-key',
        `Cannot replace row key ${String(oldId)} with ${String(newId)}: that key is already in use.`,
        newId
      );
    }
    const s = this.state;
    const nextRows = s.rawRows.slice();
    nextRows[idx] = { ...nextRows[idx], id: newId };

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

    s.rawRows = nextRows;
    map.delete(oldId);
    map.set(newId, idx);
    this.rowIndexMapFor = nextRows;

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

    const treeKey = String(oldId);
    const expandedIds = tree.expandedIds;
    if (expandedIds && treeKey in expandedIds && (tree.getDataPath || !tree.idField)) {
      const { [treeKey]: expanded, ...rest } = expandedIds;
      s.treeData = { ...tree, expandedIds: { ...rest, [String(newId)]: expanded } };
    }

    this.touchData();
    this.recompute(true, 'rows');
    this.emitRowsChanged({
      source,
      added: [],
      removed: [],
      moved: [],
      replaced: [{ oldId, newId }],
    });
    return true;
  }

  private writeCell(source: GridRow<T>, col: ColumnDef<T>, value: unknown): GridRow<T> {
    // A written value replaces any formula held for the cell, otherwise the formula still wins on screen
    let row = source;
    if (row.formulas && col.key in row.formulas) {
      const { [col.key]: _dropped, ...rest } = row.formulas;
      row = { ...row, formulas: rest };
    }
    if (col.valueSetter) return { ...row, data: col.valueSetter(row, value) };
    const field: string = col.field ?? col.key;
    const data = row.data as Record<string, unknown>;
    if (!field.includes('.') || field in data) {
      return { ...row, data: { ...data, [field]: value } as T };
    }
    // Dot-path field ("address.city"): copy each level on the way down, then set the leaf
    const parts = field.split('.');
    const root: Record<string, unknown> = { ...data };
    let cursor = root;
    for (let i = 0; i < parts.length - 1; i++) {
      const child = cursor[parts[i]];
      const copy: Record<string, unknown> =
        child !== null && typeof child === 'object' ? { ...(child as Record<string, unknown>) } : {};
      cursor[parts[i]] = copy;
      cursor = copy;
    }
    cursor[parts[parts.length - 1]] = value;
    return { ...row, data: root as T };
  }

  public updateCell(rowId: RowId, colKey: ColumnKey, value: unknown): boolean {
    const s = this.state;
    const rowIdx = this.getRowIndexMap().get(rowId);
    if (rowIdx === undefined) return false;
    const col = s.columns.find((c) => c.key === colKey);
    if (!col) return false;

    const prevRaw = s.rawRows;
    const currentRow = prevRaw[rowIdx];
    const nextRow = this.writeCell(currentRow, col, value);
    const nextRows = prevRaw.slice();
    nextRows[rowIdx] = nextRow;
    s.rawRows = nextRows;
    this.rowIndexMapFor = nextRows;
    this.touchData();

    // Fast path: when the edit cannot change filter or sort results, patch the
    // memoized stages in place instead of re-filtering and re-sorting everything.
    const c = this.stageCache;
    // Any column the filter or sort reads from could be affected by this edit if it
    // has a valueGetter or comparator (they see whole rows), or reads the same field
    // as the edited column. A valueSetter may rewrite arbitrary fields.
    const writtenField = col.field ?? col.key;
    const overlaps = (a: string, b: string): boolean =>
      a === b || a.startsWith(b + '.') || b.startsWith(a + '.');
    const derivedCols =
      Boolean(col.valueSetter) ||
      s.columns.some((cc) => {
        const used =
          s.sortModel.some((m) => m.colKey === cc.key) || s.filters.some((f) => f.colKey === cc.key);
        if (!used) return false;
        if (cc.valueGetter || cc.comparator) return true;
        return overlaps(cc.field ?? cc.key, writtenField);
      });
    const canPatch =
      this.batchDepth === 0 &&
      !this.ssrm &&
      c.filtered !== undefined &&
      c.sorted !== undefined &&
      c.fRaw === prevRaw &&
      c.sIn === c.filtered &&
      !derivedCols &&
      !s.quickSearch.trim() &&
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
    const s = this.state;
    const map = this.getRowIndexMap();
    const colMap = new Map<ColumnKey, ColumnDef<T>>();
    for (const col of s.columns) colMap.set(col.key, col);
    const nextRows = s.rawRows.slice();
    let applied = 0;
    for (const u of updates) {
      const idx = map.get(u.rowId);
      const col = colMap.get(u.colKey);
      if (idx === undefined || !col) continue;
      nextRows[idx] = this.writeCell(nextRows[idx], col, u.value);
      applied++;
    }
    if (applied === 0) return 0;
    s.rawRows = nextRows;
    this.rowIndexMapFor = nextRows;
    this.touchData();
    this.recompute(true, 'rows');
    return applied;
  }

  public setPinnedTopRows(rows: Array<T | GridRow<T>>): void {
    this.state.pinnedTopRows = this.normalizeRows(rows, 'pinned-top');
    this.emit();
  }

  public setPinnedBottomRows(rows: Array<T | GridRow<T>>): void {
    this.state.pinnedBottomRows = this.normalizeRows(rows, 'pinned-bottom');
    this.emit();
  }

  public getCellValue(row: GridRow<T>, colKey: ColumnKey): unknown {
    const col = this.state.columns.find((c) => c.key === colKey);
    if (!col) return undefined;
    return getCellValue(row, col);
  }

  public formatCellValue(row: GridRow<T>, colKey: ColumnKey): string {
    const col = this.state.columns.find((c) => c.key === colKey);
    if (!col) return '';
    return formatCellValue(getCellValue(row, col), row, col);
  }

  // ==================== SORTING ====================

  public setSortModel(sortModel: SortModelItem[]): void {
    this.state.sortModel = [...sortModel];
    this.recompute(true, 'rows');
  }

  public toggleSort(colKey: ColumnKey, multi = false): void {
    const existingIdx = this.state.sortModel.findIndex((s) => s.colKey === colKey);
    let next: SortModelItem[] = multi ? [...this.state.sortModel] : [];

    if (existingIdx === -1) {
      next.push({ colKey, direction: 'asc' });
    } else {
      const existing = this.state.sortModel[existingIdx];
      const nextDir: SortDirection | null = existing.direction === 'asc' ? 'desc' : null;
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

    this.state.sortModel = next;
    this.recompute(true, 'rows');
  }

  // ==================== FILTERING & SEARCH ====================

  public setQuickSearch(query: string): void {
    this.state.quickSearch = query;
    this.state.pagination = { ...this.state.pagination, pageIndex: 0 };
    this.recompute(true);
  }

  public setFilters(filters: ColumnFilter[]): void {
    this.state.filters = [...filters];
    this.state.pagination = { ...this.state.pagination, pageIndex: 0 };
    this.recompute(true);
  }

  public setColumnFilter(filter: ColumnFilter | null, colKey?: ColumnKey): void {
    const key = filter?.colKey ?? colKey;
    if (!key) return;
    const without = this.state.filters.filter((f) => f.colKey !== key);
    if (filter) {
      without.push(filter);
    }
    this.setFilters(without);
  }

  public setCompoundFilter(compoundFilter: CompoundFilter | null): void {
    this.state.compoundFilter = compoundFilter;
    this.state.pagination = { ...this.state.pagination, pageIndex: 0 };
    this.recompute(true);
  }

  public clearFilters(): void {
    this.state.filters = [];
    this.state.compoundFilter = null;
    this.state.quickSearch = '';
    this.state.pagination = { ...this.state.pagination, pageIndex: 0 };
    this.recompute(true);
  }

  // ==================== PAGINATION ====================

  public setPagination(partial: Partial<GridState<T>['pagination']>): void {
    this.state.pagination = { ...this.state.pagination, ...partial };
    this.recompute(true);
  }

  public setPageIndex(pageIndex: number): void {
    this.setPagination({ pageIndex });
  }

  public setPageSize(pageSize: number): void {
    this.setPagination({ pageSize: Math.max(1, pageSize), pageIndex: 0 });
  }

  // ==================== COLUMNS ====================

  public setColumns(columns: ColumnDef<T>[]): void {
    const s = this.state;
    s.columns = [...columns];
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
      if (col.width !== undefined && !this.userSizedColumns.has(col.key)) widths[col.key] = col.width;
    }
    s.columnWidths = widths;
    this.recompute(true);
  }

  public setColumnWidth(colKey: ColumnKey, width: number): void {
    const col = this.state.columns.find((c) => c.key === colKey);
    const min = col?.minWidth ?? 48;
    const max = col?.maxWidth ?? 1200;
    const clamped = Math.max(min, Math.min(max, Math.round(width)));
    this.userSizedColumns.add(colKey);
    if (this.state.columnWidths[colKey] === clamped && this.state.resolvedWidths[colKey] === clamped) {
      return;
    }
    this.state.columnWidths = { ...this.state.columnWidths, [colKey]: clamped };
    this.recompute(true, 'columns');
  }

  public setColumnPinned(colKey: ColumnKey, pin: PinPosition): void {
    this.state.pinnedColumns = { ...this.state.pinnedColumns, [colKey]: pin };
    this.recompute(true, 'columns');
  }

  public setColumnHidden(colKey: ColumnKey, hidden: boolean): void {
    const next = new Set(this.state.hiddenColumns);
    if (hidden) next.add(colKey);
    else next.delete(colKey);
    this.state.hiddenColumns = next;
    this.recompute(true, 'columns');
  }

  /**
   * Move a column next to another. Without `position` the column takes the
   * target's slot (it lands after the target when moving right, before it when
   * moving left). Pass 'before' or 'after' to place it exactly.
   */
  public moveColumn(fromKey: ColumnKey, toKey: ColumnKey, position?: 'before' | 'after'): void {
    if (fromKey === toKey) return;
    const order = [...this.state.columnOrder];
    const fromIdx = order.indexOf(fromKey);
    const toIdx = order.indexOf(toKey);
    if (fromIdx === -1 || toIdx === -1) return;
    order.splice(fromIdx, 1);
    if (position) {
      const anchor = order.indexOf(toKey);
      order.splice(position === 'before' ? anchor : anchor + 1, 0, fromKey);
    } else {
      order.splice(toIdx, 0, fromKey);
    }
    this.state.columnOrder = order;
    // A column dropped onto a pinned (or unpinned) column adopts that zone
    const target = this.state.columns.find((c) => c.key === toKey);
    const moved = this.state.columns.find((c) => c.key === fromKey);
    if (target && moved && this.pinOf(target) !== this.pinOf(moved)) {
      this.state.pinnedColumns = { ...this.state.pinnedColumns, [fromKey]: this.pinOf(target) };
    }
    this.recompute(true, 'columns');
  }

  // ==================== SELECTION & EDITING STATE ====================

  public setActiveCell(address: CellAddress | null): void {
    this.state.activeCell = address;
    if (address) {
      this.state.selectionRanges = [{ start: address, end: address }];
    }
    this.emit();
  }

  public setSelectionRanges(ranges: CellRange[]): void {
    this.state.selectionRanges = ranges;
    this.emit();
  }

  public setEditingCell(address: CellAddress | null): void {
    this.state.editingCell = address;
    this.emit();
  }

  public toggleRowSelection(rowId: RowId, selected?: boolean): void {
    const next = new Set(this.state.selectedRowIds);
    const shouldSelect = selected ?? !next.has(rowId);
    if (shouldSelect) next.add(rowId);
    else next.delete(rowId);
    this.state.selectedRowIds = next;
    this.emit();
  }

  public selectAllRows(selected: boolean): void {
    this.state.selectedRowIds = selected
      ? new Set(
          this.state.processedRows
            .filter((r) => r && r.kind !== 'group' && r.kind !== 'detail')
            .map((r) => r.id)
        )
      : new Set();
    this.emit();
  }

  public setSelectedRowIds(rowIds: Iterable<RowId>): void {
    this.state.selectedRowIds = new Set(rowIds);
    this.emit();
  }

  /** Show or hide several columns with one layout pass. */
  public setColumnsHidden(colKeys: ColumnKey[], hidden: boolean): void {
    const next = new Set(this.state.hiddenColumns);
    for (const k of colKeys) {
      if (hidden) next.add(k);
      else next.delete(k);
    }
    this.state.hiddenColumns = next;
    this.recompute(true, 'columns');
  }

  public setValidationErrors(errors: Record<string, ValidationResult>): void {
    this.state.validationErrors = { ...errors };
    this.emit();
  }

  // ==================== ENTERPRISE STATE MUTATORS ====================

  public setGrouping(grouping: Partial<GridState<T>['grouping']>): void {
    this.state.grouping = { ...this.state.grouping, ...grouping };
    this.recompute(true);
  }

  public toggleGroupExpanded(groupKey: string): void {
    const serverGroups = this.isServerGrouped();
    const current = serverGroups
      ? this.isServerGroupOpen(groupKey)
      : this.state.grouping.expandedGroups[groupKey] ?? this.state.grouping.defaultExpanded ?? true;
    this.state.grouping = {
      ...this.state.grouping,
      expandedGroups: {
        ...this.state.grouping.expandedGroups,
        [groupKey]: !current,
      },
    };
    this.recompute(true);
    // Opening a server-side group shows skeleton rows at once and loads its first blocks
    if (serverGroups && !current) this.ensureRowsLoaded(...this.ssrmLastRange);
  }

  public setTreeData(treeData: Partial<GridState<T>['treeData']>): void {
    this.state.treeData = { ...this.state.treeData, ...treeData };
    this.recompute(true);
  }

  public toggleTreeNodeExpanded(nodeId: string): void {
    const expandedIds = this.state.treeData.expandedIds ?? {};
    const current = expandedIds[nodeId] ?? this.state.treeData.defaultExpanded ?? true;
    this.state.treeData = {
      ...this.state.treeData,
      expandedIds: { ...expandedIds, [nodeId]: !current },
    };
    this.recompute(true);
  }

  public setPivot(pivot: Partial<GridState<T>['pivot']>): void {
    this.state.pivot = { ...this.state.pivot, ...pivot };
    this.recompute(true);
  }

  public toggleMasterRowExpanded(rowId: RowId): void {
    const next = new Set(this.state.expandedMasterRows);
    if (next.has(rowId)) next.delete(rowId);
    else next.add(rowId);
    this.state.expandedMasterRows = next;
    this.recompute(true);
  }

  // ==================== STATE PERSISTENCE ====================

  public serializeState(): SerializedGridState {
    return {
      version: STATE_SCHEMA_VERSION,
      columnOrder: [...this.state.columnOrder],
      columnWidths: { ...this.state.columnWidths },
      userSizedColumns: Array.from(this.userSizedColumns),
      hiddenColumns: Array.from(this.state.hiddenColumns),
      pinnedColumns: { ...this.state.pinnedColumns },
      sortModel: [...this.state.sortModel],
      filters: [...this.state.filters],
      quickSearch: this.state.quickSearch,
      pagination: { ...this.state.pagination },
      grouping: {
        columns: [...this.state.grouping.columns],
        expandedGroups: { ...this.state.grouping.expandedGroups },
        defaultExpanded: this.state.grouping.defaultExpanded,
      },
      pivot: {
        ...this.state.pivot,
        rowGroupColumns: [...this.state.pivot.rowGroupColumns],
        pivotColumns: [...this.state.pivot.pivotColumns],
        valueColumns: [...this.state.pivot.valueColumns],
      },
    };
  }

  public restoreState(snapshot: Partial<SerializedGridState>): void {
    if (snapshot.columnOrder) this.state.columnOrder = [...snapshot.columnOrder];
    if (snapshot.columnWidths) {
      this.state.columnWidths = { ...this.state.columnWidths, ...snapshot.columnWidths };
    }
    if (snapshot.userSizedColumns) this.userSizedColumns = new Set(snapshot.userSizedColumns);
    if (snapshot.hiddenColumns) this.state.hiddenColumns = new Set(snapshot.hiddenColumns);
    if (snapshot.pinnedColumns) this.state.pinnedColumns = { ...snapshot.pinnedColumns };
    if (snapshot.sortModel) this.state.sortModel = [...snapshot.sortModel];
    if (snapshot.filters) this.state.filters = [...snapshot.filters];
    if (snapshot.quickSearch !== undefined) this.state.quickSearch = snapshot.quickSearch;
    if (snapshot.pagination) {
      this.state.pagination = { ...this.state.pagination, ...snapshot.pagination };
    }
    if (snapshot.grouping) {
      this.state.grouping = { ...this.state.grouping, ...snapshot.grouping };
    }
    if (snapshot.pivot) {
      this.state.pivot = { ...this.state.pivot, ...snapshot.pivot };
    }
    this.recompute(true);
  }
}
