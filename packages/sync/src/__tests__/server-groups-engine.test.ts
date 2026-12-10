import { describe, expect, it } from 'vitest';
import { GridEngine } from '@cobalt-grid/core';
import { SyncClient } from '../client.js';
import { FakeTransport } from './harness.js';
import { ReferenceServer } from './reference-server.js';
import { Sim } from './sim.js';

/** r001 is in group a, r002 in b, r003 in c, r004 in a, and so on. 9 rows, 3 per group. */
const groupOf = (i: number) => ['a', 'b', 'c'][(i - 1) % 3];

async function setup(options: { grouping?: boolean } = {}) {
  const grouping = options.grouping ?? true;
  const sim = new Sim();
  const server = new ReferenceServer({ rows: 9, grouping, seedNote: groupOf });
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
  const p = client.start();
  await sim.runFor(50);
  await p;
  const engine = new GridEngine<Record<string, unknown>>({
    columns: [
      { key: 'name', title: 'Name' },
      { key: 'qty', title: 'Qty', aggFunc: 'sum' },
      { key: 'note', title: 'Note' },
    ],
    serverSide: client.createServerDataSource({ blockSize: 3 }),
    getRowId: (d) => String(d.id),
    grouping: { columns: ['note'] },
  });
  client.attachEngine(engine);
  await sim.runFor(10);
  const rows = () => engine.getState().visibleRows;
  const open = async (key: string) => {
    engine.toggleGroupExpanded(key);
    await sim.runFor(10);
  };
  /** Group paths asked for since the last call, shortest path first. */
  const asked = () => {
    const out = server.blockLog.map((r) => r.groupKeys as unknown[]).sort((a, b) => a.length - b.length || JSON.stringify(a).localeCompare(JSON.stringify(b)));
    server.blockLog.length = 0;
    return out;
  };
  return { sim, server, client, engine, rows, open, asked };
}

