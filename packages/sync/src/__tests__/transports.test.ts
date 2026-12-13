import { describe, expect, it } from 'vitest';
import { HttpTransport, type FetchLike } from '../http-transport.js';
import { SseTransport, type EventSourceLike } from '../sse-transport.js';
import { WebSocketTransport, type WebSocketLike } from '../websocket-transport.js';
import { TransportError } from '../errors.js';
import type { ChangeEvent, Mutation, MutationResult } from '../protocol.js';
import type { PushHandlers } from '../transport.js';
import { Sim } from './sim.js';

function json(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    ...init,
  });
}

interface Seen {
  url: string;
  init: RequestInit;
}

function fakeFetch(reply: (seen: Seen) => Response | Promise<Response>): { fetch: FetchLike; seen: Seen[] } {
  const seen: Seen[] = [];
  return {
    seen,
    fetch: async (url, init = {}) => {
      const s = { url, init };
      seen.push(s);
      return reply(s);
    },
  };
}

const headersOf = (s: Seen) => s.init.headers as Record<string, string>;

describe('HttpTransport', () => {
  it('sends the protocol header, accepts JSON and reads table information', async () => {
    const { fetch, seen } = fakeFetch(() => json({ type: 'tableInfo', protocol: 1, table: 'orders' }));
    const t = new HttpTransport({ baseUrl: 'https://x.test/grid/', table: 'orders', fetch });
    const info = await t.getTableInfo();
    expect(info.table).toBe('orders');
    expect(seen[0].url).toBe('https://x.test/grid/tables/orders');
    expect(seen[0].init.method).toBe('GET');
    expect(headersOf(seen[0])).toMatchObject({ 'Cobalt-Protocol': '1', Accept: 'application/json' });
    expect(seen[0].init.body).toBeUndefined();
  });

  it('posts blocks and mutations as JSON', async () => {
    const { fetch, seen } = fakeFetch((s) =>
      s.url.endsWith('/blocks')
        ? json({ type: 'blockResponse', rows: [] })
        : json({ type: 'mutationResult', mutationId: '1', results: [] })
    );
    const t = new HttpTransport({ baseUrl: 'https://x.test', table: 'orders', fetch });
    await t.getBlock({
      type: 'blockRequest',
      table: 'orders',
      startRow: 0,
      endRow: 10,
      sortModel: [],
      filters: [],
      quickSearch: '',
      groupColumns: [],
    });
    const m: Mutation = { type: 'mutation', table: 'orders', clientId: 'c', mutationId: '1', operations: [] };
    await t.sendMutation(m);
    expect(seen[0].url).toBe('https://x.test/tables/orders/blocks');
    expect(seen[1].url).toBe('https://x.test/tables/orders/mutations');
    expect(seen[1].init.method).toBe('POST');
    expect(headersOf(seen[1])['Content-Type']).toBe('application/json');
    expect(JSON.parse(seen[1].init.body as string)).toEqual(m);
  });

  it('builds the changes query', async () => {
    const { fetch, seen } = fakeFetch(() => json({ type: 'changes', events: [] }));
    const t = new HttpTransport({ baseUrl: 'https://x.test', table: 'orders', fetch });
    await t.getChanges(7);
    await t.getChanges(8, { wait: 25, limit: 50 });
    expect(seen[0].url).toBe('https://x.test/tables/orders/changes?since=7&wait=0');
    expect(seen[1].url).toBe('https://x.test/tables/orders/changes?since=8&wait=25&limit=50');
  });

  it('adds headers from an object or an async function on every request', async () => {
    let n = 0;
    const { fetch, seen } = fakeFetch(() => json({ type: 'tableInfo' }));
    const t = new HttpTransport({
      baseUrl: 'https://x.test',
      table: 'orders',
      fetch,
      headers: async () => ({ Authorization: `Bearer t${++n}` }),
    });
    await t.getTableInfo();
    await t.getTableInfo();
    expect(headersOf(seen[0]).Authorization).toBe('Bearer t1');
    expect(headersOf(seen[1]).Authorization).toBe('Bearer t2');
  });

  it('maps an error reply to a typed error, with Retry-After', async () => {
    const { fetch } = fakeFetch(() =>
      json({ type: 'error', code: 'rate_limited', message: 'slow' }, { status: 429, headers: { 'Retry-After': '3' } })
    );
    const t = new HttpTransport({ baseUrl: 'https://x.test', table: 'orders', fetch });
    const err = (await t.getTableInfo().catch((e: unknown) => e)) as TransportError;
    expect(err).toBeInstanceOf(TransportError);
    expect(err).toMatchObject({ code: 'rate_limited', status: 429, retryAfter: 3, message: 'slow' });
    expect(err.retryable).toBe(true);
  });

  it('marks client errors as not retryable and server errors as retryable', async () => {
    const codes: Array<[number, string, boolean]> = [
      [400, 'unsupported_version', false],
      [401, 'unauthorized', false],
      [404, 'not_found', false],
      [413, 'too_large', false],
      [500, 'internal', true],
      [503, 'unavailable', true],
    ];
    for (const [status, code, retry] of codes) {
      const { fetch } = fakeFetch(() => json({ type: 'error', code, message: 'm' }, { status }));
      const t = new HttpTransport({ baseUrl: 'https://x.test', table: 'orders', fetch });
      const err = (await t.getTableInfo().catch((e: unknown) => e)) as TransportError;
      expect(err.code).toBe(code);
      expect(err.retryable).toBe(retry);
    }
  });

  it('falls back to the status when the error body is not JSON', async () => {
    const { fetch } = fakeFetch(() => new Response('<html>bad gateway</html>', { status: 503 }));
    const t = new HttpTransport({ baseUrl: 'https://x.test', table: 'orders', fetch });
    const err = (await t.getTableInfo().catch((e: unknown) => e)) as TransportError;
    expect(err).toMatchObject({ code: 'unavailable', status: 503 });
  });

  it('turns a network failure into a retryable error', async () => {
    const t = new HttpTransport({
      baseUrl: 'https://x.test',
      table: 'orders',
      fetch: async () => {
        throw new TypeError('Failed to fetch');
      },
    });
    const err = (await t.getTableInfo().catch((e: unknown) => e)) as TransportError;
    expect(err).toMatchObject({ code: 'network' });
    expect(err.retryable).toBe(true);
  });

  it('rejects a reply of the wrong type', async () => {
    const { fetch } = fakeFetch(() => json({ type: 'blockResponse' }));
    const t = new HttpTransport({ baseUrl: 'https://x.test', table: 'orders', fetch });
    const err = (await t.getTableInfo().catch((e: unknown) => e)) as TransportError;
    expect(err.code).toBe('bad_response');
  });

  it('times out a request that never answers, using the injected timers', async () => {
    const sim = new Sim();
    const fetch: FetchLike = (_url, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
      });
    const t = new HttpTransport({ baseUrl: 'https://x.test', table: 'orders', fetch, timers: sim.timers, timeoutMs: 5000 });
    const p = t.getTableInfo().catch((e: unknown) => e);
    await sim.runFor(4000);
    await sim.runFor(1500);
    const err = (await p) as TransportError;
    expect(err.code).toBe('timeout');
    expect(err.retryable).toBe(true);
  });

  it('aborts requests in flight when closed', async () => {
    const fetch: FetchLike = (_url, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
      });
    const t = new HttpTransport({ baseUrl: 'https://x.test', table: 'orders', fetch });
    const p = t.getTableInfo().catch((e: unknown) => e);
    await Promise.resolve();
    t.close();
    expect(((await p) as TransportError).code).toBe('closed');
    expect(((await t.getTableInfo().catch((e: unknown) => e)) as TransportError).code).toBe('closed');
  });
});

