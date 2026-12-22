// Stands between the engine and the worker: it is given to `sortWorker.worker`, so the engine runs unchanged
// and only the way the rows travel differs. Also times every task the main thread spends on a job.
//   clone     what the grid does now: the whole `rows` message at once
//   patch     clone, but rows that differ from the last send by a few objects go as a patch
//   chunk     the row objects in chunks, one per macrotask, no patch
//   columnar  columns in typed arrays, one chunk per macrotask, patch
// The engine still builds its `{ id, data }` array for every send. A change inside the package would not need to.
import { Worker } from 'node:worker_threads';
import { performance } from 'node:perf_hooks';
import { encodeChunk, fieldsOf } from './codec.mjs';

export function createClock() {
  const clock = {
    tasks: [],
    task(fn) {
      const t = performance.now();
      fn();
      clock.tasks.push(performance.now() - t);
    },
  };
  return clock;
}

export function createTransport({ variant, columns, clock, chunkRows = 20_000 }) {
  const worker = new Worker(new URL('./worker.mjs', import.meta.url));
  const patches = variant === 'patch' || variant === 'columnar';
  const chunks = variant === 'chunk' || variant === 'columnar';
  const fields = fieldsOf(columns);
  const queue = [];
  let sending = false;
  let last = null;
  let waiting = 0;
  let failed = null;
  let idle = () => {};
  const stats = { full: 0, patched: 0, jobs: 0 };

  function sendRows(message) {
    if (patches && last && last.length === message.rows.length) {
      const at = [];
      const limit = message.rows.length / 100;
      let i = 0;
      // By identity: an edit makes a new data object. A value changed in place is not seen.
      for (; i < last.length && at.length <= limit; i++) if (last[i].data !== message.rows[i].data || last[i].id !== message.rows[i].id) at.push(i);
      if (i === last.length && at.length <= limit) {
        last = message.rows;
        stats.patched++;
        worker.postMessage({ type: 'patch', rowsKey: message.rowsKey, at, rows: at.map((j) => message.rows[j]) });
        return;
      }
    }
    if (patches) last = message.rows;
    stats.full++;
    if (!chunks) return worker.postMessage(message);
    // Job messages wait behind the chunks, so the worker sees them in order
    sending = true;
    let from = 0;
    const step = () =>
      clock.task(() => {
        const to = Math.min(from + chunkRows, message.rows.length);
        const done = to === message.rows.length;
        if (variant === 'chunk') worker.postMessage({ type: 'chunk', rowsKey: message.rowsKey, rows: message.rows.slice(from, to), last: done });
        else {
          const { chunk, transfer } = encodeChunk(message.rows, from, to, fields);
          worker.postMessage({ type: 'chunk', rowsKey: message.rowsKey, chunk, last: done }, transfer);
        }
        from = to;
        if (!done) return void setImmediate(step);
        sending = false;
        for (const m of queue.splice(0)) worker.postMessage(m);
      });
    setImmediate(step);
  }

  let listener;
  worker.on('message', (data) => {
    waiting--;
    if (data.type === 'error') failed = data.message;
    // The engine may ask the next job while it takes this answer in
    clock.task(() => listener({ data }));
    if (waiting === 0) idle();
  });

  return {
    stats,
    worker: {
      postMessage(m) {
        if (m.type === 'rows') return sendRows(m);
        waiting++;
        stats.jobs++;
        if (sending) queue.push(m);
        else worker.postMessage(m);
      },
      addEventListener: (type, fn) => type === 'message' && (listener = fn),
      terminate: () => worker.terminate(),
    },
    /** Resolves when every job asked has been answered and taken in. */
    async placed() {
      if (waiting > 0) await new Promise((r) => (idle = r));
      if (failed) throw new Error(failed);
    },
    terminate: () => worker.terminate(),
  };
}
