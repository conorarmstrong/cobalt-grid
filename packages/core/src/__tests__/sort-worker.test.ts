import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GridEngine } from '../grid-engine.js';
import { createEnterprisePipelineHook } from '../enterprise-engine.js';
import { createSortWorkerHandler, type SortWorkerReply, type SortWorkerRequest } from '../internal/worker-sort-job.js';
import type { ColumnDef } from '../types.js';

type Rec = { id: number; n: number; name: string };

/** Messages sent to the worker and replies not yet delivered, so a test can wait for the worker to be idle */
let pending = 0;

/** A worker that runs the real handler in this thread, after a tick, with messages copied as a worker would. */
function fakeWorker() {
  const listeners: Array<(e: { data: SortWorkerReply }) => void> = [];
  const log: SortWorkerRequest[] = [];
  const handle = createSortWorkerHandler((reply, transfer) => {
    void transfer;
    pending++;
    setTimeout(() => {
      try {
        listeners.forEach((l) => l({ data: reply }));
      } finally {
        pending--;
      }
    }, 0);
  });
  const worker = {
    postMessage(message: SortWorkerRequest) {
      const copy = structuredClone(message);
      log.push(copy);
      pending++;
      setTimeout(() => {
        try {
          handle(copy);
        } finally {
          pending--;
        }
      }, 0);
    },
    addEventListener(type: string, fn: (e: { data: SortWorkerReply }) => void) {
      if (type === 'message') listeners.push(fn);
    },
    terminate() {},
  } as unknown as Worker;
  return { worker, log };
}

const rows: Rec[] = Array.from({ length: 200 }, (_, i) => ({ id: i, n: (i * 37) % 101, name: `row ${(i * 53) % 200}` }));
const columns: ColumnDef<Rec>[] = [
  { key: 'n', title: 'N', dataType: 'number' },
  { key: 'name', title: 'Name' },
];
// Waits until every message and reply has been delivered, not for a fixed time, so a loaded machine cannot fail it.
// The engine posts to the worker in the same call that sorts (internal/worker-sort.ts), so nothing is posted later than this.
const settle = async () => {
  await new Promise<void>((r) => setTimeout(r, 0));
  await vi.waitFor(() => expect(pending).toBe(0), { timeout: 8000 });
};
const ids = (e: GridEngine<Rec>) => e.getState().visibleRows.map((r) => r.id);
const make = (extra: Record<string, unknown> = {}) => {
  const w = fakeWorker();
  const e = new GridEngine<Rec>({ rows, columns, getRowId: (d) => d.id, sortWorker: { worker: w.worker, minRows: 100 }, ...extra });
  e.registerPipelineHook(createEnterprisePipelineHook<Rec>());
  return { e, w };
};
const direct = (model: Parameters<GridEngine<Rec>['setSortModel']>[0]) => {
  const e = new GridEngine<Rec>({ rows, columns, getRowId: (d) => d.id });
  e.setSortModel(model);
  return ids(e);
};

describe('sortWorker', () => {
  beforeEach(() => {
    pending = 0;
  });

  it('sorts in the worker and gives the order the page would', async () => {
    const { e, w } = make();
    const before = ids(e);
    e.setSortModel([{ colKey: 'n', direction: 'desc' }]);
    // Not yet: the rows stay as they were
    expect(ids(e)).toEqual(before);
    await settle();
    expect(ids(e)).toEqual(direct([{ colKey: 'n', direction: 'desc' }]));
    expect(w.log.filter((m) => m.type === 'rows')).toHaveLength(1);
  });

  it('sends the rows once for several sorts, and handles two columns and text', async () => {
    const { e, w } = make();
    e.setSortModel([{ colKey: 'n', direction: 'asc' }]);
    await settle();
    const model = [
      { colKey: 'name', direction: 'asc' as const },
      { colKey: 'n', direction: 'desc' as const },
    ];
    e.setSortModel(model);
    await settle();
    expect(ids(e)).toEqual(direct(model));
    expect(w.log.filter((m) => m.type === 'rows')).toHaveLength(1);
    expect(w.log.filter((m) => m.type === 'sort')).toHaveLength(2);
  });

  it('keeps the last order while a new sort is on its way, then applies the newest', async () => {
    const { e } = make();
    e.setSortModel([{ colKey: 'n', direction: 'asc' }]);
    await settle();
    const first = ids(e);
    e.setSortModel([{ colKey: 'n', direction: 'desc' }]);
    e.setSortModel([{ colKey: 'name', direction: 'asc' }]);
    expect(ids(e)).toEqual(first);
    await settle();
    expect(ids(e)).toEqual(direct([{ colKey: 'name', direction: 'asc' }]));
  });

  it('sorts on the page when it is not worth sending, or a column needs a function', async () => {
    const small = fakeWorker();
    const a = new GridEngine<Rec>({ rows: rows.slice(0, 50), columns, sortWorker: { worker: small.worker, minRows: 100 } });
    a.registerPipelineHook(createEnterprisePipelineHook<Rec>());
    a.setSortModel([{ colKey: 'n', direction: 'desc' }]);
    expect(a.getState().visibleRows.map((r) => r.data.n)).toEqual(rows.slice(0, 50).map((r) => r.n).sort((x, y) => y - x));
    expect(small.log).toHaveLength(0);

    const fn = fakeWorker();
    const b = new GridEngine<Rec>({
      rows,
      columns: [{ key: 'n', title: 'N', dataType: 'number', valueGetter: (r) => -r.data.n }],
      sortWorker: { worker: fn.worker, minRows: 100 },
    });
    b.registerPipelineHook(createEnterprisePipelineHook<Rec>());
    b.setSortModel([{ colKey: 'n', direction: 'asc' }]);
    expect(b.getState().visibleRows[0].data.n).toBe(100);
    expect(fn.log).toHaveLength(0);
  });

  it('falls back to the page when the rows cannot be sent', () => {
    const { e } = make({ rows: [{ id: 1, n: 1, name: 'x', f: () => 1 }, ...rows].map((r) => r) });
    e.setSortModel([{ colKey: 'n', direction: 'asc' }]);
    expect(e.getState().visibleRows[0].data.n).toBe(0);
  });
});
