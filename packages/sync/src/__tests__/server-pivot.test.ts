import { describe, expect, it } from 'vitest';
import { GridEngine } from '@cobalt-grid/core';
import { SyncClient } from '../client.js';
import { FakeTransport } from './harness.js';
import { ReferenceServer } from './reference-server.js';
import { Sim } from './sim.js';

async function setup(pivot = true, pivotFields = true, pivotSubtotals = false, subtotals = false) {
  const sim = new Sim();
  const server = new ReferenceServer({ rows: 6, pivot, pivotFields, pivotSubtotals, seedNote: (i) => (i <= 4 ? 'a' : 'b') });
  const transport = new FakeTransport(server);
  const client = new SyncClient({ transport, table: 'items', mode: 'blocks', clientId: 'me', timers: sim.timers, random: () => 0.5, pollIntervalMs: 1000 });
  const p = client.start();
  await sim.runFor(50);
  await p;
  const engine = new GridEngine<Record<string, unknown>>({
    columns: [
      { key: 'name', title: 'Name' },
      { key: 'qty', title: 'Qty' },
      { key: 'note', title: 'Note' },
    ],
    pivot: subtotals
      ? { enabled: true, rowGroupColumns: ['note', 'name'], pivotColumns: [], valueColumns: [{ colKey: 'qty', aggFunc: 'count' }], rowSubtotals: 'top' }
      : { enabled: true, rowGroupColumns: ['note'], pivotColumns: [], valueColumns: [{ colKey: 'qty', aggFunc: 'count' }] },
    serverSide: client.createServerDataSource({ blockSize: 10 }),
    getRowId: (d) => String(d.id),
  });
  client.attachEngine(engine);
  await sim.runFor(20);
  return { sim, server, transport, client, engine };
}

describe('sync with a server-side pivot', () => {
  it('asks for the grand total only from a server that says it takes it', async () => {
    const { transport } = await setup(true, false);
    const req = transport.blockRequests.at(-1)!;
    expect(req.pivot).toBeDefined();
    expect((req.pivot as Record<string, unknown>).grandTotal).toBeUndefined();
  });

  it('sends the pivot and shows the columns and rows the server made', async () => {
    const { transport, engine } = await setup();
    const req = transport.blockRequests.at(-1)!;
    expect(req.pivot).toEqual({ rowColumns: ['note'], pivotColumns: [], valueColumns: [{ colKey: 'qty', fn: 'count' }], rowTotals: true, sortColumns: 'asc', grandTotal: true });
    expect(req.groupColumns).toEqual([]);
    expect(engine.getState().visibleColumns.map((c) => c.key)).toEqual(['note', 'pv:all']);
    expect(engine.getState().visibleRows.map((r) => [r.data.note, r.data['pv:all']])).toEqual([['a', 4], ['b', 2]]);
    engine.destroy();
  });

  it('reads the pivot again when any row changes', async () => {
    const { sim, server, transport, engine } = await setup();
    const asked = transport.blockRequests.length;
    server.external((api) => api.set('r005', 'note', 'a'));
    await sim.runFor(1100);
    await sim.runFor(50);
    expect(transport.blockRequests.length).toBeGreaterThan(asked);
    expect(engine.getState().visibleRows.map((r) => [r.data.note, r.data['pv:all']])).toEqual([['a', 5], ['b', 1]]);
    engine.destroy();
  });

  it('asks for subtotals only from a server that says it takes them', async () => {
    const off = await setup(true, true, false, true);
    expect((off.transport.blockRequests.at(-1)!.pivot as Record<string, unknown>).rowSubtotals).toBeUndefined();
    expect(off.engine.getState().visibleRows.every((r) => r.kind === 'data')).toBe(true);
    off.engine.destroy();
  });

  it('shows the subtotal rows the server sends as totals rows', async () => {
    const { transport, engine } = await setup(true, true, true, true);
    const req = transport.blockRequests.at(-1)!;
    expect((req.pivot as Record<string, unknown>).rowSubtotals).toBe('top');
    const rows = engine.getState().visibleRows;
    const subs = rows.filter((r) => r.total === 'group');
    expect(subs.map((r) => [r.kind, r.depth, r.groupValue, r.data['pv:all']])).toEqual([['group', 0, 'Total a', 4], ['group', 0, 'Total b', 2]]);
    expect(rows[0].total).toBe('group');
    expect(rows.filter((r) => r.total === undefined).reduce((n, r) => n + (r.data['pv:all'] as number), 0)).toBe(6);
    engine.destroy();
  });

  it('leaves the grid pivot to the client when the server cannot pivot', async () => {
    const { transport, engine } = await setup(false);
    expect(transport.blockRequests.every((r) => r.pivot === undefined)).toBe(true);
    engine.destroy();
  });
});
