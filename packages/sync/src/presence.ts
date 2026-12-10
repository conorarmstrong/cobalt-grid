import type { PresenceCell, ServerPresence, TableInfo } from './protocol.js';
import { defaultTimers, type Timers } from './timers.js';
import type { Transport } from './transport.js';

/** Another client's active cell. `user` is what the server's own authentication says. */
export interface RemotePresence {
  clientId: string;
  user: { id: string; name: string };
  cell: PresenceCell;
  /** When the server received it. */
  at: string;
}

/** The part of `SyncClient` that `PresenceClient` uses. Pass the client so pushed presence arrives. */
export interface PresenceSource {
  onPresence(listener: (p: ServerPresence) => void): () => void;
  readonly tableInfo: TableInfo | null;
}

export interface PresenceClientOptions {
  transport: Transport;
  table: string;
  /** Use the sync client's id, so the server leaves your own entry out. */
  clientId: string;
  /** The sync client. Without it, presence is polled instead of pushed. */
  source?: PresenceSource;
  /** Least time between two sends. A change inside the window is sent when it ends. Default 250. */
  throttleMs?: number;
  /** The active cell is sent again this often while there is one. At most 15000, which is the default. */
  resendMs?: number;
  /** An entry not seen for this long is dropped. Default 30000. */
  expireMs?: number;
  /** Poll the list this often. Default 5000 without a pushing source, otherwise off. 0 turns it off. */
  pollIntervalMs?: number;
  /** Failed sends and polls are reported here. Presence is best effort, so they are not retried. */
  onError?: (error: Error) => void;
  timers?: Timers;
  now?: () => number;
}

const MAX_RESEND_MS = 15_000;

const sameCell = (a: PresenceCell | null, b: PresenceCell | null): boolean =>
  a === b || (a !== null && b !== null && a.key === b.key && a.column === b.column);

/**
 * Sends the local active cell and keeps the list of other clients' cells.
 *
 * Call `setActiveCell` when the grid's active cell changes. Subscribe to `entries` to
 * draw the others. The list is a new array only when something changed, so it works
 * with `useSyncExternalStore`. Nothing happens when the server has no presence feature.
 */
export class PresenceClient {
  readonly clientId: string;
  readonly table: string;

  private readonly transport: Transport;
  private readonly source?: PresenceSource;
  private readonly timers: Timers;
  private readonly now: () => number;
  private readonly throttleMs: number;
  private readonly resendMs: number;
  private readonly expireMs: number;
  private readonly pollIntervalMs: number;
  private readonly onError?: (error: Error) => void;
  private readonly listeners = new Set<(entries: readonly RemotePresence[]) => void>();
  private readonly remote = new Map<string, { entry: RemotePresence; seen: number }>();
  private snapshot: readonly RemotePresence[] = [];
  private cell: PresenceCell | null = null;
  private running = false;
  private lastSentAt = -Infinity;
  private throttleTimer: unknown = null;
  private resendTimer: unknown = null;
  private expireTimer: unknown = null;
  private pollTimer: unknown = null;
  private unlisten: (() => void) | null = null;
  private gen = 0;

  constructor(options: PresenceClientOptions) {
    this.transport = options.transport;
    this.table = options.table;
    this.clientId = options.clientId;
    this.source = options.source;
    this.timers = options.timers ?? defaultTimers;
    this.now = options.now ?? (() => Date.now());
    this.throttleMs = options.throttleMs ?? 250;
    this.resendMs = Math.min(options.resendMs ?? MAX_RESEND_MS, MAX_RESEND_MS);
    this.expireMs = options.expireMs ?? 30_000;
    this.pollIntervalMs = options.pollIntervalMs ?? (options.source && options.transport.subscribe ? 0 : 5000);
    this.onError = options.onError;
  }

  /** Everyone else who is on a cell you may see. A new array only when it changed. */
  get entries(): readonly RemotePresence[] {
    return this.snapshot;
  }

  /** False when the server says it has no presence, or the transport cannot carry it. */
  get supported(): boolean {
    if (!this.transport.sendPresence || !this.transport.getPresence) return false;
    const features = this.source?.tableInfo?.features;
    return features ? features.presence : true;
  }

  subscribe(listener: (entries: readonly RemotePresence[]) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.unlisten = this.source?.onPresence((p) => this.receive(p)) ?? null;
    this.poll();
    if (this.cell) this.sendNow();
  }

