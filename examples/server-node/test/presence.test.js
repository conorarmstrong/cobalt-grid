import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { T, sleep, start } from './helpers.js';

// alice sees everything. bob cannot see held rows (r002 is held) or the amount column.
const USERS = { alice: { id: 'alice', name: 'Alice A' }, bob: { id: 'bob' } };
const policy = {
  authenticate: (req) => USERS[/^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1]] ?? null,
  authorise: {
    row: (user, table, values) => user.id !== 'bob' || values.status !== 'held',
    column: (user, table, column) => !(user.id === 'bob' && column === 'amount'),
  },
};

let s;
before(async () => {
  s = await start({ ...policy, heartbeatMs: 200, presenceTtlMs: 400 });
});
after(() => s.close());
beforeEach(async () => {
  await s.call('POST', '/conformance/reset', undefined, as('alice'));
});

const as = (who) => ({ Authorization: `Bearer ${who}` });
const msg = (clientId, cell, extra = {}) => ({ type: 'presence', table: T, clientId, cell, ...extra });
const post = (who, body) => s.call('POST', `/tables/${T}/presence`, body, as(who));
const list = (who, clientId) => s.call('GET', `/tables/${T}/presence?clientId=${clientId}`, undefined, as(who));
const cell = (key, column) => ({ key, column });

describe('presence over HTTP', () => {
  test('tableInfo advertises it', async () => {
    assert.equal((await s.call('GET', `/tables/${T}`, undefined, as('alice'))).body.features.presence, true);
  });

  test('the GET needs a valid clientId', async () => {
    for (const q of ['', '?clientId=', '?clientId=a%20b']) {
      const r = await s.call('GET', `/tables/${T}/presence${q}`, undefined, as('alice'));
      assert.equal(r.status, 400, q);
      assert.equal(r.body.code, 'bad_request');
    }
  });

  test('a POST returns the others and leaves out the caller', async () => {
    assert.deepEqual((await post('alice', msg('ca', cell('r001', 'name')))).body, { type: 'presenceList', table: T, entries: [] });
    const r = await post('bob', msg('cb', cell('r003', 'qty')));
    assert.equal(r.status, 200);
    assert.equal(r.body.entries.length, 1);
    const [e] = r.body.entries;
    assert.equal(e.clientId, 'ca');
    assert.deepEqual(e.cell, cell('r001', 'name'));
    assert.deepEqual(e.user, { id: 'alice', name: 'Alice A' });
    assert.match(e.at, /^\d{4}-\d\d-\d\dT.*Z$/);
    assert.equal((await list('alice', 'ca')).body.entries.map((x) => x.clientId).join(), 'cb');
  });

  test('identity comes from authentication, not the message', async () => {
    await post('bob', msg('cb', cell('r003', 'qty'), { user: { id: 'alice', name: 'Mallory' } }));
    const [e] = (await list('alice', 'ca')).body.entries;
    assert.deepEqual(e.user, { id: 'bob', name: 'bob' });
  });

  test('a null cell removes the entry', async () => {
    await post('alice', msg('ca', cell('r001', 'name')));
    assert.equal((await list('bob', 'cb')).body.entries.length, 1);
    await post('alice', msg('ca', null));
    assert.equal((await list('bob', 'cb')).body.entries.length, 0);
  });

  test('an entry expires after the ttl and is kept alive by a resend', async () => {
    await post('alice', msg('ca', cell('r001', 'name')));
    await post('alice', msg('cc', cell('r003', 'name')));
    await sleep(250);
    await post('alice', msg('cc', cell('r003', 'name')));
    await sleep(250);
    assert.deepEqual((await list('bob', 'cb')).body.entries.map((x) => x.clientId), ['cc']);
  });

  test('rows and columns the caller may not read are left out', async () => {
    await post('alice', msg('ca1', cell('r002', 'name')));
    await post('alice', msg('ca2', cell('r003', 'amount')));
    await post('alice', msg('ca3', cell('r003', 'name')));
    assert.equal((await list('alice', 'zz')).body.entries.length, 3);
    assert.deepEqual((await list('bob', 'cb')).body.entries.map((x) => x.clientId), ['ca3']);
  });

  test('bad bodies are 400', async () => {
    for (const body of [
      msg('ca', { key: 'r001' }),
      msg('ca', cell('r001', 'nope')),
      msg('bad id', null),
      { ...msg('ca', null), table: 'other' },
      { ...msg('ca', null), type: 'mutation' },
    ]) {
      assert.equal((await post('alice', body)).status, 400, JSON.stringify(body));
    }
  });

  test('it needs credentials', async () => {
    assert.equal((await s.call('POST', `/tables/${T}/presence`, msg('ca', null))).status, 401);
    assert.equal((await s.call('GET', `/tables/${T}/presence?clientId=ca`)).status, 401);
  });
});

