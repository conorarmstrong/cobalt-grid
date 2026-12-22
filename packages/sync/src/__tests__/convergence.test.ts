import { describe, expect, it } from 'vitest';
import { GridEngine, type ColumnDef } from '@cobalt-grid/core';
import { SyncClient } from '../client.js';
import { memoryStorage } from './harness.js';
import { ReferenceServer } from './reference-server.js';
import { Sim, SimTransport, calmLink, seeded } from './sim.js';

const COLUMNS: ColumnDef[] = [
  { key: 'name', title: 'Name' },
  { key: 'qty', title: 'Qty' },
  { key: 'note', title: 'Note' },
  { key: 'code', title: 'Code' },
];
const COLUMN_KEYS = ['name', 'qty', 'note', 'code'];

interface Scenario {
  seed: number;
  push: boolean;
  keyMode: 'client' | 'server' | 'both';
  clients: number;
  steps: number;
  /** Throw a client and its grid away now and then, and start another on the same storage. */
  reload?: { unsent: number; inflight: number };
}

function snapshotEngine(engine: GridEngine): Array<{ key: string; values: Record<string, unknown> }> {
  return engine.getState().rawRows.map((r) => {
    const values: Record<string, unknown> = {};
    for (const c of COLUMN_KEYS) values[c] = (r.data as Record<string, unknown>)[c] ?? null;
    return { key: String(r.id), values };
  });
}

function snapshotServer(server: ReferenceServer): Array<{ key: string; values: Record<string, unknown> }> {
  return server.rows.map((r) => ({ key: r.key, values: { ...r.values } }));
}

type Snapshot = Array<{ key: string; values: Record<string, unknown> }>;

function describeDiff(got: Snapshot, want: Snapshot): string {
  const gotKeys = got.map((r) => r.key);
  const wantKeys = want.map((r) => r.key);
  const out: string[] = [];
  const missing = wantKeys.filter((k) => !gotKeys.includes(k));
  const extra = gotKeys.filter((k) => !wantKeys.includes(k));
  if (missing.length) out.push(`missing ${missing.join(',')}`);
  if (extra.length) out.push(`extra ${extra.join(',')}`);
  for (const w of want) {
    const g = got.find((r) => r.key === w.key);
    if (g && JSON.stringify(g.values) !== JSON.stringify(w.values)) {
      out.push(`values of ${w.key}: got ${JSON.stringify(g.values)} want ${JSON.stringify(w.values)}`);
    }
  }
  if (!missing.length && !extra.length) {
    const i = gotKeys.findIndex((k, n) => k !== wantKeys[n]);
    if (i >= 0) out.push(`order differs at ${i}: got ${gotKeys.join(',')} want ${wantKeys.join(',')}`);
  }
  return out.join('; ');
}