  /** Tell the server this client has left, then stop. */
  stop(): void {
    if (!this.running) return;
    this.running = false;
    this.gen++;
    this.unlisten?.();
    this.unlisten = null;
    for (const t of [this.throttleTimer, this.resendTimer, this.expireTimer, this.pollTimer]) {
      if (t !== null) this.timers.clearTimeout(t);
    }
    this.throttleTimer = this.resendTimer = this.expireTimer = this.pollTimer = null;
    if (this.cell && this.supported) this.post(null);
    this.lastSentAt = -Infinity;
    if (this.remote.size > 0) {
      this.remote.clear();
      this.publish();
    }
  }

  /** The grid's active cell, or null when there is none. Repeats are ignored. */
  setActiveCell(cell: PresenceCell | null): void {
    const next = cell === null ? null : { key: cell.key, column: cell.column };
    if (sameCell(this.cell, next)) return;
    this.cell = next;
    if (!this.running) return;
    const wait = this.lastSentAt + this.throttleMs - this.now();
    if (wait <= 0) this.sendNow();
    else if (this.throttleTimer === null) {
      this.throttleTimer = this.timers.setTimeout(() => {
        this.throttleTimer = null;
        this.sendNow();
      }, wait);
    }
  }

  private sendNow(): void {
    if (this.throttleTimer !== null) this.timers.clearTimeout(this.throttleTimer);
    if (this.resendTimer !== null) this.timers.clearTimeout(this.resendTimer);
    this.throttleTimer = this.resendTimer = null;
    if (!this.supported) return;
    this.lastSentAt = this.now();
    this.post(this.cell);
    if (this.cell) {
      this.resendTimer = this.timers.setTimeout(() => {
        this.resendTimer = null;
        this.sendNow();
      }, this.resendMs);
    }
  }

  private post(cell: PresenceCell | null): void {
    const gen = this.gen;
    this.transport
      .sendPresence!({ type: 'presence', table: this.table, clientId: this.clientId, cell })
      .then(
        (list) => {
          if (list && gen === this.gen && this.running) this.replaceAll(list.entries);
        },
        (err) => this.report(err)
      );
  }

  private poll(): void {
    if (!this.running || !this.supported) return;
    const gen = this.gen;
    this.transport.getPresence!(this.clientId).then(
      (list) => {
        if (gen === this.gen && this.running) this.replaceAll(list.entries);
      },
      (err) => this.report(err)
    );
    if (this.pollIntervalMs > 0 && this.pollTimer === null) this.armPoll();
  }

  private armPoll(): void {
    this.pollTimer = this.timers.setTimeout(() => {
      this.pollTimer = null;
      if (!this.running) return;
      this.poll();
      if (this.pollTimer === null) this.armPoll();
    }, this.pollIntervalMs);
  }

  private report(err: unknown): void {
    this.onError?.(err instanceof Error ? err : new Error(String(err)));
  }

  private receive(p: ServerPresence): void {
    if (p.table !== this.table || p.clientId === this.clientId) return;
    if (p.cell === null) {
      if (this.remote.delete(p.clientId)) this.publish();
      return;
    }
    this.put(p);
    this.publish();
  }

  private replaceAll(entries: ServerPresence[]): void {
    this.remote.clear();
    for (const p of entries) if (p.cell !== null && p.clientId !== this.clientId) this.put(p);
    this.publish();
  }

  private put(p: ServerPresence): void {
    this.remote.set(p.clientId, {
      entry: { clientId: p.clientId, user: { id: p.user.id, name: p.user.name }, cell: { key: p.cell!.key, column: p.cell!.column }, at: p.at },
      seen: this.now(),
    });
  }

  private sweep(): void {
    const cutoff = this.now() - this.expireMs;
    for (const [id, e] of this.remote) if (e.seen <= cutoff) this.remote.delete(id);
  }

  // Rebuild the list, tell listeners if it differs, and arm the timer for the next expiry.
  private publish(): void {
    this.sweep();
    if (this.expireTimer !== null) this.timers.clearTimeout(this.expireTimer);
    this.expireTimer = null;
    if (this.remote.size > 0 && this.running) {
      const oldest = Math.min(...Array.from(this.remote.values(), (e) => e.seen));
      this.expireTimer = this.timers.setTimeout(() => {
        this.expireTimer = null;
        this.publish();
      }, Math.max(oldest + this.expireMs - this.now(), 0) + 1);
    }
    const next = Array.from(this.remote.values(), (e) => e.entry);
    const same =
      next.length === this.snapshot.length &&
      next.every((e, i) => {
        const o = this.snapshot[i];
        return o.clientId === e.clientId && o.user.id === e.user.id && o.user.name === e.user.name && sameCell(o.cell, e.cell);
      });
    if (same) return;
    this.snapshot = next;
    for (const fn of [...this.listeners]) fn(next);
  }
}
