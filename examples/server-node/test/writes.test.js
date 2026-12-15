import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { T, set, start } from './helpers.js';

let s;
let S;
before(async () => {
  s = await start();
});
after(() => s.close());
beforeEach(async () => {
  S = await s.reset();
});

const first = (r) => r.body.results[0];

describe('set and versions', () => {
  test('an applied set bumps version and seq', async () => {
    const r = await s.mutate([set('r001', 'name', 'Alpha', 'Row 001')]);
    assert.equal(r.status, 200);
    assert.equal(r.body.seq, S + 1);
    assert.deepEqual(first(r), { index: 0, op: 'set', status: 'applied', key: 'r001', version: 2, value: 'Alpha' });
    const b = await s.block({ startRow: 0, endRow: 1 });
    assert.equal(b.body.rows[0].values.name, 'Alpha');
    assert.equal(b.body.rows[0].version, 2);
    assert.equal(b.body.seq, S + 1);
    assert.equal((await s.info()).seq, S + 1);
  });

  test('a different field does not conflict, the same field does', async () => {
    await s.mutate([set('r001', 'name', 'Alpha', 'Row 001')]);
    const other = await s.mutate([set('r001', 'qty', 7, 1)]);
    assert.equal(first(other).status, 'applied');
    assert.equal(first(other).version, 3);
    const clash = await s.mutate([set('r001', 'name', 'Beta', 'Row 001')]);
    const res = first(clash);
    assert.equal(res.status, 'rejected');
    assert.equal(res.error.code, 'version_conflict');
    assert.equal(res.error.column, 'name');
    assert.equal(res.current.version, 3);
    assert.equal(res.current.values.name, 'Alpha');
    assert.equal(Object.keys(res.current.values).length, 7);
  });

  test('a matching version wins over a stale before', async () => {
    assert.equal(first(await s.mutate([set('r002', 'name', 'X', 'stale', 1)])).status, 'applied');
  });

  test('last write wins by resending with the version from the conflict', async () => {
    await s.mutate([set('r001', 'name', 'Alpha', 'Row 001')]);
    const clash = first(await s.mutate([set('r001', 'name', 'Beta', 'Row 001')]));
    const retry = await s.mutate([set('r001', 'name', 'Beta', clash.current.values.name, clash.current.version)]);
    assert.equal(first(retry).status, 'applied');
    assert.equal(first(retry).version, 3);
  });

  test('rejections', async () => {
    const cases = [
      [set('zzz', 'name', 'x', null), 'unknown_row'],
      [set('r001', 'code', 'x', 'C-001'), 'forbidden'],
      [set('r001', 'nope', 'x', null), 'bad_request'],
      [set('r001', 'status', 'done', null), 'validation_failed'],
      [set('r001', 'qty', 1.5, 1), 'validation_failed'],
      [set('r001', 'qty', '3', 1), 'validation_failed'],
      [set('r001', 'due', '2026-02-30', null), 'validation_failed'],
      [set('r001', 'name', 'x'.repeat(201), 'Row 001'), 'validation_failed'],
      [{ op: 'set', key: 'r001', column: 'name', value: { a: 1 }, before: null, baseVersion: 1 }, 'bad_request'],
      [{ op: 'frobnicate', key: 'r001' }, 'bad_request'],
    ];
    for (const [op, code] of cases) {
      const r = await s.mutate([op]);
      assert.equal(first(r).status, 'rejected', JSON.stringify(op));
      assert.equal(first(r).error.code, code, JSON.stringify(op));
    }
    // Every operation was rejected, so there is no change.
    assert.equal((await s.info()).seq, S);
  });

  test('all rejected: seq is null and no event exists', async () => {
    const r = await s.mutate([set('zzz', 'name', 'x', null)]);
    assert.equal(r.body.seq, null);
    assert.equal((await s.info()).seq, S);
    assert.deepEqual((await s.changes(S)).body.events, []);
  });

  test('operations are independent and one event holds the accepted ones', async () => {
    const r = await s.mutate([set('r001', 'name', 'Ok', 'Row 001'), set('r001', 'status', 'bad', null)]);
    assert.equal(r.body.seq, S + 1);
    assert.deepEqual(r.body.results.map((x) => x.status), ['applied', 'rejected']);
    const ev = (await s.changes(S)).body.events;
    assert.equal(ev.length, 1);
    assert.equal(ev[0].entries.length, 1);
  });

  test('two sets on one row in one mutation', async () => {
    const r = await s.mutate([set('r002', 'name', 'A', 'Row 002'), set('r002', 'qty', 9, 2)]);
    assert.deepEqual(r.body.results.map((x) => x.version), [2, 3]);
  });
});

