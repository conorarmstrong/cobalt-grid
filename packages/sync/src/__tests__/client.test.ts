import { describe, expect, it } from 'vitest';
import { TransportError } from '../errors.js';
import { FakeTransport, makeHarness } from './harness.js';
import { SyncClient } from '../client.js';
import { ReferenceServer } from './reference-server.js';
import { Sim } from './sim.js';

const keys = (h: ReturnType<typeof makeHarness>) => h.rowsView().map((r) => r.key);

describe('loading', () => {
  it('loads every row in server order and starts from the block seq', async () => {
    const h = makeHarness();
    h.server.external((api) => api.set('r001', 'note', 'x'));
    await h.start();
    expect(keys(h)).toEqual(['r001', 'r002', 'r003', 'r004', 'r005']);
    expect(h.client.lastAppliedSeq).toBe(1);
    expect(h.client.currentStatus).toBe('live');
    expect(h.cell('r001', 'note')).toBe('x');
    expect(h.cell('r001', 'id')).toBe('r001');
  });

  it('reads several blocks and starts again when the table changes between them', async () => {
    const h = makeHarness({ server: { rows: 250, maxBlockSize: 100 } });
    const real = h.transport.getBlock.bind(h.transport);
    let calls = 0;
    h.transport.getBlock = async (req) => {
      const res = await real(req);
      if (++calls === 1) h.server.external((api) => api.add({ name: 'late' }, null));
      return res;
    };
    await h.start();
    expect(h.rowsView().length).toBe(251);
    expect(keys(h)[0]).toBe('x9000');
    expect(h.client.lastAppliedSeq).toBe(h.server.seq);
  });

  it('retries a failed first request with backoff', async () => {
    const h = makeHarness();
    let n = 0;
    h.transport.tableInfoFault = () => (n++ === 0 ? new TransportError('network', 'down') : null);
    const p = h.client.start();
    await h.run(500);
    expect(h.client.currentStatus).toBe('offline');
    await h.run(600);
    await p;
    expect(h.client.currentStatus).toBe('live');
    expect(h.rowsView().length).toBe(5);
  });

  it('rejects start on an error a retry cannot fix', async () => {
    const h = makeHarness();
    h.transport.tableInfoFault = () => new TransportError('not_found', 'no table', { status: 404 });
    const p = h.client.start().catch((e: unknown) => e);
    await h.run(100);
    expect(await p).toBeInstanceOf(TransportError);
    expect(h.client.currentStatus).toBe('error');
  });
});

describe('optimistic edits', () => {
  it('shows an edit at once and sends it as a set with a mutation id and base version', async () => {
    const h = makeHarness();
    await h.start();
    h.edit('r001', 'name', 'Mine');
    expect(h.cell('r001', 'name')).toBe('Mine');
    expect(h.client.pendingCount).toBe(1);
    await h.run(10);
    expect(h.transport.mutations).toHaveLength(1);
    expect(h.transport.mutations[0]).toMatchObject({
      type: 'mutation',
      table: 'items',
      clientId: 'me',
      mutationId: '1',
      operations: [{ op: 'set', key: 'r001', column: 'name', value: 'Mine', before: 'Row 1', baseVersion: 1 }],
    });
    expect(h.server.rows[0].values.name).toBe('Mine');
    expect(h.client.pendingCount).toBe(0);
  });

  it('queues edits made while a mutation is in flight and sends them together', async () => {
    const h = makeHarness();
    await h.start();
    h.edit('r001', 'name', 'a');
    h.edit('r002', 'name', 'b');
    h.edit('r003', 'name', 'c');
    await h.run(10);
    expect(h.transport.mutations.map((m) => m.operations.length)).toEqual([1, 2]);
    expect(h.transport.mutations.map((m) => m.mutationId)).toEqual(['1', '2']);
  });

  it('ignores an edit that changes nothing', async () => {
    const h = makeHarness();
    await h.start();
    h.edit('r001', 'name', 'Row 1');
    await h.run(10);
    expect(h.transport.mutations).toHaveLength(0);
  });

  it('puts a read-only cell back at once and tells the caller', async () => {
    const h = makeHarness();
    await h.start();
    h.edit('r001', 'code', 'hacked');
    expect(h.cell('r001', 'code')).toBe('C-1');
    await h.run(10);
    expect(h.transport.mutations).toHaveLength(0);
    expect(h.events).toContainEqual(
      expect.objectContaining({ type: 'rejected', error: expect.objectContaining({ code: 'forbidden' }) })
    );
  });

  it('keeps the value the server stored when it normalised the edit', async () => {
    const h = makeHarness();
    await h.start();
    const real = h.transport.sendMutation.bind(h.transport);
    h.transport.sendMutation = async (m) => {
      const res = await real(m);
      return { ...res, results: res.results.map((r) => ({ ...r, value: 'TRIMMED' })) };
    };
    h.edit('r001', 'name', '  padded  ');
    await h.run(10);
    expect(h.cell('r001', 'name')).toBe('TRIMMED');
  });
});