describe('presence over WebSocket and SSE', () => {
  const open = (who) =>
    new Promise((resolve, reject) => {
      const ws = new WebSocket(`${s.base.replace('http', 'ws')}/tables/${T}/socket`, 'cobalt-grid.v1', { headers: as(who) });
      const got = [];
      ws.on('message', (d) => got.push(JSON.parse(d.toString())));
      ws.on('open', () => resolve({ ws, got }));
      ws.on('error', reject);
    });
  const subscribe = (ws, clientId) => ws.send(JSON.stringify({ type: 'subscribe', table: T, clientId, since: 0 }));
  const presences = (got) => got.filter((m) => m.type === 'presence');

  test('a socket sends presence and receives the others, filtered', async () => {
    const a = await open('alice');
    const b = await open('bob');
    subscribe(a.ws, 'ca');
    subscribe(b.ws, 'cb');
    await sleep(100);
    a.ws.send(JSON.stringify(msg('ca', cell('r003', 'name'), { user: { id: 'x', name: 'x' } })));
    a.ws.send(JSON.stringify(msg('ca', cell('r002', 'name'))));
    await sleep(200);
    assert.equal(presences(a.got).length, 0);
    const seen = presences(b.got);
    assert.equal(seen.length, 1);
    assert.deepEqual(seen[0].user, { id: 'alice', name: 'Alice A' });
    assert.deepEqual(seen[0].cell, cell('r003', 'name'));
    // An HTTP post reaches the socket as well.
    await post('bob', msg('cb2', cell('r004', 'name')));
    await sleep(150);
    assert.equal(presences(a.got).length, 1);
    a.ws.close();
    b.ws.close();
  });

  test('a leave sent right after a move reaches the socket after it', async () => {
    const a = await open('alice');
    const b = await open('bob');
    subscribe(a.ws, 'ca');
    subscribe(b.ws, 'cb');
    await sleep(100);
    for (let i = 0; i < 20; i += 1) {
      a.ws.send(JSON.stringify(msg('ca', cell('r003', 'name'))));
      a.ws.send(JSON.stringify(msg('ca', null)));
    }
    await sleep(300);
    const seen = presences(b.got);
    assert.equal(seen.length, 40);
    assert.deepEqual(seen.map((m) => m.cell === null), seen.map((_, i) => i % 2 === 1));
    a.ws.close();
    b.ws.close();
  });

  test('a malformed presence frame closes the socket', async () => {
    const a = await open('alice');
    const closed = new Promise((r) => a.ws.on('close', (code) => r(code)));
    a.ws.send(JSON.stringify(msg('ca', { key: 1, column: 'name' })));
    assert.equal(await closed, 4400);
  });

  test('an event stream delivers presence', async () => {
    const seq = (await s.call('GET', `/tables/${T}`, undefined, as('bob'))).body.seq;
    const res = await fetch(`${s.base}/tables/${T}/events?since=${seq}`, { headers: as('bob') });
    const reader = res.body.getReader();
    await post('alice', msg('ca', cell('r003', 'name')));
    let text = '';
    const dec = new TextDecoder();
    while (!/event: presence\ndata: .*\n\n/.test(text)) {
      const { value, done } = await reader.read();
      if (done) break;
      text += dec.decode(value);
    }
    await reader.cancel();
    const m = /event: presence\ndata: (.*)\n/.exec(text);
    assert.equal(JSON.parse(m[1]).user.id, 'alice');
  });
});
