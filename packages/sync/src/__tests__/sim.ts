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
} from '../protocol.js';
import type { Timers } from '../timers.js';
import type { ChangesOptions, PushHandlers, PushSubscription, Transport } from '../transport.js';
import { ReferenceServer, RequestError } from './reference-server.js';

/** A small seeded generator (mulberry32). The same seed gives the same run. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Task {
  at: number;
  id: number;
  fn: () => void;
  cancelled: boolean;
}

/** Virtual time. Nothing runs until `runFor` is called, and nothing waits in real time. */
export class Sim {
  now = 0;
  private nextId = 1;
  private tasks: Task[] = [];

  readonly timers: Timers = {
    setTimeout: (fn, ms) => this.schedule(fn, ms),
    clearTimeout: (h) => {
      (h as Task).cancelled = true;
    },
  };

  schedule(fn: () => void, delay: number): Task {
    const task: Task = { at: this.now + Math.max(0, delay), id: this.nextId++, fn, cancelled: false };
    this.tasks.push(task);
    return task;
  }

  async settle(): Promise<void> {
    for (let i = 0; i < 60; i++) await Promise.resolve();
  }

  async runFor(ms: number): Promise<void> {
    const end = this.now + ms;
    await this.settle();
    for (;;) {
      let best = -1;
      for (let i = 0; i < this.tasks.length; i++) {
        const t = this.tasks[i];
        if (t.cancelled) continue;
        if (best < 0 || t.at < this.tasks[best].at || (t.at === this.tasks[best].at && t.id < this.tasks[best].id)) {
          best = i;
        }
      }
      if (best < 0 || this.tasks[best].at > end) break;
      const [task] = this.tasks.splice(best, 1);
      this.now = Math.max(this.now, task.at);
      task.fn();
      await this.settle();
      if (this.tasks.length > 5000) this.tasks = this.tasks.filter((t) => !t.cancelled);
    }
    this.now = end;
  }
}

export interface LinkFaults {
  up: boolean;
  dropRequest: number;
  dropReply: number;
  duplicateRequest: number;
  pushDrop: number;
  pushDuplicate: number;
  minLatency: number;
  maxLatency: number;
}

export function calmLink(): LinkFaults {
  return {
    up: true,
    dropRequest: 0,
    dropReply: 0,
    duplicateRequest: 0,
    pushDrop: 0,
    pushDuplicate: 0,
    minLatency: 5,
    maxLatency: 40,
  };
}

export interface SimTransportOptions {
  push?: boolean;
}

/** A transport that talks to a ReferenceServer through a lossy, delayed link. */
export class SimTransport implements Transport {
  readonly faults: LinkFaults = calmLink();
  private sessions = new Set<{ close: () => void; fail: () => void }>();
  subscribe?: Transport['subscribe'];

  constructor(
    private readonly server: ReferenceServer,
    private readonly sim: Sim,
    private readonly rng: () => number,
    options: SimTransportOptions = {}
  ) {
    if (options.push) this.subscribe = (since, handlers) => this.openStream(since, handlers);
  }

  private latency(): number {
    const f = this.faults;
    return f.minLatency + this.rng() * (f.maxLatency - f.minLatency);
  }

  private call<R>(run: () => R): Promise<R> {
    return new Promise<R>((resolve, reject) => {
      this.sim.schedule(() => {
        const f = this.faults;
        if (!f.up || this.rng() < f.dropRequest) {
          reject(new TransportError('network', 'request lost'));
          return;
        }
        let result: R;
        try {
          result = run();
          if (this.rng() < f.duplicateRequest) run();
        } catch (err) {
          const e = err instanceof RequestError ? new TransportError(e2code(err.code), err.message, { status: err.status }) : (err as Error);
          this.sim.schedule(() => reject(e), this.latency());
          return;
        }
        this.sim.schedule(() => {
          if (!this.faults.up || this.rng() < this.faults.dropReply) reject(new TransportError('network', 'reply lost'));
          else resolve(structuredClone(result));
        }, this.latency());
      }, this.latency());
    });
  }

  getTableInfo(): Promise<TableInfo> {
    return this.call(() => this.server.tableInfo());
  }

  getBlock(request: BlockRequest): Promise<BlockResponse> {
    return this.call(() => this.server.block(request));
  }

  sendMutation(mutation: Mutation): Promise<MutationResult> {
    return this.call(() => this.server.mutate(structuredClone(mutation)));
  }

  getChanges(since: number, options: ChangesOptions = {}): Promise<ChangesReply | ResetReply> {
    return this.call(() => this.server.changes(since, options.limit));
  }

  /** Cut every open stream, as a dropped connection would. */
  dropStreams(): void {
    for (const s of Array.from(this.sessions)) s.fail();
  }

  private openStream(since: number, handlers: PushHandlers): PushSubscription {
    let closed = false;
    const deliver = (fn: () => void) => {
      this.sim.schedule(() => {
        if (!closed && this.faults.up) fn();
      }, this.latency());
    };
    const sendEvent = (ev: ChangeEvent, lossy: boolean) => {
      if (lossy && this.rng() < this.faults.pushDrop) return;
      deliver(() => handlers.onChange(structuredClone(ev)));
      if (lossy && this.rng() < this.faults.pushDuplicate) deliver(() => handlers.onChange(structuredClone(ev)));
    };
    const stop = () => {
      closed = true;
      unsub();
      this.sessions.delete(session);
    };
    const session = {
      close: stop,
      fail: () => {
        if (closed) return;
        stop();
        this.sim.schedule(() => handlers.onClose(new TransportError('network', 'stream dropped')), this.latency());
      },
    };
    const unsub = this.server.onChange((ev) => sendEvent(ev, true));
    this.sessions.add(session);

    if (!this.faults.up) {
      session.fail();
      return { close: stop };
    }
    const replay = this.server.changes(since);
    deliver(() => handlers.onOpen?.());
    if (replay.type === 'reset') {
      deliver(() => {
        stop();
        handlers.onReset(replay);
      });
    } else {
      for (const ev of replay.events) sendEvent(ev, false);
    }
    const beat = () => {
      if (closed) return;
      deliver(() => handlers.onHeartbeat(this.server.seq));
      this.sim.schedule(beat, 10_000);
    };
    this.sim.schedule(beat, 10_000);
    return { close: stop };
  }
}

function e2code(code: string): TransportError['code'] {
  return code as TransportError['code'];
}
