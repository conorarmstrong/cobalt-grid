import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { WebSocket } from 'ws';
import { T, set, sleep, start } from './helpers.js';
import { demoPolicy } from '../src/demo-policy.js';

// Users, by bearer token.
//   alice    sees and writes everything.
//   bob      cannot see rows with status "held", cannot see the amount column, cannot edit name,
//            and cannot write rows with status "closed".
//   viewer   may read the table but not write.
//   outsider may not use the table.
const USERS = { alice: { id: 'alice' }, bob: { id: 'bob' }, viewer: { id: 'viewer' }, outsider: { id: 'outsider' } };
const policy = {
  authenticate: (req) => USERS[/^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1]] ?? null,
  authorise: {
    table: (user, table, mode) => user.id !== 'outsider' && !(user.id === 'viewer' && mode === 'write'),
    row: (user, table, values, mode) => {
      if (user.id !== 'bob') return true;
      return mode === 'read' ? values.status !== 'held' : values.status !== 'closed';
    },
    column: (user, table, column, mode) => {
      if (user.id !== 'bob') return true;
      return !(column === 'amount' || (column === 'name' && mode === 'write'));
    },
  },
};

let s;
let S;
before(async () => {
  s = await start({ ...policy, heartbeatMs: 200 });
});
after(() => s.close());
beforeEach(async () => {
  S = (await s.call('POST', '/conformance/reset', undefined, as('alice'))).body.seq;
});

const as = (who) => ({ Authorization: `Bearer ${who}` });
const get = (who, path) => s.call('GET', path, undefined, as(who));
const block = (who, req = {}) =>
  s.call('POST', `/tables/${T}/blocks`, { type: 'blockRequest', table: T, startRow: 0, endRow: 100, sortModel: [], filters: [], quickSearch: '', groupColumns: [], ...req }, as(who));
const mutate = (who, operations, ids = {}) =>
  s.call('POST', `/tables/${T}/mutations`, { type: 'mutation', table: T, clientId: randomUUID(), mutationId: '1', operations, ...ids }, as(who));
const changes = async (who, since = S) => (await get(who, `/tables/${T}/changes?since=${since}`)).body;
const row = async (who, key) => (await block(who, { filters: [{ colKey: 'code', operator: 'equals', value: `C-${key.slice(1)}` }] })).body.rows[0];

describe('authentication', () => {
  test('every route refuses a caller without credentials', async () => {
    for (const path of [`/tables/${T}`, `/tables/${T}/changes?since=0`, `/tables/${T}/events?since=0`]) {
      const r = await s.call('GET', path);
      assert.equal(r.status, 401, path);
      assert.equal(r.body.code, 'unauthorized');
    }
    assert.equal((await s.call('POST', `/tables/${T}/blocks`, {})).status, 401);
    assert.equal((await s.call('POST', `/tables/${T}/mutations`, {})).status, 401);
    assert.equal((await s.call('POST', '/tokens')).status, 401);
  });
});

describe('grouped reads', () => {
  test('group counts and aggregates leave out hidden rows', async () => {
    const req = { groupColumns: ['status'], aggregates: [{ colKey: 'qty', fn: 'sum' }, { colKey: 'due', fn: 'max' }] };
    const seen = (await block('bob', req)).body;
    const all = (await block('alice', req)).body;
    assert.deepEqual(all.groups.map((g) => g.key), ['closed', 'held', 'open', null]);
    // The same groups in the same form, whether the database or the server counted them
    assert.deepEqual(seen.groups, all.groups.filter((g) => g.key !== 'held'));
    assert.equal(seen.totalRows, 3);
  });

  test('paging, order and a count inside another group leave out hidden rows', async () => {
    const order = { groupColumns: ['status'], sortModel: [{ colKey: 'status', direction: 'desc', nullsPosition: 'first' }] };
    assert.deepEqual((await block('bob', { ...order, startRow: 0, endRow: 2 })).body.groups.map((g) => g.key), [null, 'open']);
    const active = (await block('bob', { groupColumns: ['active'] })).body.groups;
    assert.equal(active.reduce((n, g) => n + g.count, 0), 35);
    const leaf = (await block('bob', { groupColumns: ['status'], groupKeys: ['held'] })).body;
    assert.equal(leaf.totalRows, 0);
    assert.deepEqual(leaf.rows, []);
  });

  test('a hidden column cannot be grouped by or aggregated', async () => {
    assert.equal((await block('bob', { groupColumns: ['amount'] })).status, 400);
    assert.equal((await block('bob', { groupColumns: ['status'], aggregates: [{ colKey: 'amount', fn: 'sum' }] })).status, 400);
  });
});

