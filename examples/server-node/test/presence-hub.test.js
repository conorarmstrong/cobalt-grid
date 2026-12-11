import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PresenceHub, MAX_ENTRIES_PER_USER } from '../src/presence.js';

test('expired entries are dropped even when nobody lists them', () => {
  let now = 0;
  const hub = new PresenceHub({ ttlMs: 1000, now: () => now });
  for (let i = 0; i < 50; i += 1) hub.set('t', { id: 'u' }, { clientId: `c${i}`, cell: { key: 'r', column: 'a' } });
  now = 5000;
  hub.set('t', { id: 'u' }, { clientId: 'late', cell: { key: 'r', column: 'a' } });
  assert.equal(hub.entries.size, 1);
});

test('a cell key or column longer than the protocol allows is refused', () => {
  const hub = new PresenceHub();
  const set = (cell) => hub.set('t', { id: 'u' }, { clientId: 'c', cell });
  assert.throws(() => set({ key: 'k'.repeat(257), column: 'a' }), { code: 'bad_request' });
  assert.throws(() => set({ key: '', column: 'a' }), { code: 'bad_request' });
  assert.throws(() => set({ key: 'r', column: 'c'.repeat(65) }), { code: 'bad_request' });
  assert.equal(hub.entries.size, 0);
  set({ key: 'k'.repeat(256), column: 'c'.repeat(64) });
  assert.equal(hub.entries.size, 1);
});

test('one user holds at most MAX_ENTRIES_PER_USER entries, keeping the newest', () => {
  const hub = new PresenceHub();
  for (let i = 0; i < MAX_ENTRIES_PER_USER + 20; i += 1) hub.set('t', { id: 'u' }, { clientId: `c${i}`, cell: { key: 'r', column: 'a' } });
  hub.set('t', { id: 'other' }, { clientId: 'x', cell: { key: 'r', column: 'a' } });
  assert.equal(hub.entries.size, MAX_ENTRIES_PER_USER + 1);
  const ids = hub.list('t').map((m) => m.clientId);
  assert.ok(!ids.includes('c0'));
  assert.ok(ids.includes(`c${MAX_ENTRIES_PER_USER + 19}`));
  assert.ok(ids.includes('x'));
});