describe('add', () => {
  test('client key, defaults and position', async () => {
    const r = await s.mutate([{ op: 'add', key: 'k-1', values: { name: 'New' } }]);
    assert.deepEqual(first(r), {
      index: 0,
      op: 'add',
      status: 'applied',
      key: 'k-1',
      version: 1,
      afterKey: 'r050',
      values: { name: 'New', qty: null, amount: null, active: null, due: null, status: null, code: null },
    });
    const b = await s.block({ startRow: 50, endRow: 51 });
    assert.equal(b.body.rows[0].key, 'k-1');
    assert.equal(b.body.totalRows, 51);
  });

  test('duplicate key', async () => {
    assert.equal(first(await s.mutate([{ op: 'add', key: 'r005', values: {} }])).error.code, 'duplicate_key');
  });

  test('position hints', async () => {
    const r = await s.mutate([
      { op: 'add', key: 'a', values: {}, afterKey: null },
      { op: 'add', key: 'b', values: {}, afterKey: 'r010' },
      { op: 'add', key: 'c', values: {}, afterKey: 'zzz' },
    ]);
    const keys = await s.keys({ endRow: 100 });
    assert.deepEqual(r.body.results.map((x) => x.afterKey), [null, 'r010', keys.at(-2)]);
    assert.equal(keys[0], 'a');
    assert.equal(keys[11], 'b');
    assert.equal(keys.at(-1), 'c');
  });

  test('many inserts into one gap renumber without losing order', async () => {
    const ops = [];
    for (let i = 0; i < 30; i += 1) ops.push({ op: 'add', key: `g${i}`, values: {}, afterKey: 'r001' });
    const r = await s.mutate(ops);
    assert.ok(r.body.results.every((x) => x.status === 'applied'));
    const keys = await s.keys({ endRow: 100 });
    assert.deepEqual(keys.slice(0, 2), ['r001', 'g29']);
    assert.equal(keys[30], 'g0');
    assert.equal(keys[31], 'r002');
  });

  test('temporary key is mapped and usable later in the same mutation', async () => {
    const r = await s.mutate([
      { op: 'add', key: 'tmp:a', temporary: true, values: { name: 'T' }, afterKey: 'r001' },
      set('tmp:a', 'qty', 5, null),
    ]);
    const [add, setRes] = r.body.results;
    assert.equal(add.status, 'applied');
    assert.ok(!add.key.startsWith('tmp:'));
    assert.equal(add.tempKey, 'tmp:a');
    assert.equal(setRes.status, 'applied');
    assert.equal(setRes.key, add.key);
    assert.equal(setRes.version, 2);
    const ev = (await s.changes(S)).body.events[0];
    assert.equal(ev.entries[0].key, add.key);
    assert.equal(ev.entries[0].tempKey, 'tmp:a');
    assert.deepEqual(ev.entries[1], { kind: 'update', key: add.key, version: 2, fields: { qty: 5 } });
    assert.deepEqual((await s.keys({ endRow: 3 })), ['r001', add.key, 'r002']);
  });

  test('temporary key rules', async () => {
    const a = await s.mutate([{ op: 'add', key: 'x1', temporary: true, values: {} }, { op: 'add', key: 'tmp:x', temporary: false, values: {} }]);
    assert.deepEqual(a.body.results.map((x) => x.error.code), ['bad_request', 'bad_request']);
    const reuse = await s.mutate([
      { op: 'add', key: 'tmp:r', temporary: true, values: {} },
      { op: 'add', key: 'tmp:r', temporary: true, values: {} },
    ]);
    assert.equal(reuse.body.results[1].error.code, 'bad_request');
  });

  test('a rejected temporary add makes later use unknown_row', async () => {
    const r = await s.mutate([
      { op: 'add', key: 'tmp:b', temporary: true, values: { status: 'bad' } },
      set('tmp:b', 'qty', 1, null),
    ]);
    assert.equal(r.body.results[0].error.code, 'validation_failed');
    assert.equal(r.body.results[1].error.code, 'unknown_row');
  });

  test('giving a read-only column is forbidden', async () => {
    assert.equal(first(await s.mutate([{ op: 'add', key: 'k', values: { code: 'X' } }])).error.code, 'forbidden');
  });
});

