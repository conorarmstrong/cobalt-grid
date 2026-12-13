import type {
  BlockRequest,
  BlockResponse,
  ChangeEntry,
  ChangeEvent,
  ChangesReply,
  Mutation,
  MutationResult,
  Operation,
  OperationErrorCode,
  OperationResult,
  ResetReply,
  TableColumn,
  TableInfo,
  ViewportAck,
  ViewportMessage,
  ViewportWindow,
  WireScalar,
  WireValues,
} from '../protocol.js';

/**
 * A small in-memory server that follows docs/PROTOCOL.md. It keeps rows in natural order,
 * one version per row, a change history, and a stored result for every mutation.
 * It has no sorting or filtering: block requests read natural order.
 */

interface Row {
  key: string;
  version: number;
  values: WireValues;
}

const COLUMN_BASE = { nullable: true, sortable: true, filterable: true, searchable: true };

export const REFERENCE_COLUMNS: TableColumn[] = [
  { key: 'name', type: 'text', editable: true, ...COLUMN_BASE },
  { key: 'qty', type: 'number', editable: true, ...COLUMN_BASE },
  { key: 'note', type: 'text', editable: true, ...COLUMN_BASE },
  { key: 'code', type: 'text', editable: false, ...COLUMN_BASE },
];

export interface ReferenceServerOptions {
  table?: string;
  keyMode?: 'client' | 'server' | 'both';
  maxBlockSize?: number;
  maxOperations?: number;
  maxChanges?: number;
  /** Events kept in history. Default 1000. */
  retain?: number;
  rows?: number;
  /** Serve grouped block requests and say so in tableInfo. Default false. */
  grouping?: boolean;
  /** The `note` of seed row i, from 1. Default null. Handy as a group column. */
  seedNote?: (i: number) => string | null;
  /** Hold a viewport for a client and send it only the changes its window needs. Default false. */
  viewport?: boolean;
  /** Answer pivot requests, with one column that counts the rows of each row group. Default false. */
  pivot?: boolean;
  /** With `pivot`: also advertise `pivotGrandTotal` and `pivotFilters`. Default true. */
  pivotFields?: boolean;
  /** With `pivot`: also advertise `pivotSubtotals`, and answer `rowSubtotals` for two row columns. Default false. */
  pivotSubtotals?: boolean;
}

export class RequestError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
    message: string
  ) {
    super(message);
  }
}

export class ReferenceServer {
  readonly table: string;
  readonly keyMode: 'client' | 'server' | 'both';
  readonly maxBlockSize: number;
  readonly maxOperations: number;
  readonly maxChanges: number;
  seq = 0;
  rows: Row[] = [];
  private history: ChangeEvent[] = [];
  private retainedFrom = 0;
  private results = new Map<string, MutationResult>();
  private nextRealKey = 9000;
  /** Keys of removed rows. They are never accepted again until a fixture reset. */
  private removedKeys = new Set<string>();
  private readonly seedCount: number;
  private readonly grouping: boolean;
  private readonly viewport: boolean;
  private readonly pivot: boolean;
  private readonly pivotFields: boolean;
  private readonly pivotSubtotals: boolean;
  private viewports = new Map<string, { window: ViewportWindow; keys: string[]; total: number; seq: number }>();
  private readonly seedNote: (i: number) => string | null;
  /** Every block request received, so tests can see what the grid asked for. */
  blockLog: BlockRequest[] = [];
  private readonly retain: number;
  private subscribers = new Set<(ev: ChangeEvent) => void>();
  /** Count of mutations whose operations were applied, for tests that check idempotency. */
  appliedMutations = 0;

  constructor(options: ReferenceServerOptions = {}) {
    this.table = options.table ?? 'items';
    this.keyMode = options.keyMode ?? 'both';
    this.maxBlockSize = options.maxBlockSize ?? 100;
    this.maxOperations = options.maxOperations ?? 100;
    this.maxChanges = options.maxChanges ?? 100;
    this.retain = options.retain ?? 1000;
    this.seedCount = options.rows ?? 0;
    this.grouping = options.grouping ?? false;
    this.viewport = options.viewport ?? false;
    this.pivot = options.pivot ?? false;
    this.pivotFields = options.pivotFields ?? true;
    this.pivotSubtotals = options.pivotSubtotals ?? false;
    this.seedNote = options.seedNote ?? (() => null);
    this.rows = this.seedRows();
  }

  private seedRows(): Row[] {
    const rows: Row[] = [];
    for (let i = 1; i <= this.seedCount; i++) {
      const key = `r${String(i).padStart(3, '0')}`;
      rows.push({ key, version: 1, values: { name: `Row ${i}`, qty: i, note: this.seedNote(i), code: `C-${i}` } });
    }
    return rows;
  }

