// Load script for decision 6.7: broadcast against viewport filtering.
//
//   node load/viewport-load.js [--clients 100] [--rate 20] [--duration 20] [--rows 5000]
//        [--update-ratio 0.5] [--poll-ms 200] [--merge-ms 100] [--block 50]
//
// It starts the reference server in this process on an in-memory database and runs the same
// workload twice, once with viewport off and once with it on. Each simulated client holds a window of
// `--block` rows, polls `changes`, and reads its block again when the client rules say it must.
// The writer sends `--rate` mutations a second. A mutation is an update of a random row, or, for the
// rest, an add at the end. Stale marks merge for `--merge-ms` before a read, as the sync client does.
// The numbers are for comparing the two modes on one machine, not for sizing a server.

import { loadavg, cpus } from 'node:os';
import { parseArgs } from 'node:util';
import { createServer } from '../src/server.js';
import { Store } from '../src/store.js';

const { values: v } = parseArgs({
  options: {
    clients: { type: 'string', default: '100' },
    rate: { type: 'string', default: '20' },
    duration: { type: 'string', default: '20' },
    rows: { type: 'string', default: '5000' },
    'update-ratio': { type: 'string', default: '0.5' },
    'poll-ms': { type: 'string', default: '200' },
    'merge-ms': { type: 'string', default: '100' },
    block: { type: 'string', default: '50' },
  },
});
const opt = {
  clients: Number(v.clients),
  rate: Number(v.rate),
  duration: Number(v.duration),
  rows: Number(v.rows),
  updateRatio: Number(v['update-ratio']),
  pollMs: Number(v['poll-ms']),
  mergeMs: Number(v['merge-ms']),
  block: Number(v.block),
};
for (const [k, n] of Object.entries(opt)) if (!Number.isFinite(n) || n < 0) throw new Error(`bad value for ${k}`);

const T = 'cg_conformance';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Count what the server does. Everything runs in this process, so the store methods can be timed.
const stats = { changes: { n: 0, ms: 0, bytes: 0 }, blocks: 0, clientBlocks: 0 };
const origBlocks = Store.prototype.blocks;
Store.prototype.blocks = function (...args) {
  stats.blocks++;
  return origBlocks.apply(this, args);
};
const origChanges = Store.prototype.changesSince;
Store.prototype.changesSince = async function (...args) {
  const t0 = performance.now();
  try {
    return await origChanges.apply(this, args);
  } finally {
    stats.changes.ms += performance.now() - t0;
    stats.changes.n++;
  }
};

