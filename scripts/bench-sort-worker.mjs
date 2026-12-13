// Sort in a worker, measured on a large row set.
//   npm run build --workspace=@cobalt-grid/core && node scripts/bench-sort-worker.mjs [rows]
// Compares sorting on the main thread with `sortWorker`. The worker here is a Node worker thread running the same
// handler as `@cobalt-grid/core/data-worker`. It reports how long the main thread was blocked, which is what a user
// feels, and how long until the sorted rows were in place.
import { Worker, isMainThread, parentPort } from 'node:worker_threads';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

if (!isMainThread) {
  const { createSortWorkerHandler } = await import('../packages/core/dist/internal/worker-sort-job.js');
  const handle = createSortWorkerHandler((reply, transfer) => parentPort.postMessage(reply, transfer));
  parentPort.on('message', handle);
} else {
  const { GridEngine, createEnterprisePipelineHook } = await import('../packages/core/dist/index.js');
  const N = Number(process.argv[2] ?? 1_000_000);
  const rows = new Array(N);
  for (let i = 0; i < N; i++) rows[i] = { id: i, revenue: (i * 7919) % 500_003, region: `R${(i * 31) % 97}` };
  const columns = [
    { key: 'revenue', title: 'Revenue', dataType: 'number' },
    { key: 'region', title: 'Region' },
  ];
  const make = (extra) => {
    const e = new GridEngine({ rows, columns, getRowId: (d) => d.id, ...extra });
    e.registerPipelineHook(createEnterprisePipelineHook());
    return e;
  };
  const adapt = (w) => ({
    postMessage: (m) => w.postMessage(m),
    addEventListener: (type, fn) => type === 'message' && w.on('message', (data) => fn({ data })),
    addEventListener2: null,
    terminate: () => w.terminate(),
  });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const sorts = [
    ['number column', [{ colKey: 'revenue', direction: 'desc' }]],
    ['text column', [{ colKey: 'region', direction: 'asc' }]],
  ];
  console.log(`${N.toLocaleString()} rows`);
  const firstIds = (e) => e.getState().visibleRows.slice(0, 50).map((r) => r.id).join();
  for (const [label, model] of sorts) {
    const plain = make();
    let t = performance.now();
    plain.setSortModel(model);
    const blocked = performance.now() - t;
    console.log(`${label}: main thread sort, blocked ${blocked.toFixed(0)} ms`);
    const flipped = model.map((m) => ({ ...m, direction: m.direction === 'asc' ? 'desc' : 'asc' }));
    const expected = { first: firstIds(plain) };
    plain.setSortModel(flipped);
    expected.second = firstIds(plain);

    const worker = new Worker(fileURLToPath(import.meta.url));
    const e = make({ sortWorker: { worker: adapt(worker), minRows: 1000 } });
    // The first sort pays for sending the rows. The second one does not.
    for (const [round, m, want] of [['first sort (sends the rows)', model, expected.first], ['second sort', flipped, expected.second]]) {
      t = performance.now();
      e.setSortModel(m);
      console.log(`${label}: worker, ${round}: main thread blocked ${(performance.now() - t).toFixed(0)} ms`);
      while (firstIds(e) !== want) {
        await wait(5);
        if (performance.now() - t > 120000) throw new Error('the worker did not answer');
      }
      console.log(`${label}: worker, ${round}: sorted rows in place after ${(performance.now() - t).toFixed(0)} ms`);
    }
    await worker.terminate();
  }
  process.exit(0);
}