describe('table authorisation', () => {
  test('a caller with no access gets 403 on every read', async () => {
    for (const path of [`/tables/${T}`, `/tables/${T}/changes?since=0`, `/tables/${T}/events?since=0`]) {
      const r = await get('outsider', path);
      assert.equal(r.status, 403, path);
      assert.equal(r.body.code, 'forbidden');
    }
    assert.equal((await block('outsider')).status, 403);
    assert.equal((await mutate('outsider', [set('r001', 'name', 'X', 'Row 001')])).status, 403);
  });

  test('a read-only caller reads but cannot write', async () => {
    assert.equal((await block('viewer')).body.totalRows, 50);
    const r = await mutate('viewer', [set('r001', 'name', 'X', 'Row 001')]);
    assert.equal(r.status, 403);
    assert.equal(r.body.code, 'forbidden');
    assert.equal((await row('alice', 'r001')).values.name, 'Row 001');
  });
});

describe('hidden columns', () => {
  test('tableInfo leaves them out and marks read-only columns', async () => {
    const bob = (await get('bob', `/tables/${T}`)).body;
    const keys = bob.columns.map((c) => c.key);
    assert.ok(!keys.includes('amount'));
    assert.equal(bob.columns.find((c) => c.key === 'name').editable, false);
    assert.equal(bob.columns.find((c) => c.key === 'qty').editable, true);
    const alice = (await get('alice', `/tables/${T}`)).body;
    assert.ok(alice.columns.some((c) => c.key === 'amount'));
    assert.equal(alice.columns.find((c) => c.key === 'name').editable, true);
  });

  test('blocks leave them out', async () => {
    const r = (await block('bob')).body;
    for (const x of r.rows) assert.ok(!('amount' in x.values));
    assert.ok('amount' in (await row('alice', 'r001')).values);
  });

  test('sort, filter, group and search cannot reach them', async () => {
    assert.equal((await block('bob', { sortModel: [{ colKey: 'amount', direction: 'asc' }] })).status, 400);
    assert.equal((await block('bob', { filters: [{ colKey: 'amount', operator: 'gt', value: 1 }] })).status, 400);
    assert.equal((await block('bob', { groupColumns: ['amount'] })).status, 400);
    // Quick search runs over visible rows and columns.
    assert.deepEqual((await block('bob', { quickSearch: 'Row 001' })).body.rows.map((x) => x.key), ['r001']);
    assert.deepEqual((await block('bob', { quickSearch: 'Row 002' })).body.rows, []);
    assert.deepEqual((await block('alice', { quickSearch: 'Row 002' })).body.rows.map((x) => x.key), ['r002']);
  });

  test('a write to a hidden or read-only column is rejected', async () => {
    const hidden = (await mutate('bob', [set('r001', 'amount', 1, 2.5)])).body.results[0];
    assert.equal(hidden.status, 'rejected');
    assert.equal(hidden.error.code, 'bad_request');
    const readOnly = (await mutate('bob', [set('r001', 'name', 'X', 'Row 001')])).body.results[0];
    assert.equal(readOnly.error.code, 'forbidden');
    assert.equal(readOnly.error.column, 'name');
    const add = (await mutate('bob', [{ op: 'add', key: 'k1', values: { name: 'X' } }])).body.results[0];
    assert.equal(add.error.code, 'forbidden');
    assert.equal((await row('alice', 'r001')).values.name, 'Row 001');
  });

  test('results and conflicts show only visible columns', async () => {
    await mutate('alice', [set('r003', 'qty', 99, 3)]);
    const stale = (await mutate('bob', [set('r003', 'qty', 5, 3, 1)])).body.results[0];
    assert.equal(stale.error.code, 'version_conflict');
    assert.equal(stale.current.values.qty, 99);
    assert.ok(!('amount' in stale.current.values));
    const added = (await mutate('bob', [{ op: 'add', key: 'k1', values: { qty: 7, status: 'open', amount: undefined } }])).body.results[0];
    assert.equal(added.status, 'applied');
    assert.ok(!('amount' in added.values));
  });

  test('change events leave them out', async () => {
    await mutate('alice', [set('r001', 'amount', 9, 2.5), set('r001', 'qty', 4, 1, 2)]);
    const [e] = (await changes('bob')).events;
    assert.deepEqual(e.entries, [{ kind: 'update', key: 'r001', version: 3, fields: { qty: 4 } }]);
    assert.equal((await changes('alice')).events[0].entries.length, 2);
    await mutate('alice', [{ op: 'add', key: 'k1', values: { name: 'N', amount: 5, status: 'open' } }]);
    const added = (await changes('bob', S + 1)).events[0].entries[0];
    assert.ok(!('amount' in added.values));
  });
});