  // ==================== READS ====================

  tableInfo(): TableInfo {
    return {
      type: 'tableInfo',
      protocol: 1,
      table: this.table,
      keyMode: this.keyMode,
      seq: this.seq,
      columns: REFERENCE_COLUMNS.map((c) => ({ ...c })),
      limits: {
        maxBlockSize: this.maxBlockSize,
        maxOperations: this.maxOperations,
        maxChanges: this.maxChanges,
        maxWait: 0,
      },
      features: { longPoll: false, sse: true, websocket: true, presence: false, regex: false, ...(this.grouping ? { grouping: true } : {}), ...(this.viewport ? { viewport: true } : {}), ...(this.pivot ? { pivot: true, pivotGrandTotal: this.pivotFields, pivotFilters: this.pivotFields, ...(this.pivotSubtotals ? { pivotSubtotals: true } : {}) } : {}) },
    };
  }

  block(req: BlockRequest): BlockResponse {
    if (req.table !== this.table) throw new RequestError('bad_request', 400, 'wrong table');
    if (!(req.endRow > req.startRow) || req.startRow < 0) throw new RequestError('bad_request', 400, 'bad range');
    if (req.endRow - req.startRow > this.maxBlockSize) throw new RequestError('too_large', 413, 'block too large');
    this.blockLog.push(req);
    if (req.pivot) {
      if (!this.pivot) throw new RequestError('bad_request', 400, 'no pivot');
      const field = req.pivot.rowColumns[0];
      const counts = new Map<WireScalar, number>();
      for (const r of this.rows) counts.set(r.values[field] ?? null, (counts.get(r.values[field] ?? null) ?? 0) + 1);
      let all: Array<Record<string, WireScalar>> = [...counts.entries()].map(([k, n]) => ({ [field]: k, 'pv:all': n }));
      let levels: number[] | undefined;
      if (req.pivot.rowSubtotals !== undefined) {
        if (!this.pivotSubtotals) throw new RequestError('bad_request', 400, 'no pivot subtotals');
        // Counts for two row columns: each group of the first is a subtotal row, above or below its rows
        const second = req.pivot.rowColumns[1];
        levels = second ? [] : all.map(() => 0);
        if (second) {
          const groups = new Map<WireScalar, Map<WireScalar, number>>();
          for (const r of this.rows) {
            const g = groups.get(r.values[field] ?? null) ?? new Map<WireScalar, number>();
            g.set(r.values[second] ?? null, (g.get(r.values[second] ?? null) ?? 0) + 1);
            groups.set(r.values[field] ?? null, g);
          }
          all = [];
          for (const [k, g] of groups) {
            const sub = { [field]: k, [second]: null, 'pv:all': [...g.values()].reduce((a, b) => a + b, 0) };
            const leaves = [...g.entries()].map(([k2, n]) => ({ [field]: k, [second]: k2, 'pv:all': n }));
            const group = req.pivot.rowSubtotals === 'top' ? [sub, ...leaves] : [...leaves, sub];
            for (const row of group) {
              all.push(row);
              levels.push(row[second] === null && row === sub ? 1 : 0);
            }
          }
        }
      }
      return {
        type: 'blockResponse',
        table: this.table,
        startRow: req.startRow,
        endRow: req.endRow,
        totalRows: all.length,
        seq: this.seq,
        rows: [],
        pivotRows: all.slice(req.startRow, req.endRow),
        ...(levels ? { pivotSubtotalLevels: levels.slice(req.startRow, req.endRow) } : {}),
        pivotColumns: [{ key: 'pv:all', title: 'All', valueColumn: req.pivot.valueColumns[0].colKey, fn: 'count', kind: 'value', pivotValues: [] }],
      };
    }
    let list = this.rows;
    if (req.groupColumns.length > 0) {
      if (!this.grouping) throw new RequestError('bad_request', 400, 'no grouping');
      const keys = req.groupKeys ?? [];
      const cell = (r: Row, col: string) => (r.values[col] === '' ? null : (r.values[col] ?? null));
      keys.forEach((k, i) => {
        list = list.filter((r) => cell(r, req.groupColumns[i]) === k);
      });
      if (keys.length < req.groupColumns.length) {
        const col = req.groupColumns[keys.length];
        const buckets = new Map<WireScalar, Row[]>();
        for (const r of list) buckets.set(cell(r, col), [...(buckets.get(cell(r, col)) ?? []), r]);
        const order = [...buckets.keys()].sort((a, b) => (a === null ? 1 : b === null ? -1 : a < b ? -1 : a > b ? 1 : 0));
        const groups = order.slice(req.startRow, req.endRow).map((key) => {
          const members = buckets.get(key) as Row[];
          const g: NonNullable<BlockResponse['groups']>[number] = { key, count: members.length };
          if (req.aggregates?.length) {
            g.aggregates = Object.fromEntries(
              req.aggregates.map((a) => [a.colKey, members.reduce((s, m) => s + (Number(m.values[a.colKey]) || 0), 0)])
            );
          }
          return g;
        });
        return {
          type: 'blockResponse',
          table: this.table,
          startRow: req.startRow,
          endRow: req.endRow,
          totalRows: order.length,
          seq: this.seq,
          rows: [],
          groups,
        };
      }
    }
    const end = Math.min(req.endRow, list.length);
    const rows = list.slice(req.startRow, Math.max(req.startRow, end)).map((r) => ({
      key: r.key,
      version: r.version,
      values: { ...r.values },
    }));
    return {
      type: 'blockResponse',
      table: this.table,
      startRow: req.startRow,
      endRow: req.endRow,
      totalRows: list.length,
      seq: this.seq,
      rows,
    };
  }

