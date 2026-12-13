import { filterConditions } from './data-pipeline.js';
import type { ServerSideRowModel } from './enterprise-engine.js';
import { querySignature } from './server-total.js';
import type {
  ColumnFilter,
  CompoundFilter,
  GridRow,
  GridState,
  RowId,
  ServerAggregate,
  ServerBlockRequest,
  ServerDataSource,
} from './types.js';
import type { GridVirtualizer } from './virtualizer.js';

// The server-side half of the engine. `GridEngine` hands itself to these as a `ServerHost` once the
// part has loaded, which is before it has a row model, so none of this is in a client-side grid.

/** What the server-side code reads and writes in the engine. The names are the engine's own. */
export interface ServerHost<T> {
  state: GridState<T>;
  ssrm: ServerSideRowModel<T> | null;
  serverSource: ServerDataSource<T> | null;
  ssrmBlockSize: number;
  ssrmBlocks: Set<number>;
  ssrmPending: Set<number>;
  ssrmInflight: number;
  ssrmLastRange: [number, number];
  ssrmQuerySig: string;
  ssrmEpoch: number;
  ssrmPage: number;
  virtualizer: GridVirtualizer<T>;
  defaultRowHeight: number;
  rowSpacing: number;
  /** Gives the rows their heights: a chosen height, `row.height`, `getRowHeight`, a measured height, or the default. */
  applyRowHeights(rows: GridRow<T>[]): void;
  emit(): void;
  recompute(notify?: boolean, scope?: 'all' | 'rows' | 'columns'): void;
  isServerGrouped(): boolean;
  isServerPivot(): boolean;
  isServerGroupOpen(groupKey: string): boolean;
  setServerMore(more: boolean): void;
  setServerPrevious(on: boolean): void;
  serverPaged(): boolean;
}

export function serverQuery<T>(h: ServerHost<T>): Omit<ServerBlockRequest, 'startRow' | 'endRow'> {
  const s = h.state;
  // A filter with several conditions goes in the compound filter, so `filters` stays one condition each
  const single: ColumnFilter[] = [];
  const parts: Array<ColumnFilter | CompoundFilter> = [];
  for (const f of s.filters) {
    const list = f.extraConditions?.length ? filterConditions(f) : null;
    if (!list) single.push(f);
    else parts.push({ logic: f.extraLogic === 'OR' ? 'OR' : 'AND', conditions: list });
  }
  if (s.compoundFilter && s.compoundFilter.conditions.length > 0) parts.push(s.compoundFilter);
  const query: Omit<ServerBlockRequest, 'startRow' | 'endRow'> = {
    sortModel: s.sortModel,
    filters: single,
    ...(parts.length > 0 ? { compoundFilter: parts.length === 1 && 'logic' in parts[0] ? parts[0] : { logic: 'AND' as const, conditions: parts } } : {}),
    quickSearch: s.quickSearch,
    groupColumns: s.grouping.columns,
  };
  if (h.isServerPivot()) {
    // The server pivots, so there are no groups to open, and the grid's columns are the pivot's
    const { rowGroupColumns: rowColumns, pivotColumns, valueColumns, showRowTotals, sortColumns, showGrandTotal, filters: pivotFilters, rowSubtotals } = s.pivot;
    // Only filters by a list of labels go to the server, and only on text columns
    const byLabel = (pivotFilters ?? [])
      .filter((f) => f.values && !f.label && !f.top && !f.total && (s.columns.find((c) => c.key === f.colKey)?.dataType ?? 'text') === 'text')
      .map((f) => ({ colKey: f.colKey, values: f.values as string[] }));
    query.groupColumns = [];
    query.pivot = {
      rowColumns,
      pivotColumns,
      valueColumns: valueColumns.map((v) => ({ colKey: v.colKey, fn: typeof v.aggFunc === 'function' ? ('custom' as const) : v.aggFunc })),
      ...(showRowTotals ? { rowTotals: true } : {}),
      sortColumns: sortColumns === 'desc' ? 'desc' : 'asc',
      ...(showGrandTotal !== false ? { grandTotal: true } : {}),
      ...(byLabel.length > 0 ? { filters: byLabel } : {}),
      ...(rowSubtotals && rowColumns.length >= 2 && h.serverSource?.pivotSubtotals === true ? { rowSubtotals } : {}),
    };
    return query;
  }
  if (s.grouping.columns.length > 0 || s.totals.grandTotal) {
    // Columns with a built-in aggregate the server can compute show it on their group rows and the grand total
    const custom = h.serverSource?.customAggregates === true;
    const aggregates: ServerAggregate[] = [];
    for (const c of s.columns) {
      const fn = c.aggFunc;
      if (fn === 'sum' || fn === 'avg' || fn === 'min' || fn === 'max' || fn === 'count') aggregates.push({ colKey: c.key, fn });
      else if (custom && fn !== undefined) aggregates.push({ colKey: c.key, fn: typeof fn === 'function' ? 'custom' : fn });
    }
    if (aggregates.length > 0) query.aggregates = aggregates;
  }
  return query;
}