describe('hidden rows', () => {
  test('blocks and totals leave them out', async () => {
    const alice = (await block('alice')).body;
    const bob = (await block('bob')).body;
    assert.equal(alice.totalRows, 50);
    assert.equal(bob.totalRows, 35);
    assert.equal(bob.rows.length, 35);
    const held = alice.rows.filter((x) => x.values.status === 'held').map((x) => x.key);
    assert.equal(held.length, 15);
    for (const k of held) assert.ok(!bob.rows.some((x) => x.key === k));
  });

  test('paging and filters count visible rows only', async () => {
    const page = (await block('bob', { startRow: 30, endRow: 40 })).body;
    assert.equal(page.totalRows, 35);
    assert.equal(page.rows.length, 5);
    const filtered = (await block('bob', { filters: [{ colKey: 'status', operator: 'equals', value: 'held' }] })).body;
    assert.equal(filtered.totalRows, 0);
    assert.deepEqual(filtered.rows, []);
  });

  test('a hidden row cannot be touched, and looks like a row that is not there', async () => {
    const ops = [set('r002', 'qty', 1, 2), { op: 'remove', key: 'r002' }, { op: 'move', key: 'r002', afterKey: null }, { op: 'move', key: 'r001', afterKey: 'r002' }];
    const { results } = (await mutate('bob', ops)).body;
    for (const r of results) assert.deepEqual([r.status, r.error.code], ['rejected', 'unknown_row']);
    assert.equal((await mutate('alice', [set('r002', 'qty', 2, 2)])).body.results[0].status, 'applied');
  });

  test('a visible row the caller may not write is forbidden', async () => {
    // r001 is closed, so bob sees it and may not write it.
    const { results } = (await mutate('bob', [set('r001', 'qty', 9, 1), { op: 'remove', key: 'r001' }, { op: 'add', key: 'k1', values: { status: 'closed' } }])).body;
    for (const r of results) assert.deepEqual([r.status, r.error.code], ['rejected', 'forbidden']);
    assert.equal((await row('alice', 'r001')).values.qty, 1);
  });

  test('a set may not hand the caller a row they could not write', async () => {
    const r = (await mutate('bob', [set('r003', 'status', 'closed', 'open')])).body.results[0];
    assert.equal(r.error.code, 'forbidden');
  });

  test('a mutation id belongs to the caller who used it', async () => {
    const ids = { clientId: 'shared-client', mutationId: 'm1' };
    assert.equal((await mutate('alice', [set('r001', 'qty', 5, 1)], ids)).status, 200);
    const again = await mutate('bob', [set('r001', 'qty', 6, 5)], ids);
    assert.equal(again.status, 403);
    assert.equal((await mutate('alice', [set('r001', 'qty', 7, 1)], ids)).body.results[0].value, 5);
  });
});