describe('results and stopping', () => {
  it('stays stopped when stop is called while the first load is in flight', async () => {
    for (const call of ['getTableInfo', 'getBlock'] as const) {
      const h = makeHarness();
      const real = (h.transport[call] as (...a: unknown[]) => Promise<unknown>).bind(h.transport);
      let release: () => void = () => undefined;
      const gate = new Promise<void>((resolve) => (release = resolve));
      (h.transport as unknown as Record<string, unknown>)[call] = async (...a: unknown[]) => {
        await gate;
        return real(...a);
      };
      const started = h.client.start();
      await h.run(10);
      h.client.stop();
      release();
      await h.run(50);
      await started;
      expect(h.client.currentStatus).toBe('stopped');
      expect(h.rowsView()).toEqual([]);
      await h.start();
      expect(h.client.currentStatus).toBe('live');
      expect(h.rowsView()).toHaveLength(5);
    }
  });

  it('shows a null the server stored in place of the typed value', async () => {
    const h = makeHarness();
    await h.start();
    const send = h.transport.sendMutation.bind(h.transport);
    h.transport.sendMutation = async (m) => {
      const res = await send(m);
      const first = res.results[0];
      if (first.status === 'applied') first.value = null;
      return res;
    };
    h.edit('r001', 'note', '   ');
    await h.run(10);
    expect(h.client.pendingCount).toBe(0);
    expect(h.cell('r001', 'note')).toBeNull();
  });

  it('rejects a waiting flush when stopped with operations pending', async () => {
    const h = makeHarness();
    await h.start();
    h.transport.mutationFault = () => new TransportError('network', 'down');
    h.edit('r001', 'name', 'x');
    let outcome = 'waiting';
    h.client.flush().then(
      () => (outcome = 'resolved'),
      () => (outcome = 'rejected')
    );
    await h.run(10);
    expect(outcome).toBe('waiting');
    h.client.stop();
    await h.run(10);
    expect(outcome).toBe('rejected');
    expect(h.client.pendingCount).toBe(1);
  });
});

describe('rejection and rollback', () => {
  it('rolls a rejected edit back to the confirmed value', async () => {
    const h = makeHarness();
    await h.start();
    h.edit('r001', 'qty', 13);
    expect(h.cell('r001', 'qty')).toBe(13);
    await h.run(10);
    expect(h.cell('r001', 'qty')).toBe(1);
    expect(h.client.pendingCount).toBe(0);
    expect(h.events).toContainEqual(
      expect.objectContaining({ type: 'rejected', error: expect.objectContaining({ code: 'validation_failed' }) })
    );
  });

  it('sends the edit again after a conflict by default', async () => {
    const h = makeHarness();
    await h.start();
    h.server.external((api) => api.set('r001', 'name', 'Theirs'));
    h.edit('r001', 'name', 'Mine');
    await h.run(2500);
    expect(h.server.rows[0].values.name).toBe('Mine');
    expect(h.cell('r001', 'name')).toBe('Mine');
  });

  it('shows the server value after a conflict when the resolver keeps theirs', async () => {
    const h = makeHarness({ client: { conflictPolicy: 'ask', resolveConflict: (c) => c.theirs } });
    await h.start();
    h.server.external((api) => api.set('r001', 'name', 'Theirs'));
    h.edit('r001', 'name', 'Mine');
    await h.run(10);
    expect(h.cell('r001', 'name')).toBe('Theirs');
    expect(h.server.rows[0].values.name).toBe('Theirs');
  });

  it('sends the edit again from the current version when the policy says overwrite', async () => {
    const h = makeHarness({ client: { onConflict: () => 'overwrite' } });
    await h.start();
    h.server.external((api) => api.set('r001', 'name', 'Theirs'));
    h.edit('r001', 'name', 'Mine');
    await h.run(2500);
    expect(h.transport.mutations).toHaveLength(2);
    expect(h.transport.mutations[1].operations[0]).toMatchObject({
      op: 'set',
      value: 'Mine',
      before: 'Theirs',
      baseVersion: 2,
    });
    expect(h.server.rows[0].values.name).toBe('Mine');
    expect(h.cell('r001', 'name')).toBe('Mine');
  });

  it('re-bases a queued edit on the confirmed value when the edit before it is rejected', async () => {
    const h = makeHarness();
    await h.start();
    h.edit('r001', 'qty', 13);
    h.edit('r001', 'qty', 20);
    await h.run(10);
    expect(h.transport.mutations[1].operations[0]).toMatchObject({ value: 20, before: 1 });
    expect(h.server.rows[0].values.qty).toBe(20);
  });

  it('removes a row whose add was rejected', async () => {
    const h = makeHarness();
    await h.start();
    const key = h.client.addRow({ name: 'x'.repeat(40) });
    expect(keys(h)).toContain(key);
    await h.run(10);
    expect(keys(h)).not.toContain(key);
    expect(h.rowsView()).toHaveLength(5);
  });

  it('brings a removed row back when the remove is rejected', async () => {
    const h = makeHarness();
    await h.start();
    h.server.external((api) => api.set('r003', 'note', 'changed'));
    h.client.removeRow('r003');
    expect(keys(h)).not.toContain('r003');
    await h.run(2500);
    expect(keys(h)).toEqual(['r001', 'r002', 'r003', 'r004', 'r005']);
  });
});

