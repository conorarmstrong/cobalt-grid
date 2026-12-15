import { ServerGroupTree } from './server-groups.js';
import { querySignature } from './server-total.js';
import { fetchBlock, nextCacheGeneration, resolveLevelSize } from './server-blocks.js';
import type { EnterpriseLabels } from './enterprise-rows.js';
import { RowKeyError } from './types.js';
import type {
  ColumnKey,
  GridRow,
  RowId,
  ServerBlockRequest,
  ServerBlockResponse,
  ServerPivotColumn,
  ServerViewportPush,
  ServerDataSource,
} from './types.js';

// ==================== SERVER-SIDE ROW MODEL (SSRM) ====================

interface CachedBlock<T> {
  blockIndex: number;
  rows: GridRow<T>[];
  /** Monotonic access counter (Date.now() ties made eviction order wrong). */
  lastAccessed: number;
  /** When the response arrived, for `cacheTtl`. */
  loadedAt: number;
}

interface ServerRowModelKeyOptions<T> {
  getRowId?: (data: T, index: number) => RowId;
  strictRowKeys?: boolean;
  /** The data field a column reads, for the cells of group rows. */
  fieldFor?: (colKey: ColumnKey) => string;
  /** Lets the engine lay edits that are still waiting for the server over rows as they load. */
  decorate?: (row: GridRow<T>) => GridRow<T>;
  /** The grid's words for totals and blanks, read when rows arrive, for the subtotal rows of a server pivot */
  labels?: () => EnterpriseLabels | undefined;
}

/**
 * Server-Side Row Model (SSRM) with LRU block caching, in-flight request
 * deduplication, and automatic cache invalidation on sort/filter/search change.
 *
 * `ensureRangeLoaded(startRow, endRow)` treats both ends as inclusive row indexes
 * (the last visible row), and loads every block that overlaps them.
 * Responses that arrive after `invalidate()` or a query change are discarded.
 * A rejected request leaves the cache untouched and can simply be retried.
 */
export class ServerSideRowModel<T = Record<string, unknown>> {
  #blockSize: number;
  #maxCachedBlocks: number;
  #cache = new Map<number, CachedBlock<T>>();
  /** With `paging: 'cursor'`: the cursor that asks for each page, by page. Page 0 has none. */
  #cursors = new Map<number, unknown>();
  /** True once a response has said how many rows there are, for the query now in use. */
  #sized = false;
  #inflight = new Map<number, Promise<void>>();
  #totalRows = 0;
  /** True when the server gave no total and more rows follow the ones known. */
  #more = false;
  #querySignature = '';
  #listeners = new Set<() => void>();
  #epoch = 0;
  #tick = 0;
  /** Cached blocks whose rows are out of date. They stay on screen until refetched. */
  #stale = new Set<number>();
  /** Blocks marked stale while a request for them was in flight. */
  #staleInFlight = new Set<number>();
  /** Blocks of the query before the last one, shown until the new rows are in. Only with `keepPreviousRows`. */
  #previous: Map<number, CachedBlock<T>> | null = null;
  /** Blocks of the new query that have to arrive before `previous` is dropped. */
  #awaiting: Set<number> | null = null;
  /** The grand totals the server last gave for the query now in use. */
  #grandTotal: Record<ColumnKey, unknown> | null = null;
  /** Bumped by a refresh: blocks are cached under it, so entries from before the refresh are never read. 0 until the first refresh. */
  #generation = 0;
  /** With `viewport`: the blocks asked for now, and what the server was last told. */
  #window: { first: number; last: number } | null = null;
  #viewportWaiters: Array<() => void> = [];
  #viewportStop: (() => void) | null = null;
  /** With a server-side pivot: the columns the server made, from the last answer that had them. */
  #pivotColumns: ServerPivotColumn[] = [];
  /** With a server-side pivot: the columns the rows are grouped by, which make a row's key. */
  #pivotRowColumns: ColumnKey[] | null = null;
  /** Lazy groups, used when the query has group columns. Each group has its own block cache. */
  public readonly groups: ServerGroupTree<T>;

