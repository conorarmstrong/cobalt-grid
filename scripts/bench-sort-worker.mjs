// Sort, filter and group in a worker, measured on a large row set.
//   npm run build --workspace=@cobalt-grid/core && node scripts/bench-sort-worker.mjs [rows]
// Compares sorting, filtering and grouping on the main thread with `sortWorker`, which does all three when
// `filter` and `group` are on. The worker here is a Node worker thread running the same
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
  for (let i = 0; i < N; i++) rows[i] = { id: i, revenue: (i * 7919) % 500_003, region: `R${(i * 31) % 97}`, name: `Customer ${(i * 104729) % 1_000_003}` };
  const columns = [
    { key: 'revenue', title: 'Revenue', dataType: 'number', aggFunc: 'sum' },
    { key: 'region', title: 'Region' },
    { key: 'name', title: 'Name' },
  ];
  const make = (extra) => {
    const e = new GridEngine({ rows, columns, getRowId: (d) => d.id, ...extra });
    e.registerPipelineHook(createEnterprisePipelineHook());
    return e;
  };
  // Time spent on the main thread taking an answer in: building the rows from the positions and laying them out
  let applying = 0;
  const adapt = (w) => ({
    postMessage: (m) => w.postMessage(m),
    addEventListener: (type, fn) =>
      type === 'message' &&
      w.on('message', (data) => {
        const t = performance.now();
        fn({ data });
        applying += performance.now() - t;
      }),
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
      applying = 0;
      e.setSortModel(m);
      console.log(`${label}: worker, ${round}: main thread blocked ${(performance.now() - t).toFixed(0)} ms`);
      while (firstIds(e) !== want) {
        await wait(5);
        if (performance.now() - t > 120000) throw new Error('the worker did not answer');
      }
      console.log(`${label}: worker, ${round}: sorted rows in place after ${(performance.now() - t).toFixed(0)} ms, ${applying.toFixed(0)} ms of it on the main thread taking the answer in`);
    }
    await worker.terminate();
  }

  // Filter, then sort the rows that match, then group them. The worker keeps the rows between the three.
  const steps = [
    ['filter, number column (half the rows match)', (e) => e.setFilters([{ colKey: 'revenue', operator: 'gt', value: 250000 }])],
    ['sort the rows that match', (e) => e.setSortModel([{ colKey: 'revenue', direction: 'desc' }])],
    ['group the rows that match by region', (e) => e.setGrouping({ columns: ['region'], defaultExpanded: false })],
    ['filter, text contains, as well', (e) => e.setFilters([{ colKey: 'revenue', operator: 'gt', value: 250000 }, { colKey: 'name', operator: 'contains', value: 'Customer 1' }])],
  ];
  const snapshot = (e) => `${e.getState().filteredRowCount}:${e.getState().visibleRows.length}:${e.getState().visibleRows.slice(0, 20).map((r) => r.id).join()}`;
  console.log('\nfilter, sort and group in a row');
  const plain = make();
  const worker = new Worker(fileURLToPath(import.meta.url));
  const e = make({ sortWorker: { worker: adapt(worker), minRows: 1000, filter: true, group: true } });
  for (const [label, step] of steps) {
    let t = performance.now();
    step(plain);
    console.log(`${label}: main thread, blocked ${(performance.now() - t).toFixed(0)} ms`);
    const want = snapshot(plain);
    t = performance.now();
    applying = 0;
    step(e);
    console.log(`${label}: worker, main thread blocked ${(performance.now() - t).toFixed(0)} ms`);
    while (snapshot(e) !== want) {
      await wait(5);
      if (performance.now() - t > 120000) throw new Error('the worker did not answer');
    }
    console.log(`${label}: worker, rows in place after ${(performance.now() - t).toFixed(0)} ms, ${applying.toFixed(0)} ms of it on the main thread taking the answer in`);
  }
  await worker.terminate();
  process.exit(0);
}
