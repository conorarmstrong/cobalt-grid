import { describe, expect, it, vi } from 'vitest';
import { PresenceClient, type PresenceSource } from '../presence.js';
import { HttpTransport, type FetchLike } from '../http-transport.js';
import { SseTransport, type EventSourceLike } from '../sse-transport.js';
import { WebSocketTransport, type WebSocketLike } from '../websocket-transport.js';
import type { ClientPresence, PresenceList, ServerPresence, TableInfo } from '../protocol.js';
import type { Timers } from '../timers.js';
import type { PushHandlers, Transport } from '../transport.js';

class Clock implements Timers {
  time = 0;
  private next = 1;
  private jobs = new Map<number, { at: number; fn: () => void }>();
  setTimeout(fn: () => void, ms: number): unknown {
    const id = this.next++;
    this.jobs.set(id, { at: this.time + ms, fn });
    return id;
  }
  clearTimeout(h: unknown): void {
    this.jobs.delete(h as number);
  }
  advance(ms: number): void {
    const end = this.time + ms;
    for (;;) {
      let best: [number, { at: number; fn: () => void }] | null = null;
      for (const j of this.jobs) if (j[1].at <= end && (!best || j[1].at < best[1].at)) best = j;
      if (!best) break;
      this.jobs.delete(best[0]);
      this.time = Math.max(this.time, best[1].at);
      best[1].fn();
    }
    this.time = end;
  }
  now = () => this.time;
}

const remote = (clientId: string, key: string, column = 'name', name = 'Sam'): ServerPresence => ({
  type: 'presence',
  table: 'orders',
  clientId,
  cell: { key, column },
  user: { id: `u-${clientId}`, name },
  at: '2026-12-10T14:03:20.551Z',
});

function setup(options: { list?: ServerPresence[]; features?: boolean; pollIntervalMs?: number; pushing?: boolean } = {}) {
  const clock = new Clock();
  const sent: ClientPresence[] = [];
  const polls: string[] = [];
  let list = options.list ?? [];
  const transport = {
    getPresence: vi.fn(async (id: string): Promise<PresenceList> => {
      polls.push(id);
      return { type: 'presenceList', table: 'orders', entries: list };
    }),
    sendPresence: vi.fn(async (p: ClientPresence): Promise<PresenceList | null> => {
      sent.push(p);
      return { type: 'presenceList', table: 'orders', entries: list };
    }),
    ...(options.pushing ? { subscribe: () => ({ close() {} }) } : {}),
  } as unknown as Transport;
  let push: ((p: ServerPresence) => void) | null = null;
  const source: PresenceSource = {
    onPresence: (fn) => {
      push = fn;
      return () => {
        push = null;
      };
    },
    tableInfo: { features: { presence: options.features ?? true } } as TableInfo,
  };
  const client = new PresenceClient({
    transport,
    table: 'orders',
    clientId: 'me',
    source,
    timers: clock,
    now: clock.now,
    pollIntervalMs: options.pollIntervalMs,
  });
  return { clock, sent, polls, client, transport, setList: (l: ServerPresence[]) => (list = l), pushed: (p: ServerPresence) => push?.(p) };
}

const cell = (key: string, column = 'name') => ({ key, column });
const flush = () => new Promise((r) => setTimeout(r, 0));