  #dataSource: ServerDataSource<T>;
  #keyOptions: ServerRowModelKeyOptions<T>;

  constructor(dataSource: ServerDataSource<T>, keyOptions: ServerRowModelKeyOptions<T> = {}) {
    this.#dataSource = dataSource;
    this.#keyOptions = keyOptions;
    const bs = dataSource.blockSize ?? 100;
    const mc = dataSource.maxCachedBlocks ?? 20;
    this.#blockSize = Number.isFinite(bs) && bs >= 1 ? Math.floor(bs) : 100;
    this.#maxCachedBlocks = Number.isFinite(mc) && mc >= 1 ? Math.floor(mc) : 20;
    this.groups = new ServerGroupTree<T>(
      dataSource,
      this.#blockSize,
      this.#maxCachedBlocks,
      (records, blockStart) => this.#normalizeBlock(records, blockStart),
      keyOptions.fieldFor
    );
    this.groups.subscribe(() => this.#notify());
    const stop = dataSource.viewport?.connect((push) => this.#receivePush(push));
    if (typeof stop === 'function') this.#viewportStop = stop;
  }

  /** Stop listening to a data source that pushes rows. */
  public disconnect(): void {
    this.#viewportStop?.();
    this.#viewportStop = null;
  }

  /** Put pushed rows in the blocks they belong to, in the window the server was last told. */
  #receivePush(push: ServerViewportPush<T>): void {
    const win = this.#window;
    if (!win) return;
    if (push.grandTotal) this.#grandTotal = push.grandTotal;
    if (typeof push.totalRows === 'number' && push.totalRows >= 0) {
      this.#totalRows = Math.floor(push.totalRows);
      this.#more = false;
    }
    this.#sized = true;
    const bs = this.#blockSize;
    this.#normalizeBlock(push.rows, push.startRow).forEach((row, i) => {
      const index = push.startRow + i;
      const b = Math.floor(index / bs);
      // Rows outside the window are from before it moved
      if (b < win.first || b > win.last) return;
      let block = this.#cache.get(b);
      if (!block) this.#cache.set(b, (block = { blockIndex: b, rows: [], lastAccessed: ++this.#tick, loadedAt: 0 }));
      block.rows[index % bs] = row;
      block.loadedAt = Date.now();
      this.#stale.delete(b);
    });
    for (const k of Array.from(this.#cache.keys())) if (k * bs >= this.#totalRows) this.#cache.delete(k);
    this.#places = null;
    // Whoever waits is let go once every block of the window has some rows, so none is left out of the draw
    let complete = true;
    for (let b = win.first; b <= Math.min(win.last, Math.ceil(this.#totalRows / bs) - 1); b++) if (!this.#cache.has(b)) complete = false;
    if (complete) this.#releaseWaiters();
    this.#notify();
  }

  #releaseWaiters(): void {
    for (const resolve of this.#viewportWaiters.splice(0)) resolve();
  }

  /**
   * With a data source that pushes rows: tell it the window these blocks make, drop the blocks outside it,
   * and wait for the server to send rows. Resolves when every block of the window has some.
   */
  #loadWindow(first: number, last: number, query: Omit<ServerBlockRequest, 'startRow' | 'endRow'>): Promise<void> {
    let missing = false;
    for (let b = first; b <= last; b++) {
      if (!this.#cache.has(b) || this.isBlockStale(b)) missing = true;
      else this.#cache.get(b)!.lastAccessed = ++this.#tick;
    }
    for (const k of Array.from(this.#cache.keys())) {
      if (k < first || k > last) {
        this.#cache.delete(k);
        this.#stale.delete(k);
        this.#places = null;
      }
    }
    const moved = this.#window?.first !== first || this.#window.last !== last;
    this.#window = { first, last };
    if (!missing && !moved) return Promise.resolve();
    const wait = missing ? new Promise<void>((resolve) => this.#viewportWaiters.push(resolve)) : Promise.resolve();
    this.#dataSource.viewport?.setViewport({ ...query, startRow: first * this.#blockSize, endRow: (last + 1) * this.#blockSize });
    return wait;
  }

  public subscribe(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  #notify(): void {
    for (const l of Array.from(this.#listeners)) l();
  }

  /** Rows known so far. The real total, unless `hasMoreRows()` says more follow. */
  public getTotalRows(): number {
    return this.#totalRows;
  }

  /** True when the server gave no total and more rows follow the known ones. */
  public hasMoreRows(): boolean {
    return this.#more;
  }

  /** A cached row by key, in a flat block or a group level. */
  public findRow(rowId: RowId): GridRow<T> | undefined {
    return this.#locate(rowId)?.row ?? this.groups.findRow(rowId);
  }

  /** Replace a cached row, found by key, with what `fn` returns. False when no block holds it. */
  public mapRow(rowId: RowId, fn: (row: GridRow<T>) => GridRow<T>): boolean {
    const found = this.#locate(rowId);
    if (!found) return this.groups.mapRow(rowId, fn);
    found.block.rows[found.at] = fn(found.row);
    this.#notify();
    return true;
  }

  /** Where each cached row is, by key. Built when first asked for, and checked when read, so a block that has gone is never used. */
  #places: Map<RowId, { block: number; at: number }> | null = null;

  #locate(rowId: RowId): { block: { rows: GridRow<T>[] }; at: number; row: GridRow<T> } | null {
    if (!this.#places) {
      this.#places = new Map();
      for (const [b, block] of this.#cache) {
        block.rows.forEach((r, at) => {
          if (!this.#places!.has(r.id)) this.#places!.set(r.id, { block: b, at });
        });
      }
    }
    const place = this.#places.get(rowId);
    const block = place && this.#cache.get(place.block);
    const row = block?.rows[place!.at];
    return block && row && row.id === rowId ? { block, at: place!.at, row } : null;
  }

  public getBlockSize(): number {
    return this.#blockSize;
  }

  /** With a server-side pivot: the columns the server made. */
  public getPivotColumns(): ServerPivotColumn[] {
    return this.#pivotColumns;
  }

  /** Change the rows in a block, for pages. Everything cached is dropped. Does not notify: the caller recomputes. */
  public resize(blockSize: number): void {
    const next = Number.isFinite(blockSize) && blockSize >= 1 ? Math.floor(blockSize) : this.#blockSize;
    if (next === this.#blockSize) return;
    this.#blockSize = next;
    // Rows of the old size cannot stand in for rows of the new
    this.#cache.clear();
    this.#previous = null;
    this.#reset();
  }

  /** True once a response has said how many rows there are, for the query now in use. */
  public isSized(): boolean {
    return this.#sized;
  }

  /** With cursor paging: the last page that can be asked for, which is the next after the last seen. */
  public lastReachableBlock(): number {
    let last = 0;
    for (const b of this.#cursors.keys()) if (b > last) last = b;
    return last;
  }

  public getCachedBlockCount(): number {
    return this.#cache.size + this.groups.getCachedBlockCount();
  }

  public getRow(index: number): GridRow<T> | null {
    if (!Number.isInteger(index) || index < 0) return null;
    const block = this.#cache.get(Math.floor(index / this.#blockSize));
    if (!block) return null;
    block.lastAccessed = ++this.#tick;
    return block.rows[index % this.#blockSize] ?? null;
  }

  #reset(): void {
    this.#epoch++;
    // The server is told the window again with the first blocks of the new query
    this.#window = null;
    this.#releaseWaiters();
    if (this.#dataSource.keepPreviousRows) {
      // Rows of a query that has not finished loading are not worth showing in place of older, fuller ones
      if (this.#cache.size > 0 && (this.#awaiting === null || this.#awaiting.size === 0)) this.#previous = new Map(this.#cache);
    } else {
      this.#previous = null;
    }
    this.#awaiting = null;
    this.#cursors.clear();
    this.#sized = false;
    this.#cache.clear();
    this.#places = null;
    this.#inflight.clear();
    this.#stale.clear();
    this.#staleInFlight.clear();
    this.#more = false;
    this.groups.reset();
  }

  /** True while rows of the last query stand in for rows of the new one that have not arrived. */
  public isShowingPrevious(): boolean {
    return this.#previous !== null;
  }

  /** A row of the last query, by index. Null once the new rows are in, or when it was not loaded. */
  public getPreviousRow(index: number): GridRow<T> | null {
    if (!this.#previous || !Number.isInteger(index) || index < 0) return null;
    return this.#previous.get(Math.floor(index / this.#blockSize))?.rows[index % this.#blockSize] ?? null;
  }

  /** Indexes of the blocks `getPreviousRow` can answer for. */
  public getPreviousBlocks(): number[] {
    return this.#previous ? [...this.#previous.keys()] : [];
  }

  /** Set the query the rows are for. A change drops the cache, keeping its rows on show when asked. */
  public setQuery(query: Omit<ServerBlockRequest, 'startRow' | 'endRow'>): void {
    this.#pivotRowColumns = query.pivot ? query.pivot.rowColumns : null;
    if (!query.pivot) this.#pivotColumns = [];
    const sig = querySignature(query);
    if (sig === this.#querySignature) return;
    this.#querySignature = sig;
    // Totals of the last query would be wrong for the new one. With old rows on show they stay with them.
    if (!this.#dataSource.keepPreviousRows) this.#grandTotal = null;
    this.#reset();
  }

  /** The grand totals the server gave for the current query, flat or grouped, by column key. */
  public getGrandTotal(): Record<ColumnKey, unknown> | null {
    return this.groups.getGrandTotal() ?? this.#grandTotal;
  }

  /** True when the block was marked stale, or has outlived `cacheTtl`. */
  public isBlockStale(blockIndex: number): boolean {
    if (this.#stale.has(blockIndex)) return true;
    const ttl = this.#dataSource.cacheTtl;
    const block = this.#cache.get(blockIndex);
    if (block && typeof ttl === 'number' && ttl >= 0 && Date.now() - block.loadedAt > ttl) {
      this.#stale.add(blockIndex);
      return true;
    }
    return false;
  }

  public getStaleBlockCount(): number {
    return this.#stale.size + this.groups.getStaleBlockCount();
  }

  /**
   * Mark cached blocks stale, all of them when `blocks` is omitted. Their rows stay in
   * the cache and keep showing until `ensureRangeLoaded` next covers the block and the
   * new response arrives. A block that is in flight is marked too, so a response that was
   * requested before the change is shown but still counts as stale.
   */
  public markStale(blocks?: number[]): void {
    if (!blocks) this.groups.markStale();
    const targets = blocks ?? [...this.#cache.keys(), ...this.#inflight.keys()];
    for (const b of targets) {
      if (this.#cache.has(b)) this.#stale.add(b);
      if (this.#inflight.has(b)) this.#staleInFlight.add(b);
    }
  }

  /** Mark the blocks being fetched now, so they are fetched again once shown. */
  public markInFlightStale(): void {
    for (const b of this.#inflight.keys()) this.#staleInFlight.add(b);
  }

  /**
   * Replace the data of a cached row, found by key. `patch` is merged into the row's data.
   * Returns false when no cached block holds the row. Notifies listeners on success.
   */
  public updateRow(rowId: RowId, patch: Partial<T>): boolean {
    const found = this.#locate(rowId);
    if (!found) return this.groups.updateRow(rowId, patch);
    found.block.rows[found.at] = { ...found.row, data: { ...found.row.data, ...patch } };
    this.#notify();
    return true;
  }

  /** Set the total row count. Blocks that start past the new total are dropped. */
  public setTotalRows(total: number): void {
    if (!Number.isFinite(total) || total < 0) return;
    const next = Math.floor(total);
    if (next === this.#totalRows && !this.#more) return;
    this.#totalRows = next;
    this.#more = false;
    for (const k of Array.from(this.#cache.keys())) {
      if (k * this.#blockSize >= next) {
        this.#cache.delete(k);
        this.#places = null;
        this.#stale.delete(k);
      }
    }
    this.#notify();
  }

  public invalidate(): void {
    this.#generation = nextCacheGeneration();
    this.groups.bypassCache(this.#generation);
    this.#reset();
    this.#notify();
  }

  public async ensureRangeLoaded(
    startRow: number,
    endRow: number,
    query: Omit<ServerBlockRequest, 'startRow' | 'endRow'>
  ): Promise<void> {
    if (!Number.isFinite(startRow) || !Number.isFinite(endRow)) return;
    this.setQuery(query);
    if (this.#dataSource.viewport && !this.#dataSource.paging && !query.pivot) {
      const lo = Math.min(startRow, endRow);
      const hi = Math.max(startRow, endRow);
      const firstBlock = Math.max(0, Math.floor(lo / this.#blockSize));
      return this.#loadWindow(firstBlock, Math.max(firstBlock, Math.floor(hi / this.#blockSize)), query);
    }

    const first = this.#previous !== null && this.#awaiting === null;
    if (first) this.#awaiting = new Set();
    const lo = Math.min(startRow, endRow);
    const hi = Math.max(startRow, endRow);
    const firstBlock = Math.max(0, Math.floor(lo / this.#blockSize));
    const lastBlock = Math.max(firstBlock, Math.floor(hi / this.#blockSize));

    const promises: Promise<void>[] = [];
    for (let b = firstBlock; b <= lastBlock; b++) {
      const cached = this.#cache.get(b);
      const pending = this.#inflight.get(b);
      if (cached) {
        cached.lastAccessed = ++this.#tick;
        // A stale block is refetched, with its old rows kept until the new ones arrive
        if (!this.isBlockStale(b)) continue;
      }
      if (pending) {
        if (first) this.#awaiting!.add(b);
        promises.push(pending);
        continue;
      }
      this.#staleInFlight.delete(b);
      const cursorMode = this.#dataSource.paging === 'cursor';
      // A page can only be asked for with the cursor the page before gave. Nothing is fetched,
      // so the old rows must not wait for it.
      if (cursorMode && b > 0 && !this.#cursors.has(b)) continue;
      if (first) this.#awaiting!.add(b);

      const epoch = this.#epoch;
      const blockStart = b * this.#blockSize;
      const blockEnd = blockStart + this.#blockSize;
      const load = (async () => {
        const res: ServerBlockResponse<T> = await fetchBlock(
          this.#dataSource,
          {
            ...query,
            startRow: blockStart,
            endRow: blockEnd,
            ...(this.#dataSource.paging ? { page: b, pageSize: this.#blockSize } : {}),
            ...(cursorMode && b > 0 ? { cursor: this.#cursors.get(b) } : {}),
          },
          Boolean(cached),
          this.#generation
        );
        if (epoch !== this.#epoch) return; // stale: invalidated or query changed while in flight
        if (res.grandTotal) this.#grandTotal = res.grandTotal;
        if (res.pivotColumns && this.#pivotRowColumns) this.#pivotColumns = res.pivotColumns;
        const hasNext = cursorMode && res.nextCursor !== undefined && res.nextCursor !== null;
        if (cursorMode) this.#takeCursor(b, hasNext ? res.nextCursor : undefined);
        this.#sized = true;
        const normalized = this.#normalizeBlock(res.rows, blockStart, res.pivotSubtotalLevels);
        ({ total: this.#totalRows, more: this.#more } = resolveLevelSize(hasNext && res.hasMore === undefined ? { ...res, hasMore: true } : res, blockStart, res.rows.length, this.#blockSize, {
          total: this.#totalRows,
          more: this.#more,
        }));
        this.#cache.set(b, { blockIndex: b, rows: normalized, lastAccessed: ++this.#tick, loadedAt: Date.now() });
        this.#places = null;
        if (this.#awaiting) {
          this.#awaiting.delete(b);
          if (this.#awaiting.size === 0) this.#previous = null;
        }
        if (this.#staleInFlight.delete(b)) this.#stale.add(b);
        else this.#stale.delete(b);
        for (const k of Array.from(this.#cache.keys())) {
          if (k * this.#blockSize >= this.#totalRows) {
            this.#cache.delete(k);
            this.#places = null;
            this.#stale.delete(k);
          }
        }
        this.#evictLRU();
        this.#notify();
      })();
      // A failed first load must not leave the old rows on show for good: the retry counts as the first
      load.catch(() => {
        if (epoch === this.#epoch) this.#awaiting = null;
      });
      const p: Promise<void> = load.finally(() => {
        if (this.#inflight.get(b) === p) {
          this.#inflight.delete(b);
          this.#staleInFlight.delete(b);
        }
      });
      this.#inflight.set(b, p);
      promises.push(p);
    }

    await Promise.all(promises);
  }

  /**
   * Note the cursor for the page after block `b`. If the page after was reached with another
   * cursor, the pages beyond it are from a chain that no longer holds, so they go.
   */
  #takeCursor(b: number, next: unknown): void {
    if (next === undefined) {
      for (const k of [...this.#cursors.keys()]) if (k > b) this.#cursors.delete(k);
      return;
    }
    if (this.#cursors.has(b + 1) && querySignature(this.#cursors.get(b + 1)) !== querySignature(next)) {
      for (const k of [...this.#cursors.keys()]) if (k > b) this.#cursors.delete(k);
      for (const k of [...this.#cache.keys()]) if (k > b) this.#cache.delete(k);
      this.#places = null;
    }
    this.#cursors.set(b + 1, next);
  }

  /** Wrap a block of records as rows. Keys come from `getRowId`, then `id`, then `ssrm-N`. */
  #normalizeBlock(records: T[], blockStart: number, levels?: number[]): GridRow<T>[] {
    const pivotRows = this.#pivotRowColumns;
    if (pivotRows) {
      // A pivoted row is a combination of values, so that is its key. The grid's own key function is for records.
      return records.map((data, i) => {
        const d = data as Record<string, unknown>;
        const level = levels?.[i] ?? 0;
        if (level > 0 && level < pivotRows.length) {
          // A subtotal row of the group that shares the first `level` row columns, shown as a totals row
          const keys = pivotRows.slice(0, level);
          const labels = this.#keyOptions.labels?.();
          const name = String(d[keys[level - 1]] ?? labels?.blank ?? '(Blank)');
          const sub: GridRow<T> = { id: `pivot-sub::${JSON.stringify(keys.map((k) => d[k] ?? null))}`, data, kind: 'group', total: 'group', depth: level - 1, groupValue: labels?.total ? labels.total(name) : `Total ${name}` };
          return this.#keyOptions.decorate ? this.#keyOptions.decorate(sub) : sub;
        }
        const row: GridRow<T> = { id: `pivot-row::${JSON.stringify(pivotRows.map((k) => d[k] ?? null))}`, data, kind: 'data' };
        return this.#keyOptions.decorate ? this.#keyOptions.decorate(row) : row;
      });
    }
    const { getRowId, strictRowKeys } = this.#keyOptions;
    const seen = strictRowKeys ? new Set<RowId>() : null;
    return records.map((data, i) => {
      const index = blockStart + i;
      const key = getRowId ? getRowId(data, index) : (data as Record<string, unknown>).id as RowId | undefined;
      if (strictRowKeys && (key === undefined || key === null || key === '')) {
        throw new RowKeyError(
          'missing-key',
          `Server row ${index} has no key. Strict row keys are on, so set getRowId or send an id field.`,
          undefined,
          index
        );
      }
      const id: RowId = key ?? `ssrm-${index}`;
      if (seen) {
        if (seen.has(id)) {
          throw new RowKeyError(
            'duplicate-key',
            `Server row ${index} repeats the key ${String(id)} within one block.`,
            id,
            index
          );
        }
        seen.add(id);
      }
      const row: GridRow<T> = { id, data, kind: 'data' };
      return this.#keyOptions.decorate ? this.#keyOptions.decorate(row) : row;
    });
  }

  #evictLRU(): void {
    while (this.#cache.size > this.#maxCachedBlocks) {
      let oldestKey: number | null = null;
      let oldest = Infinity;
      for (const [k, v] of this.#cache) {
        if (v.lastAccessed < oldest) {
          oldest = v.lastAccessed;
          oldestKey = k;
        }
      }
      if (oldestKey === null) break;
      this.#cache.delete(oldestKey);
      this.#places = null;
      this.#stale.delete(oldestKey);
    }
  }
}