describe('resending after a lost reply', () => {
  it('resends the same mutation id and the server applies it once', async () => {
    const h = makeHarness();
    await h.start();
    h.transport.lostReply = (n) => n === 1;
    h.edit('r001', 'name', 'Mine');
    await h.run(500);
    expect(h.transport.mutations).toHaveLength(1);
    await h.run(600);
    expect(h.transport.mutations).toHaveLength(2);
    expect(h.transport.mutations[1].mutationId).toBe(h.transport.mutations[0].mutationId);
    expect(h.transport.mutations[1].operations).toEqual(h.transport.mutations[0].operations);
    expect(h.server.appliedMutations).toBe(1);
    expect(h.server.rows[0].version).toBe(2);
    expect(h.client.pendingCount).toBe(0);
  });

  it('waits 1 second, then 2, then 4 between tries', async () => {
    const h = makeHarness();
    await h.start();
    h.transport.mutationFault = (n) => (n <= 3 ? new TransportError('network', 'down') : null);
    h.edit('r001', 'name', 'Mine');
    await h.run(900);
    expect(h.transport.mutations).toHaveLength(1);
    await h.run(200);
    expect(h.transport.mutations).toHaveLength(2);
    await h.run(1800);
    expect(h.transport.mutations).toHaveLength(2);
    await h.run(200);
    expect(h.transport.mutations).toHaveLength(3);
    await h.run(3800);
    expect(h.transport.mutations).toHaveLength(3);
    await h.run(200);
    expect(h.transport.mutations).toHaveLength(4);
    expect(h.client.pendingCount).toBe(0);
  });

  it('does not wait less than Retry-After', async () => {
    const h = makeHarness();
    await h.start();
    h.transport.mutationFault = (n) =>
      n === 1 ? new TransportError('rate_limited', 'slow down', { status: 429, retryAfter: 5 }) : null;
    h.edit('r001', 'name', 'Mine');
    await h.run(4900);
    expect(h.transport.mutations).toHaveLength(1);
    await h.run(200);
    expect(h.transport.mutations).toHaveLength(2);
  });

  it('halves a mutation the server calls too large and sends the rest after', async () => {
    const h = makeHarness();
    await h.start();
    h.transport.mutationFault = (_n, m) =>
      m.operations.length > 2 ? new TransportError('too_large', 'big', { status: 413 }) : null;
    h.client.applyLocalChanges(
      ['r001', 'r002', 'r003', 'r004', 'r005'].map((id) => ({ rowId: id, colKey: 'name', before: `Row ${id.slice(-1)}`, after: `n${id}` }))
    );
    await h.run(50);
    expect(h.server.rows.map((r) => r.values.name)).toEqual(['nr001', 'nr002', 'nr003', 'nr004', 'nr005']);
    expect(Math.max(...h.transport.mutations.map((m) => m.operations.length))).toBe(5);
    expect(h.transport.mutations.at(-1)!.operations.length).toBeLessThanOrEqual(2);
  });

  it('stops and waits for resume on an unauthorized reply', async () => {
    const h = makeHarness();
    await h.start();
    let fault = true;
    h.transport.mutationFault = () => (fault ? new TransportError('unauthorized', 'login', { status: 401 }) : null);
    h.edit('r001', 'name', 'Mine');
    await h.run(10_000);
    expect(h.transport.mutations).toHaveLength(1);
    expect(h.client.currentStatus).toBe('error');
    fault = false;
    h.client.resume();
    await h.run(2000);
    expect(h.transport.mutations).toHaveLength(2);
    expect(h.transport.mutations[1].mutationId).toBe('1');
    expect(h.server.rows[0].values.name).toBe('Mine');
  });
});

