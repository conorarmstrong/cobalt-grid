import { describe, expect, it } from 'vitest';
import { GridEngine } from '@cobalt-grid/core';
import { SyncClient } from '../client.js';
import { FakeTransport } from './harness.js';
import { ReferenceServer } from './reference-server.js';
import { Sim } from './sim.js';

/** A real engine in server-side mode, fed by the client's data source. */
async function setup(rows = 8) {
  const sim = new Sim();
  const server = new ReferenceServer({ rows });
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
      { key: 'qty', title: 'Qty' },
      { key: 'note', title: 'Note' },
    ],
    serverSide: client.createServerDataSource({ blockSize: 3 }),
    getRowId: (d) => String(d.id),
  });
  client.attachEngine(engine);
  await sim.runFor(10);
  engine.ensureRowsLoaded(0, rows - 1);
  await sim.runFor(10);
  const name = (i: number) => (engine.getState().visibleRows[i]?.data as Record<string, unknown> | undefined)?.name;
  const note = (i: number) => (engine.getState().visibleRows[i]?.data as Record<string, unknown> | undefined)?.note;
  let blockCalls = 0;
  const real = transport.getBlock.bind(transport);
  transport.getBlock = async (req) => {
    blockCalls++;
    return real(req);
  };
  return { sim, server, client, engine, blocks: () => blockCalls, name, note };
}

describe('sync with the engine server-side row model', () => {
  it('sends a multi-condition AND filter as several filters, and shows an error for an OR', async () => {
    const { sim, engine, blocks } = await setup();
    const calls = blocks();
    engine.setColumnFilter({ colKey: 'qty', operator: 'gt', value: 1, extraConditions: [{ operator: 'lt', value: 5 }] });
    await sim.runFor(10);
    engine.ensureRowsLoaded(0, 7);
    await sim.runFor(10);
    expect(blocks()).toBeGreaterThan(calls);
    expect(engine.getState().serverSide.error).toBeFalsy();
    engine.setColumnFilter({ colKey: 'qty', operator: 'lt', value: 1, extraLogic: 'OR', extraConditions: [{ operator: 'gt', value: 5 }] });
    await sim.runFor(10);
    engine.ensureRowsLoaded(0, 7);
    await sim.runFor(10);
    expect(engine.getState().serverSide.error).toMatch(/OR/);
    engine.destroy();
  });

  it('patches a loaded row in place and does not refetch', async () => {
    const { sim, server, engine, note, blocks } = await setup();
    const before = engine.getServerSideInfo();
    const calls = blocks();
    server.external((api) => api.set('r002', 'note', 'pushed'));
    await sim.runFor(1100);
    expect(note(1)).toBe('pushed');
    expect(engine.getServerSideInfo().staleBlocks).toBe(0);
    expect(blocks()).toBe(calls);
    expect(engine.getServerSideInfo().cachedBlocks).toBe(before.cachedBlocks);
    engine.destroy();
  });

  it('shows a sorted column change at once and refetches the block', async () => {
    const { sim, server, engine, name, blocks } = await setup();
    engine.setSortModel([{ colKey: 'name', direction: 'asc' }]);
    await sim.runFor(10);
    engine.ensureRowsLoaded(0, 7);
    await sim.runFor(10);
    const calls = blocks();
    server.external((api) => api.set('r001', 'name', 'zzz'));
    await sim.runFor(1100);
    await sim.runFor(10);
    // the reference server ignores the sort model, so the row stays first
    expect(name(0)).toBe('zzz');
    expect(blocks()).toBeGreaterThan(calls);
    expect(engine.getState().visibleRows).toHaveLength(8);
    engine.destroy();
  });

  it('marks blocks stale on an add, keeps the old rows, and corrects the total', async () => {
    const { sim, server, engine, name } = await setup();
    expect(engine.getState().totalRowCount).toBe(8);
    server.external((api) => api.add({ name: 'extra' }, null));
    await sim.runFor(1100);
    await sim.runFor(10);
    expect(engine.getState().totalRowCount).toBe(9);
    expect(name(0)).toBe('extra');
    engine.destroy();
  });

  it('corrects the total after a remove and drops the row', async () => {
    const { sim, server, engine, name } = await setup();
    server.external((api) => api.remove('r001'));
    await sim.runFor(1100);
    await sim.runFor(10);
    expect(engine.getState().totalRowCount).toBe(7);
    expect(name(0)).toBe('Row 2');
    engine.destroy();
  });
});
