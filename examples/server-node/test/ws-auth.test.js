import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { T, set, sleep, start } from './helpers.js';

test('a frame sent as soon as the socket opens is not lost while authenticate is slow', async () => {
  const s = await start({
    authenticate: async () => {
      await sleep(80);
      return { id: 'u' };
    },
  });
  try {
    await s.mutate([set('r001', 'name', 'X', 'Row 001')]);
    const ws = new WebSocket(`${s.base.replace('http', 'ws')}/tables/${T}/socket`, 'cobalt-grid.v1');
    const got = [];
    ws.on('message', (d) => got.push(JSON.parse(d.toString())));
    await new Promise((r) => ws.on('open', r));
    ws.send(JSON.stringify({ type: 'subscribe', table: T, clientId: 'c1', since: 0 }));
    await sleep(400);
    assert.ok(
      got.some((m) => m.type === 'change'),
      JSON.stringify(got),
    );
    ws.close();
  } finally {
    await s.close();
  }
});

test('another site cannot open a socket on a server that signs people in', async () => {
  const s = await start({ authenticate: async () => ({ id: 'u' }) });
  const open = (origin) =>
    new Promise((resolve) => {
      const ws = new WebSocket(`${s.base.replace('http', 'ws')}/tables/${T}/socket`, 'cobalt-grid.v1', origin ? { origin } : {});
      ws.on('open', () => {
        ws.close();
        resolve('open');
      });
      ws.on('error', () => resolve('refused'));
    });
  try {
    assert.equal(await open('https://evil.test'), 'refused');
    assert.equal(await open('null'), 'refused');
    assert.equal(await open(s.base), 'open');
    assert.equal(await open(), 'open');
  } finally {
    await s.close();
  }
});