describe('PresenceClient sending', () => {
  it('sends the first cell at once and throttles the rest to the latest', () => {
    const { client, clock, sent } = setup();
    client.start();
    client.setActiveCell(cell('a'));
    expect(sent.map((s) => s.cell)).toEqual([cell('a')]);
    client.setActiveCell(cell('b'));
    client.setActiveCell(cell('c'));
    expect(sent).toHaveLength(1);
    clock.advance(249);
    expect(sent).toHaveLength(1);
    clock.advance(1);
    expect(sent.map((s) => s.cell)).toEqual([cell('a'), cell('c')]);
    expect(sent[1]).toMatchObject({ type: 'presence', table: 'orders', clientId: 'me' });
  });

  it('ignores a repeat of the same cell', () => {
    const { client, clock, sent } = setup();
    client.start();
    client.setActiveCell(cell('a'));
    client.setActiveCell(cell('a'));
    clock.advance(300);
    client.setActiveCell(cell('a'));
    expect(sent).toHaveLength(1);
  });

  it('resends every 15 seconds while there is a cell and stops with a null cell', () => {
    const { client, clock, sent } = setup();
    client.start();
    client.setActiveCell(cell('a'));
    clock.advance(15_000);
    expect(sent).toHaveLength(2);
    clock.advance(15_000);
    expect(sent).toHaveLength(3);
    clock.advance(300);
    client.setActiveCell(null);
    expect(sent[3].cell).toBeNull();
    clock.advance(60_000);
    expect(sent).toHaveLength(4);
  });

  it('never resends later than every 15 seconds, whatever resendMs says', () => {
    const clock = new Clock();
    const sendPresence = vi.fn(async () => null);
    const c = new PresenceClient({
      transport: { sendPresence, getPresence: async () => ({ type: 'presenceList', table: 'orders', entries: [] }) } as unknown as Transport,
      table: 'orders',
      clientId: 'me',
      resendMs: 60_000,
      timers: clock,
      now: clock.now,
    });
    c.start();
    c.setActiveCell(cell('a'));
    clock.advance(15_000);
    expect(sendPresence).toHaveBeenCalledTimes(2);
    c.stop();
  });

  it('sends a cell set before start, and says it left on stop', () => {
    const { client, sent } = setup();
    client.setActiveCell(cell('a'));
    expect(sent).toHaveLength(0);
    client.start();
    expect(sent.map((s) => s.cell)).toEqual([cell('a')]);
    client.stop();
    expect(sent[1].cell).toBeNull();
  });

  it('does nothing when the server has no presence', () => {
    const { client, sent, transport } = setup({ features: false });
    expect(client.supported).toBe(false);
    client.start();
    client.setActiveCell(cell('a'));
    expect(sent).toHaveLength(0);
    expect(transport.getPresence).not.toHaveBeenCalled();
  });

  it('is unsupported when the transport cannot carry presence', () => {
    const c = new PresenceClient({ transport: {} as Transport, table: 'orders', clientId: 'me' });
    expect(c.supported).toBe(false);
    c.start();
    c.setActiveCell(cell('a'));
    c.stop();
  });

  it('reports a failed send and keeps going', async () => {
    const onError = vi.fn();
    const clock = new Clock();
    const c = new PresenceClient({
      transport: {
        sendPresence: async () => {
          throw new Error('down');
        },
        getPresence: async () => ({ type: 'presenceList', table: 'orders', entries: [] }),
      } as unknown as Transport,
      table: 'orders',
      clientId: 'me',
      timers: clock,
      now: clock.now,
      onError,
    });
    c.start();
    c.setActiveCell(cell('a'));
    await flush();
    expect(onError).toHaveBeenCalledOnce();
    clock.advance(15_000);
    await flush();
    expect(onError).toHaveBeenCalledTimes(2);
  });
});

describe('PresenceClient receiving', () => {
  it('loads the list on start and notifies once', async () => {
    const { client, polls } = setup({ list: [remote('a', 'r1', 'name', 'Ann'), remote('me', 'r9')] });
    const seen: number[] = [];
    client.subscribe((e) => seen.push(e.length));
    client.start();
    await flush();
    expect(polls).toEqual(['me']);
    expect(client.entries).toEqual([
      { clientId: 'a', user: { id: 'u-a', name: 'Ann' }, cell: cell('r1'), at: '2026-12-10T14:03:20.551Z' },
    ]);
    expect(seen).toEqual([1]);
  });

  it('applies pushed presence, moves, and removal by a null cell', () => {
    const { client, pushed } = setup();
    client.start();
    pushed(remote('a', 'r1'));
    const first = client.entries;
    pushed(remote('a', 'r1'));
    expect(client.entries).toBe(first);
    pushed(remote('a', 'r2'));
    expect(client.entries[0].cell.key).toBe('r2');
    pushed({ ...remote('a', 'r2'), cell: null });
    expect(client.entries).toEqual([]);
  });

  it('ignores its own client id and other tables', () => {
    const { client, pushed } = setup();
    client.start();
    pushed(remote('me', 'r1'));
    pushed({ ...remote('a', 'r1'), table: 'other' });
    expect(client.entries).toEqual([]);
  });

  it('expires an entry 30 seconds after it was last seen and keeps refreshed ones', () => {
    const { client, clock, pushed } = setup();
    const seen: number[] = [];
    client.start();
    client.subscribe((e) => seen.push(e.length));
    pushed(remote('a', 'r1'));
    pushed(remote('b', 'r2'));
    clock.advance(20_000);
    pushed(remote('b', 'r2'));
    clock.advance(9_999);
    expect(client.entries).toHaveLength(2);
    clock.advance(2);
    expect(client.entries.map((e) => e.clientId)).toEqual(['b']);
    clock.advance(30_000);
    expect(client.entries).toEqual([]);
    expect(seen).toEqual([1, 2, 1, 0]);
  });

  it('replaces the list with each server reply', async () => {
    const { client, clock, setList, pushed } = setup();
    client.start();
    await flush();
    pushed(remote('a', 'r1'));
    setList([remote('b', 'r2')]);
    client.setActiveCell(cell('x'));
    await flush();
    expect(client.entries.map((e) => e.clientId)).toEqual(['b']);
    clock.advance(0);
  });

  it('polls when there is no pushing source', async () => {
    const clock = new Clock();
    const getPresence = vi.fn(async () => ({ type: 'presenceList' as const, table: 'orders', entries: [remote('a', 'r1')] }));
    const c = new PresenceClient({
      transport: { getPresence, sendPresence: async () => null } as unknown as Transport,
      table: 'orders',
      clientId: 'me',
      timers: clock,
      now: clock.now,
    });
    c.start();
    await flush();
    clock.advance(5_000);
    await flush();
    clock.advance(5_000);
    expect(getPresence).toHaveBeenCalledTimes(3);
    c.stop();
    clock.advance(20_000);
    expect(getPresence).toHaveBeenCalledTimes(3);
    expect(c.entries).toEqual([]);
  });

  it('does not poll when a pushing source is given', async () => {
    const { client, clock, polls } = setup({ pushing: true });
    client.start();
    await flush();
    clock.advance(60_000);
    expect(polls.length).toBeLessThanOrEqual(1);
  });
});