class FakeEventSource implements EventSourceLike {
  static all: FakeEventSource[] = [];
  onopen: ((ev: unknown) => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
  closed = false;
  private listeners = new Map<string, Array<(ev: { data: string }) => void>>();
  constructor(readonly url: string) {
    FakeEventSource.all.push(this);
  }
  addEventListener(type: string, fn: (ev: { data: string }) => void): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]);
  }
  close(): void {
    this.closed = true;
  }
  emit(type: string, data: unknown): void {
    for (const fn of this.listeners.get(type) ?? []) fn({ data: typeof data === 'string' ? data : JSON.stringify(data) });
  }
}

function recorder() {
  const log: string[] = [];
  const handlers: PushHandlers = {
    onOpen: () => log.push('open'),
    onChange: (e) => log.push(`change ${e.seq}`),
    onReset: (r) => log.push(`reset ${r.reason}`),
    onHeartbeat: (s) => log.push(`heartbeat ${s}`),
    onClose: (e) => log.push(`close ${e?.code ?? ''}`),
  };
  return { log, handlers };
}

const change = (seq: number): ChangeEvent => ({
  type: 'change',
  table: 'orders',
  seq,
  clientId: null,
  mutationId: null,
  entries: [],
});

describe('SseTransport without viewports', () => {
  it('leaves the client id out when the context says the server holds none', () => {
    FakeEventSource.all = [];
    const t = new SseTransport({ baseUrl: 'https://x.test/grid', table: 'orders', fetch: async () => json({}), eventSource: FakeEventSource });
    t.subscribe(5, recorder().handlers, { clientId: 'c', viewport: false });
    expect(FakeEventSource.all[0].url).toBe('https://x.test/grid/tables/orders/events?since=5');
  });
});