  setViewport(msg: ViewportMessage): ViewportAck {
    if (!this.viewport) throw new RequestError('bad_request', 400, 'no viewport');
    if (msg.window === null) this.viewports.delete(msg.clientId);
    else {
      const keys = this.rows.slice(msg.window.startRow, msg.window.endRow).map((r) => r.key);
      this.viewports.set(msg.clientId, { window: msg.window, keys, total: this.rows.length, seq: this.seq });
    }
    return { type: 'viewportAck', table: this.table, clientId: msg.clientId, seq: this.seq, window: msg.window, ...(msg.requestId !== undefined ? { requestId: msg.requestId } : {}) };
  }

  /** Narrow events to a client's window: others' entries for rows outside it go, and `shifted` says it moved. */
  private scope(events: ChangeEvent[], clientId: string): ChangeEvent[] {
    const vp = this.viewports.get(clientId);
    if (!vp) return events;
    const now = this.rows.slice(vp.window.startRow, vp.window.endRow).map((r) => r.key);
    const keep = new Set([...vp.keys, ...now]);
    const shifted = now.length !== vp.keys.length || now.some((k, i) => k !== vp.keys[i]) || this.rows.length !== vp.total;
    return events.map((e) => {
      if (e.seq <= vp.seq || e.clientId === clientId) return e;
      return { ...e, entries: e.entries.filter((en) => keep.has(en.key)), ...(shifted ? { shifted: true as const } : {}) };
    });
  }

  changes(since: number, limit = this.maxChanges, clientId?: string): ChangesReply | ResetReply {
    if (since < this.retainedFrom) return { type: 'reset', table: this.table, seq: this.seq, reason: 'expired' };
    if (since > this.seq) return { type: 'reset', table: this.table, seq: this.seq, reason: 'ahead' };
    let events = this.history.filter((e) => e.seq > since).slice(0, Math.min(limit, this.maxChanges));
    if (clientId !== undefined) events = this.scope(events, clientId);
    const last = events.length > 0 ? events[events.length - 1].seq : since;
    return {
      type: 'changes',
      table: this.table,
      since,
      seq: last,
      events: events.map((e) => structuredClone(e)),
      hasMore: last < this.seq,
    };
  }

  /** Subscribe to every committed change, as a push stream would. */
  onChange(fn: (ev: ChangeEvent) => void): () => void {
    this.subscribers.add(fn);
    return () => this.subscribers.delete(fn);
  }

  /** Forget history older than the current seq, so older clients are told to reload. */
  expireHistory(): void {
    this.history = [];
    this.retainedFrom = this.seq;
  }

  /**
   * The fixture reset of the protocol: seed rows at version 1, seq up by exactly 1 with no
   * event, history gone, removed keys and stored results forgotten. Returns the new seq.
   */
  fixtureReset(): number {
    this.rows = this.seedRows();
    this.seq++;
    this.history = [];
    this.retainedFrom = this.seq;
    this.removedKeys.clear();
    this.results.clear();
    return this.seq;
  }

  // ==================== WRITES ====================