export function recomputeServerGroups<T>(h: ServerHost<T>): void {
  const ssrm = h.ssrm as ServerSideRowModel<T>;
  const s = h.state;
  const query = serverQuery(h);
  const sig = querySignature(query);
  const queryChanged = sig !== h.ssrmQuerySig;
  const refreshing = h.ssrmQuerySig === '\u0000refresh';
  if (queryChanged) {
    h.ssrmEpoch++;
    h.ssrmQuerySig = sig;
    h.ssrmBlocks.clear();
    h.ssrmPending.clear();
    ssrm.groups.setQuery(query);
  }
  const { rows: layout, loading } = ssrm.groups.layout(h.isServerGroupOpen);
  const rows = withDetailRows(h, layout, layout.length, queryChanged, true);
  s.processedRows = rows;
  s.visibleRows = rows;
  s.totalRowCount = layout.length - loading;
  s.filteredRowCount = layout.length - loading;
  s.pageCount = 1;
  h.setServerMore(loading > 0);
  h.applyRowHeights(rows);
  if (queryChanged) {
    const [a, b] = h.ssrmLastRange;
    const span = Math.max(h.ssrmBlockSize - 1, b - a);
    const from = refreshing ? a : 0;
    h.ssrmLastRange = [from, from + span];
    ensureRowsLoaded(h, from, from + span);
  }
}

export function ensureServerGroupsLoaded<T>(h: ServerHost<T>, startRow: number, endRow: number): void {
  const ssrm = h.ssrm as ServerSideRowModel<T>;
  h.ssrmLastRange = [startRow, endRow];
  const epoch = h.ssrmEpoch;
  const load = ssrm.groups.ensureRangeLoaded(startRow, endRow, serverQuery(h), h.isServerGroupOpen);
  if (!load) return;
  h.ssrmInflight++;
  if (!h.state.serverSide.loading) {
    h.state.serverSide = { ...h.state.serverSide, loading: true, error: null };
    h.emit();
  }
  const done = (error: string | null, cause?: unknown) => {
    h.ssrmInflight = Math.max(0, h.ssrmInflight - 1);
    if (epoch !== h.ssrmEpoch) {
      // Answer for an old query: drop it, but do not leave the loading flag on
      if (h.ssrmInflight === 0 && h.state.serverSide.loading) {
        h.state.serverSide = { ...h.state.serverSide, loading: false };
        h.emit();
      }
      return;
    }
    h.state.serverSide = {
      ...h.state.serverSide,
      enabled: true,
      loading: h.ssrmInflight > 0,
      initialLoad: error ? h.state.serverSide.initialLoad : false,
      error,
    };
    h.recompute(true, 'rows');
    if (error) reportServerLoadError(h, cause, error, epoch, startRow, endRow);
    // A level marked stale while in flight arrives stale: fetch it again if it is in view
    if (!error && ssrm.groups.getStaleBlockCount() > 0) ensureRowsLoaded(h, ...h.ssrmLastRange);
  };
  load.then(
    () => done(null),
    (err: unknown) => done(err instanceof Error ? err.message : String(err), err)
  );
}