describe('visibility changes in change events', () => {
  test('a change that shows a row to the caller arrives as an add with the whole row', async () => {
    // r002 is held. Alice reopens it, so bob can now see it.
    await mutate('alice', [set('r002', 'status', 'open', 'held')]);
    const [e] = (await changes('bob')).events;
    assert.equal(e.entries.length, 1);
    const [a] = e.entries;
    assert.equal(a.kind, 'add');
    assert.equal(a.key, 'r002');
    assert.equal(a.version, 2);
    assert.equal(a.values.status, 'open');
    assert.equal(a.values.name, 'Row 002');
    assert.ok(!('amount' in a.values));
    assert.equal(a.afterKey, 'r001');
    assert.equal((await block('bob')).body.totalRows, 36);
  });

  test('several adds in one event are placed so a client applying them in order matches the server', async () => {
    const r = await mutate('alice', [
      { op: 'add', key: 'tmp:c', temporary: true, values: { status: 'open' }, afterKey: 'r001' },
      { op: 'add', key: 'tmp:d', temporary: true, values: { status: 'open' }, afterKey: 'r001' },
    ]);
    const [c, d] = r.body.results.map((x) => x.key);
    const order = (await block('bob')).body.rows.map((x) => x.key);
    const [e] = (await changes('bob')).events;
    const sim = order.filter((k) => k !== c && k !== d);
    for (const en of e.entries) {
      const at = sim.indexOf(en.afterKey);
      if (en.afterKey === null) sim.unshift(en.key);
      else if (at < 0) sim.push(en.key);
      else sim.splice(at + 1, 0, en.key);
    }
    assert.deepEqual(sim, order);
    assert.deepEqual(order.slice(0, 3), ['r001', d, c]);
  });

  test('a change that hides a row from the caller arrives as a remove', async () => {
    await mutate('alice', [set('r003', 'status', 'held', 'open')]);
    const [e] = (await changes('bob')).events;
    assert.deepEqual(e.entries, [{ kind: 'remove', key: 'r003' }]);
    assert.equal((await block('bob')).body.totalRows, 34);
    // Alice's own view is a plain update.
    assert.equal((await changes('alice')).events[0].entries[0].kind, 'update');
  });

  test('the caller who hides a row for themselves gets a remove too', async () => {
    await mutate('bob', [set('r003', 'status', 'held', 'open')]);
    assert.deepEqual((await changes('bob')).events[0].entries, [{ kind: 'remove', key: 'r003' }]);
  });

  test('events about hidden rows arrive empty, so seq has no gap', async () => {
    await mutate('alice', [set('r002', 'qty', 20, 2)]);
    await mutate('alice', [{ op: 'remove', key: 'r005' }]);
    await mutate('alice', [{ op: 'move', key: 'r002', afterKey: 'r008' }]);
    await mutate('alice', [{ op: 'add', key: 'k1', values: { status: 'held' } }]);
    const r = await changes('bob');
    assert.deepEqual(r.events.map((e) => e.seq), [S + 1, S + 2, S + 3, S + 4]);
    for (const e of r.events) assert.deepEqual(e.entries, []);
    assert.equal(r.seq, S + 4);
    assert.equal((await changes('alice')).events.every((e) => e.entries.length === 1), true);
  });

  test('add, remove and move of visible rows carry the nearest visible neighbour', async () => {
    // r005 is held and hidden from bob. A new open row after it follows r004 in bob's order.
    await mutate('alice', [{ op: 'add', key: 'k1', values: { status: 'open', qty: 1 }, afterKey: 'r005' }]);
    // Moving r006 after r005 puts it after r004 as far as bob can tell.
    await mutate('alice', [{ op: 'move', key: 'r006', afterKey: 'r005' }]);
    await mutate('alice', [{ op: 'remove', key: 'r006' }]);
    const [add, move, remove] = (await changes('bob')).events.map((e) => e.entries[0]);
    assert.equal(add.kind, 'add');
    assert.equal(add.afterKey, 'r004');
    assert.equal(move.kind, 'move');
    assert.equal(remove.kind, 'remove');
  });

  test('the same events over HTTP and over the stream agree', async () => {
    await mutate('alice', [set('r002', 'status', 'open', 'held')]);
    const { token } = (await s.call('POST', '/tokens', undefined, as('bob'))).body;
    const res = await fetch(`${s.base}/tables/${T}/events?since=${S}&token=${token}`);
    const reader = res.body.getReader();
    let buf = '';
    while (!buf.includes('event: change')) buf += new TextDecoder().decode((await reader.read()).value);
    await reader.cancel();
    const data = JSON.parse(/data: (.*)/.exec(buf)[1]);
    assert.deepEqual(data, (await changes('bob')).events[0]);
  });

  test('the WebSocket delivers the caller view too', async () => {
    const { token } = (await s.call('POST', '/tokens', undefined, as('bob'))).body;
    const ws = new WebSocket(`${s.base.replace('http', 'ws')}/tables/${T}/socket?token=${token}`, 'cobalt-grid.v1');
    const inbox = [];
    ws.on('message', (d) => inbox.push(JSON.parse(d.toString())));
    await new Promise((r) => ws.on('open', r));
    ws.send(JSON.stringify({ type: 'subscribe', table: T, clientId: 'ws1', since: S }));
    await mutate('alice', [set('r003', 'status', 'held', 'open')]);
    for (let i = 0; i < 50 && !inbox.some((m) => m.type === 'change'); i += 1) await sleep(50);
    assert.deepEqual(inbox.find((m) => m.type === 'change').entries, [{ kind: 'remove', key: 'r003' }]);
    // A mutation over the socket is checked as bob.
    ws.send(JSON.stringify({ type: 'mutation', table: T, clientId: 'ws1', mutationId: '1', operations: [set('r001', 'qty', 9, 1)] }));
    for (let i = 0; i < 50 && !inbox.some((m) => m.type === 'mutationResult'); i += 1) await sleep(50);
    assert.equal(inbox.find((m) => m.type === 'mutationResult').results[0].error.code, 'forbidden');
    ws.close();
  });
});