async function runScenario(sc: Scenario): Promise<string[]> {
  const rng = seeded(sc.seed);
  const pick = <V>(list: V[]): V => list[Math.floor(rng() * list.length)];
  const sim = new Sim();
  const server = new ReferenceServer({ rows: 12, keyMode: sc.keyMode, retain: 40, maxOperations: 6 });
  const log: string[] = [];
  const trace: string[] = [];

  interface Page {
    engine: GridEngine;
    transport: SimTransport;
    client: SyncClient;
    /** Cut the page off from its storage, as closing it does. */
    close: () => void;
  }
  const stores = Array.from({ length: sc.clients }, () => memoryStorage());
  const keyNs = new Array<number>(sc.clients).fill(0);
  const openPage = (i: number): Page => {
    const engine = new GridEngine({ columns: COLUMNS, rows: [], strictRowKeys: true });
    const transport = new SimTransport(server, sim, rng, { push: sc.push });
    const store = stores[i];
    let open = true;
    const client = new SyncClient({
      transport,
      table: server.table,
      engine,
      clientId: `c${i}`,
      generateKey: () => `k${i}-${keyNs[i]++}`,
      timers: sim.timers,
      random: rng,
      pollIntervalMs: 2000,
      // With reloads, every other client is left on the default policy
      onConflict: sc.reload && i % 2 === 0 ? undefined : () => (rng() < 0.5 ? 'overwrite' : 'discard'),
      storage: sc.reload && {
        load: () => store.load(),
        save: (data) => (open ? store.save(data) : undefined),
        clear: () => (open ? store.clear() : undefined),
      },
    });
    client.subscribe((e) => {
      if (e.type === 'remote' && process.env.SYNC_KEY && JSON.stringify(e.event).includes(process.env.SYNC_KEY)) {
        trace.push(`c${i} t=${sim.now} remote ${JSON.stringify(e.event)}`);
      }
      if (e.type === 'rejected') trace.push(`c${i} t=${sim.now} rejected ${JSON.stringify(e.operation)} ${e.error.code}`);
      else if (e.type !== 'remote' && e.type !== 'invalidate') trace.push(`c${i} t=${sim.now} ${e.type} ${e.type === 'status' ? e.status : e.type === 'resync' ? e.reason : ''}`);
    });
    return { engine, transport, client, close: () => (open = false) };
  };
  const clients: Page[] = Array.from({ length: sc.clients }, (_, i) => openPage(i));
  const reload = (i: number): void => {
    const old = clients[i];
    const data = stores[i].data;
    if (data) {
      const state = JSON.parse(data) as { inflight: unknown; queue: unknown[] };
      if (state.inflight) sc.reload!.inflight++;
      if (state.queue.length > 0) sc.reload!.unsent++;
    }
    old.close();
    old.transport.faults.up = false;
    old.client.stop();
    trace.push(`c${i} t=${sim.now} reload ${data}`);
    const next = openPage(i);
    Object.assign(next.transport.faults, old.transport.faults, { up: true });
    clients[i] = next;
    void next.client.start();
  };

  const startAll = clients.map((c) => c.client.start());
  await sim.runFor(5000);
  await Promise.all(startAll);

  // Make the network hostile.
  for (const c of clients) {
    Object.assign(c.transport.faults, {
      dropRequest: 0.12,
      dropReply: 0.12,
      duplicateRequest: 0.12,
      pushDrop: 0.15,
      pushDuplicate: 0.15,
      minLatency: 5,
      maxLatency: 600,
    });
  }

  let valueN = 0;
  for (let step = 0; step < sc.steps; step++) {
    const c = pick(clients);
    if (sc.reload) {
      // Most often a client with something to lose
      const busy = clients.findIndex((p) => p.client.pendingCount > 0);
      if (rng() < 0.08) reload(busy >= 0 && rng() < 0.8 ? busy : clients.indexOf(c));
      // Nothing can be edited before the page has loaded
      if (!clients.includes(c) || c.client.tableInfo === null || c.client.currentStatus === 'loading') {
        await sim.runFor(rng() * 1500);
        continue;
      }
    }
    const rows = c.engine.getState().rawRows;
    const roll = rng() * 100;
    if (roll < 42 && rows.length > 0) {
      const row = pick(rows);
      const col = pick(['name', 'name', 'qty', 'qty', 'note', 'code']);
      let value: unknown;
      if (col === 'qty') value = rng() < 0.1 ? 13 : rng() < 0.05 ? 2.5 : Math.floor(rng() * 30);
      else value = rng() < 0.15 ? null : `v${valueN++}`;
      const before = (row.data as Record<string, unknown>)[col] ?? null;
      c.engine.updateCell(row.id, col, value);
      c.client.applyLocalChanges([{ rowId: row.id, colKey: col, before, after: value }], 'edit');
    } else if (roll < 56) {
      const after = rng() < 0.2 ? undefined : rng() < 0.2 || rows.length === 0 ? null : String(pick(rows).id);
      const idx = clients.indexOf(c);
      if (rng() < 0.4) {
        // Add on the engine and let the row event reach the client.
        const at = after === undefined ? undefined : after === null ? 0 : c.engine.getState().rawRows.findIndex((r) => r.id === after) + 1;
        const key = `e${idx}-${valueN++}`;
        c.engine.addRow({ id: key, name: `n${valueN++}`, qty: Math.floor(rng() * 30) }, at);
        trace.push(`${idx} t=${sim.now} engine add ${key} at ${String(at)}`);
      } else {
        const added = c.client.addRow({ name: `n${valueN++}`, qty: Math.floor(rng() * 30) }, after === undefined ? {} : { afterKey: after });
        trace.push(`${idx} t=${sim.now} add ${added} after ${String(after)}`);
      }
    } else if (roll < 68 && rows.length > 0) {
      const gone = String(pick(rows).id);
      trace.push(`${clients.indexOf(c)} t=${sim.now} remove ${gone}`);
      if (rng() < 0.4) c.engine.removeRows([gone]);
      else c.client.removeRow(gone);
    } else if (roll < 79 && rows.length > 1) {
      const row = pick(rows);
      const target = rng() < 0.2 ? null : String(pick(rows).id);
      if (target !== String(row.id)) {
        trace.push(`${clients.indexOf(c)} t=${sim.now} move ${String(row.id)} after ${String(target)}`);
        if (rng() < 0.4) c.engine.moveRow(row.id, target === null ? rows[0].id : target);
        else c.client.moveRow(String(row.id), target);
      }
    } else if (roll < 85) {
      const live = server.rows;
      server.external((api) => {
        const kind = rng();
        if (kind < 0.5 && live.length > 0) api.set(pick(live).key, 'note', `ext${valueN++}`);
        else if (kind < 0.8) api.add({ name: `ext${valueN++}` }, live.length > 0 && rng() < 0.5 ? pick(live).key : null);
        else if (live.length > 0) api.remove(pick(live).key);
      });
    } else if (roll < 92) {
      c.transport.faults.up = false;
      c.transport.dropStreams();
      const t = c.transport;
      sim.schedule(() => {
        t.faults.up = true;
      }, 500 + rng() * 15_000);
    } else if (roll < 94) {
      server.expireHistory();
    } else if (roll < 97) {
      server.fixtureReset();
      trace.push(`t=${sim.now} fixture reset`);
    }
    await sim.runFor(rng() * 1500);
  }

  // Heal the network and let everything drain.
  for (const c of clients) {
    Object.assign(c.transport.faults, calmLink());
  }
  const converged = () =>
    clients.every((c) => c.client.pendingCount === 0 && c.client.lastAppliedSeq === server.seq);
  for (let round = 0; round < 30 && !converged(); round++) await sim.runFor(60_000);

  const want = snapshotServer(server);
  clients.forEach((c, i) => {
    if (c.client.pendingCount !== 0) log.push(`client ${i} still has ${c.client.pendingCount} pending`);
    if (c.client.lastAppliedSeq !== server.seq) {
      log.push(`client ${i} seq ${c.client.lastAppliedSeq} != server ${server.seq}`);
    }
    const got = snapshotEngine(c.engine);
    if (JSON.stringify(got) !== JSON.stringify(want)) {
      log.push(`client ${i} differs: ${describeDiff(got, want)}`);
    }
  });
  for (const c of clients) c.client.stop();
  if (log.length > 0 && process.env.SYNC_TRACE) log.push(trace.join('\n'));
  return log;
}