/** Keep the model's block the size of a page while paging, and its own size otherwise. True when paging. */
export function syncServerPaging<T>(h: ServerHost<T>): boolean {
  const ssrm = h.ssrm;
  if (!ssrm) return false;
  const paged = h.serverPaged();
  const own = h.serverSource?.blockSize;
  const want = paged ? h.state.pagination.pageSize : Number.isFinite(own) && (own as number) >= 1 ? Math.floor(own as number) : 100;
  if (ssrm.getBlockSize() !== want) {
    ssrm.resize(want);
    h.ssrmBlockSize = want;
    h.ssrmBlocks.clear();
    h.ssrmPending.clear();
    h.ssrmEpoch++;
    h.ssrmPage = -1;
  }
  return paged;
}

/** One page of rows, with its page count, for the pager. */
export function layoutServerPage<T>(h: ServerHost<T>, ssrm: ServerSideRowModel<T>, queryChanged: boolean): void {
  const s = h.state;
  const size = h.ssrmBlockSize;
  const total = ssrm.getTotalRows();
  const more = ssrm.hasMoreRows();
  const cursor = h.serverSource?.paging === 'cursor';
  let pageCount = Math.max(1, Math.ceil(total / size) + (more ? 1 : 0));
  // Only pages whose cursor is known can be asked for
  if (cursor) pageCount = Math.min(pageCount, ssrm.lastReachableBlock() + 1);
  // Until a response has counted the rows, a page number cannot be said to be too high. With cursors it can.
  let page = s.pagination.pageIndex;
  if ((cursor || ssrm.isSized()) && page > pageCount - 1) page = pageCount - 1;
  if (page !== s.pagination.pageIndex) s.pagination = { ...s.pagination, pageIndex: page };
  const start = page * size;
  // Once the rows are counted, an empty answer is an empty page and not one of rows to come
  const len = more || !ssrm.isSized() ? size : Math.max(0, Math.min(size, total - start));
  const pageRows: GridRow<T>[] = new Array(len);
  for (let i = 0; i < len; i++) {
    const row = ssrm.getRow(start + i) ?? ssrm.getPreviousRow(start + i);
    if (row) pageRows[i] = row;
  }
  const rows = withDetailRows(h, pageRows, len, queryChanged, true);
  h.setServerPrevious(ssrm.isShowingPrevious());
  s.processedRows = rows;
  s.visibleRows = rows;
  s.totalRowCount = total;
  s.filteredRowCount = total;
  s.pageCount = pageCount;
  h.setServerMore(more);
  h.applyRowHeights(rows);
  if (queryChanged || page !== h.ssrmPage) {
    h.ssrmPage = page;
    ensureRowsLoaded(h, start, start + size - 1);
  }
}

/** Open detail rows of a server-side grid: where each master row sits in the list, as far as it has been seen. */
const details = new WeakMap<object, Map<RowId, { i: number; row: GridRow<unknown> }>>();
const openAt = (h: object): Array<{ i: number; row: GridRow<unknown> }> => [...(details.get(h)?.values() ?? [])].sort((a, b) => a.i - b.i);

/**
 * Put a detail row under each open master row. Master rows are found as their blocks arrive and
 * remembered, so a detail row stays open when its block leaves the cache. They shift the rows
 * after them down, so `viewToResultRow` turns a position on screen back into a row of the result.
 * In groups, trees and pages the list moves when a group opens or the page changes, so `volatile` has
 * the detail rows found again in the rows now on show, and a master row out of its block loses its detail row.
 */
function withDetailRows<T>(h: ServerHost<T>, rows: GridRow<T>[], shown: number, reset: boolean, volatile = false): GridRow<T>[] {
  const { expandedMasterRows: ex, masterDetail: md } = h.state;
  let open = details.get(h);
  if (!open) details.set(h, (open = new Map()));
  if (reset || volatile || !md.enabled) open.clear();
  for (const [id, d] of open) if (!ex.has(id) || d.i >= shown) open.delete(id);
  if (!md.enabled || !ex.size) return rows;
  rows.forEach((row, i) => {
    if (row && ex.has(row.id) && row.kind !== 'group' && (!md.isRowMaster || md.isRowMaster(row))) open.set(row.id, { i, row: row as GridRow<unknown> });
  });
  const list = openAt(h);
  if (!list.length) return rows;
  const out: GridRow<T>[] = new Array(shown + list.length);
  let k = 0;
  rows.forEach((row, i) => {
    while (k < list.length && list[k].i < i) k++;
    if (row) out[i + k] = row;
  });
  list.forEach(({ i, row }, j) => {
    const m = row as GridRow<T>;
    out[i + j + 1] = { id: `detail::${String(m.id)}`, data: m.data, kind: 'detail', masterRowId: m.id, height: md.measuredHeights?.get(m.id) ?? md.getDetailHeight?.(m) ?? md.detailHeight ?? 220 };
  });
  return out;
}