async function runMode(viewport) {
  const app = createServer({ conformance: true, log: () => {} });
  const base = `http://127.0.0.1:${await app.listen(0, '127.0.0.1')}`;
  const call = async (method, path, body) => {
    // A busy machine can reset a new connection. Try again a few times.
    for (let attempt = 0; ; attempt++) {
      try {
        const res = await fetch(base + path, {
          method,
          headers: { 'Cobalt-Protocol': '1', ...(body ? { 'Content-Type': 'application/json' } : {}) },
          body: body ? JSON.stringify(body) : undefined,
        });
        const text = await res.text();
        return { status: res.status, text, json: JSON.parse(text) };
      } catch (err) {
        if (attempt >= 5) throw err;
        await sleep(50 * (attempt + 1));
      }
    }
  };
  await call('POST', '/conformance/reset');
  const mutate = (ops, clientId) => call('POST', `/tables/${T}/mutations`, { type: 'mutation', table: T, clientId, mutationId: String(Math.random()), operations: ops });

  // Fill the table to `rows`
  const seeded = [];
  for (let i = 0; seeded.length + 50 < opt.rows; i += 500) {
    const ops = [];
    for (let j = 0; j < 500 && seeded.length + 50 + ops.length < opt.rows; j++) ops.push({ op: 'add', key: `b${i + j}`, values: { name: `Seed ${i + j}`, qty: 0 } });
    await mutate(ops, 'seeder');
    for (const o of ops) seeded.push(o.key);
  }
  const versions = new Map(seeded.map((k) => [k, { version: 1, qty: 0 }]));

  const info = (await call('GET', `/tables/${T}`)).json;
  let running = true;
  const winOf = (c) => ({ startRow: c.start, endRow: c.start + opt.block, sortModel: [], filters: [], quickSearch: '' });

  async function readBlock(c) {
    stats.clientBlocks++;
    const body = { type: 'blockRequest', table: T, ...winOf(c), groupColumns: [] };
    const r = await call('POST', `/tables/${T}/blocks`, body);
    if (viewport) await call('POST', `/tables/${T}/viewport`, { type: 'viewport', table: T, clientId: c.id, window: winOf(c) });
    return r;
  }

  const clients = Array.from({ length: opt.clients }, (_, i) => ({
    id: `load-${i}`,
    start: Math.floor(Math.random() * Math.max(1, opt.rows - opt.block)),
    since: info.seq,
    timer: null,
    refetches: 0,
  }));
  let pushedBytes = 0;
  let replies = 0;
  stats.blocks = stats.clientBlocks = 0;

  async function loop(c) {
    c.since = (await readBlock(c)).json.seq;
    await sleep(Math.random() * opt.pollMs);
    while (running) {
      const r = await call('GET', `/tables/${T}/changes?since=${c.since}&clientId=${c.id}`);
      if (r.json.type === 'changes') {
        pushedBytes += Buffer.byteLength(r.text);
        replies++;
        c.since = r.json.seq;
        const stale = r.json.events.some((e) => (viewport ? e.shifted === true : e.entries.some((en) => en.kind !== 'update')));
        if (stale && !c.timer) {
          c.timer = setTimeout(async () => {
            c.timer = null;
            if (running) {
              c.refetches++;
              await readBlock(c);
            }
          }, opt.mergeMs);
        }
      }
      await sleep(opt.pollMs);
    }
  }

  // Wait for every window to be set before the clock starts
  const loops = clients.map((c) => loop(c));
  await sleep(opt.pollMs * 2 + 500);
  stats.blocks = stats.clientBlocks = 0;
  stats.changes = { n: 0, ms: 0, bytes: 0 };
  pushedBytes = 0;
  replies = 0;
  for (const c of clients) c.refetches = 0;

  const t0 = performance.now();
  let sent = 0;
  let adds = 0;
  const gap = 1000 / opt.rate;
  while ((performance.now() - t0) / 1000 < opt.duration) {
    const next = t0 + sent * gap;
    const wait = next - performance.now();
    if (wait > 0) await sleep(wait);
    sent++;
    if (Math.random() < opt.updateRatio) {
      const key = seeded[Math.floor(Math.random() * seeded.length)];
      const cur = versions.get(key);
      const qty = cur.qty + 1;
      const res = await mutate([{ op: 'set', key, column: 'qty', value: qty, before: cur.qty, baseVersion: cur.version }], 'writer');
      if (res.status === 200) versions.set(key, { version: cur.version + 1, qty });
    } else {
      adds++;
      await mutate([{ op: 'add', key: `n${adds}-${viewport ? 'v' : 'b'}`, values: { name: `New ${adds}`, qty: 0 } }], 'writer');
    }
  }
  const secs = (performance.now() - t0) / 1000;
  running = false;
  await Promise.all(loops);
  for (const c of clients) clearTimeout(c.timer);
  await app.close();
  return {
    mode: viewport ? 'viewport on' : 'viewport off',
    secs,
    mutations: sent,
    blockReads: stats.blocks / secs,
    clientReads: stats.clientBlocks / secs,
    bytes: pushedBytes / secs,
    replies,
    changesMs: stats.changes.n ? stats.changes.ms / stats.changes.n : 0,
    refetchesPerClient: clients.reduce((a, c) => a + c.refetches, 0) / clients.length / secs,
  };
}

const load1 = loadavg()[0];
console.log(`clients ${opt.clients}, rate ${opt.rate}/s, duration ${opt.duration}s, rows ${opt.rows}, update ratio ${opt.updateRatio}, poll ${opt.pollMs}ms, merge ${opt.mergeMs}ms, window ${opt.block} rows`);
console.log(`1-minute load average at start ${load1.toFixed(2)} on ${cpus().length} cores${load1 > 4 ? '. Above 4, so the numbers are indicative only.' : '.'}`);
const out = [];
for (const viewport of [false, true]) {
  out.push(await runMode(viewport));
  await sleep(500);
}
const f = (n, d = 1) => n.toFixed(d);
console.log('\n| Mode | Block reads/s (all) | Block reads/s (client) | KB pushed/s | changes replies | Server ms per changes reply | Refetches/client/s |');
console.log('| --- | --- | --- | --- | --- | --- | --- |');
for (const r of out) console.log(`| ${r.mode} | ${f(r.blockReads)} | ${f(r.clientReads)} | ${f(r.bytes / 1024)} | ${r.replies} | ${f(r.changesMs, 3)} | ${f(r.refetchesPerClient, 2)} |`);
console.log(`\n1-minute load average at end ${loadavg()[0].toFixed(2)}`);
process.exit(0);