describe('convergence under faults', () => {
  const seeds = Array.from({ length: Number(process.env.SYNC_SEEDS ?? 40) }, (_, i) => 1000 + i);
  for (const push of [false, true]) {
    for (const seed of seeds) {
      const keyMode = (['both', 'server', 'client'] as const)[seed % 3];
      it(`${push ? 'push' : 'poll'} seed ${seed} (${keyMode} keys)`, async () => {
        const problems = await runScenario({ seed, push, keyMode, clients: 3, steps: Number(process.env.SYNC_STEPS ?? 160) });
        expect(problems, `seed ${seed}, push ${push}, keyMode ${keyMode}`).toEqual([]);
      }, 60_000);
    }
  }

  for (const push of [false, true]) {
    it(`${push ? 'push' : 'poll'} with reloads over unsent and in-flight edits`, async () => {
      const reload = { unsent: 0, inflight: 0 };
      for (const seed of seeds) {
        const keyMode = (['both', 'server', 'client'] as const)[seed % 3];
        const problems = await runScenario({ seed, push, keyMode, clients: 3, steps: Number(process.env.SYNC_STEPS ?? 160), reload });
        expect(problems, `seed ${seed}, push ${push}, keyMode ${keyMode}`).toEqual([]);
      }
      expect(reload.unsent).toBeGreaterThan(seeds.length);
      expect(reload.inflight).toBeGreaterThan(seeds.length);
    }, 120_000);
  }
});
