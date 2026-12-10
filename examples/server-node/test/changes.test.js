import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { T, set, sleep, start } from './helpers.js';

let s;
let S;
before(async () => {
  s = await start({ heartbeatMs: 200, historyKeep: 5 });
});
after(() => s.close());
beforeEach(async () => {
  S = await s.reset();
});

async function rename(n) {
  const row = (await s.block({ startRow: 0, endRow: 1 })).body.rows[0];
  return s.mutate([set(row.key, 'name', `N${n}`, row.values.name, row.version)]);
}

describe('changes since N', () => {
  test('one event with the accepted entry', async () => {
    await s.mutate([set('r001', 'name', 'Alpha', 'Row 001')], { clientId: 'kit', mutationId: '9' });
    const r = await s.changes(S);
    assert.equal(r.status, 200);
    assert.equal(r.body.type, 'changes');
    assert.equal(r.body.since, S);
    assert.equal(r.body.seq, S + 1);
    assert.equal(r.body.hasMore, false);
    const [e] = r.body.events;
    assert.equal(e.seq, S + 1);
    assert.equal(e.clientId, 'kit');
    assert.equal(e.mutationId, '9');
    assert.match(e.at, /^\d{4}-\d\d-\d\dT[\d:.]+Z$/);
    assert.deepEqual(e.entries, [{ kind: 'update', key: 'r001', version: 2, fields: { name: 'Alpha' } }]);
  });

  test('three mutations, in order, with limit and hasMore', async () => {
    await s.mutate([set('r001', 'name', 'A', 'Row 001')]);
    await s.mutate([{ op: 'add', key: 'k1', values: { name: 'K' } }, { op: 'move', key: 'k1', afterKey: null }]);
    await s.mutate([{ op: 'remove', key: 'r002' }]);
    const all = (await s.changes(S)).body;
    assert.deepEqual(all.events.map((e) => e.seq), [S + 1, S + 2, S + 3]);
    assert.deepEqual(all.events[1].entries.map((e) => e.kind), ['add', 'move']);
    assert.deepEqual(all.events[2].entries, [{ kind: 'remove', key: 'r002' }]);
    const one = (await s.changes(S, '&limit=1')).body;
    assert.equal(one.events.length, 1);
    assert.equal(one.seq, S + 1);
    assert.equal(one.hasMore, true);
    assert.equal((await s.changes(S + 1, '&limit=1')).body.events[0].seq, S + 2);
  });

  test('nothing new answers at once', async () => {
    const t0 = Date.now();
    const r = await s.changes(S, '&wait=0');
    assert.deepEqual(r.body.events, []);
    assert.equal(r.body.seq, S);
    assert.ok(Date.now() - t0 < 2000);
  });

  test('a fixture reset raises seq by exactly 1 and expires followers', async () => {
    await rename(1);
    const before = (await s.info()).seq;
    const newSeq = await s.reset();
    assert.equal(newSeq, before + 1);
    const info = await s.info();
    assert.equal(info.seq, newSeq);
    const r = await s.changes(before);
    assert.deepEqual(r.body, { type: 'reset', table: T, seq: newSeq, reason: 'expired' });
    const now = await s.changes(newSeq);
    assert.equal(now.body.type, 'changes');
    assert.deepEqual(now.body.events, []);
  });

  test('a reset clears stored mutation results', async () => {
    const opts = { clientId: 'kit', mutationId: 'same' };
    assert.equal((await s.mutate([set('r001', 'name', 'A', 'Row 001')], opts)).body.seq, S + 1);
    await s.reset();
    const again = await s.mutate([set('r001', 'name', 'B', 'ROW 001')], opts);
    assert.equal(again.body.results[0].status, 'applied');
    assert.equal(again.body.results[0].value, 'B');
  });

  test('a held long poll answers reset when a fixture reset happens', { timeout: 10000 }, async () => {
    const t0 = Date.now();
    const waiting = s.changes(S, '&wait=5');
    await sleep(150);
    const newSeq = await s.reset();
    const r = await waiting;
    assert.deepEqual(r.body, { type: 'reset', table: T, seq: newSeq, reason: 'expired' });
    assert.ok(Date.now() - t0 < 3000);
  });

  test('ahead and expired give a reset', async () => {
    const ahead = await s.changes(S + 1);
    assert.deepEqual(ahead.body, { type: 'reset', table: T, seq: S, reason: 'ahead' });
    await rename(1);
    const before = (await s.info()).seq;
    const newSeq = await s.reset();
    assert.ok(newSeq >= before);
    const expired = await s.changes(before - 1);
    assert.equal(expired.body.type, 'reset');
    assert.equal(expired.body.reason, 'expired');
    assert.equal(expired.body.seq, newSeq);
  });

  test('history is trimmed to historyKeep and older callers reset', async () => {
    for (let i = 0; i < 12; i += 1) await rename(i);
    assert.equal((await s.changes(S)).body.reason, 'expired');
    const recent = (await s.changes(S + 7)).body;
    assert.equal(recent.type, 'changes');
    assert.deepEqual(recent.events.map((e) => e.seq), [S + 8, S + 9, S + 10, S + 11, S + 12]);
  });

  test('bad parameters', async () => {
    for (const q of ['', '?since=-1', '?since=abc', '?since=1.5', `?since=${S}&limit=0`, `?since=${S}&wait=-1`]) {
      const r = await s.call('GET', `/tables/${T}/changes${q}`);
      assert.equal(r.status, 400, q);
      assert.equal(r.body.code, 'bad_request');
    }
  });

  test('long poll holds, then wakes on a mutation', async () => {
    const t0 = Date.now();
    const waiting = s.changes(S, '&wait=5');
    await sleep(150);
    await s.mutate([set('r003', 'name', 'Wake', 'Row 003')]);
    const r = await waiting;
    assert.equal(r.body.events.length, 1);
    assert.equal(r.body.events[0].seq, S + 1);
    assert.ok(Date.now() - t0 < 3000);
  });

  test('long poll times out with an empty reply', { timeout: 10000 }, async () => {
    const t0 = Date.now();
    const r = await s.changes(S, '&wait=1');
    assert.deepEqual(r.body.events, []);
    assert.equal(r.body.seq, S);
    assert.ok(Date.now() - t0 >= 900);
  });

  test('a reset is never delayed', async () => {
    const t0 = Date.now();
    assert.equal((await s.changes(S + 5, '&wait=5')).body.reason, 'ahead');
    assert.ok(Date.now() - t0 < 1000);
  });
});

