import { describe, expect, it } from 'vitest';
import { GridEngine } from '@cobalt-grid/core';
import { SyncClient } from '../client.js';
import { FakeTransport } from './harness.js';
import { ReferenceServer } from './reference-server.js';
import { Sim } from './sim.js';

async function setup(opts: { viewport?: boolean; serverViewport?: boolean; pivot?: boolean; push?: boolean; maxBlockSize?: number } = {}) {
  const sim = new Sim();
  const server = new ReferenceServer({ rows: 12, viewport: opts.serverViewport ?? true, ...(opts.maxBlockSize ? { maxBlockSize: opts.maxBlockSize } : {}), ...(opts.pivot ? { pivot: true } : {}) });
  const transport = new FakeTransport(server);
  const client = new SyncClient({ transport, table: 'items', mode: 'blocks', clientId: 'me', timers: sim.timers, random: () => 0.5, pollIntervalMs: 1000 });
  if (opts.push) transport.enablePush();
  const p = client.start();
  await sim.runFor(50);
  await p;
  const engine = new GridEngine<Record<string, unknown>>({
    columns: [
      { key: 'name', title: 'Name' },
      { key: 'qty', title: 'Qty' },
      { key: 'note', title: 'Note' },
    ],
    serverSide: client.createServerDataSource({ blockSize: 3, viewport: opts.viewport ?? true }),
    getRowId: (d) => String(d.id),
  });
  client.attachEngine(engine);
  await sim.runFor(10);
  const name = (i: number) => (engine.getState().visibleRows[i]?.data as Record<string, unknown> | undefined)?.name;
  return { sim, server, transport, client, engine, name };
}

describe('viewport', () => {
  it('sends the window the grid asked for, a moment after the last block', async () => {
    const { sim, transport, engine } = await setup();
    engine.ensureRowsLoaded(0, 5);
    await sim.runFor(10);
    expect(transport.viewportMessages).toHaveLength(0);
    await sim.runFor(100);
    expect(transport.viewportMessages).toHaveLength(1);
    const w = transport.viewportMessages[0].window;
    expect(w).toMatchObject({ startRow: 0, endRow: 6, sortModel: [], filters: [], quickSearch: '' });
    expect(transport.viewportMessages[0].clientId).toBe('me');
    engine.destroy();
  });

  it('names the client when it asks for changes', async () => {
    const { sim, transport, engine } = await setup();
    await sim.runFor(1100);
    expect(transport.changeClientIds.length).toBeGreaterThan(0);
    expect(transport.changeClientIds.at(-1)).toBe('me');
    engine.destroy();
  });

  it('does not name the client to a server without viewport support', async () => {
    const { sim, transport, engine } = await setup({ serverViewport: false });
    await sim.runFor(1100);
    expect(transport.changeClientIds.length).toBeGreaterThan(0);
    expect(transport.changeClientIds.every((id) => id === undefined)).toBe(true);
    engine.destroy();
  });

  it('tells the transport whether the server holds viewports when it subscribes', async () => {
    const a = await setup({ push: true });
    expect(a.transport.subscribeContexts.at(-1)).toMatchObject({ clientId: 'me', viewport: true });
    a.engine.destroy();
    const b = await setup({ serverViewport: false, push: true });
    expect(b.transport.subscribeContexts.at(-1)).toMatchObject({ clientId: 'me', viewport: false });
    b.engine.destroy();
  });

  it('does not watch a window for a pivot, and clears the one it had', async () => {
    const { sim, server, transport, engine } = await setup({ pivot: true });
    engine.ensureRowsLoaded(0, 5);
    await sim.runFor(200);
    expect(transport.viewportMessages).toHaveLength(1);
    transport.viewportMessages.length = 0;
    engine.setPivot({ enabled: true, rowGroupColumns: ['note'], pivotColumns: [], valueColumns: [{ colKey: 'qty', aggFunc: 'count' }] });
    await sim.runFor(300);
    expect(transport.blockRequests.at(-1)?.pivot).toBeDefined();
    expect(transport.viewportMessages.every((m) => m.window === null)).toBe(true);
    expect((server as unknown as { viewports: Map<string, unknown> }).viewports.has('me')).toBe(false);
    engine.destroy();
  });

  it('patches a row in the window, ignores one outside, and does not refetch for either', async () => {
    const { sim, server, transport, engine, name } = await setup();
    engine.ensureRowsLoaded(0, 5);
    await sim.runFor(200);
    const asked = transport.blockRequests.length;
    server.external((api) => api.set('r010', 'name', 'far away'));
    server.external((api) => api.set('r002', 'name', 'near'));
    await sim.runFor(1100);
    expect(name(1)).toBe('near');
    expect(transport.blockRequests.length).toBe(asked);
    engine.destroy();
  });

  it('marks blocks stale when the window shifts, and reads them again', async () => {
    const { sim, server, transport, engine, name } = await setup();
    engine.ensureRowsLoaded(0, 5);
    await sim.runFor(200);
    const asked = transport.blockRequests.length;
    server.external((api) => api.add({ name: 'extra' }, null));
    await sim.runFor(1100);
    await sim.runFor(100);
    expect(transport.blockRequests.length).toBeGreaterThan(asked);
    expect(name(0)).toBe('extra');
    engine.destroy();
  });

  it('marks the blocks that leave the window stale', async () => {
    const { sim, engine } = await setup();
    engine.ensureRowsLoaded(0, 5);
    await sim.runFor(200);
    const before = engine.getServerSideInfo().staleBlocks;
    engine.ensureRowsLoaded(9, 11);
    await sim.runFor(200);
    expect(engine.getServerSideInfo().staleBlocks).toBeGreaterThan(before);
    engine.destroy();
  });

  it('marks fetched blocks stale that a trimmed first window leaves out, and reads them again', async () => {
    const { sim, server, transport, engine, name } = await setup({ maxBlockSize: 6 });
    engine.ensureRowsLoaded(0, 11);
    await sim.runFor(200);
    const w = transport.viewportMessages[0].window as { startRow: number };
    expect(w.startRow).toBeGreaterThan(0);
    server.external((api) => api.set('r001', 'name', 'edited'));
    await sim.runFor(1100);
    engine.ensureRowsLoaded(0, 2);
    await sim.runFor(200);
    expect(name(0)).toBe('edited');
    engine.destroy();
  });

  it('does nothing when the server has no viewport, or the option is off', async () => {
    for (const o of [{ serverViewport: false }, { viewport: false }]) {
      const { sim, transport, engine } = await setup(o);
      engine.ensureRowsLoaded(0, 5);
      await sim.runFor(300);
      expect(transport.viewportMessages).toHaveLength(0);
      engine.destroy();
    }
  });
});
