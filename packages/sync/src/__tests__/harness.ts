import { GridEngine, type ColumnDef } from '@cobalt-grid/core';
import { SyncClient, type SyncClientOptions, type SyncEvent } from '../client.js';
import { TransportError } from '../errors.js';
import type {
  BlockRequest,
  BlockResponse,
  ChangeEvent,
  ChangesReply,
  Mutation,
  MutationResult,
  ResetReply,
  TableInfo,
  ViewportAck,
  ViewportMessage,
} from '../protocol.js';
import type { ChangesOptions, PushHandlers, PushSubscription, Transport } from '../transport.js';
import { ReferenceServer, RequestError, type ReferenceServerOptions } from './reference-server.js';
import { Sim } from './sim.js';

export const COLUMNS: ColumnDef[] = [
  { key: 'name', title: 'Name' },
  { key: 'qty', title: 'Qty' },
  { key: 'note', title: 'Note' },
  { key: 'code', title: 'Code' },
];

/**
 * A fake transport over a ReferenceServer with no delay. Tests can fail or hold any call,
 * and can push events by hand.
 */
export class FakeTransport implements Transport {
  mutations: Mutation[] = [];
  changeRequests: number[] = [];
  blockRequests: BlockRequest[] = [];
  viewportMessages: ViewportMessage[] = [];
  changeClientIds: Array<string | undefined> = [];
  subscribeCalls: number[] = [];
  subscribeContexts: Array<{ clientId: string; viewport?: boolean }> = [];
  /** Return an error to fail the next mutation call with it, or null to let it through. */
  mutationFault: (n: number, m: Mutation) => Error | null = () => null;
  /** As above, but the server still applies the mutation: the reply is lost. */
  lostReply: (n: number, m: Mutation) => boolean = () => false;
  changesFault: () => Error | null = () => null;
  tableInfoFault: () => Error | null = () => null;
  /** Replace the server's answer to getChanges. */
  changesOverride: ((since: number) => ChangesReply | ResetReply | null) | null = null;
  handlers: PushHandlers | null = null;
  subscription: PushSubscription | null = null;
  closedStreams = 0;
  private mutationCount = 0;
  push = false;
  subscribe?: Transport['subscribe'];

  constructor(readonly server: ReferenceServer) {}

  enablePush(): void {
    this.push = true;
    this.subscribe = (since, handlers, context) => {
      this.subscribeCalls.push(since);
      this.subscribeContexts.push({ ...context });
      this.handlers = handlers;
      const sub = {
        close: () => {
          this.closedStreams++;
          if (this.handlers === handlers) this.handlers = null;
        },
      };
      this.subscription = sub;
      return sub;
    };
  }

  async getTableInfo(): Promise<TableInfo> {
    const err = this.tableInfoFault();
    if (err) throw err;
    return this.server.tableInfo();
  }

  async getBlock(request: BlockRequest): Promise<BlockResponse> {
    this.blockRequests.push(request);
    try {
      return this.server.block(request);
    } catch (e) {
      throw asTransportError(e);
    }
  }

  async sendMutation(mutation: Mutation): Promise<MutationResult> {
    const n = ++this.mutationCount;
    this.mutations.push(structuredClone(mutation));
    const err = this.mutationFault(n, mutation);
    if (err) throw err;
    let result: MutationResult;
    try {
      result = this.server.mutate(structuredClone(mutation));
    } catch (e) {
      throw asTransportError(e);
    }
    if (this.lostReply(n, mutation)) throw new TransportError('network', 'reply lost');
    return result;
  }

  async getChanges(since: number, options: ChangesOptions = {}): Promise<ChangesReply | ResetReply> {
    this.changeRequests.push(since);
    const err = this.changesFault();
    if (err) throw err;
    const override = this.changesOverride?.(since);
    if (override) return override;
    this.changeClientIds.push(options.clientId);
    return this.server.changes(since, options.limit, options.clientId);
  }

  async setViewport(message: ViewportMessage): Promise<ViewportAck> {
    this.viewportMessages.push(structuredClone(message));
    try {
      return this.server.setViewport(message);
    } catch (e) {
      throw asTransportError(e);
    }
  }

  /** Deliver an event over the push stream. */
  pushEvent(ev: ChangeEvent): void {
    this.handlers?.onChange(structuredClone(ev));
  }

  /** Every event the server has, after a seq. */
  eventsAfter(seq: number): ChangeEvent[] {
    const r = this.server.changes(seq);
    return r.type === 'changes' ? r.events : [];
  }
}

function asTransportError(e: unknown): Error {
  if (e instanceof RequestError) return new TransportError(e.code as TransportError['code'], e.message, { status: e.status });
  return e as Error;
}

/** Storage in memory. `data` is what a reload finds. */
export function memoryStorage(data: string | null = null) {
  return {
    data,
    load(): string | null {
      return this.data;
    },
    save(next: string): void {
      this.data = next;
    },
    clear(): void {
      this.data = null;
    },
  };
}

export interface Harness {
  sim: Sim;
  server: ReferenceServer;
  engine: GridEngine;
  transport: FakeTransport;
  client: SyncClient;
  events: SyncEvent[];
  rowsView(): Array<{ key: string; values: Record<string, unknown> }>;
  cell(key: string, col: string): unknown;
  /** What the grid does on a user edit: change the cell, then tell the client. */
  edit(key: string, col: string, value: unknown): void;
  start(): Promise<void>;
  run(ms: number): Promise<void>;
}

export function makeHarness(
  options: {
    server?: ReferenceServerOptions;
    client?: Partial<SyncClientOptions>;
    push?: boolean;
    /** Join another harness's server and clock, as a second tab or a reloaded page does. */
    share?: Pick<Harness, 'sim' | 'server'>;
  } = {}
): Harness {
  const sim = options.share?.sim ?? new Sim();
  const server = options.share?.server ?? new ReferenceServer({ rows: 5, ...options.server });
  const transport = new FakeTransport(server);
  if (options.push) transport.enablePush();
  const engine = new GridEngine({ columns: COLUMNS, rows: [], strictRowKeys: true });
  let keyN = 0;
  const client = new SyncClient({
    transport,
    table: server.table,
    engine,
    clientId: 'me',
    generateKey: () => `k${keyN++}`,
    timers: sim.timers,
    random: () => 0.5,
    pollIntervalMs: 1000,
    ...options.client,
  });
  const events: SyncEvent[] = [];
  client.subscribe((e) => events.push(e));
  const h: Harness = {
    sim,
    server,
    engine,
    transport,
    client,
    events,
    rowsView: () =>
      engine.getState().rawRows.map((r) => {
        const values: Record<string, unknown> = {};
        for (const c of COLUMNS) values[c.key] = (r.data as Record<string, unknown>)[c.key] ?? null;
        return { key: String(r.id), values };
      }),
    cell: (key, col) => (engine.getRowById(key)?.data as Record<string, unknown> | undefined)?.[col],
    edit: (key, col, value) => {
      const before = h.cell(key, col) ?? null;
      engine.updateCell(key, col, value);
      client.applyLocalChanges([{ rowId: key, colKey: col, before, after: value }], 'edit');
    },
    start: async () => {
      const p = client.start();
      await sim.runFor(50);
      await p;
    },
    run: (ms) => sim.runFor(ms),
  };
  return h;
}
