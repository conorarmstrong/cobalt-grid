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