describe('remove and move', () => {
  test('remove', async () => {
    assert.equal(first(await s.mutate([{ op: 'remove', key: 'r003' }])).status, 'applied');
    const b = await s.block({});
    assert.equal(b.body.totalRows, 49);
    assert.ok(!b.body.rows.some((r) => r.key === 'r003'));
    assert.equal(first(await s.mutate([{ op: 'remove', key: 'r003' }])).error.code, 'unknown_row');
  });

  test('remove checks baseVersion', async () => {
    const bad = first(await s.mutate([{ op: 'remove', key: 'r004', baseVersion: 2 }]));
    assert.equal(bad.error.code, 'version_conflict');
    assert.equal(bad.current.version, 1);
    assert.equal(first(await s.mutate([{ op: 'remove', key: 'r004', baseVersion: 1 }])).status, 'applied');
  });

  test('a removed key is retired until a fixture reset', async () => {
    await s.mutate([{ op: 'remove', key: 'r003' }]);
    assert.equal(first(await s.mutate([{ op: 'add', key: 'r003', values: {} }])).error.code, 'duplicate_key');
    const same = await s.mutate([{ op: 'remove', key: 'r004' }, { op: 'add', key: 'r004', values: {} }]);
    assert.equal(same.body.results[1].error.code, 'duplicate_key');
    await s.reset();
    assert.equal((await s.keys({ endRow: 3 })).at(2), 'r003');
    assert.equal(first(await s.mutate([{ op: 'add', key: 'k-1', values: {} }])).status, 'applied');
    assert.equal(first(await s.mutate([{ op: 'remove', key: 'r003' }])).status, 'applied');
    await s.reset();
    assert.equal(first(await s.mutate([{ op: 'add', key: 'r003', values: {} }])).error.code, 'duplicate_key');
  });

  test('a tmp: key no add created is unknown_row for set, remove and move', async () => {
    const r = await s.mutate([
      set('tmp:zzz', 'qty', 1, null),
      { op: 'remove', key: 'tmp:zzz' },
      { op: 'move', key: 'tmp:zzz', afterKey: null },
      { op: 'move', key: 'r001', afterKey: 'tmp:zzz' },
    ]);
    assert.deepEqual(r.body.results.map((x) => x.error.code), ['unknown_row', 'unknown_row', 'unknown_row', 'unknown_row']);
    assert.equal((await s.info()).seq, S);
  });

  test('move', async () => {
    const a = first(await s.mutate([{ op: 'move', key: 'r050', afterKey: null }]));
    assert.deepEqual(a, { index: 0, op: 'move', status: 'applied', key: 'r050', version: 2, afterKey: null });
    assert.deepEqual(await s.keys({ endRow: 1 }), ['r050']);
    await s.mutate([{ op: 'move', key: 'r001', afterKey: 'r005' }]);
    const keys = await s.keys({ endRow: 100 });
    assert.equal(keys[keys.indexOf('r005') + 1], 'r001');
  });

  test('move rejections', async () => {
    const r = await s.mutate([
      { op: 'move', key: 'r006', afterKey: 'r006' },
      { op: 'move', key: 'r006', afterKey: 'zzz' },
      { op: 'move', key: 'r006', afterKey: null, baseVersion: 9 },
    ]);
    assert.deepEqual(r.body.results.map((x) => x.error.code), ['bad_request', 'unknown_row', 'version_conflict']);
  });
});

describe('envelope errors', () => {
  const env = (extra) => ({ type: 'mutation', table: T, clientId: 'c1', mutationId: '1', operations: [set('r001', 'name', 'Z', 'Row 001')], ...extra });
  test('bad envelopes apply nothing', async () => {
    const bads = [
      { mutationId: undefined },
      { operations: [] },
      { operations: 'x' },
      { operations: [5] },
      { clientId: 'bad id!' },
      { type: 'mutate' },
      { table: 'orders' },
    ];
    for (const bad of bads) {
      const r = await s.call('POST', `/tables/${T}/mutations`, env(bad));
      assert.equal(r.status, 400, JSON.stringify(bad));
      assert.equal(r.body.code, 'bad_request');
    }
    assert.equal((await s.info()).seq, S);
  });

  test('too many operations', async () => {
    const { limits } = await s.info();
    const ops = Array.from({ length: limits.maxOperations + 1 }, () => set('r001', 'name', 'Z', 'Row 001'));
    const r = await s.call('POST', `/tables/${T}/mutations`, env({ operations: ops }));
    assert.equal(r.status, 413);
    assert.equal(r.body.code, 'too_large');
    assert.equal((await s.info()).seq, S);
  });

  test('a body over 1 MiB is refused', async () => {
    const r = await s.call('POST', `/tables/${T}/mutations`, env({ pad: 'x'.repeat(1024 * 1024 + 10) }));
    assert.equal(r.status, 413);
  });
});