describe('SSE', () => {
  async function open(path, headers = {}) {
    const res = await fetch(s.base + path, { headers });
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    async function next(ms = 3000) {
      for (;;) {
        const i = buf.indexOf('\n\n');
        if (i >= 0) {
          const block = buf.slice(0, i);
          buf = buf.slice(i + 2);
          return block;
        }
        const r = await Promise.race([reader.read(), sleep(ms).then(() => ({ timeout: true }))]);
        if (r.timeout) throw new Error(`no data; buffer: ${buf}`);
        if (r.done) return null;
        buf += dec.decode(r.value);
      }
    }
    return { res, next, close: () => reader.cancel() };
  }
  const parse = (block) => Object.fromEntries(block.split('\n').map((l) => [l.slice(0, l.indexOf(': ')), l.slice(l.indexOf(': ') + 2)]));

  test('replays missed events then streams live ones', async () => {
    await rename(1);
    const sse = await open(`/tables/${T}/events?since=${S}`);
    assert.equal(sse.res.status, 200);
    assert.equal(sse.res.headers.get('content-type'), 'text/event-stream');
    assert.equal(await sse.next(), 'retry: 3000');
    const a = parse(await sse.next());
    assert.equal(a.event, 'change');
    assert.equal(a.id, String(S + 1));
    assert.equal(JSON.parse(a.data).entries[0].fields.name, 'N1');
    await rename(2);
    const b = parse(await sse.next());
    assert.equal(b.id, String(S + 2));
    await sse.close();
  });

  test('Last-Event-ID beats since, and heartbeats arrive', async () => {
    await rename(1);
    await rename(2);
    const sse = await open(`/tables/${T}/events?since=0`, { 'Last-Event-ID': String(S + 1) });
    await sse.next();
    assert.equal(parse(await sse.next()).id, String(S + 2));
    const beat = parse(await sse.next());
    assert.equal(beat.event, 'heartbeat');
    assert.deepEqual(JSON.parse(beat.data), { type: 'heartbeat', seq: S + 2 });
    await sse.close();
  });

  test('a stale position gets a reset event then the stream ends', async () => {
    const sse = await open(`/tables/${T}/events?since=${S + 50}`);
    await sse.next();
    const r = parse(await sse.next());
    assert.equal(r.event, 'reset');
    assert.equal(JSON.parse(r.data).reason, 'ahead');
    assert.equal(await sse.next(), null);
  });

  test('a held stream gets a reset when a fixture reset happens', async () => {
    const sse = await open(`/tables/${T}/events?since=${S}`);
    await sse.next();
    const newSeq = await s.reset();
    const r = parse(await sse.next());
    assert.equal(r.event, 'reset');
    assert.deepEqual(JSON.parse(r.data), { type: 'reset', table: T, seq: newSeq, reason: 'expired' });
    assert.equal(await sse.next(), null);
  });

  test('errors before the stream use HTTP', async () => {
    assert.equal((await s.call('GET', `/tables/${T}/events`)).status, 400);
    assert.equal((await s.call('GET', '/tables/nope/events?since=0')).status, 404);
    const noProto = await fetch(`${s.base}/tables/${T}/events?since=${S}`, { headers: { 'Cobalt-Protocol': '2' } });
    assert.equal(noProto.status, 200);
    await noProto.body.cancel();
  });
});

