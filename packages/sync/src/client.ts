import { toISODate } from '@cobalt-grid/core';
import type {
  CellMutation,
  RowsChangedEvent,
  ServerBlockRequest,
  ServerBlockResponse,
  ServerDataSource,
} from '@cobalt-grid/core';
import { Backoff, type BackoffOptions } from './backoff.js';
import { EngineAdapter, type SyncEngine } from './engine-adapter.js';
import { TransportError } from './errors.js';
import { wireFilters } from './filters.js';
import { PROTOCOL_VERSION } from './protocol.js';
import { decodeState, encodeState, type StoredOp, type StoredState, type SyncStorage } from './storage.js';
import type {
  BlockResponse,
  ChangeEntry,
  ChangeEvent,
  ChangesReply,
  Mutation,
  MutationResult,
  Operation,
  OperationResult,
  ResetReply,
  ServerPresence,
  TableColumn,
  TableInfo,
  ViewportWindow,
  WirePivot,
  WireScalar,
  WireValues,
} from './protocol.js';
import { defaultTimers, type Timers } from './timers.js';
import type { PushSubscription, Transport } from './transport.js';

export type SyncStatus = 'idle' | 'loading' | 'live' | 'offline' | 'error' | 'stopped';

/** Where rows live. `rows`: in the engine, all loaded by the client. `blocks`: in a server-side row model. */
export type SyncMode = 'rows' | 'blocks';

export interface RejectedError {
  code: string;
  message: string;
  column?: string;
}

export interface ConflictInfo {
  key: string;
  column: string;
  /** The value the user tried to save. */
  value: WireScalar;
  /** The value the user saw before the edit. */
  before: WireScalar;
  current: { version: number; values: WireValues };
}

/** What to do when an edit meets a newer value: send it again, or ask. */
export type ConflictPolicy = 'last-write-wins' | 'ask';

/** The three values a resolver sees. All are wire values. */
export interface ConflictChoice {
  key: string;
  column: string;
  /** The value the user is saving. */
  mine: WireScalar;
  /** The value now on the server. */
  theirs: WireScalar;
  /** The value the user saw before editing. */
  base: WireScalar;
}

export type SyncEvent =
  | { type: 'status'; status: SyncStatus }
  /** A change made by someone else was applied. Own changes never raise this. */
  | { type: 'remote'; event: ChangeEvent }
  | { type: 'rejected'; operation: Operation; error: RejectedError; current?: { version: number; values: WireValues } }
  | { type: 'resync'; reason: 'expired' | 'ahead' }
  /** Rows held by a server-side row model are out of date. */
  | { type: 'invalidate' }
  | { type: 'error'; error: Error };

export interface SyncClientOptions<T = Record<string, unknown>> {
  transport: Transport;
  table: string;
  /** Needed in `rows` mode. In `blocks` mode it is only asked to refresh. */
  engine?: SyncEngine<T>;
  /** Default: `rows` when an engine is given, otherwise `blocks`. */
  mode?: SyncMode;
  /** One running client. Default: a random id. */
  clientId?: string;
  /** Row key for a new row. Default: a random UUID. */
  generateKey?: () => string;
  /**
   * Row data field that holds the key. Default `id`, which is what the server-side row
   * model reads. Pass null to leave it out.
   */
  rowIdField?: string | null;
  /**
   * What to do when the user commits over a value that changed meanwhile, or the server
   * answers `version_conflict`. `last-write-wins` (default) sends the edit again from the
   * latest version. `ask` calls `resolveConflict`. An undo or redo is never resent: it is
   * dropped and reported as `rejected`.
   */
  conflictPolicy?: ConflictPolicy;
  /** Needed for `ask`. Returns the value to keep, now or later. Theirs keeps the server value. */
  resolveConflict?: (choice: ConflictChoice) => WireScalar | Promise<WireScalar>;
  /**
   * Older and narrower than `conflictPolicy`. When given, it decides a `version_conflict`
   * from the server, and `conflictPolicy` still decides a commit over a held value.
   */
  onConflict?: (info: ConflictInfo) => 'discard' | 'overwrite';
  /** Milliseconds between polls when long polling is off. Default 2000. */
  pollIntervalMs?: number;
  /** Close and reconnect a push stream that is silent this long. Default 60000. */
  silenceTimeoutMs?: number;
  /** Tries to read a consistent set of blocks before giving up. Default 5. */
  maxLoadAttempts?: number;
  /**
   * In `blocks` mode, milliseconds to merge stale marks before one `invalidate` is raised. A steady
   * stream of adds then costs one refetch per window, not one per batch. 0 raises it at once. Default 100.
   */
  staleMergeMs?: number;
  /**
   * Keep unsent edits across a reload. `start` restores them, and the client takes the stored
   * client id, so read `clientId` after `start`. A restored edit never replaces a newer value:
   * it is reported as `rejected`, whatever `conflictPolicy` says. Default: kept in memory only.
   */
  storage?: SyncStorage;
  backoff?: BackoffOptions;
  timers?: Timers;
  random?: () => number;
}

interface MirrorRow {
  version: number;
  /** Confirmed values, or for a row not yet accepted, the values it was added with. */
  values: WireValues;
  pendingAdd: boolean;
  pendingRemove: boolean;
}

interface Inflight {
  mutationId: string;
  ops: Operation[];
  /** When it was first sent, in milliseconds since 1970. */
  sentAt: number;
  /** Fixed at the first send, so every resend carries the same id. */
  clientId?: string;
  /** Waiting for storage, which must hold the mutation before the server can. */
  saving?: boolean;
}

export interface ServerDataSourceOptions {
  blockSize?: number;
  maxCachedBlocks?: number;
  /**
   * Tell the server which rows are in view, when it has `features.viewport`, so it sends only the
   * changes those rows need. Blocks that leave the window are marked stale, because no change
   * reaches them, and fetch again when they are next in view. Ignored by a server without the feature.
   */
  viewport?: boolean;
  /** Milliseconds to wait for more blocks before the window is sent, with `viewport`. Default 50. */
  viewportDelayMs?: number;
}

let keyCounter = 0;
function randomId(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (c?.randomUUID) return c.randomUUID();
  keyCounter++;
  return `cg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}-${keyCounter}`;
}

function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if ((a === null || a === undefined) && (b === null || b === undefined)) return true;
  return false;
}

/** Events past a gap that a client keeps before it reads the table again. */
const MAX_HELD_EVENTS = 1000;

/** Removed keys a client remembers locally. */
const MAX_RETIRED_KEYS = 10_000;

/** A server keeps mutation results for 24 hours. A stored mutation near that age is not resent. */
const MAX_REPLAY_AGE_MS = 23 * 3600 * 1000;

function validTotal(n: unknown): n is number {
  return typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;
}

/** Copy fields as own data. A `__proto__` key from JSON is skipped, not allowed to replace the prototype. */
function copyFields(target: Record<string, unknown>, fields: Record<string, unknown>): void {
  for (const k of Object.keys(fields)) if (k !== '__proto__') target[k] = fields[k];
}

/**
 * Keeps a grid in step with a server that speaks docs/PROTOCOL.md.
 *
 * - Local edits go in through `applyLocalChanges` (cells) and `addRow`, `removeRow`,
 *   `moveRow` (rows). Each is shown at once and queued as an optimistic operation.
 * - One mutation is in flight at a time. Its operations are accepted or rejected one by one.
 *   A rejected operation is rolled back. A lost reply is resent with the same mutation id.
 * - Pushed changes arrive in `seq` order, each once. A gap triggers a catch-up over HTTP.
 *   A `reset` reloads the rows and puts pending values back on top.
 */
export class SyncClient<T = Record<string, unknown>> {
  /** Tells Vue never to wrap the client in a Proxy, which its private fields do not survive. */
  readonly __v_skip = true;
  #clientId: string;
  readonly table: string;
  readonly mode: SyncMode;

  private readonly transport: Transport;
  #adapter: EngineAdapter<T> | null;
  readonly #timers: Timers;
  readonly #idField: string | null;
  readonly #makeKey: () => string;
  readonly #onConflict?: (info: ConflictInfo) => 'discard' | 'overwrite';
  readonly #conflictPolicy: ConflictPolicy;
  readonly #resolveConflict?: (choice: ConflictChoice) => WireScalar | Promise<WireScalar>;
  /** Operations from undo and redo. They are never resent after a conflict. */
  readonly #undoOps = new WeakSet<Operation>();
  /** Pushed fields not yet shown, per row, with the version they came with. */
  readonly #external = new Map<string, { version: number; columns: Set<string> }>();
  #resolving = 0;
  readonly #pollIntervalMs: number;
  readonly #silenceTimeoutMs: number;
  readonly #maxLoadAttempts: number;
  readonly #sendBackoff: Backoff;
  readonly #followBackoff: Backoff;
  readonly #loadBackoff: Backoff;
  readonly #listeners = new Set<(e: SyncEvent) => void>();
  readonly #presenceListeners = new Set<(p: ServerPresence) => void>();

  #info: TableInfo | null = null;
  #status: SyncStatus = 'idle';
  #running = false;
  #paused = false;

