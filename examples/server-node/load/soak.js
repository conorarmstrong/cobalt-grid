// Soak test for @cobalt-grid/sync against this server: many clients, random edits, dropped
// connections, lost requests and replies, page reloads over stored queues and second tabs.
// Every client must end up with the rows the server has, or the run exits 1.
//
//   npm run build:packages            (at the repository root, the script uses the built packages)
//   npm run soak -- [--seeds 5] [--first-seed 1] [--steps 4000] [--clients 8]
//
// Time is virtual and every choice comes from the seed, so a failing seed fails again. Requests
// go over real HTTP, one at a time. Push clients are fed from `changes` on the virtual clock,
// with events dropped and duplicated, so no real stream is involved. Odd seeds use the
// conformance table with client keys, even seeds `tickets` with temporary keys.

import { createHash } from 'node:crypto';
import { parseArgs } from 'node:util';
import { GridEngine } from '../../../packages/core/dist/index.js';
import { HttpTransport, SyncClient } from '../../../packages/sync/dist/index.js';
import { createServer } from '../src/server.js';

const { values: v } = parseArgs({
  options: {
    seeds: { type: 'string', default: '5' },
    'first-seed': { type: 'string', default: '1' },
    steps: { type: 'string', default: '4000' },
    clients: { type: 'string', default: '8' },
  },
});
const opt = { seeds: Number(v.seeds), first: Number(v['first-seed']), steps: Number(v.steps), clients: Number(v.clients) };
for (const [k, n] of Object.entries(opt)) if (!Number.isSafeInteger(n) || n < 1) throw new Error(`bad value for ${k}`);

/** mulberry32 */
function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Virtual time. A task runs only when every real request the last one made has been answered. */
function clock() {
  const tasks = new Set();
  let ids = 0;
  const sim = {
    now: 0,
    io: 0,
    schedule(fn, ms) {
      const task = { at: sim.now + Math.max(0, ms), id: ++ids, fn };
      tasks.add(task);
      return task;
    },
    async settle() {
      do await new Promise(setImmediate);
      while (sim.io > 0);
    },
    async run(ms) {
      const end = sim.now + ms;
      await sim.settle();
      for (;;) {
        let next = null;
        for (const t of tasks) if (!next || t.at < next.at || (t.at === next.at && t.id < next.id)) next = t;
        if (!next || next.at > end) break;
        tasks.delete(next);
        sim.now = next.at;
        next.fn();
        await sim.settle();
      }
      sim.now = end;
    },
  };
  sim.timers = { setTimeout: (fn, ms) => sim.schedule(fn, ms), clearTimeout: (task) => tasks.delete(task) };
  return sim;
}

const TABLES = {
  cg_conformance: {
    name: (r, n) => (r() < 0.15 ? null : `v${n}`),
    qty: (r) => (r() < 0.05 ? 2.5 : Math.floor(r() * 30)),
    status: (r) => ['open', 'closed', 'held', null, 'bad'][Math.floor(r() * 5)],
    active: (r) => r() < 0.5,
  },
  tickets: {
    title: (r, n) => (r() < 0.15 ? null : `v${n}`),
    done: (r) => r() < 0.5,
  },
};

const calm = () => ({ up: true, lose: 0, loseReply: 0, duplicate: 0, latency: 40 });
const hostile = () => ({ up: true, lose: 0.08, loseReply: 0.08, duplicate: 0.08, latency: 600 });