describe('pushed changes', () => {
  it('applies someone else change and raises a remote event', async () => {
    const h = makeHarness();
    await h.start();
    h.server.external((api) => api.set('r002', 'note', 'hi'));
    await h.run(1100);
    expect(h.cell('r002', 'note')).toBe('hi');
    expect(h.events.filter((e) => e.type === 'remote')).toHaveLength(1);
  });

  it('places rows whose anchor is added later in the same event', async () => {
    const h = makeHarness({ push: true });
    await h.start();
    h.server.external((api) => api.add({ name: 'C' }, 'r001'));
    h.server.external((api) => api.add({ name: 'D' }, 'r001'));
    const [ec, ed] = h.transport.eventsAfter(0);
    const c = ec.entries[0];
    const d = ed.entries[0];
    if (c.kind !== 'add' || d.kind !== 'add') throw new Error('expected adds');
    // The server order is r001, D, C, r002. C is listed first and anchored on D.
    h.transport.pushEvent({ ...ed, seq: 1, entries: [{ ...c, afterKey: d.key }, { ...d, afterKey: 'r001' }] });
    expect(keys(h)).toEqual(['r001', d.key, c.key, 'r002', 'r003', 'r004', 'r005']);
  });

  it('places a chain of rows anchored on later rows, in the server order', async () => {
    const h = makeHarness({ push: true });
    await h.start();
    h.server.external((api) => api.add({ name: 'C' }, 'r001'));
    h.server.external((api) => api.add({ name: 'D' }, 'r001'));
    h.server.external((api) => api.add({ name: 'E' }, 'r001'));
    const [ec, ed, ee] = h.transport.eventsAfter(0);
    const c = ec.entries[0];
    const d = ed.entries[0];
    const e = ee.entries[0];
    if (c.kind !== 'add' || d.kind !== 'add' || e.kind !== 'add') throw new Error('expected adds');
    // Server order r001, D, C, E. C waits for D, and E waits for C.
    h.transport.pushEvent({
      ...ee,
      seq: 1,
      entries: [{ ...c, afterKey: d.key }, { ...e, afterKey: c.key }, { ...d, afterKey: 'r001' }],
    });
    expect(keys(h).slice(0, 4)).toEqual(['r001', d.key, c.key, e.key]);
  });

  it('keeps an update queued behind its row while the row waits for its anchor', async () => {
    const h = makeHarness({ push: true });
    await h.start();
    h.server.external((api) => api.add({ name: 'C' }, 'r001'));
    h.server.external((api) => api.add({ name: 'D' }, 'r001'));
    const [ec, ed] = h.transport.eventsAfter(0);
    const c = ec.entries[0];
    const d = ed.entries[0];
    if (c.kind !== 'add' || d.kind !== 'add') throw new Error('expected adds');
    h.transport.pushEvent({
      ...ed,
      seq: 1,
      entries: [
        { ...c, afterKey: d.key },
        { kind: 'update', key: c.key, version: c.version + 1, fields: { name: 'C2' } },
        { ...d, afterKey: 'r001' },
      ],
    });
    expect(keys(h).slice(0, 3)).toEqual(['r001', d.key, c.key]);
    expect(h.cell(c.key, 'name')).toBe('C2');
  });

  it('does not raise a remote event for its own change', async () => {
    const h = makeHarness();
    await h.start();
    h.edit('r001', 'name', 'Mine');
    await h.run(3000);
    expect(h.client.lastAppliedSeq).toBe(1);
    expect(h.events.filter((e) => e.type === 'remote')).toHaveLength(0);
  });

  it('never overwrites a pending value, and settles on the server value when the edit loses', async () => {
    const h = makeHarness({ client: { conflictPolicy: 'ask', resolveConflict: (c) => c.theirs } });
    await h.start();
    let down = true;
    h.transport.mutationFault = () => (down ? new TransportError('network', 'down') : null);
    h.edit('r001', 'name', 'Mine');
    h.server.external((api) => api.set('r001', 'name', 'Theirs'));
    await h.run(1500);
    expect(h.cell('r001', 'name')).toBe('Mine');
    down = false;
    await h.run(3000);
    expect(h.cell('r001', 'name')).toBe('Theirs');
  });

  it('applies adds, moves and removes from others in place', async () => {
    const h = makeHarness();
    await h.start();
    h.server.external((api) => api.add({ name: 'new' }, 'r002'));
    h.server.external((api) => api.remove('r005'));
    await h.run(1100);
    expect(keys(h)).toEqual(['r001', 'r002', 'x9000', 'r003', 'r004']);
  });

  it('applies events in order, once, and skips duplicates', async () => {
    const h = makeHarness({ push: true });
    await h.start();
    h.server.external((api) => api.set('r001', 'note', 'a'));
    h.server.external((api) => api.set('r001', 'note', 'b'));
    const [e1, e2] = h.transport.eventsAfter(0);
    h.transport.pushEvent(e1);
    h.transport.pushEvent(e1);
    h.transport.pushEvent(e2);
    h.transport.pushEvent(e1);
    expect(h.client.lastAppliedSeq).toBe(2);
    expect(h.cell('r001', 'note')).toBe('b');
    expect(h.events.filter((e) => e.type === 'remote')).toHaveLength(2);
    expect(h.transport.changeRequests).toEqual([]);
  });

  it('holds an event that skips ahead, asks for the gap over HTTP and then applies both', async () => {
    const h = makeHarness({ push: true });
    await h.start();
    h.server.external((api) => api.set('r001', 'note', 'a'));
    h.server.external((api) => api.set('r002', 'note', 'b'));
    h.server.external((api) => api.set('r003', 'note', 'c'));
    h.transport.pushEvent(h.transport.eventsAfter(0)[2]);
    await h.run(10);
    expect(h.transport.changeRequests).toEqual([0]);
    expect(h.client.lastAppliedSeq).toBe(3);
    expect(['a', 'b', 'c']).toEqual([h.cell('r001', 'note'), h.cell('r002', 'note'), h.cell('r003', 'note')]);
  });

  it('treats a heartbeat that is ahead as a gap', async () => {
    const h = makeHarness({ push: true });
    await h.start();
    h.server.external((api) => api.set('r001', 'note', 'a'));
    h.transport.handlers!.onHeartbeat(1);
    await h.run(10);
    expect(h.transport.changeRequests).toEqual([0]);
    expect(h.cell('r001', 'note')).toBe('a');
  });

  it('keeps asking while the server says there is more', async () => {
    const h = makeHarness({ push: true, server: { maxChanges: 100 } });
    await h.start();
    for (let i = 0; i < 3; i++) h.server.external((api) => api.set('r001', 'note', `v${i}`));
    const real = h.transport.getChanges.bind(h.transport);
    h.transport.getChanges = (since) => real(since, { limit: 1 });
    h.transport.pushEvent(h.transport.eventsAfter(0)[2]);
    await h.run(10);
    expect(h.client.lastAppliedSeq).toBe(3);
    // The last request finds nothing new: the held event closed the gap on its own.
    expect(h.transport.changeRequests).toEqual([0, 1, 3]);
  });
});

describe('reconnecting a push stream', () => {
  it('reconnects from the last applied seq with doubling waits, and resets after success', async () => {
    const h = makeHarness({ push: true });
    await h.start();
    expect(h.transport.subscribeCalls).toEqual([0]);
    h.server.external((api) => api.set('r001', 'note', 'a'));
    for (const ev of h.transport.eventsAfter(0)) h.transport.pushEvent(ev);

    h.transport.handlers!.onClose(new TransportError('network', 'dropped'));
    await h.run(900);
    expect(h.transport.subscribeCalls).toEqual([0]);
    await h.run(200);
    expect(h.transport.subscribeCalls).toEqual([0, 1]);

    h.transport.handlers!.onClose(new TransportError('network', 'dropped'));
    await h.run(1900);
    expect(h.transport.subscribeCalls).toEqual([0, 1]);
    await h.run(200);
    expect(h.transport.subscribeCalls).toEqual([0, 1, 1]);

    h.transport.handlers!.onOpen!();
    h.transport.handlers!.onClose(new TransportError('network', 'dropped'));
    await h.run(1100);
    expect(h.transport.subscribeCalls).toEqual([0, 1, 1, 1]);
  });

  it('closes a stream that has been silent for 60 seconds and reconnects', async () => {
    const h = makeHarness({ push: true });
    await h.start();
    h.transport.handlers!.onOpen!();
    await h.run(59_000);
    expect(h.transport.subscribeCalls).toHaveLength(1);
    h.transport.handlers!.onHeartbeat(0);
    await h.run(59_000);
    expect(h.transport.subscribeCalls).toHaveLength(1);
    await h.run(2000);
    expect(h.transport.closedStreams).toBeGreaterThan(0);
    await h.run(1500);
    expect(h.transport.subscribeCalls).toHaveLength(2);
  });

  it('reconnects when a stream never opens', async () => {
    const h = makeHarness({ push: true });
    await h.start();
    await h.run(59_000);
    expect(h.transport.subscribeCalls).toHaveLength(1);
    await h.run(3000);
    expect(h.transport.closedStreams).toBe(1);
    expect(h.transport.subscribeCalls).toHaveLength(2);
  });

  it('does not reconnect after a fatal close', async () => {
    const h = makeHarness({ push: true });
    await h.start();
    h.transport.handlers!.onClose(new TransportError('forbidden', 'no', { fatal: true }));
    await h.run(60_000);
    expect(h.transport.subscribeCalls).toHaveLength(1);
    expect(h.client.currentStatus).toBe('error');
  });
});