describe('WebSocket', () => {
  function connect(path = `/tables/${T}/socket`, protocols = 'cobalt-grid.v1') {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(s.base.replace('http', 'ws') + path, protocols);
      const inbox = [];
      let wake = null;
      ws.on('message', (d) => {
        inbox.push(JSON.parse(d.toString()));
        wake?.();
      });
      const closed = new Promise((r) => ws.on('close', (code) => r(code)));
      const api = {
        ws,
        closed,
        send: (m) => ws.send(typeof m === 'string' ? m : JSON.stringify(m)),
        async next(ms = 3000) {
          const end = Date.now() + ms;
          while (!inbox.length) {
            if (Date.now() > end) throw new Error('no message');
            await new Promise((r) => {
              wake = r;
              setTimeout(r, 50);
            });
          }
          return inbox.shift();
        },
      };
      ws.on('open', () => resolve(api));
      ws.on('error', reject);
      ws.on('unexpected-response', (req, res) => reject(Object.assign(new Error('refused'), { status: res.statusCode })));
    });
  }

  test('subscribe, mutate over the socket, receive the change', async () => {
    const c = await connect();
    assert.equal(c.ws.protocol, 'cobalt-grid.v1');
    c.send({ type: 'subscribe', table: T, clientId: 'ws1', since: S });
    c.send({ type: 'mutation', table: T, clientId: 'ws1', mutationId: '1', operations: [set('r001', 'name', 'ViaWs', 'Row 001')] });
    const msgs = [await c.next(), await c.next()];
    const result = msgs.find((m) => m.type === 'mutationResult');
    const change = msgs.find((m) => m.type === 'change');
    assert.equal(result.mutationId, '1');
    assert.equal(result.results[0].status, 'applied');
    assert.equal(change.seq, S + 1);
    assert.equal(change.clientId, 'ws1');
    c.ws.close();
  });

  test('two sockets see each others changes, and an HTTP edit reaches a socket', async () => {
    const a = await connect();
    const b = await connect();
    a.send({ type: 'subscribe', table: T, clientId: 'a', since: S });
    b.send({ type: 'subscribe', table: T, clientId: 'b', since: S });
    await sleep(50);
    await s.mutate([set('r004', 'qty', 44, 4)], { clientId: 'http', mutationId: '1' });
    assert.equal((await a.next()).seq, S + 1);
    assert.equal((await b.next()).clientId, 'http');
    a.ws.close();
    b.ws.close();
  });

  test('request errors keep the socket open and carry the mutation id', async () => {
    const c = await connect();
    c.send({ type: 'mutation', table: T, clientId: 'bad id!', mutationId: '77', operations: [] });
    const e = await c.next();
    assert.deepEqual([e.type, e.code, e.mutationId], ['error', 'bad_request', '77']);
    c.send({ type: 'mutation', table: T, clientId: 'ok', mutationId: '78', operations: [set('zzz', 'name', 'x', null)] });
    assert.equal((await c.next()).type, 'mutationResult');
    c.ws.close();
  });

  test('replayed mutation over the socket returns the stored result', async () => {
    const c = await connect();
    const m = { type: 'mutation', table: T, clientId: 'rp', mutationId: '1', operations: [{ op: 'add', key: 'w1', values: {} }] };
    c.send(m);
    const one = await c.next();
    c.send(m);
    assert.deepEqual(await c.next(), one);
    assert.equal((await s.info()).seq, S + 1);
    c.ws.close();
  });

  test('stale subscribe gets a reset and the socket stays open', async () => {
    const c = await connect();
    c.send({ type: 'subscribe', table: T, clientId: 'x', since: S + 9 });
    assert.equal((await c.next()).reason, 'ahead');
    c.send({ type: 'subscribe', table: T, clientId: 'x', since: S });
    await s.mutate([set('r001', 'qty', 3, 1)]);
    assert.equal((await c.next()).seq, S + 1);
    c.ws.close();
  });

  test('a subscribed socket gets a reset when a fixture reset happens', async () => {
    const c = await connect();
    c.send({ type: 'subscribe', table: T, clientId: 'x', since: S });
    await sleep(50);
    const newSeq = await s.reset();
    assert.deepEqual(await c.next(), { type: 'reset', table: T, seq: newSeq, reason: 'expired' });
    c.ws.close();
  });

  test('heartbeats', async () => {
    const c = await connect();
    assert.equal((await c.next()).type, 'heartbeat');
    c.ws.close();
  });

  test('close codes and refusals', async () => {
    const junk = await connect();
    junk.send('not json');
    assert.equal(await junk.closed, 4400);
    const unknown = await connect();
    unknown.send({ type: 'frobnicate' });
    assert.equal(await unknown.closed, 4400);
    const noTable = await connect('/tables/nope/socket');
    assert.equal(await noTable.closed, 4404);
    await assert.rejects(connect(`/tables/${T}/socket`, 'other.v1'), (e) => e.status === 400);
  });
});