/** The row of the result that a position in the list on screen shows, which differs once detail rows are open. */
export function viewToResultRow<T>(h: ServerHost<T>, position: number): number {
  return position - openAt(h).filter((d, j) => d.i + j + 1 <= position).length;
}

/** `ensureRowsLoaded` for rows as the list on screen counts them. */
export function ensureViewRowsLoaded<T>(h: ServerHost<T>, startRow: number, endRow: number): void {
  ensureRowsLoaded(h, viewToResultRow(h, startRow), viewToResultRow(h, endRow));
}

export function recomputeServerRows<T>(h: ServerHost<T>): void {
  if (h.isServerGrouped()) {
    recomputeServerGroups(h);
    return;
  }
  const ssrm = h.ssrm as ServerSideRowModel<T>;
  const s = h.state;
  const paged = syncServerPaging(h);

  const query = serverQuery(h);
  const sig = querySignature(query);
  const queryChanged = sig !== h.ssrmQuerySig;
  const refreshing = h.ssrmQuerySig === '\u0000refresh';
  if (queryChanged) {
    // New epoch: responses to requests issued before this point are stale, even if a
    // refresh brings back the very same query signature.
    h.ssrmEpoch++;
    h.ssrmQuerySig = sig;
    h.ssrmBlocks.clear();
    h.ssrmPending.clear();
    // Lets the model put the rows it has on show as the previous ones, before they are dropped
    ssrm.setQuery(query);
  }
  if (paged) {
    layoutServerPage(h, ssrm, queryChanged);
    return;
  }

  const total = ssrm.getTotalRows();
  // With no total from the server, one block of loading rows stands after the known rows
  const more = ssrm.hasMoreRows();
  const shown = more ? total + h.ssrmBlockSize : total;
  // Sparse array: unloaded rows are holes and render as skeleton rows
  const rows: GridRow<T>[] = new Array(shown);
  if (!queryChanged) {
    for (const b of Array.from(h.ssrmBlocks)) {
      const start = b * h.ssrmBlockSize;
      if (ssrm.getRow(start) === null) {
        // Evicted from the LRU cache (or empty): forget it so it can be refetched
        if (!h.ssrmPending.has(b)) h.ssrmBlocks.delete(b);
        continue;
      }
      const end = Math.min(total, start + h.ssrmBlockSize);
      for (let i = start; i < end; i++) {
        const row = ssrm.getRow(i);
        if (row) rows[i] = row;
      }
    }
  }
  // Rows of the last query stand in for those of the new one until its blocks arrive
  for (const b of ssrm.getPreviousBlocks()) {
    const end = Math.min(total, (b + 1) * h.ssrmBlockSize);
    for (let i = b * h.ssrmBlockSize; i < end; i++) {
      if (rows[i]) continue;
      const row = ssrm.getPreviousRow(i);
      if (row) rows[i] = row;
    }
  }
  h.setServerPrevious(ssrm.isShowingPrevious());

  const shownRows = withDetailRows(h, rows, shown, queryChanged);
  s.processedRows = shownRows;
  s.visibleRows = shownRows;
  s.totalRowCount = total;
  s.filteredRowCount = total;
  s.pageCount = 1;
  h.setServerMore(more);
  h.applyRowHeights(shownRows);

  if (queryChanged) {
    const [a, b] = h.ssrmLastRange;
    const span = Math.max(h.ssrmBlockSize - 1, b - a);
    // A refresh keeps the user's place; a new query starts from the top (the grid
    // requests the real viewport once it re-renders)
    const from = refreshing ? a : 0;
    h.ssrmLastRange = [from, from + span];
    ensureRowsLoaded(h, from, from + span);
  }
}

/** What load ahead and the request delay remember by host: 1 while the viewport moves down and -1 up, and the pending timer. */
const throttles = new WeakMap<object, { dir: 1 | -1; timer?: ReturnType<typeof setTimeout> }>();
const whole = (n: unknown): number => (typeof n === 'number' && n >= 1 ? Math.floor(n) : 0);