describe('stream tokens', () => {
  const wsClose = (url) =>
    new Promise((resolve) => {
      const ws = new WebSocket(url, 'cobalt-grid.v1');
      ws.on('open', () => setTimeout(() => ws.close(1000), 100));
      ws.on('close', resolve);
      ws.on('error', () => {});
    });

  test('a token is issued to a signed-in caller and works once for SSE', async () => {
    const issued = await s.call('POST', '/tokens', undefined, as('bob'));
    assert.equal(issued.status, 200);
    assert.equal(issued.body.type, 'streamToken');
    assert.ok(issued.body.expiresIn <= 60);
    const { token } = issued.body;
    const first = await fetch(`${s.base}/tables/${T}/events?since=${S}&token=${token}`);
    assert.equal(first.status, 200);
    await first.body.cancel();
    const second = await fetch(`${s.base}/tables/${T}/events?since=${S}&token=${token}`);
    assert.equal(second.status, 401);
  });

  test('a token works once for WebSocket', async () => {
    const { token } = (await s.call('POST', '/tokens', undefined, as('alice'))).body;
    const url = `${s.base.replace('http', 'ws')}/tables/${T}/socket?token=${token}`;
    assert.equal(await wsClose(url), 1000);
    assert.equal(await wsClose(url), 4401);
  });

  test('a token carries the identity it was issued to', async () => {
    const { token } = (await s.call('POST', '/tokens', undefined, as('outsider'))).body;
    assert.equal((await fetch(`${s.base}/tables/${T}/events?since=${S}&token=${token}`)).status, 403);
  });

  test('a token is no use on the plain HTTP routes', async () => {
    const { token } = (await s.call('POST', '/tokens', undefined, as('alice'))).body;
    assert.equal((await s.call('GET', `/tables/${T}?token=${token}`)).status, 401);
    assert.equal((await s.call('GET', `/tables/${T}/changes?since=0&token=${token}`)).status, 401);
  });

  test('a guessed token is refused', async () => {
    assert.equal((await fetch(`${s.base}/tables/${T}/events?since=0&token=nope`)).status, 401);
  });

  test('a token expires', async () => {
    const short = await start({ ...policy, streamTokenTtlMs: 50 });
    try {
      const { token } = (await short.call('POST', '/tokens', undefined, as('alice'))).body;
      await sleep(120);
      assert.equal((await fetch(`${short.base}/tables/${T}/events?since=0&token=${token}`)).status, 401);
    } finally {
      await short.close();
    }
  });

  test('the life is capped at 60 seconds', async () => {
    const long = await start({ ...policy, streamTokenTtlMs: 3600000 });
    try {
      assert.equal((await long.call('POST', '/tokens', undefined, as('alice'))).body.expiresIn, 60);
    } finally {
      await long.close();
    }
  });
});

