import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PresenceHub } from '../src/presence.js';

test('expired entries are dropped even when nobody lists them', () => {
  let now = 0;
  const hub = new PresenceHub({ ttlMs: 1000, now: () => now });
  for (let i = 0; i < 50; i += 1) hub.set('t', { id: 'u' }, { clientId: `c${i}`, cell: { key: 'r', column: 'a' } });
  now = 5000;
  hub.set('t', { id: 'u' }, { clientId: 'late', cell: { key: 'r', column: 'a' } });
  assert.equal(hub.entries.size, 1);
});
