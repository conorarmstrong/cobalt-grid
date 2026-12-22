// The worker for every variant. Rows arrive whole, in chunks, as columns or as a patch, are kept as
// `{ id, data }` objects, and the jobs run in the existing handler, so results come from the same code.
import { parentPort } from 'node:worker_threads';
import { createSortWorkerHandler } from '../../packages/core/dist/internal/worker-sort-job.js';
import { decodeChunk } from './codec.mjs';

const handle = createSortWorkerHandler((reply, transfer) => parentPort.postMessage(reply, transfer));
let held = [];
let building = [];
parentPort.on('message', (m) => {
  if (m.type === 'rows') held = m.rows;
  else if (m.type === 'chunk') {
    if (m.rows) for (const r of m.rows) building.push(r);
    else decodeChunk(m.chunk, building);
    if (!m.last) return;
    held = building;
    building = [];
  } else if (m.type === 'patch') for (let i = 0; i < m.at.length; i++) held[m.at[i]] = m.rows[i];
  else return handle(m);
  handle({ type: 'rows', rowsKey: m.rowsKey, rows: held });
});