/**
 * Server-side mode: make sure the blocks covering [startRow, endRow] are
 * loaded or loading. Safe to call on every scroll frame; requests are
 * de-duplicated and cached.
 */
export function ensureRowsLoaded<T>(h: ServerHost<T>, startRow: number, endRow: number): void {
  const ssrm = h.ssrm;
  if (!ssrm) return;
  if (h.isServerGrouped()) {
    ensureServerGroupsLoaded(h, startRow, endRow);
    return;
  }
  const paged = syncServerPaging(h);
  if (paged) {
    // The viewport is in the page. The page is the request.
    const size = h.ssrmBlockSize;
    const page = Math.min(h.state.pagination.pageIndex, h.serverSource?.paging === 'cursor' ? ssrm.lastReachableBlock() : Infinity);
    startRow = page * size;
    endRow = startRow + size - 1;
  }
  let t = throttles.get(h);
  if (!t) throttles.set(h, (t = { dir: 1 }));
  if (startRow !== h.ssrmLastRange[0]) t.dir = startRow < h.ssrmLastRange[0] ? -1 : 1;
  h.ssrmLastRange = [startRow, endRow];
  clearTimeout(t.timer);
  const delay = whole(h.serverSource?.requestDelay);
  // The first blocks of a query are not held back: only a move to rows nobody has asked for waits
  if (delay && !paged && h.ssrmBlocks.size > 0) {
    t.timer = setTimeout(() => h.ssrm === ssrm && loadServerRange(h, ...h.ssrmLastRange), delay);
  } else loadServerRange(h, startRow, endRow);
}

function loadServerRange<T>(h: ServerHost<T>, startRow: number, endRow: number): void {
  const ssrm = h.ssrm as ServerSideRowModel<T>;
  const bs = h.ssrmBlockSize;
  const paged = h.serverPaged();
  const first = Math.max(0, Math.floor(startRow / bs));
  const last = Math.max(first, Math.floor(endRow / bs));
  // The blocks in view, then those ahead in the direction of the scroll, nearest first, to the end once it is known
  const order: number[] = [];
  for (let b = first; b <= last; b++) order.push(b);
  const down = (throttles.get(h)?.dir ?? 1) > 0;
  const end = ssrm.isSized() && !ssrm.hasMoreRows() ? ssrm.getTotalRows() : Infinity;
  for (let i = 1, n = paged ? 0 : whole(h.serverSource?.loadAhead); i <= n; i++) {
    const b = down ? last + i : first - i;
    if (b >= 0 && b * bs < end) order.push(b);
  }
  const limit = paged ? 0 : whole(h.serverSource?.maxConcurrentRequests);
  let room = limit ? limit - h.ssrmPending.size : Infinity;
  const requested: number[] = [];
  for (const b of order) {
    if (h.ssrmBlocks.has(b) && !(ssrm.isBlockStale(b) && !h.ssrmPending.has(b))) continue;
    // Over the limit: left for a request that has finished to pick up
    if (room-- <= 0) break;
    h.ssrmBlocks.add(b);
    h.ssrmPending.add(b);
    requested.push(b);
  }
  // Under a limit each block finishes, and frees its place, on its own
  if (requested.length) for (const group of limit ? requested.map((b) => [b]) : [requested]) launchServerBlocks(h, group, startRow, endRow, limit > 0);
}