describe('sync with server-side groups', () => {
  it('sends group columns, an empty path and aggregates, and shows the groups', async () => {
    const { server, rows, engine } = await setup();
    const first = server.blockLog[0];
    expect(first.groupColumns).toEqual(['note']);
    expect(first.groupKeys).toEqual([]);
    expect(first.aggregates).toEqual([{ colKey: 'qty', fn: 'sum' }]);
    expect(rows().map((r) => [r.groupValue, r.groupChildCount, r.data.qty])).toEqual([
      ['a', 3, 1 + 4 + 7],
      ['b', 3, 2 + 5 + 8],
      ['c', 3, 3 + 6 + 9],
    ]);
    engine.destroy();
  });

  it('leaves out aggregates the server cannot compute', async () => {
    const sim = new Sim();
    const server = new ReferenceServer({ rows: 9, grouping: true, seedNote: groupOf });
    const client = new SyncClient({ transport: new FakeTransport(server), table: 'items', mode: 'blocks', clientId: 'me', timers: sim.timers, random: () => 0.5, pollIntervalMs: 1000 });
    const p = client.start();
    await sim.runFor(50);
    await p;
    const engine = new GridEngine<Record<string, unknown>>({
      columns: [
        { key: 'name', title: 'Name', aggFunc: 'sum' },
        { key: 'qty', title: 'Qty', aggFunc: 'sum' },
        { key: 'ghost', title: 'Ghost', aggFunc: 'max' },
        { key: 'note', title: 'Note' },
      ],
      serverSide: client.createServerDataSource({ blockSize: 3 }),
      getRowId: (d) => String(d.id),
      grouping: { columns: ['note'] },
    });
    client.attachEngine(engine);
    await sim.runFor(10);
    expect(server.blockLog[0].aggregates).toEqual([{ colKey: 'qty', fn: 'sum' }]);
    engine.destroy();
  });

  it('opens a group with its path and shows its rows with their keys', async () => {
    const { rows, open, asked, engine } = await setup();
    asked();
    await open('note="b"');
    expect(asked()).toEqual([['b']]);
    expect(rows().slice(2, 5).map((r) => r.id)).toEqual(['r002', 'r005', 'r008']);
    engine.destroy();
  });

  it('an add marks only the groups on its path stale', async () => {
    const { sim, server, rows, open, asked, engine } = await setup();
    await open('note="a"');
    await open('note="b"');
    asked();
    server.external((api) => api.add({ name: 'new', note: 'a', qty: 10 }));
    await sim.runFor(1100);
    await sim.runFor(10);
    const paths = asked().map((p) => JSON.stringify(p));
    expect(paths).toEqual(['[]', '["a"]']);
    expect(rows()[0].groupChildCount).toBe(4);
    expect(rows()[0].data.qty).toBe(22);
    // the viewport is the first block, so group a's first three rows are loaded and its fourth is a skeleton
    expect(rows().slice(1, 4).map((r) => r.id)).toEqual(['r001', 'r004', 'r007']);
    expect(rows()[4]).toBeUndefined();
    engine.destroy();
  });

  it('a remove of a loaded row marks its path stale and the count drops', async () => {
    const { sim, server, rows, open, asked, engine } = await setup();
    await open('note="a"');
    asked();
    server.external((api) => api.remove('r001'));
    await sim.runFor(1100);
    await sim.runFor(10);
    expect(asked().map((p) => JSON.stringify(p))).toEqual(['[]', '["a"]']);
    expect(rows()[0].groupChildCount).toBe(2);
    expect(rows().slice(1, 3).map((r) => r.id)).toEqual(['r004', 'r007']);
    engine.destroy();
  });

  it('a change of group column on a loaded row marks the old and the new group', async () => {
    const { sim, server, rows, open, asked, engine } = await setup();
    await open('note="a"');
    await open('note="c"');
    asked();
    server.external((api) => api.set('r001', 'note', 'b'));
    await sim.runFor(1100);
    await sim.runFor(10);
    // the root level, and the leaf rows of a. b is closed, so only its count matters. c is not touched.
    expect(asked().map((p) => JSON.stringify(p))).toEqual(['[]', '["a"]']);
    expect(rows().filter((r) => r.kind === 'group').map((r) => [r.groupValue, r.groupChildCount])).toEqual([
      ['a', 2],
      ['b', 4],
      ['c', 3],
    ]);
    engine.destroy();
  });

  it('a change to an ordinary column of a loaded row is patched in place with no request', async () => {
    const { sim, server, rows, open, asked, engine } = await setup();
    await open('note="a"');
    asked();
    server.external((api) => api.set('r001', 'name', 'renamed'));
    await sim.runFor(1100);
    await sim.runFor(10);
    expect(asked()).toEqual([]);
    expect(rows()[1].data.name).toBe('renamed');
    engine.destroy();
  });

  it('a change to a column an aggregate reads refreshes the group value', async () => {
    const { sim, server, rows, open, asked, engine } = await setup();
    await open('note="a"');
    asked();
    server.external((api) => api.set('r001', 'qty', 100));
    await sim.runFor(1100);
    await sim.runFor(10);
    expect(asked().map((p) => JSON.stringify(p))).toEqual(['[]', '["a"]']);
    expect(rows()[0].data.qty).toBe(100 + 4 + 7);
    engine.destroy();
  });

  it('a change to a row it does not hold marks every level stale', async () => {
    const { sim, server, rows, open, asked, engine } = await setup();
    await open('note="a"');
    asked();
    // r003 is in group c, which is closed, so its row was never loaded
    server.external((api) => api.set('r003', 'note', 'a'));
    await sim.runFor(1100);
    await sim.runFor(10);
    expect(asked().map((p) => JSON.stringify(p))).toEqual(['[]', '["a"]']);
    expect(rows()[0].groupChildCount).toBe(4);
    engine.destroy();
  });

  it('a server without the grouping feature is sent no group columns and the grid shows flat rows', async () => {
    const { server, rows, engine } = await setup({ grouping: false });
    expect(server.blockLog.every((r) => r.groupColumns.length === 0 && r.groupKeys === undefined)).toBe(true);
    expect(rows()).toHaveLength(9);
    expect(rows().every((r) => r.kind === 'data')).toBe(true);
    engine.destroy();
  });
});