describe('rate limiting', () => {
  test('a caller over the limit gets 429 with Retry-After, then is let back in', async () => {
    let now = 1000000;
    const limited = await start({ ...policy, rateLimit: { max: 3, windowMs: 60000, now: () => now } });
    try {
      for (let i = 0; i < 3; i += 1) assert.equal((await limited.call('GET', `/tables/${T}`, undefined, as('alice'))).status, 200);
      const over = await limited.call('GET', `/tables/${T}`, undefined, as('alice'));
      assert.equal(over.status, 429);
      assert.equal(over.body.code, 'rate_limited');
      assert.ok(Number(over.headers.get('retry-after')) >= 1);
      // Another user is not affected.
      assert.equal((await limited.call('GET', `/tables/${T}`, undefined, as('bob'))).status, 200);
      now += 61000;
      assert.equal((await limited.call('GET', `/tables/${T}`, undefined, as('alice'))).status, 200);
    } finally {
      await limited.close();
    }
  });

  test('a client id is limited for the user who sends it', async () => {
    const limited = await start({ ...policy, rateLimit: { max: 2, windowMs: 60000 } });
    try {
      const send = (who, mutationId) =>
        limited.call('POST', `/tables/${T}/mutations`, { type: 'mutation', table: T, clientId: 'same', mutationId, operations: [set('r001', 'qty', 3, 1)] }, as(who));
      assert.equal((await send('alice', '1')).status, 200);
      assert.equal((await send('alice', '2')).status, 200);
      const over = await send('alice', '3');
      assert.equal(over.status, 429);
      assert.ok(over.headers.get('retry-after'));
    } finally {
      await limited.close();
    }
  });

  test('repeated failed sign-ins are limited by address', async () => {
    const limited = await start({ ...policy, rateLimit: { max: 3, windowMs: 60000 } });
    try {
      const codes = [];
      for (let i = 0; i < 5; i += 1) codes.push((await limited.call('GET', `/tables/${T}`, undefined, as('wrong'))).status);
      assert.deepEqual(codes, [401, 401, 401, 429, 429]);
      // A correct sign-in from the same address is refused while the address is blocked.
      assert.equal((await limited.call('GET', `/tables/${T}`, undefined, as('alice'))).status, 429);
    } finally {
      await limited.close();
    }
  });

  test('one user cannot use up another user\'s client id budget', async () => {
    const limited = await start({ ...policy, rateLimit: { max: 3, windowMs: 60000 } });
    try {
      const send = (who, mutationId) =>
        limited.call('POST', `/tables/${T}/mutations`, { type: 'mutation', table: T, clientId: 'shared', mutationId, operations: [set('r001', 'qty', 3, 1)] }, as(who));
      for (const id of ['1', '2', '3', '4']) await send('alice', id);
      assert.notEqual((await send('bob', '1')).status, 429);
    } finally {
      await limited.close();
    }
  });

  test('a WebSocket mutation over the limit gets a rate_limited error with its id', async () => {
    const limited = await start({ ...policy, rateLimit: { max: 3, windowMs: 60000 } });
    try {
      const { token } = (await limited.call('POST', '/tokens', undefined, as('alice'))).body;
      const ws = new WebSocket(`${limited.base.replace('http', 'ws')}/tables/${T}/socket?token=${token}`, 'cobalt-grid.v1');
      const inbox = [];
      ws.on('message', (d) => inbox.push(JSON.parse(d.toString())));
      await new Promise((r) => ws.on('open', r));
      for (const id of ['1', '2', '3']) ws.send(JSON.stringify({ type: 'mutation', table: T, clientId: 'c', mutationId: id, operations: [set('r001', 'qty', 3, 1)] }));
      for (let i = 0; i < 50 && inbox.length < 3; i += 1) await sleep(50);
      const err = inbox.find((m) => m.type === 'error');
      assert.equal(err.code, 'rate_limited');
      assert.ok(err.mutationId);
      ws.close();
    } finally {
      await limited.close();
    }
  });
});