  // Mirror of what the server holds, plus our own unconfirmed rows.
  private rows = new Map<string, MirrorRow>();
  /** Server order of the rows. `rows` mode only. */
  #order: string[] = [];
  #orderDirty = false;
  #lastSeq = 0;
  #ownMaxSeq = 0;
  private held = new Map<number, ChangeEvent>();
  #invalidateQueued = false;
  readonly #staleMergeMs: number;
  #staleTimer: unknown = null;
  /** Keys this client has removed or seen removed. It never adds one again. */
  private retired = new Set<string>();
  #unlisten: (() => void) | null = null;
  /** What the server-side row model last asked for, to decide which updates make blocks stale. */
  #view = {
    sort: new Set<string>(),
    filter: new Set<string>(),
    search: false,
    /** Group columns the server is grouping by, outermost first. Empty when it is not grouping. */
    group: [] as string[],
    /** Columns that group aggregates are computed from. */
    aggregated: new Set<string>(),
    /** The rows on show are a pivot, which any change to the table can alter. */
    pivot: false,
  };
  /** The window sent to the server with `viewport`, and what is waiting to be sent. */
  #vp = {
    on: false,
    delay: 50,
    blockSize: 100,
    sig: '',
    want: null as { start: number; end: number; query: Omit<ViewportWindow, 'startRow' | 'endRow'> } | null,
    sent: null as { first: number; last: number } | null,
    timer: null as unknown,
    gen: 0,
  };
  /** Group paths that pushed changes made stale, until the batch ends. */
  #groupStale: unknown[][] = [];
  #groupStaleAll = false;

  // Outbound.
  #queue: Operation[] = [];
  #inflight: Inflight | null = null;
  #sendTimer: unknown = null;
  #nextMutationId = 1;
  #nextTempKey = 1;
  #tempMap = new Map<string, string>();
  /** Applied operations whose change event has not come back yet. */
  #awaiting: Array<{ seq: number; key: string; column?: string; value?: WireScalar }> = [];
  #maxOps = Infinity;
  #idleWaiters: Array<{ resolve: () => void; reject: (err: Error) => void }> = [];

  // Storage. Null when there is none, or once another client has taken it over.
  #storage: SyncStorage | null;
  readonly #owner = randomId();
  #restored = false;
  /** What `load` gave at restore, which this client may overwrite. */
  #loaded: string | null = null;
  #saved: Promise<void> = Promise.resolve();
  #saveQueued = false;
  /** Operations that came out of storage. They are never resent after a conflict on their own. */
  readonly #restoredOps = new WeakSet<Operation>();

  // Inbound.
  #followGen = 0;
  #session: { sub: PushSubscription } | null = null;
  #watchdog: unknown = null;
  #reconnectTimer: unknown = null;
  #catchingUp = false;
  #resyncing = false;
  /** Goes up on every stop, so a load that was in flight knows it is out of date */
  #loadGen = 0;
  #wakers = new Set<() => void>();

  constructor(options: SyncClientOptions<T>) {
    this.transport = options.transport;
    this.table = options.table;
    this.mode = options.mode ?? (options.engine ? 'rows' : 'blocks');
    if (this.mode === 'rows' && !options.engine) {
      throw new Error('SyncClient in rows mode needs an engine');
    }
    this.#adapter = options.engine ? new EngineAdapter<T>(options.engine) : null;
    this.#clientId = options.clientId ?? randomId();
    this.#storage = options.storage ?? null;
    this.#makeKey = options.generateKey ?? randomId;
    this.#idField = options.rowIdField === undefined ? 'id' : options.rowIdField;
    this.#onConflict = options.onConflict;
    this.#conflictPolicy = options.conflictPolicy ?? 'last-write-wins';
    this.#resolveConflict = options.resolveConflict;
    if (this.#conflictPolicy === 'ask' && !this.#resolveConflict) {
      throw new Error('conflictPolicy "ask" needs resolveConflict');
    }
    this.#pollIntervalMs = options.pollIntervalMs ?? 2000;
    this.#silenceTimeoutMs = options.silenceTimeoutMs ?? 60_000;
    this.#maxLoadAttempts = options.maxLoadAttempts ?? 5;
    this.#staleMergeMs = Math.max(0, options.staleMergeMs ?? 100);
    this.#timers = options.timers ?? defaultTimers;
    this.#sendBackoff = new Backoff({ ...options.backoff, random: options.random ?? options.backoff?.random });
    this.#followBackoff = new Backoff({ ...options.backoff, random: options.random ?? options.backoff?.random });
    this.#loadBackoff = new Backoff({ ...options.backoff, random: options.random ?? options.backoff?.random });
  }

  // ==================== PUBLIC STATE ====================

  get clientId(): string {
    return this.#clientId;
  }

  get lastAppliedSeq(): number {
    return this.#lastSeq;
  }

  get currentStatus(): SyncStatus {
    return this.#status;
  }

  get tableInfo(): TableInfo | null {
    return this.#info;
  }

  /** Operations not yet accepted or rejected, sent or not. */
  get pendingCount(): number {
    return this.#queue.length + (this.#inflight?.ops.length ?? 0);
  }

  /** Presence pushed by the server on the change stream. Use it with `PresenceClient`. */
  onPresence(listener: (p: ServerPresence) => void): () => void {
    this.#presenceListeners.add(listener);
    return () => this.#presenceListeners.delete(listener);
  }

  subscribe(listener: (e: SyncEvent) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  // ==================== LIFECYCLE ====================

  /**
   * Fetch table information, load the rows (in `rows` mode), then follow changes.
   * Resolves once the first load has finished. Retries with backoff on a failed request.
   * Rejects on an error that a retry cannot fix, such as a missing table.
   */
  async start(): Promise<void> {
    if (this.#running) return;
    this.#running = true;
    this.#paused = false;
    if (this.#storage && !this.#restored) {
      const gen = this.#loadGen;
      await this.#restore(gen);
      if (gen !== this.#loadGen) return;
    }
    if (this.mode === 'rows' && this.#info) this.#reportRowsAddedWhileStopped();
    if (this.mode === 'rows' && !this.#unlisten) {
      this.#unlisten =this.#adapter!.onLocalRowChanges((e) => this.#onEngineRows(e));
    }
    try {
      if (!(await this.#load())) return;
    } catch (err) {
      this.#running = false;
      this.#unlisten?.();
      this.#unlisten = null;
      throw err;
    }
    if (!this.#running) return;
    for (const op of this.#allOps()) {
      if (this.#restoredOps.has(op)) this.#adapter?.markPending(op.key, op.op === 'set' ? op.column : undefined);
    }
    this.#startFollowing();
    this.#kick();
  }

  /**
   * Rows the engine gained while the client was stopped never reached `onEngineRows`, and the
   * next load replaces the engine's rows. Each is reported as `rejected` and not sent: a
   * restarted client may be far behind the server, or running for another session, and a
   * write that nobody asked for at restart time could re-create data that others removed.
   * The app can add the row again if it still wants it.
   */
  #reportRowsAddedWhileStopped(): void {
    const info = this.#info!;
    for (const key of this.#adapter!.keys()) {
      if (this.rows.has(key)) continue;
      const data = this.#adapter!.getData(key) ?? {};
      const values: Record<string, unknown> = {};
      for (const col of info.columns) if (col.key in data) values[col.key] = data[col.key];
      this.#emit({
        type: 'rejected',
        operation: { op: 'add', key, values: values as WireValues },
        error: { code: 'unknown_row', message: `Row ${key} was added while the client was stopped, so it was not sent` },
      });
    }
  }

  /** Stop following and sending. Pending operations are kept. `start` begins again. */
  stop(): void {
    this.#running = false;
    this.#loadGen++;
    this.#resyncing = false;
    this.#unlisten?.();
    this.#unlisten = null;
    this.#followGen++;
    this.#closeSession();
    if (this.#sendTimer !== null) {
      this.#timers.clearTimeout(this.#sendTimer);
      this.#sendTimer = null;
    }
    if (this.#reconnectTimer !== null) {
      this.#timers.clearTimeout(this.#reconnectTimer);
      this.#reconnectTimer = null;
    }
    this.#clearStaleTimer();
    for (const w of Array.from(this.#wakers)) w();
    const waiters = this.#idleWaiters;
    this.#idleWaiters = [];
    for (const w of waiters) w.reject(new Error('The client was stopped with operations still pending'));
    this.#setStatus('stopped');
  }

  /** Continue after an `unauthorized` error, once credentials are fixed. */
  resume(): void {
    if (!this.#paused) return;
    this.#paused = false;
    if (this.#running) {
      this.#startFollowing();
      this.#kick();
    }
  }

  /** Resolves when no operation is queued or in flight. Rejects if the client is stopped first. */
  flush(): Promise<void> {
    if (!this.#inflight && this.#queue.length === 0 && this.#resolving === 0) return Promise.resolve();
    return new Promise((resolve, reject) => this.#idleWaiters.push({ resolve, reject }));
  }

  // ==================== LOCAL EDITS ====================

  /**
   * Record cell edits that the grid has already shown. Wire this to `onCellValueChanged`:
   * it delivers `CellMutation[]` with `rowId`, `colKey`, `before` and `after`.
   * Edits to a row the client does not hold, or a column the table does not have, are
   * ignored. An edit to a column the server marks read-only is put back at once.
   *
   * Pass the `source` the grid gives. An `undo` delivers the original edit, so its
   * direction is turned round here. An undo or redo is sent with a version check and is
   * dropped, not resent, when someone else changed the cell.
   */
  applyLocalChanges(changes: CellMutation[], source?: string): void {
    const history = source === 'undo' || source === 'redo';
    for (let ch of changes) {
      if (source === 'undo') ch = { ...ch, before: ch.after, after: ch.before };
      const key = String(ch.rowId);
      const row = this.rows.get(key);
      if (!row) {
        if (this.mode === 'rows') {
          this.#emit({
            type: 'rejected',
            operation: { op: 'set', key, column: ch.colKey, value: null, before: null, baseVersion: 0 },
            error: { code: 'unknown_row', message: `Row ${key} is not held, so the edit was not sent` },
          });
        }
        continue;
      }
      const col = this.#info?.columns.find((c) => c.key === ch.colKey);
      if (this.#info && !col) continue;
      if (col && !col.editable) {
        this.#emit({
          type: 'rejected',
          operation: { op: 'set', key, column: col.key, value: null, before: null, baseVersion: row.version },
          error: { code: 'forbidden', message: `${col.key} is read-only`, column: col.key },
        });
        this.#refreshRow(key);
        continue;
      }
      const value = this.#toWire(col, ch.after);
      const before = this.#toWire(col, ch.before);
      const held = this.#adapter?.takeHeld(key, ch.colKey);
      if (held) {
        this.#commitOverHeld(key, ch.colKey, value, before, this.#toWire(col, held.value));
        continue;
      }
      if (sameValue(value, before)) continue;
      const op: Operation = { op: 'set', key, column: ch.colKey, value, before, baseVersion: row.version };
      if (history) this.#undoOps.add(op);
      this.#queue.push(op);
      this.#adapter?.markPending(key, ch.colKey);
    }
    this.#pump();
  }

  /**
   * Add a row now and send it. Returns its key. In `rows` mode the row is inserted straight
   * after `afterKey`: absent or unknown means the end, null the start. A table whose
   * `keyMode` is `server` gets a temporary key that is swapped for the real one in place.
   * A key this client has removed is never used again: asking for one throws.
   * A row added to the engine directly reaches the same place without this call.
   */
  addRow(values: Record<string, unknown>, options: { key?: string; afterKey?: string | null } = {}): string {
    const temporary = options.key === undefined && this.#info?.keyMode === 'server';
    let key: string;
    if (options.key !== undefined) {
      key = options.key;
      if (this.retired.has(key)) throw new Error(`The key ${key} was removed and cannot be used again`);
    } else if (temporary) {
      key = this.#tempKey();
    } else {
      key = this.#freshKey();
    }
    return this.#enqueueAdd(key, values, options.afterKey, temporary, true);
  }

  /** A second tab restores the same count, so with storage each instance marks its own keys. */
  #tempKey(): string {
    const n = this.#nextTempKey++;
    return this.#storage ? `tmp:${n}.${this.#owner}` : `tmp:${n}`;
  }

  #freshKey(): string {
    for (let i = 0; i < 100; i++) {
      const key = this.#makeKey();
      if (!this.retired.has(key) && !this.rows.has(key)) return key;
    }
    throw new Error('generateKey keeps returning keys that are taken or were removed');
  }

  #enqueueAdd(
    key: string,
    values: Record<string, unknown>,
    afterKey: string | null | undefined,
    temporary: boolean,
    insertInEngine: boolean
  ): string {
    const wire: WireValues = {};
    for (const [k, v] of Object.entries(values)) {
      if (k === this.#idField && !this.#info?.columns.some((c) => c.key === k)) continue;
      wire[k] = this.#toWire(this.#info?.columns.find((c) => c.key === k), v);
    }
    this.rows.set(key, { version: 1, values: wire, pendingAdd: true, pendingRemove: false });
    if (this.mode === 'rows' && insertInEngine) this.#adapter!.insert(key, this.#displayData(key), afterKey);
    const op: Operation = { op: 'add', key, values: { ...wire } };
    if (temporary) op.temporary = true;
    if (afterKey !== undefined) op.afterKey = afterKey;
    this.#queue.push(op);
    this.#adapter?.markPending(key);
    this.#pump();
    return key;
  }

  /**
   * Remember a removed key so this client never reuses it. The server keeps the authoritative
   * record and answers `duplicate_key` for a retired key, so this set is only an early local
   * check. It holds the newest MAX_RETIRED_KEYS keys. If the app reuses a key older than that,
   * the server rejects the add with `duplicate_key`, so a key is still never accepted twice.
   */
  private retire(key: string): void {
    this.retired.delete(key);
    this.retired.add(key);
    if (this.retired.size > MAX_RETIRED_KEYS) {
      this.retired.delete(this.retired.values().next().value as string);
    }
  }

  /**
   * Row adds, removes and moves made on the engine by the app or a row drag. The engine has
   * already applied them, so they are only recorded and sent. Changes this client makes
   * carry `SYNC_SOURCE` and never arrive here.
   */
  #onEngineRows(e: RowsChangedEvent<T>): void {
    if (!this.#running || !this.#info) return;
    for (const { row } of e.removed) this.removeRow(String(row.id));
    for (const { row, index } of e.added) {
      const afterKey = this.#adapter!.keyBefore(index);
      let key = String(row.id);
      if (this.rows.has(key) && !this.rows.get(key)!.pendingRemove) continue;
      const mode = this.#info.keyMode;
      let temporary = key.startsWith('tmp:');
      if (mode === 'server' && !temporary) {
        temporary = true;
        const tmp = this.#tempKey();
        this.#adapter!.replaceKey(key, tmp, this.#idField);
        key = tmp;
      }
      if (this.retired.has(key)) {
        this.#emit({
          type: 'rejected',
          operation: { op: 'add', key, values: {} },
          error: { code: 'duplicate_key', message: `The key ${key} was removed and cannot be used again` },
        });
        this.#adapter!.remove(key);
        continue;
      }
      const data = row.data as Record<string, unknown>;
      const values: Record<string, unknown> = {};
      for (const col of this.#info.columns) if (col.key in data) values[col.key] = data[col.key];
      this.#enqueueAdd(key, values, afterKey, temporary, false);
    }
    for (const m of e.moved) {
      // The engine already applied every step, so read the row's place in the final order.
      const after = this.#adapter!.keyBeforeKey(String(m.rowId));
      this.moveRow(String(m.rowId), after);
    }
  }

  /** Delete a row now and send it. Returns false when the client does not hold the row. */
  removeRow(rowId: string | number): boolean {
    const key = this.#realKey(String(rowId));
    const row = this.rows.get(key);
    if (!row || row.pendingRemove) return false;
    if (row.pendingAdd && this.#queue.some((o) => o.op === 'add' && o.key === key)) {
      // Never sent: forget it.
      this.#queue = this.#queue.filter((o) => o.key !== key);
      this.rows.delete(key);
      if (this.mode === 'rows') this.#adapter!.remove(key);
      void this.#save();
      this.#resolveIdle();
      return true;
    }
    const op: Operation = { op: 'remove', key };
    if (!this.#hasPending(key)) op.baseVersion = row.version;
    row.pendingRemove = true;
    this.retire(key);
    if (this.mode === 'rows') this.#adapter!.remove(key);
    this.#queue.push(op);
    this.#pump();
    return true;
  }

  /**
   * Move a row so it sits straight after `afterKey`, or first when null. This is the
   * `afterKey` of the protocol: the key of the row that will sit directly before it.
   */
  moveRow(rowId: string | number, afterKey: string | null): boolean {
    const key = this.#realKey(String(rowId));
    const row = this.rows.get(key);
    if (!row || row.pendingRemove) return false;
    const op: Operation = { op: 'move', key, afterKey };
    if (!this.#hasPending(key)) op.baseVersion = row.version;
    if (this.mode === 'rows') this.#adapter!.move(key, afterKey);
    this.#queue.push(op);
    this.#adapter?.markPending(key);
    this.#pump();
    return true;
  }

  // ==================== SERVER-SIDE ROW MODEL ====================

  /**
   * Hand the client the engine that uses `createServerDataSource()`. The engine needs the
   * data source to exist, so it cannot be passed in the options. Pushed updates then patch
   * loaded rows in place and changes that move rows mark its blocks stale. Blocks mode only.
   */
  attachEngine(engine: SyncEngine<T>): void {
    if (this.mode !== 'blocks') throw new Error('attachEngine is for blocks mode. Rows mode takes the engine in its options.');
    this.#adapter = new EngineAdapter<T>(engine);
  }

  /**
   * A data source for the engine's server-side row model. Blocks are fetched over the
   * transport. Rows get `id` set to the row key, unless `rowIdField` says otherwise, and
   * pending edits are laid over them. Add `serverSide: client.createServerDataSource()`
   * to the engine options, then call `attachEngine(engine)`. Without an engine, subscribe to
   * `invalidate` events to refresh.
   */
  createServerDataSource(options: ServerDataSourceOptions = {}): ServerDataSource<T> {
    const limit = this.#info?.limits.maxBlockSize ?? 100;
    const blockSize = Math.min(options.blockSize ?? 100, limit);
    this.#vp.on = options.viewport === true;
    this.#vp.delay = options.viewportDelayMs ?? 50;
    this.#vp.blockSize = blockSize;
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const client = this;
    return {
      blockSize,
      maxCachedBlocks: options.maxCachedBlocks,
      // Read when the grid asks, because the table information may arrive after the data source is made
      get pivot() {
        return client.#info?.features.pivot === true;
      },
      get pivotSubtotals() {
        return client.#info?.features.pivot === true && client.#info.features.pivotSubtotals === true;
      },
      getRows: async (request: ServerBlockRequest): Promise<ServerBlockResponse<T>> => {
        // Group only when the server says it can. Otherwise ask for flat rows and let the grid cope.
        const grouped = request.groupColumns.length > 0 && this.#info?.features.grouping === true;
        // A server answers 400 to an aggregate it cannot compute, so only send the ones it can
        const aggregates = grouped ? (request.aggregates ?? []).filter((a): a is typeof a & { fn: 'sum' | 'avg' | 'min' | 'max' | 'count' } => this.#canAggregate(String(a.colKey), a.fn)) : [];
        const filters = wireFilters(request, (key) => this.#adapter?.weekStartsOn(key));
        this.#view = {
          sort: new Set(request.sortModel.map((s) => String(s.colKey))),
          filter: new Set(filters.map((f) => f.colKey)),
          search: request.quickSearch.trim() !== '',
          group: grouped ? request.groupColumns.map(String) : [],
          aggregated: new Set(aggregates.map((a) => String(a.colKey))),
          pivot: false,
        };
        if (this.#vp.on) {
          if (request.pivot !== undefined) this.#clearWindow();
          else this.#watchWindow(request, filters);
        }
        this.#view.pivot = request.pivot !== undefined;
        const pivot = request.pivot;
        const res = await this.transport.getBlock({
          type: 'blockRequest',
          table: this.table,
          startRow: request.startRow,
          endRow: request.endRow,
          sortModel: request.sortModel.map((s) => ({
            colKey: s.colKey,
            direction: s.direction,
            ...(s.nullsPosition ? { nullsPosition: s.nullsPosition } : {}),
          })),
          filters,
          quickSearch: request.quickSearch,
          groupColumns: grouped ? request.groupColumns : [],
          ...(grouped ? { groupKeys: (request.groupKeys ?? []) as WireScalar[] } : {}),
          ...(aggregates.length > 0 ? { aggregates: aggregates.map((a) => ({ colKey: String(a.colKey), fn: a.fn })) } : {}),
          ...(pivot ? { pivot: this.#wirePivot(pivot) } : {}),
        });
        if (!validTotal(res.totalRows)) {
          throw new TransportError('bad_response', 'The server gave a row count that is not a whole number of 0 or more');
        }
        if (pivot) {
          if (!Array.isArray(res.pivotRows) || !Array.isArray(res.pivotColumns)) {
            throw new TransportError('bad_response', 'The server answered a pivot without pivotRows and pivotColumns');
          }
          return {
            rows: res.pivotRows as unknown as T[],
            totalRows: res.totalRows,
            ...(res.pivotGrandTotal ? { grandTotal: res.pivotGrandTotal } : {}),
            ...(pivot.rowSubtotals && Array.isArray(res.pivotSubtotalLevels) ? { pivotSubtotalLevels: res.pivotSubtotalLevels } : {}),
            pivotColumns: res.pivotColumns.map((c) => ({
              key: c.key,
              title: c.title,
              ...(c.groupHeader !== undefined ? { groupHeader: c.groupHeader } : {}),
              valueColumn: c.valueColumn,
              kind: c.kind,
              pivotValues: c.pivotValues,
            })),
          };
        }
        if (res.groups) {
          return {
            rows: [],
            totalRows: res.totalRows,
            groups: res.groups.map((g) => ({
              key: g.key,
              count: g.count,
              ...(g.aggregates ? { aggregates: { ...g.aggregates } } : {}),
            })),
          };
        }
        const out: T[] = [];
        for (const r of res.rows) {
          const held = this.rows.get(r.key);
          if (!held || r.version >= held.version) {
            this.rows.set(r.key, {
              version: r.version,
              values: { ...r.values },
              pendingAdd: false,
              pendingRemove: held?.pendingRemove ?? false,
            });
          }
          out.push(this.#displayData(r.key) as T);
        }
        return { rows: out, totalRows: res.totalRows };
      },
    };
  }

  // ==================== LOADING ====================

  /** Returns false when the client was stopped, or stopped and started again, before it finished. */
  async #load(): Promise<boolean> {
    const gen = this.#loadGen;
    this.#setStatus('loading');
    const backoff = this.#loadBackoff;
    for (;;) {
      try {
        const info = await this.transport.getTableInfo();
        if (gen !== this.#loadGen) return false;
        if (info.protocol !== PROTOCOL_VERSION) {
          throw new TransportError('unsupported_version', `Server speaks protocol ${info.protocol}`, { fatal: true });
        }
        if (!(info.limits.maxBlockSize >= 1 && info.limits.maxOperations >= 1)) {
          throw new TransportError('bad_response', 'The server gave limits below 1', { fatal: true });
        }
        this.#info = info;
        this.#maxOps = Math.min(this.#maxOps, info.limits.maxOperations);
        if (this.mode === 'rows') {
          if (!(await this.#loadAllRows(info, gen))) return false;
        } else {
          this.rows.clear();
          this.#lastSeq = info.seq;
          this.#invalidateNow();
        }
        this.held.clear();
        backoff.success();
        this.#followBackoff.success();
        this.#setStatus('live');
        return true;
      } catch (err) {
        if (gen !== this.#loadGen) return false;
        const e = toError(err);
        if (e instanceof TransportError && !e.retryable) {
          this.#fail(e);
          throw e;
        }
        this.#setStatus('offline');
        const delay = backoff.failure(e instanceof TransportError ? e.retryAfter : undefined);
        await this.#sleep(delay);
        if (gen !== this.#loadGen) return false;
      }
    }
  }

  async #loadAllRows(info: TableInfo, gen: number): Promise<boolean> {
    const size = info.limits.maxBlockSize;
    for (let attempt = 0; attempt < this.#maxLoadAttempts; attempt++) {
      const pages: BlockResponse[] = [];
      let total = Infinity;
      let seq = -1;
      let lowest = Infinity;
      let stable = true;
      for (let start = 0; start < total; start += size) {
        const res = await this.transport.getBlock({
          type: 'blockRequest',
          table: this.table,
          startRow: start,
          endRow: start + size,
          sortModel: [],
          filters: [],
          quickSearch: '',
          groupColumns: [],
        });
        if (gen !== this.#loadGen) return false;
        if (seq === -1) seq = res.seq;
        // Rows can shift between pages if the table changes while we read it.
        if (res.seq !== seq) {
          stable = false;
          break;
        }
        if (!validTotal(res.totalRows) || res.rows.length !== Math.min(size, res.totalRows - start)) {
          throw new TransportError('bad_response', 'The server gave a row count its pages do not match');
        }
        total = res.totalRows;
        lowest = Math.min(lowest, res.seq);
        pages.push(res);
      }
      if (!stable) continue;
      // Follow from the lowest seq among the pages kept. Replaying older events is harmless.
      this.#installRows(pages, lowest);
      return true;
    }
    throw new TransportError('unavailable', 'The table kept changing while it was being loaded');
  }

  /** Replace what we hold with a fresh read, then put pending work back on top. */
  #installRows(pages: BlockResponse[], seq: number): void {
    const old = this.rows;
    const next = new Map<string, MirrorRow>();
    const order: string[] = [];
    // A remove that was answered `unknown_row` leaves its flag set until the remove event
    // comes. A reload ends that wait, and after a fixture reset the row is back.
    const removing = new Set<string>();
    for (const op of this.#allOps()) if (op.op === 'remove') removing.add(op.key);
    for (const page of pages) {
      for (const r of page.rows) {
        next.set(r.key, {
          version: r.version,
          values: { ...r.values },
          pendingAdd: false,
          pendingRemove: removing.has(r.key) && (old.get(r.key)?.pendingRemove ?? false),
        });
        order.push(r.key);
      }
    }
    // A row we added that the server has not answered for yet stays. One it has answered for
    // arrives with its change event, or is already in the read.
    const unanswered = new Set<string>();
    for (const op of this.#allOps()) if (op.op === 'add') unanswered.add(op.key);
    for (const [key, row] of old) {
      if (row.pendingAdd && !next.has(key) && unanswered.has(key)) next.set(key, row);
    }
    this.rows = next;
    this.#order = order;
    this.#lastSeq = seq;
    this.#awaiting = this.#awaiting.filter((a) => a.seq > seq);
    this.#orderDirty = false;
    const keys = this.#displayKeys();
    this.#adapter!.replaceAll(keys.map((key) => ({ key, data: this.#displayData(key) })));
  }

  // ==================== OUTBOUND ====================

  /** Send what is waiting, resending an unanswered mutation first. */
  #kick(): void {
    if (this.#inflight && this.#sendTimer === null) this.#send();
    else this.#pump();
  }

  #pump(): void {
    void this.#save();
    if (!this.#running || this.#paused || !this.#info) return;
    if (this.#inflight) return;
    if (this.#queue.length === 0) {
      this.#resolveIdle();
      return;
    }
    const n = Math.max(1, Math.min(this.#queue.length, this.#maxOps));
    const ops = this.#queue.splice(0, n);
    // Stored ids can be stale, or shared with a second tab, so each instance marks its own
    const count = this.#nextMutationId++;
    const mutationId = this.#storage ? `${count}.${this.#owner}` : String(count);
    const inflight: Inflight = { mutationId, ops, sentAt: Date.now() };
    this.#inflight = inflight;
    if (!this.#storage) {
      this.#send();
      return;
    }
    inflight.saving = true;
    void this.#save().then(() => {
      inflight.saving = false;
      if (this.#inflight === inflight && this.#running) this.#send();
    });
  }

  #send(): void {
    const inflight = this.#inflight;
    if (!inflight || inflight.saving || this.#paused) return;
    if (this.#storage && Date.now() - inflight.sentAt > MAX_REPLAY_AGE_MS) {
      this.#giveUp(inflight);
      return;
    }
    const mutation: Mutation = {
      type: 'mutation',
      table: this.table,
      clientId: (inflight.clientId ??= this.clientId),
      mutationId: inflight.mutationId,
      operations: inflight.ops,
    };
    this.transport.sendMutation(mutation).then(
      (res) => {
        if (this.#inflight !== inflight) return;
        if (res.mutationId !== inflight.mutationId || !Array.isArray(res.results)) {
          this.#onSendError(inflight, new TransportError('bad_response', 'Unexpected mutation reply', { status: 200 }));
          return;
        }
        this.#sendBackoff.success();
        this.#processResult(inflight, res);
      },
      (err) => {
        if (this.#inflight !== inflight) return;
        this.#onSendError(inflight, toError(err));
      }
    );
  }

  // ==================== STORAGE ====================

  /** Take the stored queue. Called once, before the first load. */
  async #restore(gen: number): Promise<void> {
    let data: string | null;
    try {
      data = (await this.#storage!.load()) ?? null;
    } catch (err) {
      // Leave what is stored unread and untouched, for the next reload
      this.#emit({ type: 'error', error: toError(err) });
      this.#storage = null;
      return;
    }
    if (gen !== this.#loadGen || this.#restored) return;
    this.#restored = true;
    this.#loaded = data;
    if (data !== null) {
      const state = decodeState(data);
      if (!state) this.#emit({ type: 'error', error: new Error('The stored queue could not be read and is replaced') });
      else if (state.table !== this.table) this.#detach(`The stored queue belongs to table ${state.table}`);
      else this.#adopt(state);
    }
    void this.#save();
  }

  /**
   * Put a stored queue ahead of anything queued since. The rows may have changed a lot since
   * it was written, so a restored edit must pass the server's check on what the user saw:
   * - a `set` goes with `baseVersion` 0, which leaves only `before` to decide;
   * - a `remove` or `move` with no version check is reported and not sent;
   * - the mutation in flight goes again unchanged, or not at all when it is too old to replay.
   */
  #adopt(state: StoredState): void {
    this.#clientId = state.clientId;
    this.#nextMutationId = Math.max(this.#nextMutationId, state.nextMutationId);
    const revive = ({ undo, ...op }: StoredOp): Operation => {
      this.#restoredOps.add(op);
      if (undo) this.#undoOps.add(op);
      return op;
    };
    const sent = state.inflight;
    const expired = sent !== null && Date.now() - sent.sentAt > MAX_REPLAY_AGE_MS;
    const inflight = sent && !expired ? { ...sent, ops: sent.ops.map(revive) } : null;
    const stored = state.queue.map(revive);
    const added = new Set<string>();
    for (const op of [...(inflight?.ops ?? []), ...stored]) if (op.op === 'add') added.add(op.key);
    const unchecked: Operation[] = [];
    const queue = stored.filter((op) => {
      // A row this queue adds is our own, so its later operations stay as they were
      if (added.has(op.key) || op.op === 'add') return true;
      if (op.op === 'set') op.baseVersion = 0;
      else if (op.baseVersion === undefined) {
        unchecked.push(op);
        return false;
      }
      return true;
    });
    this.#inflight = inflight;
    this.#queue = [...queue, ...this.#queue];
    // Stand in for the rows until the load, which keeps these marks
    for (const op of this.#allOps()) {
      if (op.op === 'add') {
        this.rows.set(op.key, { version: 1, values: { ...op.values }, pendingAdd: true, pendingRemove: false });
      } else if (op.op === 'remove') {
        const row = this.rows.get(op.key) ?? { version: 0, values: {}, pendingAdd: false, pendingRemove: true };
        row.pendingRemove = true;
        this.rows.set(op.key, row);
        this.retire(op.key);
      }
    }
    if (expired) this.#reportUnconfirmed(sent.ops);
    for (const operation of unchecked) {
      this.#emit({
        type: 'rejected',
        operation,
        error: { code: 'version_conflict', message: `Row ${operation.key} may have changed, so the stored ${operation.op} was not sent` },
      });
    }
  }

  #reportUnconfirmed(ops: Operation[]): void {
    for (const operation of ops) {
      this.#emit({
        type: 'rejected',
        operation,
        error: { code: 'unconfirmed', message: 'Sent too long ago to send again. The server may or may not have it' },
      });
    }
  }

  /** The mutation in flight is too old to replay. Drop it and read what the server has. */
  #giveUp(inflight: Inflight): void {
    this.#inflight = null;
    for (const op of inflight.ops) {
      const row = this.rows.get(op.key);
      if (row && op.op === 'remove') row.pendingRemove = false;
      this.#adapter?.reject(op.key, { code: 'unconfirmed', message: 'Not confirmed' }, op.op === 'set' ? op.column : undefined);
    }
    this.#reportUnconfirmed(inflight.ops);
    void this.#resync({ type: 'reset', table: this.table, reason: 'expired', seq: this.#lastSeq });
    this.#pump();
  }

  /** Save the state as it is when the write runs. Writes run one at a time. */
  #save(): Promise<void> {
    if (!this.#storage || !this.#restored) return Promise.resolve();
    if (!this.#saveQueued) {
      this.#saveQueued = true;
      this.#saved = this.#saved.then(() => {
        this.#saveQueued = false;
        return this.#write();
      });
    }
    return this.#saved;
  }

  async #write(): Promise<void> {
    const storage = this.#storage;
    if (!storage) return;
    try {
      const data = (await storage.load()) ?? null;
      const owner = data === null || data === this.#loaded ? null : (decodeState(data)?.owner ?? null);
      if (owner !== null && owner !== this.#owner) {
        this.#detach('Another client is using the stored queue');
        return;
      }
      await storage.save(this.#snapshot());
      this.#loaded = null;
    } catch (err) {
      this.#emit({ type: 'error', error: toError(err) });
      // An old copy could send edits the server already has, which is worse than none
      try {
        await storage.clear();
      } catch {
        // Already reported
      }
    }
  }

  #snapshot(): string {
    const store = (op: Operation): StoredOp => (this.#undoOps.has(op) ? { ...op, undo: true } : op);
    const f = this.#inflight;
    return encodeState({
      table: this.table,
      owner: this.#owner,
      clientId: this.clientId,
      nextMutationId: this.#nextMutationId,
      inflight: f && { mutationId: f.mutationId, clientId: f.clientId ?? this.clientId, sentAt: f.sentAt, ops: f.ops.map(store) },
      queue: this.#queue.map(store),
    });
  }

  /**
   * Stop using storage. The edits in memory are still sent, under a new client id, so this
   * client and the one that took over do not take each other's changes for their own.
   */
  #detach(message: string): void {
    this.#storage = null;
    this.#clientId = randomId();
    this.#emit({ type: 'error', error: new Error(`${message}. This client no longer saves its edits`) });
  }

  #onSendError(inflight: Inflight, err: Error): void {
    if (!(err instanceof TransportError)) {
      this.#failInflight(inflight, err);
      return;
    }
    if (err.code === 'closed' && !this.#running) return;
    if (err.code === 'too_large' && inflight.ops.length > 1) {
      // Nothing was stored for a refused envelope, so a smaller mutation gets a new id.
      this.#maxOps = Math.max(1, Math.floor(inflight.ops.length / 2));
      this.#queue.unshift(...inflight.ops);
      this.#inflight = null;
      this.#pump();
      return;
    }
    if (err.code === 'unauthorized') {
      this.#paused = true;
      this.#fail(err);
      return;
    }
    if (err.retryable) {
      this.#setStatus('offline');
      const delay = this.#sendBackoff.failure(err.retryAfter);
      this.#sendTimer = this.#timers.setTimeout(() => {
        this.#sendTimer = null;
        if (this.#inflight === inflight) this.#send();
      }, delay);
      return;
    }
    this.#failInflight(inflight, err);
  }

  /** The whole request failed for a reason a resend cannot fix. Roll every operation back. */
  #failInflight(inflight: Inflight, err: Error): void {
    this.#emit({ type: 'error', error: err });
    const code = err instanceof TransportError ? err.code : 'bad_request';
    const results: OperationResult[] = inflight.ops.map((op, index) => ({
      index,
      op: op.op,
      status: 'rejected',
      key: op.key,
      error: { code: code === 'forbidden' ? 'forbidden' : 'bad_request', message: err.message },
    }));
    this.#processResult(inflight, {
      type: 'mutationResult',
      table: this.table,
      clientId: this.clientId,
      mutationId: inflight.mutationId,
      seq: null,
      results,
    });
  }

  #processResult(inflight: Inflight, res: MutationResult): void {
    if (res.seq !== null && res.seq > this.#ownMaxSeq) this.#ownMaxSeq = res.seq;
    const touched = new Set<string>();
    inflight.ops.forEach((op, i) => {
      const r = res.results[i];
      if (r && r.status === 'applied') {
        this.#onApplied(op, r, res.seq, touched);
      } else {
        const result: OperationResult = r ?? {
          index: i,
          op: op.op,
          status: 'rejected',
          key: op.key,
          error: { code: 'bad_request', message: 'The server sent no result for this operation' },
        };
        this.#onRejected(op, result, touched);
      }
    });
    this.#setStatus('live');
    this.#inflight = null;
    for (const key of touched) this.#refreshRow(key);
    this.#settleOrder();
    this.#flushInvalidate();
    this.#pump();
  }

  /**
   * An applied result tells us the operation worked and what the server stored. It does
   * not move the confirmed state: other clients' changes may sit between our last applied
   * seq and this one, and confirmed state only moves in seq order. Until our own change
   * event comes back, the stored value is kept in `awaiting` so the cell does not flicker.
   */
  #onApplied(op: Operation, r: OperationResult, seq: number | null, touched: Set<string>): void {
    if (op.op === 'add' && r.tempKey !== undefined && r.tempKey !== r.key) this.#replaceKey(r.tempKey, r.key);
    const key = this.#realKey(r.key);
    this.#confirmOp(op, key, r.tempKey);
    const row = this.rows.get(key);
    const awaitEvent = seq !== null && seq > this.#lastSeq;
    switch (op.op) {
      case 'set':
        if (awaitEvent) this.#awaiting.push({ seq, key, column: op.column, value: r.value !== undefined ? r.value : op.value });
        break;
      case 'add':
        if (!awaitEvent && row && row.pendingAdd) {
          // A reload already read past this change and did not find the row, so it is gone.
          this.rows.delete(key);
          if (this.mode === 'rows') this.#adapter!.remove(key);
          break;
        }
        if (row && row.pendingAdd && r.values) row.values = { ...r.values };
        if (awaitEvent) this.#awaiting.push({ seq, key });
        if (this.mode === 'rows') this.#orderDirty = true;
        else this.#invalidateQueued = true;
        break;
      case 'remove':
      case 'move':
        if (awaitEvent) this.#awaiting.push({ seq, key });
        if (this.mode === 'rows') this.#orderDirty = true;
        else if (op.op === 'remove' || this.#view.sort.size === 0) this.#invalidateQueued = true;
        break;
    }
    touched.add(key);
  }

  /** Send `value` again against the confirmed value and version. */
  #resend(key: string, column: string, value: WireScalar, front: boolean): void {
    const row = this.rows.get(key);
    if (!row) return;
    const op: Operation = { op: 'set', key, column, value, before: row.values[column] ?? null, baseVersion: row.version };
    if (front) this.#queue.unshift(op);
    else this.#queue.push(op);
    this.#adapter?.markPending(key, column);
  }

  /** Apply the policy to an edit that meets a newer value. */
  #decide(choice: ConflictChoice, front: boolean): void {
    const keep = (value: WireScalar): void => {
      const row = this.rows.get(choice.key);
      if (!row) return;
      if (sameValue(value, row.values[choice.column])) {
        // Theirs stays. Show it in place of the edit.
        this.#refreshRow(choice.key);
      } else {
        this.#resend(choice.key, choice.column, this.#toWire(this.#columnOf(choice.column), value), front);
      }
    };
    if (this.#conflictPolicy === 'last-write-wins') {
      keep(choice.mine);
      return;
    }
    let answer: WireScalar | Promise<WireScalar>;
    try {
      answer = this.#resolveConflict!(choice);
    } catch (err) {
      this.#emit({ type: 'error', error: toError(err) });
      keep(choice.theirs);
      return;
    }
    if (!(answer instanceof Promise)) {
      keep(answer);
      return;
    }
    this.#resolving++;
    answer.then(
      (value) => {
        this.#resolving--;
        keep(value);
        this.#pump();
      },
      (err) => {
        this.#resolving--;
        this.#emit({ type: 'error', error: toError(err) });
        keep(choice.theirs);
        this.#pump();
      }
    );
  }

  #columnOf(column: string): TableColumn | undefined {
    return this.#info?.columns.find((c) => c.key === column);
  }

  /**
   * The user committed a cell whose editor was open while someone else changed it. The
   * mirror already holds their value and version, so the edit is judged against those.
   */
  #commitOverHeld(key: string, column: string, mine: WireScalar, base: WireScalar, theirs: WireScalar): void {
    this.#decide({ key, column, mine, theirs, base }, false);
    this.#pump();
  }

  /** An operation was accepted. Clear its pending mark unless a later one for the same target is queued. */
  #confirmOp(op: Operation, key: string, tempKey?: string): void {
    if (!this.#adapter) return;
    const column = op.op === 'set' ? op.column : undefined;
    const waiting = this.#queue.some(
      (q) => q.key === key && (column === undefined ? q.op !== 'set' : q.op === 'set' && q.column === column)
    );
    if (waiting) return;
    this.#adapter.confirm(key, column);
    if (tempKey !== undefined && tempKey !== key) this.#adapter.confirm(tempKey, column);
  }

  #onRejected(op: Operation, r: OperationResult, touched: Set<string>): void {
    const error: RejectedError = r.error
      ? { code: r.error.code, message: r.error.message, column: r.error.column }
      : { code: 'bad_request', message: 'Rejected' };
    const key = this.#realKey(r.key);
    const row = this.rows.get(key);
    if (r.current && row && r.current.version > row.version) {
      // A snapshot of the row at that version covers every event up to it for this row.
      row.version = r.current.version;
      row.values = { ...row.values, ...r.current.values };
    }
    this.#emit({ type: 'rejected', operation: op, error, current: r.current });
    if (this.mode === 'blocks') this.#invalidateQueued = true;
    this.#adapter?.reject(key, { code: error.code, message: error.message }, op.op === 'set' ? op.column : undefined);

    switch (op.op) {
      case 'set': {
        // `unknown_row` leaves the row alone: if it is gone, its remove event is on the way.
        if (!row) break;
        // Edits queued behind this one assumed it would work. Re-base them on what is confirmed.
        for (const q of this.#queue) {
          if (q.op !== 'set' || q.key !== key || q.column !== op.column) continue;
          // A restored edit is re-based only when nobody else has changed the cell
          if (!this.#restoredOps.has(q) || sameValue(row.values[op.column], op.before)) q.before = row.values[op.column] ?? null;
        }
        if (error.code === 'version_conflict' && r.current && !this.#undoOps.has(op)) {
          if (this.#onConflict) {
            const choice = this.#onConflict({
              key,
              column: op.column,
              value: op.value,
              before: op.before,
              current: r.current,
            });
            if (choice === 'overwrite') this.#resend(key, op.column, op.value, true);
          } else if (!this.#restoredOps.has(op) || this.#conflictPolicy === 'ask') {
            this.#decide(
              { key, column: op.column, mine: op.value, theirs: row.values[op.column] ?? null, base: op.before },
              true
            );
          }
        }
        break;
      }
      case 'add':
        if (row?.pendingAdd) {
          this.rows.delete(key);
          if (this.mode === 'rows') this.#adapter!.remove(key);
          this.#queue = this.#queue.filter((q) => q.key !== key);
        }
        break;
      case 'remove':
        if (error.code !== 'unknown_row' && row) {
          row.pendingRemove = false;
          if (this.mode === 'rows' && !this.#adapter!.has(key)) {
            this.#adapter!.insert(key, this.#displayData(key), undefined);
          }
          this.#orderDirty = true;
        }
        break;
      case 'move':
        this.#orderDirty = true;
        break;
    }
    touched.add(key);
  }

  // ==================== INBOUND: FOLLOWING ====================

  #startFollowing(): void {
    if (!this.#running || this.#paused) return;
    this.#followGen++;
    this.#closeSession();
    const gen = this.#followGen;
    if (this.transport.subscribe) this.#connect(gen);
    else void this.#pollLoop(gen);
  }

  async #pollLoop(gen: number): Promise<void> {
    while (gen === this.#followGen && this.#running) {
      const info = this.#info!;
      const wait = info.features.longPoll ? info.limits.maxWait : 0;
      try {
        const reply = await this.transport.getChanges(this.#lastSeq, this.#vp.on && this.#info?.features.viewport === true ? { wait, clientId: this.clientId } : { wait });
        if (gen !== this.#followGen) return;
        this.#followBackoff.success();
        this.#setStatus('live');
        if (reply.type === 'reset') {
          await this.#resync(reply);
          return;
        }
        this.#applyReply(reply);
        if (reply.hasMore) continue;
        // An empty reply with long polling on should have been held by the server. If a proxy
        // answers at once instead, pause anyway so the loop cannot spin.
        if (wait === 0 || reply.events.length === 0) await this.#sleep(wait === 0 ? this.#pollIntervalMs : 1000);
      } catch (err) {
        if (gen !== this.#followGen) return;
        const e = toError(err);
        if (this.#isFollowFatal(e)) return;
        this.#setStatus('offline');
        await this.#sleep(this.#followBackoff.failure(e instanceof TransportError ? e.retryAfter : undefined));
      }
    }
  }

  #connect(gen: number): void {
    if (gen !== this.#followGen || !this.#running) return;
    const token = {} as { sub: PushSubscription };
    const current = () => this.#session === token && gen === this.#followGen;
    this.#session = token;
    // Armed before the stream opens, so one that never opens is retried too
    this.#armWatchdog(gen, token);
    try {
      token.sub = this.transport.subscribe!(
        this.#lastSeq,
        {
          onOpen: () => {
            if (!current()) return;
            this.#followBackoff.success();
            this.#setStatus('live');
            this.#armWatchdog(gen, token);
          },
          onChange: (ev) => {
            if (!current()) return;
            this.#armWatchdog(gen, token);
            this.#followBackoff.success();
            this.#receive(ev);
            this.#afterBatch();
          },
          onPresence: (p) => {
            if (!current()) return;
            for (const fn of [...this.#presenceListeners]) fn(p);
          },
          onReset: (reset) => {
            if (!current()) return;
            this.#closeSession();
            void this.#resync(reset);
          },
          onHeartbeat: (seq) => {
            if (!current()) return;
            this.#armWatchdog(gen, token);
            if (seq > this.#lastSeq) void this.#catchUp(gen);
          },
          onClose: (err) => {
            if (!current()) return;
            this.#closeSession();
            this.#reconnect(gen, err);
          },
        },
        { clientId: this.clientId, viewport: this.#info?.features.viewport === true }
      );
    } catch (err) {
      this.#closeSession();
      this.#fail(toError(err));
    }
  }

  #reconnect(gen: number, err?: TransportError): void {
    if (err && this.#isFollowFatal(err)) return;
    this.#setStatus('offline');
    const delay = this.#followBackoff.failure(err?.retryAfter);
    this.#reconnectTimer = this.#timers.setTimeout(() => {
      this.#reconnectTimer = null;
      this.#connect(gen);
    }, delay);
  }

  #armWatchdog(gen: number, token: { sub: PushSubscription }): void {
    if (this.#watchdog !== null) this.#timers.clearTimeout(this.#watchdog);
    this.#watchdog = this.#timers.setTimeout(() => {
      this.#watchdog = null;
      if (this.#session !== token || gen !== this.#followGen) return;
      this.#closeSession();
      this.#reconnect(gen, new TransportError('timeout', 'The change stream went silent'));
    }, this.#silenceTimeoutMs);
  }

  #closeSession(): void {
    if (this.#watchdog !== null) {
      this.#timers.clearTimeout(this.#watchdog);
      this.#watchdog = null;
    }
    const s = this.#session;
    this.#session = null;
    s?.sub?.close();
  }

  /** Returns true when following cannot continue without help. */
  #isFollowFatal(err: Error): boolean {
    if (!(err instanceof TransportError)) return false;
    if (err.code === 'unauthorized') {
      this.#paused = true;
      this.#fail(err);
      return true;
    }
    if (!err.retryable) {
      this.#fail(err);
      return true;
    }
    return false;
  }

  /** Ask for the changes after `lastSeq` over HTTP, as many rounds as it takes. */
  async #catchUp(gen: number): Promise<void> {
    if (this.#catchingUp) return;
    this.#catchingUp = true;
    try {
      for (;;) {
        const reply = await this.transport.getChanges(this.#lastSeq, { wait: 0 });
        if (gen !== this.#followGen) return;
        if (reply.type === 'reset') {
          this.#closeSession();
          await this.#resync(reply);
          return;
        }
        this.#applyReply(reply);
        if (!reply.hasMore) return;
      }
    } catch (err) {
      if (gen !== this.#followGen) return;
      // Let the stream reconnect from lastSeq: the server replays what we missed.
      const e = toError(err);
      if (this.#session) {
        this.#closeSession();
        this.#reconnect(gen, e instanceof TransportError ? e : undefined);
      }
    } finally {
      this.#catchingUp = false;
    }
  }

  #applyReply(reply: ChangesReply): void {
    for (const ev of reply.events) this.#receive(ev);
    this.#afterBatch();
  }

  /** Apply one change event in order, each exactly once. */
  #receive(ev: ChangeEvent): void {
    if (this.#resyncing) return;
    if (ev.seq <= this.#lastSeq) return;
    if (ev.seq > this.#lastSeq + 1) {
      if (!this.held.has(ev.seq) && this.held.size >= MAX_HELD_EVENTS) {
        // A server that runs this far ahead of the gap is not worth waiting for: read again
        void this.#resync({ type: 'reset', table: this.table, reason: 'expired', seq: this.#lastSeq } as ResetReply);
        return;
      }
      this.held.set(ev.seq, ev);
      void this.#catchUp(this.#followGen);
      return;
    }
    this.#applyEvent(ev);
    this.#lastSeq = ev.seq;
    for (;;) {
      const nextEv = this.held.get(this.#lastSeq + 1);
      if (!nextEv) break;
      this.held.delete(nextEv.seq);
      this.#applyEvent(nextEv);
      this.#lastSeq = nextEv.seq;
    }
    this.#pruneAwaiting();
    for (const seq of Array.from(this.held.keys())) if (seq <= this.#lastSeq) this.held.delete(seq);
  }

  #afterBatch(): void {
    this.#settleOrder();
    this.#flushInvalidate();
  }

  #flushInvalidate(): void {
    if (this.#invalidateQueued && this.mode === 'blocks' && this.#staleMergeMs > 0) {
      // Later marks inside the window join this one
      this.#invalidateQueued = false;
      this.#staleTimer ??= this.#timers.setTimeout(() => {
        this.#staleTimer = null;
        this.#groupStale = [];
        this.#groupStaleAll = false;
        this.#staleNow();
      }, this.#staleMergeMs);
    } else if (this.#invalidateQueued) {
      this.#invalidateQueued = false;
      this.#groupStale = [];
      this.#groupStaleAll = false;
      this.#staleNow();
    } else if (this.#groupStaleAll || this.#groupStale.length > 0) {
      const paths = this.#groupStaleAll ? undefined : this.#groupStale;
      this.#groupStale = [];
      this.#groupStaleAll = false;
      this.#adapter?.markGroupsStale(paths);
      this.#emit({ type: 'invalidate' });
    }
  }

  #pruneAwaiting(): void {
    if (this.#awaiting.length === 0) return;
    const keys = new Set<string>();
    this.#awaiting = this.#awaiting.filter((a) => {
      if (a.seq > this.#lastSeq) return true;
      keys.add(a.key);
      return false;
    });
    for (const k of keys) this.#refreshRow(k);
  }

  async #resync(reset: ResetReply): Promise<void> {
    if (this.#resyncing) return;
    this.#resyncing = true;
    this.#followGen++;
    this.#closeSession();
    this.held.clear();
    if (reset.reason === 'ahead') this.#ownMaxSeq = 0;
    this.#emit({ type: 'resync', reason: reset.reason });
    try {
      // Stopped meanwhile: `stop` has already cleared the flag, and a new start may have begun
      if (!(await this.#load())) return;
    } catch {
      this.#resyncing = false;
      return;
    }
    this.#resyncing = false;
    this.#startFollowing();
    this.#settleOrder();
  }

  // ==================== INBOUND: APPLYING ====================

  #applyEvent(ev: ChangeEvent): void {
    const own = ev.clientId === this.clientId || ev.clientId === this.#inflight?.clientId;
    const touched = new Set<string>();
    // An add or move anchored on an unknown row that a later entry adds waits for that row. Later entries
    // for a key that is waiting queue behind it, so they never run before the row is placed.
    const later = new Set<string>();
    for (const e of ev.entries) if (e.kind === 'add' || e.kind === 'move') later.add(e.key);
    const order = new Map<ChangeEntry, number>();
    ev.entries.forEach((e, i) => order.set(e, i));
    const waiting = new Map<string, ChangeEntry[]>();
    const waitingKeys = new Set<string>();
    const hold = (blocker: string, entry: ChangeEntry): void => {
      waitingKeys.add(entry.key);
      const list = waiting.get(blocker);
      if (list) list.push(entry);
      else waiting.set(blocker, [entry]);
    };
    const apply = (entry: ChangeEntry, released = false): void => {
      // Behind an earlier entry for the same key that is still waiting
      if (!released && waitingKeys.has(entry.key)) {
        hold(entry.key, entry);
        return;
      }
      const anchor = entry.kind === 'add' || entry.kind === 'move' ? entry.afterKey : null;
      if (anchor !== null && anchor !== entry.key && later.has(anchor) && !this.rows.has(anchor)) {
        hold(anchor, entry);
        return;
      }
      this.#applyEntry(entry, own, touched);
      if (entry.kind === 'add' || entry.kind === 'move') {
        const key = entry.key;
        later.delete(key);
        // This key is placed: entries queued behind it, and rows anchored on it, can go now
        waitingKeys.delete(key);
        const held = waiting.get(key);
        waiting.delete(key);
        // An entry of another key here is the first one of its key that waited, so it skips the queue check
        if (held) for (const w of held) apply(w, w.key !== key);
      }
    };
    for (const entry of ev.entries) apply(entry);
    // A cycle or a missing anchor leaves entries waiting. They go in the order they arrived.
    const leftover: ChangeEntry[] = [];
    for (const list of waiting.values()) leftover.push(...list);
    leftover.sort((a, b) => order.get(a)! - order.get(b)!);
    for (const w of leftover) this.#applyEntry(w, own, touched);
    for (const key of touched) this.#refreshRow(key);
    // The server held back changes outside the window and says what the window shows has moved
    if (ev.shifted === true && this.mode === 'blocks') this.#invalidateQueued = true;
    if (!own && ev.entries.length > 0) this.#emit({ type: 'remote', event: ev });
  }

  #applyEntry(entry: ChangeEntry, own: boolean, touched: Set<string>): void {
    if (this.mode === 'blocks') {
      this.#applyEntryToBlocks(entry, own);
      return;
    }
    const structuralBusy = this.#structuralPending();
    switch (entry.kind) {
      case 'add': {
        if (own && entry.tempKey !== undefined && entry.tempKey !== entry.key) {
          this.#replaceKey(entry.tempKey, entry.key);
        }
        const row = this.rows.get(entry.key);
        if (row && !row.pendingAdd && row.version >= entry.version) break;
        if (row) {
          row.values = { ...entry.values };
          row.version = entry.version;
          row.pendingAdd = false;
        } else {
          this.rows.set(entry.key, {
            version: entry.version,
            values: { ...entry.values },
            pendingAdd: false,
            pendingRemove: false,
          });
        }
        this.#placeInOrder(entry.key, entry.afterKey);
        const held = this.rows.get(entry.key)!;
        if (!held.pendingRemove) this.#adapter!.insert(entry.key, this.#displayData(entry.key), entry.afterKey);
        if (own || structuralBusy) this.#orderDirty = true;
        touched.add(entry.key);
        break;
      }
      case 'update': {
        const row = this.rows.get(entry.key);
        if (!row || entry.version <= row.version) break;
        row.version = entry.version;
        copyFields(row.values, entry.fields);
        if (!own) {
          const ext = this.#external.get(entry.key) ?? { version: entry.version, columns: new Set<string>() };
          ext.version = entry.version;
          for (const c of Object.keys(entry.fields)) ext.columns.add(c);
          this.#external.set(entry.key, ext);
        }
        touched.add(entry.key);
        break;
      }
      case 'remove': {
        const i = this.#order.indexOf(entry.key);
        if (i >= 0) this.#order.splice(i, 1);
        this.retire(entry.key);
        if (this.rows.delete(entry.key)) this.#adapter!.remove(entry.key);
        if (own || structuralBusy) this.#orderDirty = true;
        break;
      }
      case 'move': {
        const row = this.rows.get(entry.key);
        if (!row) break;
        if (entry.version > row.version) row.version = entry.version;
        this.#placeInOrder(entry.key, entry.afterKey);
        if (!row.pendingRemove && this.#adapter!.has(entry.key)) this.#adapter!.move(entry.key, entry.afterKey);
        if (own || structuralBusy) this.#orderDirty = true;
        break;
      }
    }
  }

  /**
   * Which loaded blocks go stale. An update to a loaded row is applied in place unless a
   * field is a column the current sort, filters or search use. An update to a row we do not
   * hold matters only when a filter or search is on and a field is a filtered or searched
   * column. Adds and removes always matter. A move matters only with no sort.
   */
  #applyEntryToBlocks(entry: ChangeEntry, own: boolean): void {
    if (this.#view.pivot) this.#invalidateQueued = true;
    const row = this.rows.get(entry.key);
    switch (entry.kind) {
      case 'update': {
        const fields = Object.keys(entry.fields);
        if (row) {
          if (entry.version <= row.version) break;
          const was = this.#groupPath(row.values);
          row.version = entry.version;
          copyFields(row.values, entry.fields);
          // Show the new values at once, then let blocks refetch if the row may now sort or filter elsewhere
          this.#adapter?.patchLoaded(entry.key, this.#displayData(entry.key));
          if (this.#usedByView(fields, true)) this.#invalidateQueued = true;
          else this.#markGroupsChanged(fields, was, this.#groupPath(row.values));
        } else if (this.#usedByView(fields, false)) {
          this.#invalidateQueued = true;
        } else {
          // A row we do not hold: its groups are unknown, so any group it could belong to may change
          this.#markGroupsChanged(fields, null, null);
        }
        break;
      }
      case 'move':
        if (row && entry.version > row.version) row.version = entry.version;
        if (this.#view.sort.size === 0) {
          if (this.#view.group.length > 0) this.#markGroupPath(row ? this.#groupPath(row.values) : null);
          else this.#invalidateQueued = true;
        }
        break;
      case 'add':
        if (own && entry.tempKey !== undefined && entry.tempKey !== entry.key) {
          this.#replaceKey(entry.tempKey, entry.key);
        }
        if (this.#view.group.length > 0) this.#markGroupPath(this.#groupPath(entry.values));
        else this.#invalidateQueued = true;
        break;
      case 'remove':
        if (this.#view.group.length > 0) this.#markGroupPath(row ? this.#groupPath(row.values) : null);
        this.rows.delete(entry.key);
        this.retire(entry.key);
        if (this.#view.group.length === 0) this.#invalidateQueued = true;
        break;
    }
  }

  /**
   * Note the rows a block request asks for. A moment later, once the grid has asked for all it needs,
   * the window that covers them goes to the server, which then sends changes for those rows only.
   */
  #watchWindow(request: ServerBlockRequest, filters: ReturnType<typeof wireFilters>): void {
    if (this.#info?.features.viewport !== true || !this.transport.setViewport) return;
    const vp = this.#vp;
    const query = {
      sortModel: request.sortModel.map((s) => ({ colKey: s.colKey, direction: s.direction, ...(s.nullsPosition ? { nullsPosition: s.nullsPosition } : {}) })),
      filters,
      quickSearch: request.quickSearch,
    };
    const sig = JSON.stringify(query);
    if (sig !== vp.sig) {
      // A new sort, filter or search: the grid drops its blocks itself
      vp.sig = sig;
      vp.sent = null;
      vp.want = null;
    }
    if (request.groupColumns.length > 0 || request.treePath !== undefined) return;
    vp.want = vp.want
      ? { start: Math.min(vp.want.start, request.startRow), end: Math.max(vp.want.end, request.endRow), query }
      : { start: request.startRow, end: request.endRow, query };
    if (vp.timer !== null) return;
    const gen = ++vp.gen;
    vp.timer = this.#timers.setTimeout(() => {
      vp.timer = null;
      if (gen !== vp.gen) return;
      void this.#sendWindow();
    }, vp.delay);
  }

  /** A pivot reads every row, so no window is kept: drop what waits to be sent, and clear the one the server holds. */
  #clearWindow(): void {
    const vp = this.#vp;
    vp.gen++;
    if (vp.timer !== null) this.#timers.clearTimeout(vp.timer);
    vp.timer = null;
    vp.want = null;
    vp.sig = '';
    if (!vp.sent || !this.transport.setViewport) return;
    vp.sent = null;
    this.transport.setViewport({ type: 'viewport', table: this.table, clientId: this.clientId, window: null }).catch(() => {
      // Without a viewport the server sends every change, which is always correct
    });
  }

  async #sendWindow(): Promise<void> {
    const vp = this.#vp;
    const want = vp.want;
    const max = this.#info?.limits.maxBlockSize ?? 100;
    if (!want || !this.transport.setViewport) return;
    vp.want = null;
    // A window the server would refuse as too large keeps its last rows, the ones the user is moving to
    const end = want.end;
    const start = Math.max(want.start, end - max);
    try {
      await this.transport.setViewport({
        type: 'viewport',
        table: this.table,
        clientId: this.clientId,
        window: { startRow: start, endRow: end, ...want.query },
      });
    } catch {
      // Without a viewport the server sends every change, which is always correct
      return;
    }
    const first = Math.floor(start / vp.blockSize);
    const last = Math.floor((end - 1) / vp.blockSize);
    const old = vp.sent;
    vp.sent = { first, last };
    // Blocks the server no longer watches get no changes, so they refetch when next in view.
    // Blocks fetched for the rows a too large window dropped from its start were never watched.
    const lost: number[] = [];
    for (let b = Math.floor(want.start / vp.blockSize); b < first; b++) lost.push(b);
    if (old) for (let b = old.first; b <= old.last; b++) if ((b < first || b > last) && !lost.includes(b)) lost.push(b);
    if (lost.length > 0) this.#adapter?.markBlocksStale(lost);
  }

  /** A grid's pivot request as the wire has it. Only the functions the protocol knows are sent. */
  #wirePivot(p: NonNullable<ServerBlockRequest['pivot']>): WirePivot {
    const valueColumns = p.valueColumns.filter((v): v is typeof v & { fn: 'sum' | 'avg' | 'min' | 'max' | 'count' } => this.#canAggregate(String(v.colKey), v.fn));
    if (valueColumns.length !== p.valueColumns.length) {
      throw new TransportError('bad_request', 'A pivot over the wire can sum, average, count, and find the smallest and largest values');
    }
    if (p.filters && p.filters.length > 0 && this.#info?.features.pivotFilters !== true) {
      throw new TransportError('bad_request', 'This server does not take pivot filters');
    }
    return {
      rowColumns: p.rowColumns.map(String),
      pivotColumns: p.pivotColumns.map(String),
      valueColumns: valueColumns.map((v) => ({ colKey: String(v.colKey), fn: v.fn })),
      ...(p.rowTotals ? { rowTotals: true } : {}),
      sortColumns: p.sortColumns,
      // Sent only to a server that says it takes them, so an older strict server still answers
      ...(p.grandTotal && this.#info?.features.pivotGrandTotal === true ? { grandTotal: true } : {}),
      ...(p.filters && p.filters.length > 0 ? { filters: p.filters.map((f) => ({ colKey: String(f.colKey), values: f.values })) } : {}),
      ...(p.rowSubtotals && this.#info?.features.pivotSubtotals === true ? { rowSubtotals: p.rowSubtotals } : {}),
    };
  }

  /** Can the server compute `fn` over this column? Mirrors the aggregate rules in docs/PROTOCOL.md. */
  #canAggregate(colKey: string, fn: string): boolean {
    const col = this.#info?.columns.find((c) => c.key === colKey);
    if (!col) return false;
    if (fn === 'sum' || fn === 'avg') return col.type === 'number';
    if (fn === 'min' || fn === 'max') return col.type === 'number' || col.type === 'date';
    return fn === 'count';
  }

  /** The group values of a row, outermost group column first. Empty cells are null, as on the wire. */
  #groupPath(values: WireValues): unknown[] {
    return this.#view.group.map((c) => {
      const v = values[c];
      return v === undefined || v === '' ? null : v;
    });
  }

  /** Mark the groups on a row's path stale. A null path means the row is unknown: mark every group. */
  #markGroupPath(path: unknown[] | null): void {
    if (path === null) this.#groupStaleAll = true;
    else this.#groupStale.push(path);
  }

  /**
   * A field changed on a row. It matters to groups when it is a group column, which moves the
   * row from one group to another, or a column an aggregate reads, which changes the group's value.
   */
  #markGroupsChanged(fields: string[], was: unknown[] | null, now: unknown[] | null): void {
    if (this.#view.group.length === 0) return;
    const moved = fields.some((f) => this.#view.group.includes(f));
    if (!moved && !fields.some((f) => this.#view.aggregated.has(f))) return;
    this.#markGroupPath(was);
    if (moved && now) this.#markGroupPath(now);
  }

  /** Does a change to these fields touch a column the current query depends on? */
  #usedByView(fields: string[], loaded: boolean): boolean {
    const { sort, filter, search } = this.#view;
    for (const f of fields) {
      if (filter.has(f)) return true;
      if (search && this.#info?.columns.find((c) => c.key === f)?.searchable !== false) return true;
      if (loaded && sort.has(f)) return true;
    }
    return false;
  }

  #placeInOrder(key: string, afterKey: string | null): void {
    const cur = this.#order.indexOf(key);
    if (cur >= 0) this.#order.splice(cur, 1);
    if (afterKey === null) {
      this.#order.unshift(key);
      return;
    }
    const at = this.#order.indexOf(afterKey);
    if (at < 0) this.#order.push(key);
    else this.#order.splice(at + 1, 0, key);
  }

  // ==================== ORDER ====================

  /** The keys in the order the grid should show: server order, then pending adds and moves on top. */
  #displayKeys(): string[] {
    const list = this.#order.filter((k) => {
      const r = this.rows.get(k);
      return r !== undefined && !r.pendingRemove;
    });
    const listed = new Set(list);
    const place = (key: string, afterKey: string | null | undefined) => {
      const cur = list.indexOf(key);
      if (cur >= 0) list.splice(cur, 1);
      if (afterKey === null) list.unshift(key);
      else {
        const at = afterKey === undefined ? -1 : list.indexOf(afterKey);
        if (at < 0) list.push(key);
        else list.splice(at + 1, 0, key);
      }
      listed.add(key);
    };
    for (const op of this.#allOps()) {
      if (op.op === 'add') {
        const row = this.rows.get(op.key);
        if (row && !row.pendingRemove && !listed.has(op.key)) place(op.key, op.afterKey);
      } else if (op.op === 'move' && listed.has(op.key)) {
        place(op.key, op.afterKey);
      }
    }
    // Rows we hold that are in neither list (an add whose event came before its result).
    for (const [key, row] of this.rows) if (!listed.has(key) && !row.pendingRemove) list.push(key);
    return list;
  }

  /** Once nothing structural is pending and our own changes have come back, make the engine match. */
  #settleOrder(): void {
    if (this.mode !== 'rows' || !this.#orderDirty) return;
    if (this.#structuralPending() || this.#lastSeq < this.#ownMaxSeq) return;
    this.#orderDirty = false;
    const want = this.#displayKeys();
    const have = this.#adapter!.keys();
    let same = want.length === have.length;
    for (let i = 0; same && i < want.length; i++) if (want[i] !== have[i]) same = false;
    if (!same) this.#adapter!.reorder(want);
  }

  // ==================== ROW HELPERS ====================

  *#allOps(): Generator<Operation> {
    if (this.#inflight) yield* this.#inflight.ops;
    yield* this.#queue;
  }

  #hasPending(key: string): boolean {
    for (const op of this.#allOps()) if (op.key === key) return true;
    return this.#awaiting.some((a) => a.key === key);
  }

  #structuralPending(): boolean {
    for (const op of this.#allOps()) if (op.op !== 'set') return true;
    return false;
  }

  /** Confirmed values with pending cell edits laid on top. */
  #displayData(key: string): Record<string, unknown> {
    const row = this.rows.get(key);
    const data: Record<string, unknown> = { ...(row?.values ?? {}) };
    if (row) {
      for (const col of this.#info?.columns ?? []) if (!(col.key in data)) data[col.key] = null;
      for (const a of this.#awaiting) if (a.key === key && a.column !== undefined) data[a.column] = a.value;
      for (const op of this.#allOps()) if (op.op === 'set' && op.key === key) data[op.column] = op.value;
    }
    if (this.#idField) data[this.#idField] = key;
    return data;
  }

  /** Make the engine show what the mirror says, touching only cells that differ. */
  #refreshRow(key: string): void {
    if (this.mode !== 'rows') return;
    const row = this.rows.get(key);
    if (!row || row.pendingRemove) return;
    const current = this.#adapter!.getData(key);
    if (!current) return;
    const want = this.#displayData(key);
    const diff: Record<string, unknown> = {};
    let changed = false;
    for (const k of Object.keys(want)) {
      if (!sameValue(current[k], want[k])) {
        diff[k] = want[k];
        changed = true;
      }
    }
    const ext = this.#external.get(key);
    this.#external.delete(key);
    if (!changed) return;
    if (!ext) {
      this.#adapter!.patch(key, diff);
      return;
    }
    const pushed: Record<string, unknown> = {};
    const own: Record<string, unknown> = {};
    for (const k of Object.keys(diff)) (ext.columns.has(k) ? pushed : own)[k] = diff[k];
    if (Object.keys(own).length > 0) this.#adapter!.patch(key, own);
    if (Object.keys(pushed).length > 0) this.#adapter!.patchExternal(key, pushed, ext.version);
  }

  #realKey(key: string): string {
    return this.#tempMap.get(key) ?? key;
  }

  /** Give a temporary key its real name everywhere we hold it. */
  #replaceKey(tempKey: string, key: string): void {
    // An add still queued was never sent from here: a second tab sent its copy. Ours stays apart.
    if (this.#queue.some((op) => op.op === 'add' && op.key === tempKey)) return;
    this.#tempMap.set(tempKey, key);
    const row = this.rows.get(tempKey);
    // A reload can read the real row before the result for its add arrives. Keep that one.
    const readFirst = this.rows.has(key);
    if (row) {
      this.rows.delete(tempKey);
      if (!readFirst) this.rows.set(key, row);
    }
    for (const op of this.#queue) {
      if (op.key === tempKey) op.key = key;
      if ((op.op === 'add' || op.op === 'move') && op.afterKey === tempKey) op.afterKey = key;
    }
    if (this.mode !== 'rows') return;
    if (readFirst) this.#adapter!.remove(tempKey);
    else this.#adapter!.replaceKey(tempKey, key, this.#idField);
  }

  #toWire(col: TableColumn | undefined, value: unknown): WireScalar {
    if (value === undefined || value === null) return null;
    if (value instanceof Date) {
      if (Number.isNaN(value.getTime())) return null;
      return col?.type === 'date' ? toISODate(value) : value.toISOString();
    }
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return value;
    return String(value);
  }

  // ==================== MISC ====================

  /** Pushed changes made cached blocks stale. They refetch when next in view. */
  #staleNow(): void {
    this.#adapter?.markStale();
    this.#emit({ type: 'invalidate' });
  }

  #clearStaleTimer(): void {
    if (this.#staleTimer === null) return;
    this.#timers.clearTimeout(this.#staleTimer);
    this.#staleTimer = null;
  }

  #invalidateNow(): void {
    this.#clearStaleTimer();
    this.#adapter?.invalidate();
    this.#emit({ type: 'invalidate' });
  }

  #resolveIdle(): void {
    if (this.#inflight || this.#queue.length > 0 || this.#resolving > 0) return;
    const waiters = this.#idleWaiters;
    this.#idleWaiters = [];
    for (const w of waiters) w.resolve();
  }

  #setStatus(status: SyncStatus): void {
    // Stay in the error state until `resume` is called.
    if (this.#paused && status !== 'error' && status !== 'stopped') return;
    if (this.#status === status) return;
    this.#status = status;
    this.#emit({ type: 'status', status });
  }

  #fail(err: Error): void {
    this.#setStatus('error');
    this.#emit({ type: 'error', error: err });
  }

  #emit(e: SyncEvent): void {
    for (const l of Array.from(this.#listeners)) l(e);
  }

  #sleep(ms: number): Promise<void> {
    return new Promise<void>((resolve) => {
      const wake = () => {
        this.#timers.clearTimeout(handle);
        this.#wakers.delete(wake);
        resolve();
      };
      const handle = this.#timers.setTimeout(wake, ms);
      this.#wakers.add(wake);
    });
  }
}

function toError(err: unknown): Error {
  if (err instanceof Error) return err;
  return new Error(String(err));
}