  mutate(m: Mutation): MutationResult {
    if (m.type !== 'mutation' || m.table !== this.table) throw new RequestError('bad_request', 400, 'bad mutation');
    const id = `${m.clientId}\u0000${m.mutationId}`;
    const stored = this.results.get(id);
    if (stored) return structuredClone(stored);
    if (!Array.isArray(m.operations) || m.operations.length === 0) {
      throw new RequestError('bad_request', 400, 'no operations');
    }
    if (m.operations.length > this.maxOperations) throw new RequestError('too_large', 413, 'too many operations');

    const tempKeys = new Map<string, string>();
    const entries: ChangeEntry[] = [];
    const results: OperationResult[] = [];
    m.operations.forEach((op, index) => {
      results.push(this.applyOperation(op, index, tempKeys, entries));
    });
    let seq: number | null = null;
    if (entries.length > 0) {
      seq = this.commit({ clientId: m.clientId, mutationId: m.mutationId, entries });
      this.appliedMutations++;
    }
    const result: MutationResult = {
      type: 'mutationResult',
      table: this.table,
      clientId: m.clientId,
      mutationId: m.mutationId,
      seq,
      results,
    };
    this.results.set(id, structuredClone(result));
    return result;
  }

  /** A change made outside the protocol: seq goes up, clientId is null. */
  external(fn: (s: ExternalApi) => void): void {
    const entries: ChangeEntry[] = [];
    const api: ExternalApi = {
      set: (key, column, value) => {
        const row = this.find(key);
        if (!row) return;
        row.values[column] = value;
        row.version++;
        entries.push({ kind: 'update', key, version: row.version, fields: { [column]: value } });
      },
      add: (values, afterKey) => {
        const key = `x${this.nextRealKey++}`;
        const row = this.insertRow(key, { name: null, qty: null, note: null, code: null, ...values }, afterKey);
        entries.push({
          kind: 'add',
          key,
          version: 1,
          values: { ...row.values },
          afterKey: this.before(key),
        });
      },
      remove: (key) => {
        const i = this.rows.findIndex((r) => r.key === key);
        if (i < 0) return;
        this.rows.splice(i, 1);
        this.removedKeys.add(key);
        entries.push({ kind: 'remove', key });
      },
    };
    fn(api);
    if (entries.length > 0) this.commit({ clientId: null, mutationId: null, entries });
  }

  private commit(parts: { clientId: string | null; mutationId: string | null; entries: ChangeEntry[] }): number {
    this.seq++;
    const ev: ChangeEvent = {
      type: 'change',
      table: this.table,
      seq: this.seq,
      clientId: parts.clientId,
      mutationId: parts.mutationId,
      entries: parts.entries,
    };
    this.history.push(ev);
    if (this.history.length > this.retain) {
      const drop = this.history.length - this.retain;
      this.history.splice(0, drop);
      this.retainedFrom = this.history[0].seq - 1;
    }
    for (const fn of Array.from(this.subscribers)) fn(structuredClone(ev));
    return this.seq;
  }

  private find(key: string): Row | undefined {
    return this.rows.find((r) => r.key === key);
  }

  private before(key: string): string | null {
    const i = this.rows.findIndex((r) => r.key === key);
    return i <= 0 ? null : this.rows[i - 1].key;
  }

  private insertRow(key: string, values: WireValues, afterKey: string | null | undefined): Row {
    const row: Row = { key, version: 1, values };
    let at = this.rows.length;
    if (afterKey === null) at = 0;
    else if (afterKey !== undefined) {
      const i = this.rows.findIndex((r) => r.key === afterKey);
      if (i >= 0) at = i + 1;
    }
    this.rows.splice(at, 0, row);
    return row;
  }

  private validate(column: string, value: unknown): string | null {
    if (value === null) return null;
    if (column === 'qty') {
      if (typeof value !== 'number' || !Number.isInteger(value)) return 'qty must be a whole number';
      if (value === 13) return 'qty may not be 13';
      return null;
    }
    if (typeof value !== 'string') return `${column} must be text`;
    if (value.length > 20) return `${column} is too long`;
    return null;
  }

