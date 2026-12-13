import type {
  ColumnKey,
  GridRow,
  RowId,
  ServerBlockRequest,
  ServerBlockResponse,
  ServerDataSource,
  ServerGroup,
} from './types.js';
import { querySignature } from './server-total.js';
import { fetchBlock, resolveLevelSize } from './server-blocks.js';

type Query = Omit<ServerBlockRequest, 'startRow' | 'endRow'>;

/** Levels kept besides the outermost one. The least recently used are dropped first. */
const MAX_LEVELS = 200;
/** A response can reveal a deeper level that is in view. This bounds the follow-up rounds. */
const MAX_ROUNDS = 12;

interface Cached<T> {
  rows: GridRow<T>[];
  /** The group path of each row that is a group, `null` for a leaf row. */
  paths: Array<unknown[] | null>;
  lastAccessed: number;
  /** When the response arrived, for `cacheTtl`. */
  loadedAt: number;
}

/** The rows or groups of one position in the tree, with its own block cache. */
interface Level<T> {
  path: unknown[];
  /** Rows or groups per block at this level. */
  blockSize: number;
  maxCachedBlocks: number;
  total: number;
  /** True when the server gave no total and more rows follow the known ones. */
  more: boolean;
  /** True once a response has said how many rows or groups this level has. */
  loaded: boolean;
  blocks: Map<number, Cached<T>>;
  inflight: Map<number, Promise<void>>;
  stale: Set<number>;
  staleInFlight: Set<number>;
  lastAccessed: number;
}

const positive = (n: number | undefined, fallback: number): number =>
  typeof n === 'number' && Number.isFinite(n) && n >= 1 ? Math.floor(n) : fallback;

const pathId = (path: unknown[]): string => JSON.stringify(path);

/** The `groupKey` of a group row: `status="open"::active=true`. */
export function serverGroupKey(columns: ColumnKey[], path: unknown[]): string {
  return path.map((v, i) => `${columns[i]}=${JSON.stringify(v)}`).join('::');
}

/**
 * Lazy server-side groups. Each group has its own block cache, so opening a group loads
 * only its first blocks, and collapsing it keeps what was loaded. A group's rows sit below
 * it in the flat row list, as skeleton rows (holes) until their block arrives.
 *
 * Which groups are open is the caller's: `layout` and `ensureRangeLoaded` take a function
 * from `groupKey` to open or closed. A change to the query drops everything. A level that is
 * marked stale keeps showing its old rows until a block in view has been fetched again.
 */
export class ServerGroupTree<T = Record<string, unknown>> {
  #levels = new Map<string, Level<T>>();
  #querySignature = '';
  #columns: ColumnKey[] = [];
  #epoch = 0;
  #tick = 0;
  #rootTotalHint = 0;
  /** Set by `bypassCache`: blocks are cached under it, so entries from before the refresh are never read. */
  #generation = 0;
  /** The grand totals the outermost level last gave. */
  #grandTotal: Record<ColumnKey, unknown> | null = null;
  #listeners = new Set<() => void>();

  #dataSource: ServerDataSource<T>;
  #blockSize: number;
  #maxCachedBlocks: number;
  #normalize: (records: T[], blockStart: number) => GridRow<T>[];
  #fieldFor: (colKey: ColumnKey) => string;

  constructor(
    dataSource: ServerDataSource<T>,
    blockSize: number,
    maxCachedBlocks: number,
    normalize: (records: T[], blockStart: number) => GridRow<T>[],
    fieldFor: (colKey: ColumnKey) => string = (k) => k
  ) {
    this.#dataSource = dataSource;
    this.#blockSize = blockSize;
    this.#maxCachedBlocks = maxCachedBlocks;
    this.#normalize = normalize;
    this.#fieldFor = fieldFor;
  }