describe('transports carry presence', () => {
  const list = { type: 'presenceList', table: 'orders', entries: [] };
  const fetchOk = (seen: { url: string; init?: RequestInit }[]): FetchLike => async (url, init) => {
    seen.push({ url, init });
    return new Response(JSON.stringify(list), { status: 200 });
  };

  it('HTTP: GET with the client id and POST with the message', async () => {
    const seen: { url: string; init?: RequestInit }[] = [];
    const t = new HttpTransport({ baseUrl: 'https://x.test/grid', table: 'orders', fetch: fetchOk(seen) });
    await t.getPresence('a b');
    expect(seen[0].url).toBe('https://x.test/grid/tables/orders/presence?clientId=a%20b');
    expect(seen[0].init?.method).toBe('GET');
    const msg: ClientPresence = { type: 'presence', table: 'orders', clientId: 'a', cell: cell('r1') };
    expect(await t.sendPresence(msg)).toEqual(list);
    expect(seen[1].url).toBe('https://x.test/grid/tables/orders/presence');
    expect(JSON.parse(String(seen[1].init?.body))).toEqual(msg);
  });

  it('SSE: passes pushed presence to the handler', () => {
    const listeners = new Map<string, (ev: { data: string }) => void>();
    class ES implements EventSourceLike {
      onopen = null;
      onerror = null;
      constructor(public url: string) {}
      addEventListener(type: string, fn: (ev: { data: string }) => void) {
        listeners.set(type, fn);
      }
      close() {}
    }
    const t = new SseTransport({ baseUrl: 'https://x.test', table: 'orders', eventSource: ES });
    const onPresence = vi.fn();
    t.subscribe(0, { onChange() {}, onReset() {}, onHeartbeat() {}, onClose() {}, onPresence } as PushHandlers);
    listeners.get('presence')!({ data: JSON.stringify(remote('a', 'r1')) });
    expect(onPresence).toHaveBeenCalledWith(remote('a', 'r1'));
  });

  it('WebSocket: sends over the open socket and receives pushes, else falls back to HTTP', async () => {
    const sentFrames: string[] = [];
    const made: FakeSocket[] = [];
    class FakeSocket implements WebSocketLike {
      readyState = 0;
      onopen: WebSocketLike['onopen'] = null;
      onmessage: WebSocketLike['onmessage'] = null;
      onclose: WebSocketLike['onclose'] = null;
      onerror: WebSocketLike['onerror'] = null;
      constructor() {
        made.push(this);
      }
      send(d: string) {
        sentFrames.push(d);
      }
      close() {}
    }
    const seen: { url: string; init?: RequestInit }[] = [];
    const t = new WebSocketTransport({ baseUrl: 'https://x.test', table: 'orders', webSocket: FakeSocket, fetch: fetchOk(seen) });
    const msg: ClientPresence = { type: 'presence', table: 'orders', clientId: 'a', cell: null };
    await t.sendPresence(msg);
    expect(seen).toHaveLength(1);
    const onPresence = vi.fn();
    t.subscribe(0, { onChange() {}, onReset() {}, onHeartbeat() {}, onClose() {}, onPresence }, { clientId: 'a' });
    const sock = made[0];
    sock.readyState = 1;
    sock.onopen?.({});
    expect(await t.sendPresence(msg)).toBeNull();
    expect(sentFrames.map((f) => JSON.parse(f).type)).toEqual(['subscribe', 'presence']);
    sock.onmessage?.({ data: JSON.stringify(remote('b', 'r2')) });
    expect(onPresence).toHaveBeenCalledWith(remote('b', 'r2'));
  });
});