describe('polling', () => {
  it('polls from the last applied seq', async () => {
    const h = makeHarness({ client: { pollIntervalMs: 2000 } });
    await h.start();
    await h.run(6100);
    expect(h.transport.changeRequests.length).toBeGreaterThanOrEqual(3);
    expect(new Set(h.transport.changeRequests)).toEqual(new Set([0]));
    h.server.external((api) => api.set('r001', 'note', 'a'));
    await h.run(4100);
    expect(h.transport.changeRequests.at(-1)).toBe(1);
  });

  it('stops polling when stopped', async () => {
    const h = makeHarness();
    await h.start();
    await h.run(2500);
    h.client.stop();
    const n = h.transport.changeRequests.length;
    await h.run(10_000);
    expect(h.transport.changeRequests.length).toBe(n);
    expect(h.client.currentStatus).toBe('stopped');
  });

  it('backs off after a failed poll', async () => {
    const h = makeHarness({ client: { pollIntervalMs: 100 } });
    await h.start();
    h.transport.changesFault = () => new TransportError('network', 'down');
    await h.run(150);
    const n = h.transport.changeRequests.length;
    await h.run(800);
    expect(h.transport.changeRequests.length).toBe(n);
    await h.run(200);
    expect(h.transport.changeRequests.length).toBe(n + 1);
    expect(h.client.currentStatus).toBe('offline');
  });
});

describe('reset and resync', () => {
  it('reloads on an expired history and keeps pending edits on top', async () => {
    const h = makeHarness();
    await h.start();
    let down = true;
    h.transport.mutationFault = () => (down ? new TransportError('network', 'down') : null);
    h.edit('r002', 'name', 'Mine');
    h.server.external((api) => api.set('r001', 'note', 'theirs'));
    h.server.external((api) => api.add({ name: 'added' }, null));
    h.server.expireHistory();
    await h.run(1500);
    expect(h.events).toContainEqual({ type: 'resync', reason: 'expired' });
    expect(h.cell('r001', 'note')).toBe('theirs');
    expect(keys(h)[0]).toBe('x9000');
    expect(h.cell('r002', 'name')).toBe('Mine');
    expect(h.client.lastAppliedSeq).toBe(h.server.seq);
    down = false;
    await h.run(3000);
    expect(h.server.rows[2].values.name).toBe('Mine');
    expect(h.client.pendingCount).toBe(0);
  });

  it('keeps a row added locally through a reload', async () => {
    const h = makeHarness();
    await h.start();
    h.transport.mutationFault = () => new TransportError('network', 'down');
    const key = h.client.addRow({ name: 'mine' }, { afterKey: 'r002' });
    h.server.expireHistory();
    h.server.external((api) => api.set('r001', 'note', 'x'));
    h.server.expireHistory();
    await h.run(1500);
    expect(keys(h)).toEqual(['r001', 'r002', key, 'r003', 'r004', 'r005']);
  });

  it('reloads when the server is behind the client', async () => {
    const h = makeHarness();
    await h.start();
    h.transport.changesOverride = (since) =>
      since > 100 ? null : { type: 'reset', table: 'items', seq: h.server.seq, reason: 'ahead' };
    await h.run(1100);
    h.transport.changesOverride = null;
    expect(h.events).toContainEqual({ type: 'resync', reason: 'ahead' });
    expect(h.client.lastAppliedSeq).toBe(h.server.seq);
  });

  it('closes the stream and reloads on a reset pushed over a stream', async () => {
    const h = makeHarness({ push: true });
    await h.start();
    h.server.external((api) => api.set('r001', 'note', 'x'));
    h.server.expireHistory();
    h.transport.handlers!.onReset({ type: 'reset', table: 'items', seq: h.server.seq, reason: 'expired' });
    await h.run(100);
    expect(h.cell('r001', 'note')).toBe('x');
    expect(h.client.lastAppliedSeq).toBe(1);
    expect(h.transport.subscribeCalls).toEqual([0, 1]);
  });
});

