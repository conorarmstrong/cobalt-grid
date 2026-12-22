import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SyncStorage } from '../storage.js';
import { TransportError } from '../errors.js';
import { makeHarness, memoryStorage, type Harness } from './harness.js';

const HOUR = 3600 * 1000;
const offline = () => new TransportError('network', 'offline');

type Options = Parameters<typeof makeHarness>[0];

/** A client on `storage`, started. `share` puts it on the server of an earlier one. */
async function open(storage: SyncStorage, options: Options = {}): Promise<Harness> {
  const h = makeHarness({ ...options, client: { storage, ...options.client } });
  await h.start();
  return h;
}

/** Edit while every mutation is lost on the way out, then close the page. */
async function editOffline(h: Harness, edit: () => void): Promise<void> {
  h.transport.mutationFault = offline;
  edit();
  await h.run(10);
  h.client.stop();
}

const rejected = (h: Harness) => h.events.flatMap((e) => (e.type === 'rejected' ? [e.error.code] : []));
const errors = (h: Harness) => h.events.flatMap((e) => (e.type === 'error' ? [e.error.message] : []));
const stored = (s: { data: string | null }) => JSON.parse(s.data!);
const value = (h: Harness, key: string, col: string) => h.server.rows.find((r) => r.key === key)?.values[col];
const theirs = (h: Harness, key: string, col: string, v: string) => h.server.external((api) => api.set(key, col, v));

afterEach(() => {
  vi.restoreAllMocks();
});