describe('CORS', () => {
  test('preflight allows the protocol headers', async () => {
    const r = await fetch(`${s.base}/tables/${T}/mutations`, { method: 'OPTIONS' });
    assert.equal(r.status, 204);
    assert.match(r.headers.get('access-control-allow-headers'), /Cobalt-Protocol.*Content-Type.*Authorization/);
    assert.equal(r.headers.get('access-control-allow-origin'), '*');
  });
});

describe('authenticate hook', () => {
  test('refuses with 401 on HTTP, SSE and WebSocket', async () => {
    const locked = await start({ authenticate: (req, url) => url.searchParams.get('token') === 'ok' || req.headers.authorization === 'Bearer ok' });
    try {
      const noAuth = await locked.call('GET', `/tables/${T}`);
      assert.equal(noAuth.status, 401);
      assert.equal(noAuth.body.code, 'unauthorized');
      assert.equal((await locked.call('GET', `/tables/${T}`, undefined, { Authorization: 'Bearer ok' })).status, 200);
      assert.equal((await locked.call('GET', `/tables/${T}/events?since=0`)).status, 401);
      const ws = new WebSocket(locked.base.replace('http', 'ws') + `/tables/${T}/socket`, 'cobalt-grid.v1');
      const code = await new Promise((r) => ws.on('close', r));
      assert.equal(code, 4401);
    } finally {
      await locked.close();
    }
  });
});