describe('rows added, removed and moved', () => {
  it('sends a client key add with its position and keeps the order the server gives', async () => {
    const h = makeHarness();
    await h.start();
    const key = h.client.addRow({ name: 'new', qty: 7 }, { afterKey: 'r002' });
    expect(key).toBe('k0');
    expect(keys(h)).toEqual(['r001', 'r002', 'k0', 'r003', 'r004', 'r005']);
    await h.run(2500);
    expect(h.transport.mutations[0].operations[0]).toEqual({
      op: 'add',
      key: 'k0',
      values: { name: 'new', qty: 7 },
      afterKey: 'r002',
    });
    expect(h.server.rows.map((r) => r.key)).toEqual(keys(h));
    expect(h.cell('k0', 'note')).toBeNull();
  });

  it('swaps a temporary key for the real one in place, and re-keys edits queued behind it', async () => {
    const h = makeHarness({ server: { keyMode: 'server' } });
    await h.start();
    const key = h.client.addRow({ name: 'new' }, { afterKey: 'r002' });
    expect(key).toBe('tmp:1');
    h.edit('tmp:1', 'qty', 5);
    expect(keys(h)).toEqual(['r001', 'r002', 'tmp:1', 'r003', 'r004', 'r005']);
    await h.run(2500);
    expect(h.transport.mutations[0].operations[0]).toMatchObject({ op: 'add', key: 'tmp:1', temporary: true });
    expect(h.transport.mutations[1].operations[0]).toMatchObject({ op: 'set', key: 's9000', value: 5 });
    expect(keys(h)).toEqual(['r001', 'r002', 's9000', 'r003', 'r004', 'r005']);
    expect(h.cell('s9000', 'qty')).toBe(5);
    expect(h.cell('s9000', 'id')).toBe('s9000');
  });

  it('removes at once and sends a remove with the base version', async () => {
    const h = makeHarness();
    await h.start();
    expect(h.client.removeRow('r003')).toBe(true);
    expect(keys(h)).not.toContain('r003');
    await h.run(2500);
    expect(h.transport.mutations[0].operations[0]).toEqual({ op: 'remove', key: 'r003', baseVersion: 1 });
    expect(h.server.rows.map((r) => r.key)).toEqual(keys(h));
  });

  it('never sends a row that is added and removed before the first send', async () => {
    const h = makeHarness();
    await h.start();
    h.transport.mutationFault = () => new TransportError('network', 'down');
    h.edit('r001', 'name', 'busy');
    const key = h.client.addRow({ name: 'gone' });
    h.client.removeRow(key);
    await h.run(10);
    expect(keys(h)).not.toContain(key);
    h.transport.mutationFault = () => null;
    await h.run(2500);
    const sent = h.transport.mutations.flatMap((m) => m.operations);
    expect(sent.some((o) => o.key === key)).toBe(false);
  });

  it('moves at once and sends the position as an afterKey', async () => {
    const h = makeHarness();
    await h.start();
    h.client.moveRow('r001', 'r003');
    expect(keys(h)).toEqual(['r002', 'r003', 'r001', 'r004', 'r005']);
    h.client.moveRow('r005', null);
    expect(keys(h)).toEqual(['r005', 'r002', 'r003', 'r001', 'r004']);
    await h.run(2500);
    expect(h.transport.mutations[0].operations[0]).toMatchObject({ op: 'move', key: 'r001', afterKey: 'r003' });
    expect(h.server.rows.map((r) => r.key)).toEqual(keys(h));
  });
});

describe('server-side row model', () => {
  async function blocksHarness() {
    const sim = new Sim();
    const server = new ReferenceServer({ rows: 5 });
    const transport = new FakeTransport(server);
    const client = new SyncClient({
      transport,
      table: 'items',
      mode: 'blocks',
      clientId: 'me',
      timers: sim.timers,
      random: () => 0.5,
      pollIntervalMs: 1000,
    });
    const events: string[] = [];
    client.subscribe((e) => events.push(e.type));
    const p = client.start();
    await sim.runFor(50);
    await p;
    events.length = 0;
    return { sim, server, transport, client, events };
  }

  const request = { startRow: 0, endRow: 3, sortModel: [], filters: [], quickSearch: '', groupColumns: [] };

  it('serves a block with the key as id', async () => {
    const { client } = await blocksHarness();
    const ds = client.createServerDataSource({ blockSize: 3 });
    const res = await ds.getRows(request);
    expect(ds.blockSize).toBe(3);
    expect(res.totalRows).toBe(5);
    expect(res.rows.map((r) => (r as Record<string, unknown>).id)).toEqual(['r001', 'r002', 'r003']);
    expect(res.rows[0]).toMatchObject({ name: 'Row 1', qty: 1, code: 'C-1' });
  });

  it('lays pending edits over rows it serves', async () => {
    const { client, transport, sim } = await blocksHarness();
    const ds = client.createServerDataSource();
    await ds.getRows(request);
    transport.mutationFault = () => new TransportError('network', 'down');
    client.applyLocalChanges([{ rowId: 'r001', colKey: 'name', before: 'Row 1', after: 'Mine' }]);
    await sim.runFor(10);
    const res = await ds.getRows(request);
    expect((res.rows[0] as Record<string, unknown>).name).toBe('Mine');
  });

  it('asks for a refresh when someone else adds or removes a row, but not for its own edit', async () => {
    const { client, server, sim, events } = await blocksHarness();
    await client.createServerDataSource().getRows(request);
    client.applyLocalChanges([{ rowId: 'r001', colKey: 'name', before: 'Row 1', after: 'Mine' }]);
    await sim.runFor(3000);
    expect(events).not.toContain('invalidate');
    server.external((api) => api.add({ name: 'new' }, null));
    await sim.runFor(1100);
    expect(events.filter((t) => t === 'invalidate')).toHaveLength(1);
  });

  it('calls refreshServerSide on the engine when there is one', async () => {
    const sim = new Sim();
    const server = new ReferenceServer({ rows: 5 });
    const transport = new FakeTransport(server);
    let refreshed = 0;
    const engine = {
      applyTransaction: () => ({ added: [], updated: [], removed: [], unmatchedUpdates: [], unmatchedRemoves: [] }),
      getRowById: () => undefined,
      getState: () => ({ rawRows: [] }),
      setRows: () => undefined,
      moveRow: () => false,
      replaceRowId: () => false,
      onRowsChanged: () => () => undefined,
      refreshServerSide: () => {
        refreshed++;
      },
    };
    const client = new SyncClient({ transport, table: 'items', engine, mode: 'blocks', timers: sim.timers, pollIntervalMs: 1000 });
    const p = client.start();
    await sim.runFor(50);
    await p;
    const before = refreshed;
    server.external((api) => api.add({ name: 'new' }, null));
    await sim.runFor(1100);
    expect(refreshed).toBe(before + 1);
  });
});