describe('a stored queue', () => {
  it('sends unsent and in-flight edits after a reload, under the same ids', async () => {
    const storage = memoryStorage();
    const a = await open(storage, { client: { clientId: 'first' } });
    await editOffline(a, () => {
      a.edit('r001', 'name', 'one');
      a.edit('r002', 'name', 'two');
    });
    expect(stored(storage)).toMatchObject({ clientId: 'first', nextMutationId: 2 });
    const firstId = stored(storage).inflight.mutationId;
    expect(stored(storage).queue).toHaveLength(1);

    const b = await open(storage, { share: a, client: { clientId: 'ignored' } });
    await b.run(500);
    expect(b.client.clientId).toBe('first');
    expect(b.transport.mutations.map((m) => [m.clientId, m.mutationId])).toEqual([
      ['first', expect.stringMatching(/^1\./)],
      ['first', expect.stringMatching(/^2\./)],
    ]);
    expect(b.transport.mutations[0].mutationId).toBe(firstId);
    expect([value(b, 'r001', 'name'), value(b, 'r002', 'name')]).toEqual(['one', 'two']);
    expect(b.cell('r001', 'name')).toBe('one');
    expect(b.client.pendingCount).toBe(0);
    expect(stored(storage)).toMatchObject({ inflight: null, queue: [] });
    expect(rejected(b)).toEqual([]);
  });

  it('replays a mutation whose reply was lost without applying it twice', async () => {
    const storage = memoryStorage();
    const a = await open(storage);
    a.transport.lostReply = () => true;
    a.edit('r001', 'name', 'one');
    await a.run(10);
    a.client.stop();
    theirs(a, 'r001', 'name', 'later');

    const b = await open(storage, { share: a });
    await b.run(500);
    expect(a.server.appliedMutations).toBe(1);
    expect(value(b, 'r001', 'name')).toBe('later');
    expect(b.cell('r001', 'name')).toBe('later');
    expect(rejected(b)).toEqual([]);
  });

  it('shows restored edits as pending while they wait', async () => {
    const storage = memoryStorage();
    const a = await open(storage);
    await editOffline(a, () => {
      a.edit('r001', 'name', 'one');
      a.client.addRow({ name: 'new' });
      a.client.removeRow('r003');
    });
    const h = makeHarness({ share: a, client: { storage } });
    h.transport.mutationFault = offline;
    await h.start();
    expect(h.rowsView().map((r) => r.key)).toEqual(['r001', 'r002', 'r004', 'r005', 'k0']);
    expect(h.cell('r001', 'name')).toBe('one');
    expect(h.client.pendingCount).toBe(3);
    expect(h.engine.getState().pendingChanges.cells['r001::name']).toBe(true);
    h.transport.mutationFault = () => null;
    await h.run(60_000);
    expect(h.server.rows.map((r) => r.key)).toEqual(['r001', 'r002', 'r004', 'r005', 'k0']);
    expect(h.client.pendingCount).toBe(0);
  });

  it('reports a restored edit that meets a newer value, under last-write-wins', async () => {
    const storage = memoryStorage();
    const a = await open(storage);
    a.transport.mutationFault = offline;
    a.edit('r001', 'name', 'first');
    a.edit('r002', 'name', 'unsent');
    a.edit('r002', 'name', 'unsent again');
    await editOffline(a, () => a.edit('r003', 'name', 'clean'));
    theirs(a, 'r001', 'name', 'theirs 1');
    theirs(a, 'r002', 'name', 'theirs 2');

    const b = await open(storage, { share: a });
    await b.run(500);
    expect(value(b, 'r001', 'name')).toBe('theirs 1');
    expect(value(b, 'r002', 'name')).toBe('theirs 2');
    expect(value(b, 'r003', 'name')).toBe('clean');
    expect(b.cell('r002', 'name')).toBe('theirs 2');
    expect(rejected(b)).toEqual(['version_conflict', 'version_conflict', 'version_conflict']);
    expect(b.client.pendingCount).toBe(0);
  });

  it('asks about a restored conflict when the policy is ask', async () => {
    const storage = memoryStorage();
    const a = await open(storage);
    await editOffline(a, () => a.edit('r001', 'name', 'mine'));
    theirs(a, 'r001', 'name', 'theirs');
    const resolveConflict = vi.fn(() => 'merged');
    const b = await open(storage, { share: a, client: { conflictPolicy: 'ask', resolveConflict } });
    await b.run(500);
    expect(resolveConflict).toHaveBeenCalledWith({ key: 'r001', column: 'name', mine: 'mine', theirs: 'theirs', base: 'Row 1' });
    expect(value(b, 'r001', 'name')).toBe('merged');
  });

  it('keeps restored edits of one cell, and of a row it adds, when nobody else changed them', async () => {
    const storage = memoryStorage();
    const a = await open(storage, { server: { keyMode: 'server' } });
    await editOffline(a, () => {
      a.edit('r001', 'name', 'one');
      a.edit('r001', 'name', 'two');
      const key = a.client.addRow({ name: 'new' });
      a.edit(key, 'note', 'n');
      a.client.moveRow(key, null);
    });
    const b = await open(storage, { share: a });
    b.client.addRow({ name: 'second' });
    await b.run(500);
    expect(rejected(b)).toEqual([]);
    expect(value(b, 'r001', 'name')).toBe('two');
    expect(b.server.rows.map((r) => r.values.name)).toEqual(['new', 'two', 'Row 2', 'Row 3', 'Row 4', 'Row 5', 'second']);
    expect(b.rowsView().map((r) => r.key)).toEqual(b.server.rows.map((r) => r.key));
  });

  it('does not send a restored remove that the server cannot check', async () => {
    const storage = memoryStorage();
    const a = await open(storage);
    await editOffline(a, () => {
      a.edit('r001', 'name', 'mine');
      a.client.removeRow('r001');
    });
    theirs(a, 'r001', 'note', 'theirs');
    const b = await open(storage, { share: a });
    await b.run(500);
    expect(rejected(b)).toEqual(['version_conflict']);
    expect(value(b, 'r001', 'note')).toBe('theirs');
    expect(b.cell('r001', 'name')).toBe('mine');
  });

  it('does not resend a mutation older than the replay window', async () => {
    const storage = memoryStorage();
    const a = await open(storage);
    a.transport.mutationFault = offline;
    a.client.addRow({ name: 'maybe' });
    await editOffline(a, () => a.edit('r002', 'name', 'unsent'));
    const state = stored(storage);
    state.inflight.sentAt -= 25 * HOUR;
    storage.data = JSON.stringify(state);

    const b = await open(storage, { share: a });
    await b.run(500);
    expect(b.transport.mutations.map((m) => m.mutationId)).toEqual([expect.stringMatching(/^2\./)]);
    expect(b.server.rows).toHaveLength(5);
    expect(value(b, 'r002', 'name')).toBe('unsent');
    expect(b.client.pendingCount).toBe(0);
  });

  it('gives up on a mutation that passes the window while the page is open', async () => {
    const storage = memoryStorage();
    const a = await open(storage);
    await editOffline(a, () => a.client.removeRow('r001'));
    const h = makeHarness({ share: a, client: { storage } });
    h.transport.mutationFault = offline;
    await h.start();
    expect(h.cell('r001', 'name')).toBeUndefined();
    const now = Date.now();
    vi.spyOn(Date, 'now').mockReturnValue(now + 25 * HOUR);
    h.transport.mutationFault = () => null;
    await h.run(60_000);
    expect(rejected(h)).toEqual(['unconfirmed']);
    expect(h.server.rows).toHaveLength(5);
    expect(h.cell('r001', 'name')).toBe('Row 1');
    expect(h.client.pendingCount).toBe(0);
  });

  it('stores a mutation before it sends it', async () => {
    const storage = memoryStorage();
    let release = () => {};
    let hold = false;
    const h = await open({
      load: () => storage.load(),
      clear: () => storage.clear(),
      save: (data) =>
        hold ? new Promise<void>((resolve) => (release = () => (storage.save(data), resolve()))) : storage.save(data),
    });
    hold = true;
    h.edit('r001', 'name', 'one');
    await h.run(100);
    expect(h.transport.mutations).toHaveLength(0);
    hold = false;
    release();
    await h.run(100);
    expect(h.transport.mutations).toHaveLength(1);
    expect(value(h, 'r001', 'name')).toBe('one');
  });

  it('leaves the key to the newest client, and the older one takes a new id', async () => {
    const storage = memoryStorage();
    const a = await open(storage, { client: { clientId: 'shared' } });
    const b = await open(storage, { share: a });
    expect(b.client.clientId).toBe('shared');
    b.edit('r001', 'name', 'from b');
    await b.run(100);
    a.edit('r002', 'name', 'from a');
    await a.run(100);
    expect(a.client.clientId).not.toBe('shared');
    expect(errors(a)).toEqual([expect.stringContaining('no longer saves')]);
    expect([value(a, 'r001', 'name'), value(a, 'r002', 'name')]).toEqual(['from b', 'from a']);
    expect(stored(storage)).toMatchObject({ clientId: 'shared', queue: [] });
  });

  it('keeps an unsent temporary add when a second tab sends its copy first', async () => {
    const storage = memoryStorage();
    const a = await open(storage, { server: { keyMode: 'server' } });
    a.transport.mutationFault = offline;
    a.edit('r001', 'name', 'one');
    a.client.addRow({ name: 'new' });
    await a.run(10);

    const b = await open(storage, { share: a });
    await b.run(5000);
    a.transport.mutationFault = () => null;
    await a.run(60_000);
    expect(rejected(a)).toEqual([]);
    expect(a.rowsView()).toEqual(b.server.rows.map((r) => ({ key: r.key, values: r.values })));
  });

  it.each([
    ['not JSON', 'nonsense'],
    ['another version', JSON.stringify({ v: 2 })],
    ['a broken queue', JSON.stringify({ v: 1, table: 'items', owner: 'o', clientId: 'c', nextMutationId: 1, inflight: null, queue: [{}] })],
  ])('replaces stored data that is %s', async (_, data) => {
    const storage = memoryStorage(data);
    const h = await open(storage);
    h.edit('r001', 'name', 'one');
    await h.run(100);
    expect(errors(h)).toHaveLength(1);
    expect(value(h, 'r001', 'name')).toBe('one');
    expect(stored(storage)).toMatchObject({ v: 1, queue: [] });
  });

  it('leaves the queue of another table alone', async () => {
    const storage = memoryStorage();
    const a = await open(storage);
    await editOffline(a, () => a.edit('r001', 'name', 'one'));
    const data = JSON.stringify({ ...stored(storage), table: 'other' });
    storage.data = data;
    const b = await open(storage, { share: a });
    b.edit('r002', 'name', 'two');
    await b.run(100);
    expect(value(b, 'r002', 'name')).toBe('two');
    expect(storage.data).toBe(data);
  });

  it('keeps working when storage fails, and drops the stale copy', async () => {
    const storage = memoryStorage();
    let full = false;
    const h = await open({
      load: () => storage.load(),
      clear: () => storage.clear(),
      save: (data) => {
        if (full) throw new Error('quota');
        storage.save(data);
      },
    });
    full = true;
    h.edit('r001', 'name', 'one');
    await h.run(100);
    expect(value(h, 'r001', 'name')).toBe('one');
    expect(errors(h)).toContain('quota');
    expect(storage.data).toBeNull();
    full = false;
    h.edit('r002', 'name', 'two');
    await h.run(100);
    expect(stored(storage).clientId).toBe(h.client.clientId);
  });

  it('never reuses a mutation id, even after a failed save empties a shared key', async () => {
    const storage = memoryStorage();
    const a = await open(storage);
    let full = false;
    const b = await open(
      {
        load: () => storage.load(),
        clear: () => storage.clear(),
        save: (data) => {
          if (full) throw new Error('quota');
          storage.save(data);
        },
      },
      { share: a }
    );
    full = true;
    b.edit('r001', 'name', 'from b');
    await b.run(100);
    a.edit('r002', 'name', 'from a');
    await a.run(100);
    expect([value(a, 'r001', 'name'), value(a, 'r002', 'name')]).toEqual(['from b', 'from a']);
  });

  it('leaves storage it cannot read untouched', async () => {
    const fail = () => Promise.reject(new Error('no storage'));
    const save = vi.fn();
    const clear = vi.fn();
    const h = await open({ load: fail, save, clear });
    h.edit('r001', 'name', 'one');
    await h.run(100);
    expect(value(h, 'r001', 'name')).toBe('one');
    expect(errors(h)).toEqual(['no storage']);
    expect(save).not.toHaveBeenCalled();
    expect(clear).not.toHaveBeenCalled();
  });
});