describe('idempotent replay', () => {
  const ops = () => [{ op: 'add', key: 'k-1', values: { name: 'New' } }];

  test('a resend returns the stored result and applies nothing', async () => {
    const opts = { clientId: 'c-replay', mutationId: '5' };
    const one = await s.mutate(ops(), opts);
    const two = await s.mutate(ops(), opts);
    assert.equal(two.status, 200);
    assert.deepEqual(two.body, one.body);
    assert.equal(two.body.results[0].status, 'applied');
    assert.equal((await s.info()).seq, S + 1);
    assert.equal((await s.keys({ endRow: 100 })).filter((k) => k === 'k-1').length, 1);
  });

  test('all rejected results replay too', async () => {
    const opts = { clientId: 'c-replay', mutationId: '6' };
    const one = await s.mutate([set('zzz', 'name', 'x', null)], opts);
    const two = await s.mutate([set('zzz', 'name', 'x', null)], opts);
    assert.deepEqual(two.body, one.body);
    assert.equal(two.body.seq, null);
  });

  test('different operations under the same id still return the original', async () => {
    const opts = { clientId: 'c-replay', mutationId: '7' };
    const one = await s.mutate(ops(), opts);
    const two = await s.mutate([{ op: 'remove', key: 'r001' }], opts);
    assert.deepEqual(two.body, one.body);
    assert.equal((await s.block({})).body.totalRows, 51);
  });

  test('the same id from another client is a new mutation', async () => {
    await s.mutate(ops(), { clientId: 'c-a', mutationId: '1' });
    const other = await s.mutate([{ op: 'add', key: 'k-2', values: {} }], { clientId: 'c-b', mutationId: '1' });
    assert.equal(other.body.results[0].status, 'applied');
    assert.equal((await s.info()).seq, S + 2);
  });

  test('a refused envelope stores nothing, so a corrected resend works', async () => {
    const bad = await s.call('POST', `/tables/${T}/mutations`, { type: 'mutation', table: T, clientId: 'c-fix', mutationId: '1', operations: [] });
    assert.equal(bad.status, 400);
    const good = await s.mutate(ops(), { clientId: 'c-fix', mutationId: '1' });
    assert.equal(good.body.results[0].status, 'applied');
  });
});

describe('server keys', () => {
  test('a temporary add on a server table gets an integer key as a string', async () => {
    const r = await s.mutate(
      [
        { op: 'add', key: 'tmp:a', temporary: true, values: { title: 'New' } },
        { op: 'add', key: 'tmp:b', temporary: true, values: { title: 'Other' } },
        set('tmp:a', 'done', true, null),
      ],
      { table: 'tickets' },
    );
    const [a, b, edit] = r.body.results;
    assert.equal(a.tempKey, 'tmp:a');
    assert.match(a.key, /^[0-9]+$/);
    assert.equal(typeof a.key, 'string');
    assert.equal(a.key, '6');
    assert.equal(b.key, '7');
    assert.equal(edit.status, 'applied');
    assert.equal(edit.key, a.key);
    // An edit sent later, once the client holds the real key, reaches the same row.
    const later = await s.mutate([set(a.key, 'title', 'Renamed', 'New', 2)], { table: 'tickets', mutationId: '2' });
    assert.equal(first(later).status, 'applied');
    const rows = (await s.block({ endRow: 20 }, 'tickets')).body.rows;
    const row = rows.find((x) => x.key === a.key);
    assert.deepEqual([row.values.title, row.values.done], ['Renamed', true]);
  });

  test('a removed key is not issued again', async () => {
    const add = await s.mutate([{ op: 'add', key: 'tmp:a', temporary: true, values: {} }], { table: 'tickets', mutationId: '3' });
    const key = first(add).key;
    await s.mutate([{ op: 'remove', key, baseVersion: 1 }], { table: 'tickets', mutationId: '4' });
    const again = await s.mutate([{ op: 'add', key: 'tmp:a', temporary: true, values: {} }], { table: 'tickets', mutationId: '5' });
    assert.equal(Number(first(again).key), Number(key) + 1);
  });

  test('a table that takes server keys refuses a client key', async () => {
    const r = await s.mutate([{ op: 'add', key: 'abc', values: {} }], { table: 'tickets', mutationId: '6' });
    assert.equal(first(r).error.code, 'bad_request');
  });
});