describe('body caps', () => {
  test('a body over the cap gets 413 too_large', async () => {
    const small = await start({ ...policy, maxBodyBytes: 600 });
    try {
      const big = { type: 'mutation', table: T, clientId: 'c', mutationId: '1', operations: [set('r001', 'name', 'x'.repeat(2000), 'Row 001')] };
      const r = await small.call('POST', `/tables/${T}/mutations`, big, as('alice'));
      assert.equal(r.status, 413);
      assert.equal(r.body.code, 'too_large');
      const chunked = await fetch(`${small.base}/tables/${T}/blocks`, {
        method: 'POST',
        headers: { ...as('alice'), 'Content-Type': 'application/json' },
        body: new ReadableStream({
          start(c) {
            c.enqueue(new TextEncoder().encode(`{"x":"${'y'.repeat(2000)}"}`));
            c.close();
          },
        }),
        duplex: 'half',
      });
      assert.equal(chunked.status, 413);
      assert.equal((await small.call('POST', `/tables/${T}/blocks`, { type: 'blockRequest', table: T, startRow: 0, endRow: 1, sortModel: [], filters: [], quickSearch: '', groupColumns: [] }, as('alice'))).status, 200);
    } finally {
      await small.close();
    }
  });

  test('a WebSocket frame over the cap closes the socket', async () => {
    const small = await start({ ...policy, maxBodyBytes: 600 });
    try {
      const { token } = (await small.call('POST', '/tokens', undefined, as('alice'))).body;
      const ws = new WebSocket(`${small.base.replace('http', 'ws')}/tables/${T}/socket?token=${token}`, 'cobalt-grid.v1');
      ws.on('error', () => {});
      const closed = new Promise((r) => ws.on('close', r));
      await new Promise((r) => ws.on('open', r));
      ws.send('x'.repeat(5000));
      assert.equal(await closed, 1009);
    } finally {
      await small.close();
    }
  });
});

describe('demo policy', () => {
  test('two users see their own orders, and bob cannot edit price', async () => {
    const demo = await start({ ...demoPolicy });
    const alice = { Authorization: 'Bearer alice-secret' };
    const bob = { Authorization: 'Bearer bob-secret' };
    const body = { type: 'blockRequest', table: 'orders', startRow: 0, endRow: 500, sortModel: [], filters: [], quickSearch: '', groupColumns: [] };
    const send = (headers, id, op) => demo.call('POST', '/tables/orders/mutations', { type: 'mutation', table: 'orders', clientId: 'c1', mutationId: id, operations: [op] }, headers);
    try {
      assert.equal((await demo.call('POST', '/tables/orders/blocks', body, { Authorization: 'Bearer nope' })).status, 401);
      const a = (await demo.call('POST', '/tables/orders/blocks', body, alice)).body;
      const b = (await demo.call('POST', '/tables/orders/blocks', body, bob)).body;
      assert.equal(a.totalRows + b.totalRows, 200);
      assert.ok(a.totalRows > 0 && b.totalRows > 0);
      const aliceCustomers = ['Acme', 'Borealis', 'Cobalt Works', 'Delta Foods'];
      assert.ok(a.rows.every((r) => aliceCustomers.includes(r.values.customer)));
      assert.ok(b.rows.every((r) => !aliceCustomers.includes(r.values.customer)));
      const info = (await demo.call('GET', '/tables/orders', undefined, bob)).body;
      assert.equal(info.columns.find((c) => c.key === 'price').editable, false);
      assert.equal(info.columns.find((c) => c.key === 'qty').editable, true);
      const mine = b.rows[0];
      const price = await send(bob, '1', set(mine.key, 'price', 1, mine.values.price, mine.version));
      assert.equal(price.body.results[0].error.code, 'forbidden');
      const theirs = a.rows[0];
      const cross = await send(bob, '2', set(theirs.key, 'qty', 1, theirs.values.qty, theirs.version));
      assert.equal(cross.body.results[0].error.code, 'unknown_row');
    } finally {
      await demo.close();
    }
  });
});
