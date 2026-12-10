import type {
  BlockRequest,
  BlockResponse,
  ChangeEvent,
  ChangesReply,
  Mutation,
  MutationResult,
  OperationResult,
  PushHandlers,
  PushSubscription,
  TableInfo,
  Transport,
  WireValues,
} from '@cobalt-grid/sync';

// A tiny in-page server for the live data protocol. It only understands cell edits
// (`set` operations). Replace `MockTransport` with HttpTransport, SseTransport or
// WebSocketTransport and a real server speaking the same protocol, and the grid
// code does not change.

const TABLE = 'tasks';
const LATENCY_MS = 120;

interface StoredRow {
  key: string;
  version: number;
  values: WireValues;
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export class MockServer {
  private rows: StoredRow[];
  private events: ChangeEvent[] = [];
  private seq = 0;
  private listeners = new Set<(event: ChangeEvent) => void>();
  private results = new Map<string, MutationResult>();

  constructor() {
    const owners = ['Ada', 'Grace', 'Linus', 'Margaret', 'Dennis'];
    const states = ['todo', 'doing', 'done'];
    this.rows = Array.from({ length: 12 }, (_, i) => ({
      key: `t${i + 1}`,
      version: 1,
      values: { title: `Task ${i + 1}`, owner: owners[i % owners.length], status: states[i % 3] },
    }));
  }

  tableInfo(): TableInfo {
    const column = (key: string) => ({
      key,
      type: 'text' as const,
      nullable: false,
      editable: true,
      sortable: true,
      filterable: true,
      searchable: true,
    });
    return {
      type: 'tableInfo',
      protocol: 1,
      table: TABLE,
      keyMode: 'client',
      seq: this.seq,
      columns: ['title', 'owner', 'status'].map(column),
      limits: { maxBlockSize: 500, maxOperations: 100, maxChanges: 500, maxWait: 0 },
      features: { longPoll: false, sse: false, websocket: false, presence: false, regex: false },
    };
  }

  block(req: BlockRequest): BlockResponse {
    return {
      type: 'blockResponse',
      table: TABLE,
      startRow: req.startRow,
      endRow: req.endRow,
      totalRows: this.rows.length,
      seq: this.seq,
      rows: this.rows.slice(req.startRow, req.endRow).map((r) => ({ ...r, values: { ...r.values } })),
    };
  }

  changes(since: number): ChangesReply {
    return {
      type: 'changes',
      table: TABLE,
      since,
      seq: this.seq,
      events: this.events.filter((e) => e.seq > since),
      hasMore: false,
    };
  }

  mutate(m: Mutation): MutationResult {
    // A resent mutation gets its stored answer and is not applied twice.
    const known = this.results.get(`${m.clientId}:${m.mutationId}`);
    if (known) return known;

    const results: OperationResult[] = [];
    const fields: Array<{ key: string; version: number; fields: WireValues }> = [];
    m.operations.forEach((op, index) => {
      const row = this.rows.find((r) => r.key === op.key);
      if (op.op !== 'set') {
        results.push({
          index,
          op: op.op,
          status: 'rejected',
          key: op.key,
          error: { code: 'bad_request', message: 'The mock server only handles cell edits.' },
        });
      } else if (!row) {
        results.push({
          index,
          op: 'set',
          status: 'rejected',
          key: op.key,
          error: { code: 'unknown_row', message: 'No such row.' },
        });
      } else if (row.version !== op.baseVersion) {
        results.push({
          index,
          op: 'set',
          status: 'rejected',
          key: op.key,
          error: { code: 'version_conflict', message: 'Someone else changed this row.', column: op.column },
          current: { version: row.version, values: { ...row.values } },
        });
      } else {
        row.values[op.column] = op.value;
        row.version++;
        fields.push({ key: row.key, version: row.version, fields: { [op.column]: op.value } });
        results.push({ index, op: 'set', status: 'applied', key: row.key, version: row.version, value: op.value });
      }
    });

    const seq = fields.length > 0 ? this.record(fields, m.clientId, m.mutationId) : null;
    const result: MutationResult = {
      type: 'mutationResult',
      table: TABLE,
      clientId: m.clientId,
      mutationId: m.mutationId,
      seq,
      results,
    };
    this.results.set(`${m.clientId}:${m.mutationId}`, result);
    return result;
  }

  /** Change a random cell as if another person had edited it. */
  simulateOtherUser(): void {
    const row = this.rows[Math.floor(Math.random() * this.rows.length)];
    const status = ['todo', 'doing', 'done'][Math.floor(Math.random() * 3)];
    row.values.status = status;
    row.version++;
    this.record([{ key: row.key, version: row.version, fields: { status } }], null, null);
  }

  onChange(listener: (event: ChangeEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private record(
    updates: Array<{ key: string; version: number; fields: WireValues }>,
    clientId: string | null,
    mutationId: string | null,
  ): number {
    const event: ChangeEvent = {
      type: 'change',
      table: TABLE,
      seq: ++this.seq,
      clientId,
      mutationId,
      entries: updates.map((u) => ({ kind: 'update', ...u })),
    };
    this.events.push(event);
    this.listeners.forEach((fn) => fn(structuredClone(event)));
    return event.seq;
  }
}

/** One browser's connection to the mock server. It pushes changes, so no polling is needed. */
export class MockTransport implements Transport {
  constructor(private readonly server: MockServer) {}

  async getTableInfo(): Promise<TableInfo> {
    await wait(LATENCY_MS);
    return this.server.tableInfo();
  }

  async getBlock(request: BlockRequest): Promise<BlockResponse> {
    await wait(LATENCY_MS);
    return this.server.block(request);
  }

  async sendMutation(mutation: Mutation): Promise<MutationResult> {
    await wait(LATENCY_MS);
    return this.server.mutate(structuredClone(mutation));
  }

  async getChanges(since: number): Promise<ChangesReply> {
    await wait(LATENCY_MS);
    return this.server.changes(since);
  }

  subscribe(since: number, handlers: PushHandlers): PushSubscription {
    let open = true;
    const send = (event: ChangeEvent) => {
      if (!open) return;
      setTimeout(() => open && handlers.onChange(event), LATENCY_MS);
    };
    // Replay anything missed since the client's last seq, then follow live.
    this.server.changes(since).events.forEach(send);
    const off = this.server.onChange(send);
    queueMicrotask(() => handlers.onOpen?.());
    return {
      close: () => {
        open = false;
        off();
      },
    };
  }
}