describe('SseTransport', () => {
  it('opens the events URL from a seq and passes on change, heartbeat and open', () => {
    FakeEventSource.all = [];
    const t = new SseTransport({
      baseUrl: 'https://x.test/grid',
      table: 'orders',
      fetch: async () => json({}),
      eventSource: FakeEventSource,
      token: () => 'a b',
    });
    const { log, handlers } = recorder();
    t.subscribe(5, handlers, { clientId: 'c' });
    const es = FakeEventSource.all[0];
    expect(es.url).toBe('https://x.test/grid/tables/orders/events?since=5&token=a%20b&clientId=c');
    es.onopen?.({});
    es.emit('change', change(6));
    es.emit('heartbeat', { type: 'heartbeat', seq: 6 });
    expect(log).toEqual(['open', 'change 6', 'heartbeat 6']);
  });

  it('closes the source on a reset so the browser does not reconnect with an old id', () => {
    FakeEventSource.all = [];
    const t = new SseTransport({ baseUrl: 'https://x.test', table: 'orders', fetch: async () => json({}), eventSource: FakeEventSource });
    const { log, handlers } = recorder();
    t.subscribe(5, handlers, { clientId: 'c' });
    const es = FakeEventSource.all[0];
    es.emit('reset', { type: 'reset', table: 'orders', seq: 90, reason: 'expired' });
    expect(es.closed).toBe(true);
    expect(log).toEqual(['reset expired']);
    es.emit('change', change(91));
    expect(log).toEqual(['reset expired']);
  });

  it('closes and reports an error rather than letting the browser retry', () => {
    FakeEventSource.all = [];
    const t = new SseTransport({ baseUrl: 'https://x.test', table: 'orders', fetch: async () => json({}), eventSource: FakeEventSource });
    const { log, handlers } = recorder();
    t.subscribe(0, handlers, { clientId: 'c' });
    const es = FakeEventSource.all[0];
    es.onerror?.({});
    expect(es.closed).toBe(true);
    expect(log).toEqual(['close network']);
  });

  it('reports a garbled message as a closed stream', () => {
    FakeEventSource.all = [];
    const t = new SseTransport({ baseUrl: 'https://x.test', table: 'orders', fetch: async () => json({}), eventSource: FakeEventSource });
    const { log, handlers } = recorder();
    t.subscribe(0, handlers, { clientId: 'c' });
    FakeEventSource.all[0].emit('change', 'not json');
    expect(log).toEqual(['close bad_response']);
  });

  it('stops delivering after close', () => {
    FakeEventSource.all = [];
    const t = new SseTransport({ baseUrl: 'https://x.test', table: 'orders', fetch: async () => json({}), eventSource: FakeEventSource });
    const { log, handlers } = recorder();
    const sub = t.subscribe(0, handlers, { clientId: 'c' });
    sub.close();
    FakeEventSource.all[0].emit('change', change(1));
    expect(log).toEqual([]);
    expect(FakeEventSource.all[0].closed).toBe(true);
  });
});