describe('server-side row model staleness', () => {
  async function setup() {
    const sim = new Sim();
    const server = new ReferenceServer({ rows: 5 });
    const transport = new FakeTransport(server);
    const client = new SyncClient({ transport, table: 'items', mode: 'blocks', clientId: 'me', timers: sim.timers, pollIntervalMs: 1000 });
    const p = client.start();
    await sim.runFor(50);
    await p;
    let invalidations = 0;
    client.subscribe((e) => e.type === 'invalidate' && invalidations++);
    const ds = client.createServerDataSource({ blockSize: 3 });
    const load = (over: Partial<Parameters<typeof ds.getRows>[0]> = {}) =>
      ds.getRows({ startRow: 0, endRow: 3, sortModel: [], filters: [], quickSearch: '', groupColumns: [], ...over });
    return { sim, server, client, load, count: () => invalidations };
  }
  const settle = (sim: Sim) => sim.runFor(1100);

  it('applies an update to a loaded row in place when no query column changed', async () => {
    const { sim, server, load, count } = await setup();
    await load({ sortModel: [{ colKey: 'name', direction: 'asc' }], filters: [{ colKey: 'qty', operator: 'equals', value: 1 }] });
    server.external((api) => api.set('r001', 'note', 'x'));
    await settle(sim);
    expect(count()).toBe(0);
    const res = await load();
    expect((res.rows[0] as Record<string, unknown>).note).toBe('x');
  });

  it('shows the new values and marks blocks stale when a sorted column changes', async () => {
    const { sim, server, load, count } = await setup();
    await load({ sortModel: [{ colKey: 'name', direction: 'asc' }] });
    server.external((api) => api.set('r001', 'name', 'zzz'));
    await settle(sim);
    expect(count()).toBe(1);
    expect(((await load()).rows[0] as Record<string, unknown>).name).toBe('zzz');
  });

  it('marks blocks stale when a filtered column of a loaded row changes', async () => {
    const { sim, server, load, count } = await setup();
    await load({ filters: [{ colKey: 'qty', operator: 'greaterThan', value: 0 }] });
    server.external((api) => api.set('r001', 'qty', 0));
    await settle(sim);
    expect(count()).toBe(1);
  });

  it('marks blocks stale when quick search is on and a searchable column changes', async () => {
    const { sim, server, load, count } = await setup();
    await load({ quickSearch: 'row' });
    server.external((api) => api.set('r001', 'note', 'x'));
    await settle(sim);
    expect(count()).toBe(1);
  });

  it('skips an update to a row that is not loaded unless a filter or search column changed', async () => {
    const { sim, server, load, count } = await setup();
    await load();
    server.external((api) => api.set('r005', 'name', 'far'));
    await settle(sim);
    expect(count()).toBe(0);
    await load({ filters: [{ colKey: 'qty', operator: 'equals', value: 9 }] });
    server.external((api) => api.set('r005', 'note', 'far'));
    await settle(sim);
    expect(count()).toBe(0);
    server.external((api) => api.set('r005', 'qty', 9));
    await settle(sim);
    expect(count()).toBe(1);
  });

  it('ignores a sorted column for a row that is not loaded', async () => {
    const { sim, server, load, count } = await setup();
    await load({ sortModel: [{ colKey: 'name', direction: 'asc' }] });
    server.external((api) => api.set('r005', 'name', 'far'));
    await settle(sim);
    expect(count()).toBe(0);
  });

  it('marks blocks stale for a move only when the sort model is empty', async () => {
    const { sim, server, client, load, count } = await setup();
    await load({ sortModel: [{ colKey: 'name', direction: 'asc' }] });
    client.moveRow('r001', 'r003');
    await settle(sim);
    expect(count()).toBe(0);
    await load();
    const before = count();
    client.moveRow('r002', null);
    await settle(sim);
    expect(count()).toBeGreaterThan(before);
    expect(server.rows[0].key).toBe('r002');
  });

  it('marks blocks stale for every add and remove', async () => {
    const { sim, server, load, count } = await setup();
    await load({ sortModel: [{ colKey: 'name', direction: 'asc' }] });
    server.external((api) => api.add({ name: 'n' }, null));
    await settle(sim);
    expect(count()).toBe(1);
    server.external((api) => api.remove('r001'));
    await settle(sim);
    expect(count()).toBe(2);
  });

  async function fast(staleMergeMs?: number) {
    const sim = new Sim();
    const server = new ReferenceServer({ rows: 5 });
    const client = new SyncClient({
      transport: new FakeTransport(server), table: 'items', mode: 'blocks', clientId: 'me',
      timers: sim.timers, pollIntervalMs: 20, staleMergeMs,
    });
    const p = client.start();
    await sim.runFor(50);
    await p;
    let n = 0;
    client.subscribe((e) => e.type === 'invalidate' && n++);
    return { sim, server, count: () => n };
  }

  it('raises one invalidate for many adds inside the merge window', async () => {
    const { sim, server, count } = await fast(200);
    for (let i = 0; i < 10; i++) {
      server.external((api) => api.add({ name: `n${i}` }, null));
      await sim.runFor(15);
    }
    expect(count()).toBe(0);
    await sim.runFor(400);
    expect(count()).toBe(1);
    server.external((api) => api.add({ name: 'later' }, null));
    await sim.runFor(400);
    expect(count()).toBe(2);
  });

  it('raises an invalidate per batch with staleMergeMs 0', async () => {
    const { sim, server, count } = await fast(0);
    for (let i = 0; i < 5; i++) {
      server.external((api) => api.add({ name: `n${i}` }, null));
      await sim.runFor(60);
    }
    expect(count()).toBe(5);
  });
});

