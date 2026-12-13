import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { start, set } from './helpers.js';

let s;
before(async () => {
  s = await start();
});
after(() => s.close());
beforeEach(() => s.reset());

const T = 'cg_conformance';
const win = (extra = {}) => ({ startRow: 0, endRow: 10, sortModel: [], filters: [], quickSearch: '', ...extra });
const register = (clientId, window) => s.call('POST', `/tables/${T}/viewport`, { type: 'viewport', table: T, clientId, window });
const events = async (since, clientId) => (await s.changes(since, clientId ? `&clientId=${clientId}` : '')).body.events;

describe('viewport', () => {
  test('tableInfo advertises it', async () => {
    assert.equal((await s.info()).features.viewport, true);
  });

  test('a window is acknowledged with the current seq', async () => {
    const S = await s.reset();
    const r = await register('vp-a', win());
    assert.equal(r.status, 200);
    assert.equal(r.body.type, 'viewportAck');
    assert.equal(r.body.seq, S);
    assert.equal(r.body.clientId, 'vp-a');
  });

  test('a bad window is refused', async () => {
    assert.equal((await register('vp-a', win({ endRow: 0 }))).status, 400);
    assert.equal((await register('vp-a', win({ startRow: -1 }))).status, 400);
    assert.equal((await register('vp-a', win({ sortModel: [{ colKey: 'nope', direction: 'asc' }] }))).status, 400);
    assert.equal((await register('bad id!', win())).status, 400);
    assert.equal((await register('vp-a', 'no')).status, 400);
    assert.equal((await s.call('POST', `/tables/${T}/viewport`, { type: 'viewport', table: 'other', clientId: 'vp-a', window: null })).status, 400);
  });

  test('changes outside the window keep their event, with no entries', async () => {
    const S = await s.reset();
    await register('vp-a', win());
    await s.mutate([set('r030', 'name', 'Far', 'ROW 030')], { clientId: 'other' });
    const [e] = await events(S, 'vp-a');
    assert.equal(e.seq, S + 1);
    assert.deepEqual(e.entries, []);
    assert.equal(e.shifted, undefined);
    assert.equal((await events(S))[0].entries.length, 1);
  });

  test('changes inside the window arrive whole', async () => {
    const S = await s.reset();
    await register('vp-a', win());
    await s.mutate([set('r003', 'name', 'Near', 'Row 003')], { clientId: 'other' });
    const [e] = await events(S, 'vp-a');
    assert.deepEqual(e.entries.map((x) => x.key), ['r003']);
    assert.equal(e.shifted, undefined);
  });

  test('a change to a sorted column that moves rows says the window shifted', async () => {
    const S = await s.reset();
    await register('vp-a', win({ sortModel: [{ colKey: 'qty', direction: 'asc' }] }));
    await s.mutate([set('r001', 'qty', 999, 1)], { clientId: 'other' });
    const [e] = await events(S, 'vp-a');
    assert.equal(e.shifted, true);
    assert.deepEqual(e.entries.map((x) => x.key), ['r001']);
  });

  test('a remove in the window and an add past it both say shifted', async () => {
    const S = await s.reset();
    await register('vp-a', win());
    await s.mutate([{ op: 'remove', key: 'r003', baseVersion: 1 }], { clientId: 'other', mutationId: 'm1' });
    await s.mutate([{ op: 'add', key: 'k-1', values: { name: 'New' } }], { clientId: 'other', mutationId: 'm2' });
    const [a, b] = await events(S, 'vp-a');
    assert.equal(a.shifted, true);
    assert.deepEqual(a.entries.map((x) => x.key), ['r003']);
    assert.equal(b.shifted, true);
    assert.deepEqual(b.entries, []);
  });

  test('the client own changes are never narrowed', async () => {
    const S = await s.reset();
    await register('vp-a', win());
    await s.mutate([set('r030', 'name', 'Mine', 'ROW 030')], { clientId: 'vp-a' });
    const [e] = await events(S, 'vp-a');
    assert.deepEqual(e.entries.map((x) => x.key), ['r030']);
  });

  test('changes before the window was set are not narrowed', async () => {
    const S = await s.reset();
    await s.mutate([set('r030', 'name', 'Early', 'ROW 030')], { clientId: 'other' });
    await register('vp-a', win());
    const [e] = await events(S, 'vp-a');
    assert.equal(e.entries.length, 1);
  });

  test('clearing the window sends everything again', async () => {
    const S = await s.reset();
    await register('vp-a', win());
    assert.equal((await register('vp-a', null)).status, 200);
    await s.mutate([set('r030', 'name', 'Far', 'ROW 030')], { clientId: 'other' });
    assert.equal((await events(S, 'vp-a'))[0].entries.length, 1);
  });

  test('a fixture reset forgets windows', async () => {
    await register('vp-a', win());
    const S = await s.reset();
    await s.mutate([set('r030', 'name', 'Far', 'ROW 030')], { clientId: 'other' });
    assert.equal((await events(S, 'vp-a'))[0].entries.length, 1);
  });

  test('a bad client id on changes is refused', async () => {
    assert.equal((await s.changes(0, '&clientId=bad id!')).status, 400);
  });

  describe('over the WebSocket', () => {
    const open = async () => {
      const ws = new WebSocket(`${s.base.replace('http', 'ws')}/tables/${T}/socket`, 'cobalt-grid.v1');
      const got = [];
      let wake = () => {};
      ws.on('message', (d) => {
        got.push(JSON.parse(d.toString()));
        wake();
      });
      await new Promise((r) => ws.on('open', r));
      const next = async (type) => {
        for (let n = 0; n < 100; n += 1) {
          const at = got.findIndex((m) => m.type === type || m.type === 'error');
          if (at >= 0) return got.splice(at, 1)[0];
          await new Promise((r) => {
            wake = r;
            setTimeout(r, 50);
          });
        }
        throw new Error(`no ${type}`);
      };
      return { ws, next };
    };

    test('a viewport message is acknowledged, in order, and narrows later changes', async () => {
      const S = await s.reset();
      const { ws, next } = await open();
      ws.send(JSON.stringify({ type: 'subscribe', table: T, clientId: 'ws-a', since: S }));
      ws.send(JSON.stringify({ type: 'viewport', table: T, clientId: 'ws-a', window: win() }));
      const ack = await next('viewportAck');
      assert.equal(ack.type, 'viewportAck');
      assert.equal(ack.clientId, 'ws-a');
      assert.equal(ack.seq, S);
      await s.mutate([set('r030', 'name', 'Far', 'ROW 030')], { clientId: 'other' });
      const change = await next('change');
      assert.deepEqual(change.entries, []);
      ws.send(JSON.stringify({ type: 'viewport', table: T, clientId: 'ws-a', window: null }));
      assert.equal((await next('viewportAck')).window, null);
      ws.close();
    });

    test('the requestId of a viewport message is repeated in the ack and in the error', async () => {
      await s.reset();
      const { ws, next } = await open();
      ws.send(JSON.stringify({ type: 'viewport', table: T, clientId: 'ws-a', window: win(), requestId: 'q1' }));
      assert.equal((await next('viewportAck')).requestId, 'q1');
      ws.send(JSON.stringify({ type: 'viewport', table: T, clientId: 'ws-a', window: win({ endRow: 0 }), requestId: 'q2' }));
      const err = await next('viewportAck');
      assert.equal(err.code, 'bad_request');
      assert.equal(err.requestId, 'q2');
      ws.send(JSON.stringify({ type: 'viewport', table: T, clientId: 'ws-a', window: null }));
      assert.equal((await next('viewportAck')).requestId, undefined);
      ws.close();
    });

    test('a bad viewport message gets an error and keeps the socket', async () => {
      await s.reset();
      const { ws, next } = await open();
      ws.send(JSON.stringify({ type: 'viewport', table: T, clientId: 'ws-a', window: win({ endRow: 0 }) }));
      assert.equal((await next('viewportAck')).code, 'bad_request');
      ws.send(JSON.stringify({ type: 'viewport', table: T, clientId: 'bad id!', window: null }));
      assert.equal((await next('viewportAck')).code, 'bad_request');
      ws.send(JSON.stringify({ type: 'viewport', table: T, clientId: 'ws-a', window: null }));
      assert.equal((await next('viewportAck')).type, 'viewportAck');
      ws.close();
    });
  });
});