function launchServerBlocks<T>(h: ServerHost<T>, requested: number[], startRow: number, endRow: number, limited: boolean): void {
  const ssrm = h.ssrm as ServerSideRowModel<T>;
  const loadFrom = Math.min(...requested) * h.ssrmBlockSize;
  const loadTo = (Math.max(...requested) + 1) * h.ssrmBlockSize - 1;
  const epoch = h.ssrmEpoch;
  h.ssrmInflight++;
  if (!h.state.serverSide.loading) {
    h.state.serverSide = { ...h.state.serverSide, loading: true, error: null };
    h.emit();
  }
  const done = (error: string | null, cause?: unknown) => {
    h.ssrmInflight = Math.max(0, h.ssrmInflight - 1);
    if (epoch !== h.ssrmEpoch) {
      // Stale response for an old query: drop the data, but if it was the last
      // request still in flight the loading flag must not stay stuck on.
      if (h.ssrmInflight === 0 && h.state.serverSide.loading) {
        h.state.serverSide = { ...h.state.serverSide, loading: false };
        h.emit();
      }
      return;
    }
    for (const b of requested) h.ssrmPending.delete(b);
    if (error) {
      // A stale block keeps its old rows and stays tracked, so it is retried when next in view
      for (const b of requested) if (!ssrm.isBlockStale(b)) h.ssrmBlocks.delete(b);
    }
    h.state.serverSide = {
      ...h.state.serverSide,
      enabled: true,
      loading: h.ssrmInflight > 0,
      initialLoad: error ? h.state.serverSide.initialLoad : false,
      error,
    };
    h.recompute(true, 'rows');
    if (error) reportServerLoadError(h, cause, error, epoch, startRow, endRow);
    // A block marked stale while in flight arrives stale: fetch it again if it is in view
    if (!error && ssrm.getStaleBlockCount() > 0) ensureRowsLoaded(h, ...h.ssrmLastRange);
    // A request has finished, so one held back by the limit can go
    else if (!error && limited) loadServerRange(h, ...h.ssrmLastRange);
  };
  ssrm.ensureRangeLoaded(loadFrom, loadTo, serverQuery(h)).then(
    () => done(null),
    (err: unknown) => done(err instanceof Error ? err.message : String(err), err)
  );
}

/** Tell the data source a load failed. Only for the query and source still in use. */
export function reportServerLoadError<T>(h: ServerHost<T>, cause: unknown, message: string, epoch: number, startRow: number, endRow: number): void {
  const hook = h.serverSource?.onLoadError;
  if (!hook || epoch !== h.ssrmEpoch) return;
  try {
    hook({
      error: cause,
      message,
      startRow,
      endRow,
      query: serverQuery(h),
      retry: () => {
        if (epoch === h.ssrmEpoch) ensureRowsLoaded(h, startRow, endRow);
      },
    });
  } catch {
    // A failing callback must not break the grid
  }
}

/**
 * Server-side mode: mark cached blocks stale, all of them when `blocks` is omitted.
 * Stale blocks keep showing their old rows. Those in view refetch at once, the rest
 * when they next come into view. The scroll position is not touched.
 */
export function markServerBlocksStale<T>(h: ServerHost<T>, blocks?: number[]): void {
  const ssrm = h.ssrm;
  if (!ssrm) return;
  ssrm.markStale(blocks);
  if (ssrm.getStaleBlockCount() === 0) return;
  const [a, b] = h.ssrmLastRange;
  ensureRowsLoaded(h, a, b);
}

/**
 * Server-side grouping: mark group levels stale. Each path is the group values of a row
 * that changed, outermost group column first. The levels on the way to it are marked, from
 * the outermost down to the rows of its innermost group, because every count along the path
 * changes. With no paths, every level is marked. Stale levels keep their old rows and
 * refetch when in view.
 */
export function markServerGroupsStale<T>(h: ServerHost<T>, paths?: unknown[][]): void {
  const ssrm = h.ssrm;
  if (!ssrm || !h.isServerGrouped()) return;
  ssrm.groups.markStale(paths);
  if (ssrm.groups.getStaleBlockCount() === 0) return;
  const [a, b] = h.ssrmLastRange;
  ensureRowsLoaded(h, a, b);
}

/**
 * Server-side grouping or tree data: refetch one branch. The levels under the group at `path`,
 * and those on the way down to it, are marked stale. Branches beside it keep their rows. Stale
 * levels in view fetch again at once, with their old rows on show until the new ones arrive.
 */
export function refreshServerBranch<T>(h: ServerHost<T>, path: unknown[]): void {
  const ssrm = h.ssrm;
  if (!ssrm || !h.isServerGrouped()) return;
  // A cached answer for the branch would bring its old rows back
  h.serverSource?.cache?.clear?.();
  ssrm.groups.markStale([path], true);
  if (ssrm.groups.getStaleBlockCount() === 0) return;
  const [a, b] = h.ssrmLastRange;
  ensureRowsLoaded(h, a, b);
}
