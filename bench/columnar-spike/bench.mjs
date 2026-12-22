// node bench/columnar-spike/bench.mjs [runs] [rows]     uses packages/core/dist as it is
// One process per variant and run, variants taken in turn, so a change in machine load reaches all of them.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { loadavg } from 'node:os';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { GridEngine, createEnterprisePipelineHook } from '../../packages/core/dist/index.js';
import { enterprisePart, pipelinePart } from '../../packages/core/dist/internal/lazy-parts.js';
import { createClock, createTransport } from './transport.mjs';

const VARIANTS = ['page', 'clone', 'patch', 'chunk', 'columnar'];
const columns = [
  { key: 'revenue', title: 'Revenue', dataType: 'number', aggFunc: 'sum' },
  { key: 'region', title: 'Region' },
  { key: 'name', title: 'Name' },
];

async function child(variant, N) {
  await pipelinePart.preload();
  await enterprisePart.preload();
  const rows = new Array(N);
  for (let i = 0; i < N; i++) rows[i] = { id: i, revenue: (i * 7919) % 500_003, region: `R${(i * 31) % 97}`, name: `Customer ${(i * 104729) % 1_000_003}` };
  const clock = createClock();
  const link = variant === 'page' ? null : createTransport({ variant, columns, clock });
  const engine = new GridEngine({ rows, columns, getRowId: (d) => d.id, ...(link ? { sortWorker: { worker: link.worker, minRows: 1000, filter: true, group: true } } : {}) });
  engine.registerPipelineHook(createEnterprisePipelineHook());
  // What the engine spends building the `{ id, data }` array it posts. The patch and columnar paths
  // would not need it if they lived in the package.
  const w0 = performance.now();
  const wrap = new Array(N);
  const raw = engine.getState().visibleRows;
  for (let i = 0; i < N; i++) wrap[i] = { id: raw[i].id, data: raw[i].data };
  const wrapperMs = performance.now() - w0;

  const steps = {
    'first load (sort number)': () => engine.setSortModel([{ colKey: 'revenue', direction: 'desc' }]),
    'sort text': () => engine.setSortModel([{ colKey: 'region', direction: 'asc' }]),
    'sort number': () => engine.setSortModel([{ colKey: 'revenue', direction: 'asc' }]),
    'edit, sort active': () => engine.updateCell(7, 'revenue', 499_999),
    'filter': () => engine.setFilters([{ colKey: 'revenue', operator: 'gt', value: 250_000 }]),
    'group': () => engine.setGrouping({ columns: ['region'], defaultExpanded: false }),
    'edit, filter+sort+group': () => engine.updateCell(11, 'revenue', 499_998),
  };
  const out = { wrapperMs, steps: {} };
  for (const [label, run] of Object.entries(steps)) {
    global.gc();
    await new Promise((r) => setTimeout(r, 50));
    clock.tasks.length = 0;
    let stall = 0;
    let tick = performance.now();
    const beat = () => {
      const now = performance.now();
      stall = Math.max(stall, now - tick);
      tick = now;
    };
    const timer = setInterval(beat, 1);
    const t = performance.now();
    tick = t;
    clock.task(run);
    await link?.placed();
    const placed = performance.now() - t;
    // Let a stall in the last task be seen
    await new Promise((r) => setTimeout(r, 5));
    clearInterval(timer);
    const s = engine.getState();
    const hash = createHash('sha1').update(`${s.filteredRowCount}|${s.visibleRows.map((r) => r.id).join()}`).digest('hex');
    out.steps[label] = { blocked: clock.tasks.reduce((a, b) => a + b, 0), longest: Math.max(...clock.tasks), stall, placed, hash, call: clock.tasks[0] };
  }
  out.sends = link?.stats;
  link?.terminate();
  process.stdout.write(JSON.stringify(out));
  process.exit(0);
}

function parent(runs, N) {
  const self = fileURLToPath(import.meta.url);
  const results = Object.fromEntries(VARIANTS.map((v) => [v, []]));
  const load = { start: loadavg(), end: null };
  for (let run = 0; run < runs; run++) {
    // Rotate the order so no variant always follows the same one
    for (let k = 0; k < VARIANTS.length; k++) {
      const v = VARIANTS[(run + k) % VARIANTS.length];
      results[v].push(JSON.parse(execFileSync(process.execPath, ['--expose-gc', self, 'child', v, String(N)], { maxBuffer: 1 << 24 })));
      process.stderr.write(`run ${run + 1}/${runs} ${v}, load ${loadavg()[0].toFixed(1)}\n`);
    }
  }
  load.end = loadavg();
  writeFileSync(new URL('./results.json', import.meta.url), JSON.stringify({ N, runs, load, results }, null, 1));

  const median = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];
  const cell = (a) => `${median(a).toFixed(0)} / ${Math.max(...a).toFixed(0)}`;
  console.log(`rows ${N}, runs ${runs}, load start ${load.start.map((x) => x.toFixed(1))}, end ${load.end.map((x) => x.toFixed(1))}`);
  console.log('median / worst, ms');
  const labels = Object.keys(results.page[0].steps);
  let mismatches = 0;
  for (const metric of ['blocked', 'longest', 'stall', 'call', 'placed']) {
    console.log(`\n| ${metric} | ${VARIANTS.join(' | ')} |\n|---|${VARIANTS.map(() => '---').join('|')}|`);
    for (const l of labels) console.log(`| ${l} | ${VARIANTS.map((v) => cell(results[v].map((r) => r.steps[l][metric]))).join(' | ')} |`);
  }
  for (const l of labels) for (const v of VARIANTS) for (const r of results[v]) if (r.steps[l].hash !== results.page[0].steps[l].hash) mismatches++;
  console.log(`\nresult hashes that differ from the page path: ${mismatches}`);
  console.log(`wrapper array build, median ms: ${median(VARIANTS.flatMap((v) => results[v].map((r) => r.wrapperMs))).toFixed(0)}`);
  for (const v of VARIANTS) console.log(v, JSON.stringify(results[v][0].sends ?? null));
}

if (process.argv[2] === 'child') await child(process.argv[3], Number(process.argv[4]));
else parent(Number(process.argv[2] ?? 7), Number(process.argv[3] ?? 1_000_000));