  public subscribe(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  #notify(): void {
    for (const l of Array.from(this.#listeners)) l();
  }

  #level(path: unknown[], total: number): Level<T> {
    const id = pathId(path);
    let lv = this.#levels.get(id);
    if (!lv) {
      const own = this.#dataSource.levels?.[path.length];
      lv = {
        path,
        blockSize: positive(own?.blockSize, this.#blockSize),
        maxCachedBlocks: positive(own?.maxCachedBlocks, this.#maxCachedBlocks),
        total,
        more: false,
        loaded: false,
        blocks: new Map(),
        inflight: new Map(),
        stale: new Set(),
        staleInFlight: new Set(),
        lastAccessed: ++this.#tick,
      };
      this.#levels.set(id, lv);
      this.#evictLevels();
    }
    return lv;
  }

  #evictLevels(): void {
    if (this.#levels.size <= MAX_LEVELS + 1) return;
    const candidates = [...this.#levels.entries()]
      .filter(([, lv]) => lv.path.length > 0 && lv.inflight.size === 0)
      .sort((a, b) => a[1].lastAccessed - b[1].lastAccessed);
    for (const [id] of candidates) {
      if (this.#levels.size <= MAX_LEVELS + 1) break;
      this.#levels.delete(id);
      this.#rowIndex = null;
    }
  }

  /** Drop every level. The outermost keeps its count, so the scroll height does not jump. */
  public reset(): void {
    this.#epoch++;
    const root = this.#levels.get(pathId([]));
    if (root) this.#rootTotalHint = root.total;
    this.#levels.clear();
    this.#rowIndex = null;
  }

  /** Returns true when the query changed and everything was dropped. */
  public setQuery(query: Query): boolean {
    const sig = querySignature(query);
    this.#columns = query.groupColumns;
    if (sig === this.#querySignature) return false;
    this.#querySignature = sig;
    this.#grandTotal = null;
    this.reset();
    return true;
  }

  public getGrandTotal(): Record<ColumnKey, unknown> | null {
    return this.#grandTotal;
  }

  /** Make every block fetched from now on skip data source cache entries written before `generation`. */
  public bypassCache(generation: number): void {
    this.#generation = generation;
  }

  /** True when the block was marked stale, or has outlived `cacheTtl`. */
  #isStale(lv: Level<T>, b: number): boolean {
    if (lv.stale.has(b)) return true;
    const ttl = this.#dataSource.cacheTtl;
    const block = lv.blocks.get(b);
    if (block && typeof ttl === 'number' && ttl >= 0 && Date.now() - block.loadedAt > ttl) {
      lv.stale.add(b);
      return true;
    }
    return false;
  }

  public getCachedBlockCount(): number {
    let n = 0;
    for (const lv of this.#levels.values()) n += lv.blocks.size;
    return n;
  }

  public getStaleBlockCount(): number {
    let n = 0;
    for (const lv of this.#levels.values()) n += lv.stale.size;
    return n;
  }

  /**
   * Mark levels stale. `paths` are the group values of rows that changed, outermost first.
   * Every level on the way to each, from the outermost down to the rows of the innermost
   * group, is marked, because counts and members change along the whole path. With no
   * `paths`, every level is marked.
   */
  public markStale(paths?: unknown[][]): void {
    let targets: Level<T>[];
    if (!paths) {
      targets = [...this.#levels.values()];
    } else {
      const ids = new Set<string>();
      for (const p of paths) for (let n = 0; n <= p.length; n++) ids.add(pathId(p.slice(0, n)));
      targets = [];
      for (const id of ids) {
        const lv = this.#levels.get(id);
        if (lv) targets.push(lv);
      }
    }
    for (const lv of targets) {
      for (const b of lv.blocks.keys()) lv.stale.add(b);
      for (const b of lv.inflight.keys()) lv.staleInFlight.add(b);
    }
  }

  /**
   * Mark one branch stale: the levels under the group at `path`, its own rows included, and the
   * levels on the way down to it, because its count and totals can change. Levels beside it are
   * left alone. The tree's own `path` is group values, or row ids for tree data.
   */
  public markBranchStale(path: unknown[]): void {
    const prefix = pathId(path).slice(0, -1);
    const ancestors = new Set<string>();
    for (let n = 0; n <= path.length; n++) ancestors.add(pathId(path.slice(0, n)));
    for (const [id, lv] of this.#levels) {
      const inside = lv.path.length >= path.length && (path.length === 0 || id === pathId(path) || id.startsWith(`${prefix},`) || id.startsWith(`${prefix}]`));
      if (!inside && !ancestors.has(id)) continue;
      for (const b of lv.blocks.keys()) lv.stale.add(b);
      for (const b of lv.inflight.keys()) lv.staleInFlight.add(b);
    }
  }

  /**
   * Where each cached leaf row is, by key. Built when first asked for and dropped whenever a
   * block comes or goes, so a run of edits finds its rows without reading every block each time.
   * The first row of a key in level and block order wins, as a scan would give.
   */
  #rowIndex: Map<GridRow<T>['id'], { rows: GridRow<T>[]; at: number }> | null = null;

  #indexOfRow(): Map<GridRow<T>['id'], { rows: GridRow<T>[]; at: number }> {
    if (this.#rowIndex) return this.#rowIndex;
    const index = new Map<GridRow<T>['id'], { rows: GridRow<T>[]; at: number }>();
    for (const lv of this.#levels.values()) {
      for (const block of lv.blocks.values()) {
        for (let at = 0; at < block.rows.length; at++) {
          const r = block.rows[at];
          if (r.kind !== 'group' && !index.has(r.id)) index.set(r.id, { rows: block.rows, at });
        }
      }
    }
    return (this.#rowIndex = index);
  }

  /** Replace a cached leaf row, found by key, with what `fn` returns. */
  public mapRow(rowId: GridRow<T>['id'], fn: (row: GridRow<T>) => GridRow<T>): boolean {
    const found = this.#indexOfRow().get(rowId);
    if (!found) return false;
    const next = fn(found.rows[found.at]);
    found.rows[found.at] = next;
    if (next.id !== rowId) {
      // The key changed. Another cached row may share the old key, or the new one, so the index is
      // made again with the first row of each key winning, as a scan would give.
      this.#rowIndex = null;
    }
    this.#notify();
    return true;
  }

  /** Replace the data of a loaded leaf row, found by key. */
  public updateRow(rowId: GridRow<T>['id'], patch: Partial<T>): boolean {
    return this.mapRow(rowId, (row) => ({ ...row, data: { ...row.data, ...patch } }));
  }

  /** A cached leaf row by key. */
  public findRow(rowId: GridRow<T>['id']): GridRow<T> | undefined {
    const found = this.#indexOfRow().get(rowId);
    return found?.rows[found.at];
  }

  /** True when any level has more rows than it has loaded and no total. */
  public hasMoreRows(): boolean {
    for (const lv of this.#levels.values()) if (lv.more) return true;
    return false;
  }

  /**
   * The flat row list for the groups that are open. Rows not loaded yet are holes.
   * `wanted`, when given, collects the blocks that hold rows between `range[0]` and
   * `range[1]` (inclusive) and are missing or stale.
   */
  public layout(
    isOpen: (groupKey: string) => boolean,
    range?: [number, number]
  ): { rows: GridRow<T>[]; wanted: Array<{ level: Level<T>; block: number }>; loading: number } {
    const rows: GridRow<T>[] = [];
    let loading = 0;
    const wanted: Array<{ level: Level<T>; block: number }> = [];
    let idx = 0;
    const innermost = this.#columns.length;

    const walk = (lv: Level<T>): void => {
      lv.lastAccessed = ++this.#tick;
      const bs = lv.blockSize;
      // A level whose size is not known yet has no blocks to walk. Ask for its first.
      if (range && !lv.loaded && lv.total === 0 && idx <= range[1]) wanted.push({ level: lv, block: 0 });
      for (let start = 0, b = 0; start < lv.total; start += bs, b++) {
        const end = Math.min(lv.total, start + bs);
        const block = lv.blocks.get(b);
        const blockFirst = idx;
        if (!block) {
          idx += end - start;
        } else {
          block.lastAccessed = ++this.#tick;
          for (let i = start; i < end; i++) {
            const row = block.rows[i - start];
            if (!row) {
              idx++;
              continue;
            }
            const path = block.paths[i - start];
            const open = path !== null && isOpen(row.groupKey ?? String(row.id));
            rows[idx++] = path === null || row.isExpanded === open ? row : { ...row, isExpanded: open };
            if (path !== null && open) {
              // An innermost group's row count is its own count. Above that it is not known
              // until the level arrives, so one skeleton row stands in for it.
              walk(this.#level(path, path.length === innermost ? (row.groupChildCount ?? 1) : 1));
            }
          }
        }
        // The block's span in the flat list includes any groups opened inside it
        if (range && blockFirst <= range[1] && idx - 1 >= range[0] && (!block || this.#isStale(lv, b))) {
          wanted.push({ level: lv, block: b });
        }
      }
      // With no total, one loading block stands at the end of the level for the next block
      if (lv.more) {
        const nextBlock = Math.ceil(lv.total / bs);
        if (range && idx <= range[1] && idx + bs - 1 >= range[0]) wanted.push({ level: lv, block: nextBlock });
        idx += bs;
        loading += bs;
      }
    };

    const root = this.#level([], this.#rootTotalHint);
    walk(root);
    rows.length = idx;
    return { rows, wanted, loading };
  }

  /**
   * Fetch the blocks missing or stale under rows `startRow` to `endRow`, then any that
   * those reveal. Returns null when nothing needed fetching. A rejected request rejects the
   * promise and leaves the cache as it was.
   */
  public ensureRangeLoaded(
    startRow: number,
    endRow: number,
    query: Query,
    isOpen: (groupKey: string) => boolean
  ): Promise<void> | null {
    if (!Number.isFinite(startRow) || !Number.isFinite(endRow)) return null;
    this.setQuery(query);
    const range: [number, number] = [Math.min(startRow, endRow), Math.max(startRow, endRow)];
    const first = this.#startMissing(range, query, isOpen);
    if (first.length === 0) return null;
    const epoch = this.#epoch;
    return (async () => {
      let batch = first;
      for (let round = 0; round < MAX_ROUNDS && batch.length > 0; round++) {
        await Promise.all(batch);
        if (epoch !== this.#epoch) return;
        batch = this.#startMissing(range, query, isOpen);
      }
    })();
  }

  #startMissing(range: [number, number], query: Query, isOpen: (groupKey: string) => boolean): Promise<void>[] {
    const started: Promise<void>[] = [];
    for (const { level, block } of this.layout(isOpen, range).wanted) {
      if (level.inflight.has(block)) continue;
      started.push(this.#load(level, block, query));
    }
    return started;
  }

  #load(lv: Level<T>, b: number, query: Query): Promise<void> {
    const epoch = this.#epoch;
    const blockStart = b * lv.blockSize;
    // A block already held is being refreshed, so the cache would only give the same rows back
    const fresh = lv.blocks.has(b);
    lv.staleInFlight.delete(b);
    const run = (async () => {
      const res: ServerBlockResponse<T> = await fetchBlock(
        this.#dataSource,
        {
          ...query,
          ...(this.#dataSource.tree ? { treePath: lv.path as RowId[] } : { groupKeys: lv.path }),
          startRow: blockStart,
          endRow: blockStart + lv.blockSize,
        },
        fresh,
        this.#generation
      );
      if (epoch !== this.#epoch) return;
      if (res.grandTotal && lv.path.length === 0) this.#grandTotal = res.grandTotal;
      ({ total: lv.total, more: lv.more } = resolveLevelSize(
        res,
        blockStart,
        res.groups ? res.groups.length : res.rows.length,
        lv.blockSize,
        { total: lv.loaded ? lv.total : 0, more: lv.more }
      ));
      lv.loaded = true;
      lv.blocks.set(b, this.#build(lv, res, blockStart));
      this.#rowIndex = null;
      if (lv.staleInFlight.delete(b)) lv.stale.add(b);
      else lv.stale.delete(b);
      for (const k of Array.from(lv.blocks.keys())) {
        if (k * lv.blockSize >= lv.total) {
          lv.blocks.delete(k);
          lv.stale.delete(k);
          this.#rowIndex = null;
        }
      }
      this.#evictBlocks(lv);
      this.#notify();
    })();
    const p: Promise<void> = run.finally(() => {
      if (lv.inflight.get(b) === p) {
        lv.inflight.delete(b);
        lv.staleInFlight.delete(b);
      }
    });
    lv.inflight.set(b, p);
    return p;
  }

  #build(lv: Level<T>, res: ServerBlockResponse<T>, blockStart: number): Cached<T> {
    const depth = lv.path.length;
    if (res.groups) {
      const rows: GridRow<T>[] = [];
      const paths: unknown[][] = [];
      for (const g of res.groups) {
        const path = [...lv.path, g.key];
        const groupKey = serverGroupKey(this.#columns, path);
        const field = this.#columns[depth];
        const data: Record<string, unknown> = {};
        if (g.aggregates) for (const [k, v] of Object.entries(g.aggregates)) data[this.#fieldFor(k)] = v;
        // The grouped column's own cell shows the group label, as it does for client-side groups
        data[this.#fieldFor(field)] = g.key;
        rows.push(this.#groupRow(g, groupKey, field, depth, data as T));
        paths.push(path);
      }
      return { rows, paths, lastAccessed: ++this.#tick, loadedAt: Date.now() };
    }
    const tree = this.#dataSource.tree;
    if (tree) {
      const rows: GridRow<T>[] = [];
      const paths: Array<unknown[] | null> = [];
      for (const r of this.#normalize(res.rows, blockStart)) {
        const id = depth > 0 && typeof r.id === 'string' && r.id.startsWith('ssrm-') ? `${r.id}@${pathId(lv.path)}` : r.id;
        const has = tree.hasChildren(r.data);
        rows.push({ ...r, id, kind: 'data', depth, hasChildren: has, isExpanded: false, treePath: [...lv.path, id].map(String) });
        paths.push(has ? [...lv.path, id] : null);
      }
      return { rows, paths, lastAccessed: ++this.#tick, loadedAt: Date.now() };
    }
    const leaves = this.#normalize(res.rows, blockStart).map((r) => {
      // Fallback ids are positional, so keep them apart between groups
      const id = depth > 0 && typeof r.id === 'string' && r.id.startsWith('ssrm-') ? `${r.id}@${pathId(lv.path)}` : r.id;
      return { ...r, id, kind: 'data' as const, depth };
    });
    return { rows: leaves, paths: leaves.map(() => null), lastAccessed: ++this.#tick, loadedAt: Date.now() };
  }

  #groupRow(g: ServerGroup, groupKey: string, field: ColumnKey, depth: number, data: T): GridRow<T> {
    return {
      id: `group::${groupKey}`,
      data,
      kind: 'group',
      depth,
      groupKey,
      groupField: field,
      groupValue: g.key,
      groupChildCount: g.count,
      hasChildren: true,
      isExpanded: false,
    };
  }

  #evictBlocks(lv: Level<T>): void {
    while (lv.blocks.size > lv.maxCachedBlocks) {
      let oldest: number | null = null;
      let at = Infinity;
      for (const [k, v] of lv.blocks) {
        if (v.lastAccessed < at) {
          at = v.lastAccessed;
          oldest = k;
        }
      }
      if (oldest === null) break;
      lv.blocks.delete(oldest);
      lv.stale.delete(oldest);
      this.#rowIndex = null;
    }
  }
}