  private applyOperation(
    op: Operation,
    index: number,
    tempKeys: Map<string, string>,
    entries: ChangeEntry[]
  ): OperationResult {
    const reject = (
      code: OperationErrorCode,
      message: string,
      key: string,
      extra: Partial<OperationResult> = {}
    ): OperationResult => ({
      index,
      op: op.op,
      status: 'rejected',
      key,
      error: { code, message },
      ...extra,
    });
    const resolve = (k: string) => tempKeys.get(k) ?? k;
    const colKnown = (c: string) => REFERENCE_COLUMNS.some((x) => x.key === c);
    const colEditable = (c: string) => REFERENCE_COLUMNS.find((x) => x.key === c)?.editable === true;

    switch (op.op) {
      case 'set': {
        const key = resolve(op.key);
        if (typeof op.column !== 'string' || !colKnown(op.column)) return reject('bad_request', 'unknown column', op.key);
        if (!colEditable(op.column)) return reject('forbidden', 'read only', op.key);
        const row = this.find(key);
        if (!row) return reject('unknown_row', 'no such row', op.key);
        const bad = this.validate(op.column, op.value);
        if (bad) return reject('validation_failed', bad, op.key);
        if (row.version !== op.baseVersion && !sameWire(row.values[op.column], op.before)) {
          return reject('version_conflict', `${op.column} was changed by someone else`, op.key, {
            current: { version: row.version, values: { ...row.values } },
          });
        }
        row.values[op.column] = op.value;
        row.version++;
        entries.push({ kind: 'update', key, version: row.version, fields: { [op.column]: op.value } });
        return { index, op: 'set', status: 'applied', key, version: row.version, value: op.value };
      }
      case 'add': {
        const temporary = op.temporary === true;
        if (temporary !== op.key.startsWith('tmp:')) return reject('bad_request', 'bad key', op.key);
        if (temporary && this.keyMode === 'client') return reject('bad_request', 'temporary keys refused', op.key);
        if (!temporary && this.keyMode === 'server') return reject('bad_request', 'client keys refused', op.key);
        if (temporary && tempKeys.has(op.key)) return reject('bad_request', 'temporary key reused', op.key);
        if (!temporary && (this.find(op.key) || this.removedKeys.has(op.key))) {
          return reject('duplicate_key', 'key exists or was removed', op.key);
        }
        const values: WireValues = { name: null, qty: null, note: null, code: null };
        for (const [c, v] of Object.entries(op.values ?? {})) {
          if (!colKnown(c)) return reject('bad_request', 'unknown column', op.key);
          if (!colEditable(c)) return reject('forbidden', 'read only', op.key);
          const bad = this.validate(c, v);
          if (bad) return reject('validation_failed', bad, op.key);
          values[c] = v;
        }
        const key = temporary ? `s${this.nextRealKey++}` : op.key;
        const after = op.afterKey === undefined || op.afterKey === null ? op.afterKey : resolve(op.afterKey);
        this.insertRow(key, values, after);
        if (temporary) tempKeys.set(op.key, key);
        const placed = this.before(key);
        const entry: ChangeEntry = { kind: 'add', key, version: 1, values: { ...values }, afterKey: placed };
        if (temporary) entry.tempKey = op.key;
        entries.push(entry);
        const result: OperationResult = {
          index,
          op: 'add',
          status: 'applied',
          key,
          version: 1,
          values: { ...values },
          afterKey: placed,
        };
        if (temporary) result.tempKey = op.key;
        return result;
      }
      case 'remove': {
        const key = resolve(op.key);
        const i = this.rows.findIndex((r) => r.key === key);
        if (i < 0) return reject('unknown_row', 'no such row', op.key);
        if (op.baseVersion !== undefined && this.rows[i].version !== op.baseVersion) {
          return reject('version_conflict', 'row changed', op.key, {
            current: { version: this.rows[i].version, values: { ...this.rows[i].values } },
          });
        }
        this.rows.splice(i, 1);
        this.removedKeys.add(key);
        entries.push({ kind: 'remove', key });
        return { index, op: 'remove', status: 'applied', key };
      }
      case 'move': {
        const key = resolve(op.key);
        const row = this.find(key);
        if (!row) return reject('unknown_row', 'no such row', op.key);
        const after = op.afterKey === null ? null : resolve(op.afterKey);
        if (after === key) return reject('bad_request', 'cannot move after itself', op.key);
        if (after !== null && !this.find(after)) return reject('unknown_row', 'no such row', op.key);
        if (op.baseVersion !== undefined && row.version !== op.baseVersion) {
          return reject('version_conflict', 'row changed', op.key, {
            current: { version: row.version, values: { ...row.values } },
          });
        }
        this.rows.splice(this.rows.indexOf(row), 1);
        const at = after === null ? 0 : this.rows.findIndex((r) => r.key === after) + 1;
        this.rows.splice(at, 0, row);
        row.version++;
        const placed = this.before(key);
        entries.push({ kind: 'move', key, version: row.version, afterKey: placed });
        return { index, op: 'move', status: 'applied', key, version: row.version, afterKey: placed };
      }
      default:
        return reject('bad_request', 'unknown operation', (op as { key?: string }).key ?? '');
    }
  }
}

export interface ExternalApi {
  set(key: string, column: string, value: WireScalar): void;
  add(values: WireValues, afterKey?: string | null): void;
  remove(key: string): void;
}

function sameWire(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  return (a === null || a === undefined) && (b === null || b === undefined);
}