class FakeWebSocket implements WebSocketLike {
  static all: FakeWebSocket[] = [];
  readyState = 0;
  onopen: ((ev: unknown) => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onclose: ((ev: { code: number }) => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
  sent: unknown[] = [];
  closeCode: number | undefined;
  constructor(
    readonly url: string,
    readonly protocols?: string | string[]
  ) {
    FakeWebSocket.all.push(this);
  }
  send(data: string): void {
    this.sent.push(JSON.parse(data));
  }
  close(code?: number): void {
    this.closeCode = code;
    this.readyState = 3;
  }
  open(): void {
    this.readyState = 1;
    this.onopen?.({});
  }
  receive(msg: unknown): void {
    this.onmessage?.({ data: JSON.stringify(msg) });
  }
  serverClose(code: number): void {
    this.readyState = 3;
    this.onclose?.({ code });
  }
}

describe('WebSocketTransport', () => {
  const make = (extra: Partial<ConstructorParameters<typeof WebSocketTransport>[0]> = {}) => {
    FakeWebSocket.all = [];
    const calls: Seen[] = [];
    const t = new WebSocketTransport({
      baseUrl: 'https://x.test/grid',
      table: 'orders',
      webSocket: FakeWebSocket,
      fetch: async (url, init = {}) => {
        calls.push({ url, init });
        return json({ type: 'mutationResult', mutationId: '1', results: [], seq: null });
      },
      ...extra,
    });
    return { t, calls };
  };
  const mutation = (id: string): Mutation => ({ type: 'mutation', table: 'orders', clientId: 'c', mutationId: id, operations: [] });

  it('offers the subprotocol, subscribes from a seq and passes on messages', () => {
    const { t } = make({ token: 'tok' });
    const { log, handlers } = recorder();
    t.subscribe(12, handlers, { clientId: 'c1' });
    const ws = FakeWebSocket.all[0];
    expect(ws.url).toBe('wss://x.test/grid/tables/orders/socket?token=tok');
    expect(ws.protocols).toBe('cobalt-grid.v1');
    ws.open();
    expect(ws.sent[0]).toEqual({ type: 'subscribe', table: 'orders', clientId: 'c1', since: 12 });
    ws.receive(change(13));
    ws.receive({ type: 'heartbeat', seq: 13 });
    ws.receive({ type: 'reset', table: 'orders', seq: 99, reason: 'ahead' });
    ws.receive({ type: 'presence' });
    expect(log).toEqual(['open', 'change 13', 'heartbeat 13', 'reset ahead']);
  });

  it('sends a mutation over the open socket and matches the result by mutation id', async () => {
    const { t, calls } = make();
    t.subscribe(0, recorder().handlers, { clientId: 'c' });
    const ws = FakeWebSocket.all[0];
    ws.open();
    const p1 = t.sendMutation(mutation('1'));
    const p2 = t.sendMutation(mutation('2'));
    expect(ws.sent.slice(1)).toHaveLength(2);
    const result = (id: string): MutationResult => ({ type: 'mutationResult', table: 'orders', clientId: 'c', mutationId: id, seq: null, results: [] });
    ws.receive(result('2'));
    ws.receive(result('1'));
    expect((await p1).mutationId).toBe('1');
    expect((await p2).mutationId).toBe('2');
    expect(calls).toHaveLength(0);
  });

  it('sends a viewport message over the open socket and takes the acks in order', async () => {
    const { t, calls } = make();
    t.subscribe(0, recorder().handlers, { clientId: 'c' });
    const ws = FakeWebSocket.all[0];
    ws.open();
    const msg = (n: number) => ({ type: 'viewport' as const, table: 'orders', clientId: 'c', window: { startRow: n, endRow: n + 10, sortModel: [], filters: [], quickSearch: '' } });
    const p1 = t.setViewport(msg(0));
    const p2 = t.setViewport(msg(10)).catch((e: unknown) => e);
    expect(ws.sent.slice(1).map((m) => (m as { type: string }).type)).toEqual(['viewport', 'viewport']);
    ws.receive({ type: 'viewportAck', table: 'orders', clientId: 'c', seq: 5, window: msg(0).window });
    ws.receive({ type: 'error', code: 'bad_request', message: 'bad window' });
    expect((await p1).seq).toBe(5);
    expect(await p2).toMatchObject({ code: 'bad_request', status: 400 });
    expect(ws.readyState).toBe(1);
    expect(calls).toHaveLength(0);
  });

  it('matches viewport replies by request id, and drops a late ack after a timeout', async () => {
    const sim = new Sim();
    const { t } = make({ timers: sim.timers, timeoutMs: 2000 });
    t.subscribe(0, recorder().handlers, { clientId: 'c' });
    const ws = FakeWebSocket.all[0];
    ws.open();
    const msg = (n: number) => ({ type: 'viewport' as const, table: 'orders', clientId: 'c', window: { startRow: n, endRow: n + 10, sortModel: [], filters: [], quickSearch: '' } });
    const first = t.setViewport(msg(0)).catch((e: unknown) => e);
    await sim.runFor(2500);
    expect(((await first) as TransportError).code).toBe('timeout');
    const second = t.setViewport(msg(10));
    const ids = ws.sent.slice(1).map((m) => (m as { requestId?: string }).requestId);
    expect(ids).toHaveLength(2);
    expect(ids[0]).not.toBe(ids[1]);
    // The late ack for the first must not settle the second
    ws.receive({ type: 'viewportAck', table: 'orders', clientId: 'c', seq: 1, window: msg(0).window, requestId: ids[0] });
    let settled = false;
    void second.then(() => (settled = true));
    await Promise.resolve();
    expect(settled).toBe(false);
    ws.receive({ type: 'viewportAck', table: 'orders', clientId: 'c', seq: 2, window: msg(10).window, requestId: ids[1] });
    expect((await second).seq).toBe(2);
  });

  it('sends a viewport message over HTTP when no socket is open, and fails a waiting one when the socket closes', async () => {
    const seen: Seen[] = [];
    const { t } = make({
      fetch: async (url, init = {}) => {
        seen.push({ url, init });
        return json({ type: 'viewportAck', table: 'orders', clientId: 'c', seq: 1, window: null });
      },
    });
    const none = { type: 'viewport' as const, table: 'orders', clientId: 'c', window: null };
    await t.setViewport(none);
    expect(seen[0].url).toBe('https://x.test/grid/tables/orders/viewport');
    t.subscribe(0, recorder().handlers, { clientId: 'c' });
    const ws = FakeWebSocket.all[0];
    ws.open();
    const waiting = t.setViewport(none).catch((e: unknown) => e);
    ws.serverClose(1006);
    expect(await waiting).toMatchObject({ code: 'closed' });
    expect(seen).toHaveLength(1);
  });

  it('sends over HTTP when no socket is open', async () => {
    const { t, calls } = make();
    await t.sendMutation(mutation('1'));
    expect(calls[0].url).toBe('https://x.test/grid/tables/orders/mutations');
  });

  it('rejects the matching mutation on an error frame, and keeps the socket', async () => {
    const { t } = make();
    t.subscribe(0, recorder().handlers, { clientId: 'c' });
    const ws = FakeWebSocket.all[0];
    ws.open();
    const p = t.sendMutation(mutation('1')).catch((e: unknown) => e);
    ws.receive({ type: 'error', code: 'too_large', message: 'big', mutationId: '1' });
    const err = (await p) as TransportError;
    expect(err).toMatchObject({ code: 'too_large', status: 413 });
    expect(ws.readyState).toBe(1);
  });

  it('fails every pending mutation, retryably, on a rate limit or internal error with no mutation id', async () => {
    for (const code of ['rate_limited', 'internal', 'unavailable']) {
      const { t } = make();
      t.subscribe(0, recorder().handlers, { clientId: 'c' });
      const ws = FakeWebSocket.all[0];
      ws.open();
      const p1 = t.sendMutation(mutation('1')).catch((e: unknown) => e);
      const p2 = t.sendMutation(mutation('2')).catch((e: unknown) => e);
      ws.receive({ type: 'error', code, message: 'slow down' });
      for (const err of [(await p1) as TransportError, (await p2) as TransportError]) {
        expect(err.code).toBe(code);
        expect(err.retryable).toBe(true);
      }
      expect(ws.readyState).toBe(1);
    }
  });

  it('fails pending mutations on an unauthorized error with no mutation id, not retryably', async () => {
    const { t } = make();
    t.subscribe(0, recorder().handlers, { clientId: 'c' });
    const ws = FakeWebSocket.all[0];
    ws.open();
    const p = t.sendMutation(mutation('1')).catch((e: unknown) => e);
    ws.receive({ type: 'error', code: 'unauthorized', message: 'no' });
    const err = (await p) as TransportError;
    expect(err).toMatchObject({ code: 'unauthorized', retryable: false });
  });

  it('leaves pending mutations alone on a bad_request with no mutation id', async () => {
    const { t } = make();
    t.subscribe(0, recorder().handlers, { clientId: 'c' });
    const ws = FakeWebSocket.all[0];
    ws.open();
    let settled = false;
    t.sendMutation(mutation('1')).then(
      () => (settled = true),
      () => (settled = true)
    );
    ws.receive({ type: 'error', code: 'bad_request', message: 'bad presence' });
    await Promise.resolve();
    expect(settled).toBe(false);
  });

  it('fails pending mutations with a retryable error when the socket closes', async () => {
    const { t } = make();
    const { log, handlers } = recorder();
    t.subscribe(0, handlers, { clientId: 'c' });
    const ws = FakeWebSocket.all[0];
    ws.open();
    const p = t.sendMutation(mutation('1')).catch((e: unknown) => e);
    ws.serverClose(1006);
    const err = (await p) as TransportError;
    expect(err.code).toBe('closed');
    expect(err.retryable).toBe(true);
    expect(log).toEqual(['open', 'close closed']);
  });

  it('times out a mutation with no result, using the injected timers', async () => {
    const sim = new Sim();
    const { t } = make({ timers: sim.timers, timeoutMs: 2000 });
    t.subscribe(0, recorder().handlers, { clientId: 'c' });
    FakeWebSocket.all[0].open();
    const p = t.sendMutation(mutation('1')).catch((e: unknown) => e);
    await sim.runFor(2500);
    expect(((await p) as TransportError).code).toBe('timeout');
  });

  it('maps close codes: 4400, 4403 and 4404 are final, 4401 and 4429 are not', () => {
    const cases: Array<[number, string, boolean]> = [
      [4400, 'bad_request', true],
      [4401, 'unauthorized', false],
      [4403, 'forbidden', true],
      [4404, 'not_found', true],
      [4429, 'rate_limited', false],
      [1011, 'internal', false],
    ];
    for (const [code, name, fatal] of cases) {
      const { t } = make();
      let got: TransportError | undefined;
      t.subscribe(0, { ...recorder().handlers, onClose: (e) => (got = e) }, { clientId: 'c' });
      FakeWebSocket.all[0].serverClose(code);
      expect(got).toMatchObject({ code: name, fatal });
    }
  });

  it('does not report a close that the caller asked for', () => {
    const { t } = make();
    const { log, handlers } = recorder();
    const sub = t.subscribe(0, handlers, { clientId: 'c' });
    sub.close();
    FakeWebSocket.all[0].serverClose(1000);
    expect(log).toEqual([]);
    expect(FakeWebSocket.all[0].closeCode).toBe(1000);
  });
});