describe('resync after a reset', () => {
  it('starts from the seq that follows a fixture reset', async () => {
    const h = makeHarness();
    await h.start();
    h.edit('r001', 'name', 'a');
    await h.run(2500);
    const before = h.server.seq;
    expect(h.server.fixtureReset()).toBe(before + 1);
    await h.run(2500);
    expect(h.events).toContainEqual({ type: 'resync', reason: 'expired' });
    expect(h.client.lastAppliedSeq).toBe(before + 1);
    expect(h.cell('r001', 'name')).toBe('Row 1');
  });
});

describe('retired keys', () => {
  it('does not accept a removed key again and the client does not reuse it', async () => {
    const h = makeHarness();
    await h.start();
    h.client.removeRow('r003');
    await h.run(2500);
    expect(() => h.client.addRow({ name: 'again' }, { key: 'r003' })).toThrow();
    const res = h.server.mutate({
      type: 'mutation',
      table: 'items',
      clientId: 'other',
      mutationId: '1',
      operations: [{ op: 'add', key: 'r003', values: { name: 'x' } }],
    });
    expect(res.results[0].error?.code).toBe('duplicate_key');
  });

  it('draws another key when the generator returns a retired one', async () => {
    const seq = ['dup', 'dup', 'fresh'];
    const h = makeHarness({ client: { generateKey: () => seq.shift() ?? 'last' } });
    await h.start();
    const first = h.client.addRow({ name: 'a' });
    expect(first).toBe('dup');
    await h.run(2500);
    h.client.removeRow('dup');
    await h.run(2500);
    expect(h.client.addRow({ name: 'b' })).toBe('fresh');
  });

  it('forgets retired keys on a fixture reset in the server only', async () => {
    const h = makeHarness();
    await h.start();
    h.server.external((api) => api.remove('r002'));
    h.server.fixtureReset();
    const res = h.server.mutate({
      type: 'mutation',
      table: 'items',
      clientId: 'other',
      mutationId: '2',
      operations: [{ op: 'add', key: 'k-1', values: { name: 'x' } }],
    });
    expect(res.results[0].status).toBe('applied');
    expect(h.server.rows.map((r) => r.key)).toContain('r002');
  });
});

describe('engine row events', () => {
  it('sends a row added straight to the engine, with its position', async () => {
    const h = makeHarness();
    await h.start();
    h.engine.addRow({ id: 'mine', name: 'direct', qty: 3 }, 2);
    await h.run(2500);
    expect(h.transport.mutations[0].operations[0]).toEqual({
      op: 'add',
      key: 'mine',
      values: { name: 'direct', qty: 3 },
      afterKey: 'r002',
    });
    expect(h.server.rows.map((r) => r.key)).toEqual(['r001', 'r002', 'mine', 'r003', 'r004', 'r005']);
  });

  it('sends rows removed and moved on the engine', async () => {
    const h = makeHarness();
    await h.start();
    h.engine.removeRows(['r002']);
    h.engine.moveRow('r005', 'r001');
    await h.run(2500);
    expect(h.server.rows.map((r) => r.key)).toEqual(keys(h));
    expect(h.server.rows.map((r) => r.key)).toEqual(['r005', 'r001', 'r003', 'r004']);
  });

  it('sends a multi-row move with afterKeys from the final order', async () => {
    const h = makeHarness();
    await h.start();
    h.engine.moveRows(['r002', 'r004'], 'r005', 'after');
    const finalOrder = keys(h);
    await h.run(2500);
    const moves = h.transport.mutations.flatMap((m) => m.operations).filter((o) => o.op === 'move');
    for (const m of moves) expect((m as { afterKey: string | null }).afterKey).not.toBe((m as { key: string }).key);
    expect(h.server.rows.map((r) => r.key)).toEqual(finalOrder);
  });

  it('gives an engine-added row a temporary key when the server picks keys', async () => {
    const h = makeHarness({ server: { keyMode: 'server' } });
    await h.start();
    h.engine.addRow({ id: 'local', name: 'direct' });
    expect(keys(h)).toContain('tmp:1');
    await h.run(2500);
    expect(h.transport.mutations[0].operations[0]).toMatchObject({ op: 'add', key: 'tmp:1', temporary: true });
    expect(keys(h)).toContain('s9000');
    expect(h.server.rows.map((r) => r.key)).toEqual(keys(h));
  });

  it('does not send what the client itself applies', async () => {
    const h = makeHarness({ push: true });
    await h.start();
    h.server.external((api) => api.add({ name: 'ext' }, 'r001'));
    h.server.external((api) => api.remove('r004'));
    await h.run(100);
    for (const ev of h.transport.eventsAfter(0)) h.transport.pushEvent(ev);
    h.client.addRow({ name: 'own' });
    await h.run(2500);
    expect(h.transport.mutations).toHaveLength(1);
    expect(h.transport.mutations[0].operations).toHaveLength(1);
    expect(h.server.rows.map((r) => r.key)).toEqual(keys(h));
  });

  it('keeps selection on a row whose temporary key is replaced', async () => {
    const h = makeHarness({ server: { keyMode: 'server' } });
    await h.start();
    const key = h.client.addRow({ name: 'new' });
    h.engine.toggleRowSelection(key, true);
    await h.run(2500);
    const real = keys(h).find((k) => k.startsWith('s'))!;
    expect(h.engine.getState().selectedRowIds.has(real)).toBe(true);
    expect(h.engine.getState().selectedRowIds.has(key)).toBe(false);
  });
});