async function runSeed(seed) {
  const rng = seeded(seed);
  const pick = (list) => list[Math.floor(rng() * list.length)];
  const sim = clock();
  const table = seed % 2 ? 'cg_conformance' : 'tickets';
  const columns = Object.keys(TABLES[table]);
  const app = createServer({ conformance: true, historyKeep: 60, log: (...a) => problems.push(`server: ${a.join(' ')}`) });
  const base = `http://127.0.0.1:${await app.listen(0, '127.0.0.1')}`;
  const store = app.store;
  const t = store.getTable(table);

  const problems = [];
  const n = {
    requests: 0, lostRequests: 0, lostReplies: 0, duplicates: 0, outages: 0, mutations: 0, resent: 0,
    reloads: 0, reloadsUnsent: 0, reloadsInflight: 0, aged: 0, secondTabs: 0, detached: 0, storageFaults: 0, resets: 0,
  };
  const rejected = {};
  /** What each mutation id carried. A second set of operations under one id would be lost. */
  const sent = new Map();
  let calmNow = true;

  const pages = [];
  const newStore = () => ({ data: null });
  let pageNo = 0;
  let valueNo = 0;

  const openPage = (slot, link) => {
    const page = { slot, link, open: true, streams: new Set() };
    const fetchOverLink = (url, init) =>
      new Promise((resolve, reject) => {
        const fail = () => reject(new TypeError('connection lost'));
        const delay = () => 5 + rng() * (link.latency - 5);
        sim.schedule(() => {
          n.requests++;
          if (!link.up || rng() < link.lose) {
            n.lostRequests++;
            fail();
            return;
          }
          if (url.endsWith('/mutations')) {
            const m = JSON.parse(init.body);
            const id = `${m.clientId}/${m.mutationId}`;
            const ops = JSON.stringify(m.operations);
            if (!sent.has(id)) n.mutations++;
            else n.resent++;
            if (sent.has(id) && sent.get(id) !== ops) problems.push(`mutation ${id} was reused for other operations`);
            sent.set(id, ops);
          }
          const request = async () => {
            const res = await fetch(url.replace(/wait=\d+/, 'wait=0'), { ...init, signal: undefined });
            return new Response(await res.text(), { status: res.status, headers: res.headers });
          };
          const twice = rng() < link.duplicate;
          if (twice) n.duplicates++;
          sim.io++;
          request()
            .then(async (res) => {
              if (twice) await request();
              sim.schedule(() => {
                if (!link.up || rng() < link.loseReply) {
                  n.lostReplies++;
                  fail();
                } else resolve(res);
              }, delay());
            }, reject)
            .finally(() => sim.io--);
        }, delay());
      });

    const transport = new HttpTransport({ baseUrl: base, table, fetch: fetchOverLink, timers: sim.timers });
    if (slot.push) {
      transport.subscribe = (since, handlers) => {
        let cursor = since;
        let alive = true;
        const stream = {
          close: () => {
            alive = false;
            page.streams.delete(stream);
          },
          fail: () => {
            stream.close();
            sim.schedule(() => handlers.onClose(), 20);
          },
        };
        const poll = async () => {
          if (!alive) return;
          let reply;
          try {
            reply = await transport.getChanges(cursor, { wait: 0 });
          } catch {
            if (alive) stream.fail();
            return;
          }
          if (!alive) return;
          if (reply.type === 'reset') {
            stream.close();
            handlers.onReset(reply);
            return;
          }
          for (const ev of reply.events) {
            if (!alive) return;
            if (!calmNow && rng() < 0.1) continue;
            handlers.onChange(ev);
            if (alive && !calmNow && rng() < 0.1) handlers.onChange(structuredClone(ev));
          }
          cursor = reply.seq;
          if (alive) handlers.onHeartbeat(cursor);
          sim.schedule(poll, 200 + rng() * 800);
        };
        page.streams.add(stream);
        sim.schedule(() => {
          if (!alive) return;
          handlers.onOpen?.();
          void poll();
        }, 20);
        return stream;
      };
    }

    page.engine = new GridEngine({ columns: columns.map((key) => ({ key, title: key })), rows: [], strictRowKeys: true });
    const disk = slot.disk;
    page.client = new SyncClient({
      transport,
      table,
      engine: page.engine,
      generateKey: () => `k${slot.id}-${slot.keys++}`,
      timers: sim.timers,
      random: rng,
      pollIntervalMs: 2000,
      // A closed page can no longer write. A save sometimes fails, as when storage is full.
      storage: {
        load: async () => disk.data,
        save: async (data) => {
          if (!page.open) return;
          if (!calmNow && rng() < 0.002) {
            n.storageFaults++;
            throw new Error('storage full');
          }
          disk.data = data;
        },
        clear: async () => {
          if (page.open) disk.data = null;
        },
      },
    });
    const name = `page ${++pageNo}`;
    page.client.subscribe((e) => {
      if (e.type === 'rejected') {
        rejected[e.error.code] = (rejected[e.error.code] ?? 0) + 1;
        if (e.error.code === 'bad_request' || e.error.code === 'forbidden') problems.push(`${name}: ${e.error.code} ${e.error.message}`);
      }
      if (e.type === 'error') {
        if (e.error.message.includes('no longer saves')) n.detached += page.open ? 1 : 0;
        else if (e.error.message !== 'storage full') problems.push(`${name}: ${e.error.message}`);
      }
    });
    page.client.start().catch((err) => problems.push(`${name}: start failed: ${err.message}`));
    return page;
  };

  const drop = (page) => {
    for (const s of [...page.streams]) s.fail();
  };

  const reload = (i) => {
    const old = pages[i];
    const { slot } = old;
    n.reloads++;
    if (slot.disk.data) {
      const state = JSON.parse(slot.disk.data);
      if (state.inflight) n.reloadsInflight++;
      if (state.queue.length) n.reloadsUnsent++;
      if (state.inflight && rng() < 0.05) {
        // Closed for longer than the server keeps results
        n.aged++;
        state.inflight.sentAt -= 25 * 3600 * 1000;
        slot.disk.data = JSON.stringify(state);
      }
    }
    old.open = false;
    old.client.stop();
    for (const s of [...old.streams]) s.close();
    pages[i] = openPage(slot, old.link);
  };

  for (let i = 0; i < opt.clients; i++) {
    pages.push(openPage({ id: i, keys: 0, push: i % 2 === 1, disk: newStore() }, calm()));
  }
  await sim.run(5000);
  calmNow = false;
  for (const p of pages) Object.assign(p.link, hostile());

  let botId = 0;
  const bot = async (operation) => {
    await store.mutate(t, { type: 'mutation', table, clientId: 'bot', mutationId: String(++botId), operations: [operation] });
  };
  const serverRows = async () => {
    const rows = [];
    let total = 1;
    while (rows.length < total) {
      const block = await store.blocks(t, {
        type: 'blockRequest', table, startRow: rows.length, endRow: rows.length + 100,
        sortModel: [], filters: [], quickSearch: '', groupColumns: [],
      });
      total = block.totalRows;
      rows.push(...block.rows);
      if (block.rows.length === 0) break;
    }
    return rows;
  };

  const started = Date.now();
  for (let step = 0; step < opt.steps && problems.length === 0; step++) {
    let i = Math.floor(rng() * pages.length);
    if (rng() < 0.08) {
      // Most often a page with something to lose
      const busy = pages.map((p, at) => (p.client.pendingCount > 0 ? at : -1)).filter((at) => at >= 0);
      reload(busy.length && rng() < 0.8 ? pick(busy) : i);
    }
    const page = pages[i];
    const rows = page.engine.getState().rawRows;
    // Nothing can be edited before the page has loaded
    const ready = page.client.tableInfo !== null && page.client.currentStatus !== 'loading';
    const roll = rng() * 100;
    // Keep the table from growing or emptying without end
    const grow = rows.length < 40;
    if (ready && roll < 45 && rows.length > 0) {
      // Few hot rows, so that people collide
      const row = rng() < 0.5 ? rows[Math.floor(rng() * Math.min(5, rows.length))] : pick(rows);
      const colKey = pick(columns);
      const after = TABLES[table][colKey](rng, valueNo++);
      const before = row.data[colKey] ?? null;
      page.engine.updateCell(row.id, colKey, after);
      page.client.applyLocalChanges([{ rowId: row.id, colKey, before, after }], 'edit');
    } else if (ready && roll < 57 && grow) {
      page.client.addRow({ [columns[0]]: `n${valueNo++}` }, rows.length && rng() < 0.7 ? { afterKey: String(pick(rows).id) } : {});
    } else if (ready && roll < 66 && rows.length > 3) {
      page.client.removeRow(String(pick(rows).id));
    } else if (ready && roll < 74 && rows.length > 1) {
      const key = String(pick(rows).id);
      const target = rng() < 0.2 ? null : String(pick(rows).id);
      if (key !== target) page.client.moveRow(key, target);
    } else if (roll < 84) {
      const live = await serverRows();
      const kind = rng();
      if (kind < 0.6 && live.length) {
        const row = pick(live);
        const column = columns[0];
        await bot({ op: 'set', key: row.key, column, value: `bot${valueNo++}`, before: row.values[column], baseVersion: row.version });
      } else if (kind < 0.8 && live.length < 40) {
        const temporary = t.keyMode === 'server';
        await bot({ op: 'add', key: temporary ? 'tmp:1' : `bot${valueNo++}`, temporary, values: { [columns[0]]: `bot${valueNo++}` } });
      } else if (live.length > 3) await bot({ op: 'remove', key: pick(live).key });
    } else if (roll < 92) {
      n.outages++;
      const { link } = page;
      link.up = false;
      drop(page);
      sim.schedule(() => (link.up = true), 500 + rng() * 30_000);
    } else if (roll < 92.3 && pages.length < opt.clients + 3) {
      n.secondTabs++;
      pages.push(openPage({ ...page.slot, id: `${page.slot.id}t${n.secondTabs}`, keys: 0 }, hostile()));
    } else if (roll < 92.8) {
      n.resets++;
      await store.resetFixture(t);
    }
    await sim.run(rng() * 1500);
  }

  calmNow = true;
  for (const p of pages) Object.assign(p.link, calm());
  const seq = async () => (await store.state(table)).seq;
  const settled = async () => {
    const at = await seq();
    return pages.every((p) => p.client.pendingCount === 0 && p.client.lastAppliedSeq === at);
  };
  for (let round = 0; round < 30 && !(await settled()); round++) await sim.run(60_000);
  // One more quiet minute lets anything late arrive
  await sim.run(60_000);

  const view = (list) => JSON.stringify(list.map((r) => [r.key, ...columns.map((c) => r.values[c] ?? null)]));
  const want = view(await serverRows());
  const finalSeq = await seq();
  pages.forEach((p, i) => {
    if (p.client.pendingCount !== 0) problems.push(`client ${i} still has ${p.client.pendingCount} pending`);
    if (p.client.lastAppliedSeq !== finalSeq) problems.push(`client ${i} is at seq ${p.client.lastAppliedSeq}, the server at ${finalSeq}`);
    const got = view(p.engine.getState().rawRows.map((r) => ({ key: String(r.id), values: r.data })));
    if (got !== want) problems.push(`client ${i} differs\n  got  ${got}\n  want ${want}`);
  });
  const virtualMinutes = Math.round(sim.now / 60_000);
  for (const p of pages) p.client.stop();
  await app.close();

  // The same seed must give the same digest
  const digest = createHash('sha256').update(JSON.stringify([want, finalSeq, n, rejected])).digest('hex').slice(0, 12);
  return { seed, table, pages: pages.length, seq: finalSeq, ...n, rejected, virtualMinutes, seconds: (Date.now() - started) / 1000, digest, problems };
}

const total = {};
let failed = 0;
for (let seed = opt.first; seed < opt.first + opt.seeds; seed++) {
  const { problems, ...result } = await runSeed(seed);
  console.log(JSON.stringify(result));
  for (const [k, n] of Object.entries(result)) if (typeof n === 'number' && k !== 'seed') total[k] = (total[k] ?? 0) + n;
  if (problems.length) {
    failed++;
    console.log(`seed ${seed} FAILED\n${problems.slice(0, 20).join('\n')}`);
  }
}
total.seconds = Math.round(total.seconds);
console.log(`total ${JSON.stringify(total)}`);
console.log(failed ? `${failed} of ${opt.seeds} seeds did not converge` : `all ${opt.seeds} seeds converged`);
process.exit(failed ? 1 : 0);
