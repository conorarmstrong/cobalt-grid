// The module a Web Worker runs to sort rows away from the page. Start it with
// `new Worker(new URL('@cobalt-grid/core/data-worker', import.meta.url), { type: 'module' })`
// and give it to the grid as `sortWorker.worker`.
import { createSortWorkerHandler, type SortWorkerReply, type SortWorkerRequest } from './internal/worker-sort-job.js';

const scope = globalThis as unknown as {
  onmessage: ((event: { data: SortWorkerRequest }) => void) | null;
  postMessage: (message: SortWorkerReply, transfer?: Transferable[]) => void;
};

const handle = createSortWorkerHandler((reply, transfer) => scope.postMessage(reply, transfer));
scope.onmessage = (event) => handle(event.data);
