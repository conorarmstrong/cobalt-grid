// The module a Web Worker runs to write an export away from the page. Start it with
// `new Worker(new URL('@cobalt-grid/core/export-worker', import.meta.url), { type: 'module' })`
// and give it to `exportInBackground` as `worker`.
import { runWorkerJob } from './export-background.js';

const scope = globalThis as unknown as {
  onmessage: ((event: { data: Parameters<typeof runWorkerJob>[0] }) => void) | null;
  postMessage: (message: object, transfer?: Transferable[]) => void;
};

scope.onmessage = (event) => runWorkerJob(event.data, (message, transfer) => scope.postMessage(message, transfer));
