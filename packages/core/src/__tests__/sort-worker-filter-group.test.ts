import { describe, expect, it, vi } from 'vitest';
import { GridEngine } from '../grid-engine.js';
import { createEnterprisePipelineHook } from '../enterprise-engine.js';
import { createSortWorkerHandler, type SortWorkerReply, type SortWorkerRequest } from '../internal/worker-sort-job.js';
import type { ColumnDef, GridOptions } from '../types.js';

type Rec = { id: number; n: number; name: string; region: string; kind: string };

/** Messages the fake workers have taken and not yet answered, so a test waits for them and not for a fixed time */
let pending = 0;

/** A worker that runs the real handler in this thread, after a tick, with messages copied as a worker would. */
function fakeWorker() {
  const listeners: Array<(e: { data: SortWorkerReply }) => void> = [];
  const log: SortWorkerRequest[] = [];
  const handle = createSortWorkerHandler((reply) => {
    pending++;
    setTimeout(() => {
      listeners.forEach((l) => l({ data: reply }));
      pending--;
    }, 0);
  });
  const worker = {
    postMessage(message: SortWorkerRequest) {
      const copy = structuredClone(message);
      log.push(copy);
      pending++;
      setTimeout(() => {
        handle(copy);
        pending--;
      }, 0);
    },
    addEventListener(type: string, fn: (e: { data: SortWorkerReply }) => void) {
      if (type === 'message') listeners.push(fn);
    },
    terminate() {},
  } as unknown as Worker;
  return { worker, log };
}

const rows: Rec[] = Array.from({ length: 300 }, (_, i) => ({ id: i, n: (i * 37) % 101, name: `Row ${(i * 53) % 300}`, region: `R${i % 4}`, kind: i % 7 === 0 ? '' : `K${i % 3}` }));
const columns: ColumnDef<Rec>[] = [
  { key: 'n', title: 'N', dataType: 'number', aggFunc: 'sum' },
  { key: 'name', title: 'Name' },
  { key: 'region', title: 'Region' },
  { key: 'kind', title: 'Kind' },
];
const settle = async () => {
  await new Promise<void>((r) => setTimeout(r, 0));
  await vi.waitFor(() => expect(pending).toBe(0), { timeout: 8000 });
};
const ids = (e: GridEngine<Rec>) => e.getState().visibleRows.map((r) => r.id);
const base = (extra: Partial<GridOptions<Rec>> = {}) => ({ rows, columns, getRowId: (d: Rec) => d.id, ...extra });
const make = (workerOptions: Record<string, unknown> = {}, extra: Partial<GridOptions<Rec>> = {}) => {
  const w = fakeWorker();
  const e = new GridEngine<Rec>(base({ sortWorker: { worker: w.worker, minRows: 100, filter: true, group: true, ...workerOptions }, ...extra }));
  e.registerPipelineHook(createEnterprisePipelineHook<Rec>());
  return { e, w };
};
const plain = (extra: Partial<GridOptions<Rec>> = {}) => new GridEngine<Rec>(base(extra));
const groups = (e: GridEngine<Rec>) => e.getState().visibleRows.map((r) => [r.kind, r.kind === 'group' ? r.groupKey : r.id, r.kind === 'group' ? r.groupChildCount : null, r.kind === 'group' ? r.data.n : null]);

describe('sortWorker filtering', () => {
  it('filters and searches in the worker, with the result the page would give', async () => {
    const { e, w } = make();
    const all = ids(e);
    e.setFilters([{ colKey: 'n', operator: 'gt', value: 60 }]);
    // Updates arrive later: the rows are not filtered yet
    expect(ids(e)).toEqual(all);
    await settle();
    const ref = plain();
    ref.setFilters([{ colKey: 'n', operator: 'gt', value: 60 }]);
    expect(ids(e)).toEqual(ids(ref));
    expect(e.getState().filteredRowCount).toBe(ref.getState().filteredRowCount);
    e.setQuickSearch('row 1');
    await settle();
    ref.setQuickSearch('row 1');
    expect(ids(e)).toEqual(ids(ref));
    expect(w.log.filter((m) => m.type === 'filter')).toHaveLength(2);
  });

  it('keeps the rows in the worker between a filter and a sort, and sorts only the rows that match', async () => {
    const { e, w } = make({ minRows: 50 });
    e.setFilters([{ colKey: 'region', operator: 'equals', value: 'R1' }]);
    await settle();
    e.setSortModel([{ colKey: 'n', direction: 'desc' }]);
    await settle();
    const ref = plain();
    ref.setFilters([{ colKey: 'region', operator: 'equals', value: 'R1' }]);
    ref.setSortModel([{ colKey: 'n', direction: 'desc' }]);
    expect(ids(e)).toEqual(ids(ref));
    expect(w.log.filter((m) => m.type === 'rows')).toHaveLength(1);
    const sort = w.log.find((m) => m.type === 'sort');
    expect(sort?.type === 'sort' && sort.subset?.length).toBe(75);
  });

  it('filters on the page when filter is off, the rows are few, or a column or option needs a function', async () => {
    const off = make({ filter: false });
    off.e.setFilters([{ colKey: 'n', operator: 'gt', value: 60 }]);
    expect(off.e.getState().filteredRowCount).toBeLessThan(300);
    expect(off.w.log).toHaveLength(0);

    const few = make({ minRows: 1000 });
    few.e.setFilters([{ colKey: 'n', operator: 'gt', value: 60 }]);
    expect(few.e.getState().filteredRowCount).toBeLessThan(300);
    expect(few.w.log).toHaveLength(0);

    const fn = make({}, { columns: [{ key: 'n', title: 'N', dataType: 'number', valueGetter: (r) => r.data.n * 2 }] });
    fn.e.setFilters([{ colKey: 'n', operator: 'gt', value: 120 }]);
    expect(fn.e.getState().filteredRowCount).toBeLessThan(300);
    expect(fn.w.log).toHaveLength(0);

    const ext = make({}, { externalFilter: (r) => r.data.n > 50 });
    ext.e.setFilters([{ colKey: 'region', operator: 'equals', value: 'R1' }]);
    expect(ext.w.log).toHaveLength(0);
  });

  it('does not send a filter when none is set', async () => {
    const { e, w } = make();
    e.setSortModel([{ colKey: 'n', direction: 'asc' }]);
    await settle();
    expect(w.log.some((m) => m.type === 'filter')).toBe(false);
  });
});

describe('sortWorker with trackDataMutations', () => {
  it('sends plain row data to the worker, not proxies', async () => {
    const { e, w } = make({}, { trackDataMutations: true });
    e.setSortModel([{ colKey: 'n', direction: 'desc' }]);
    await settle();
    expect(w.log.some((m) => m.type === 'sort')).toBe(true);
    const ref = plain({ trackDataMutations: true });
    ref.setSortModel([{ colKey: 'n', direction: 'desc' }]);
    expect(ids(e)).toEqual(ids(ref));
  });
});

describe('sortWorker with setSortOptions', () => {
  it('keeps using the worker when the sort types are set', async () => {
    const { e, w } = make();
    e.setSortOptions({ sortTypes: { shout: (a, b) => String(a).localeCompare(String(b)) } });
    e.setFilters([{ colKey: 'n', operator: 'gt', value: 60 }]);
    await settle();
    expect(w.log.some((m) => m.type === 'filter')).toBe(true);
  });
});

describe('sortWorker given to setSortOptions', () => {
  it('starts using a worker that was not set with the grid, and stops when it is cleared', async () => {
    const e = new GridEngine<Rec>(base());
    e.registerPipelineHook(createEnterprisePipelineHook<Rec>());
    const w = fakeWorker();
    e.setSortOptions({ sortWorker: { worker: w.worker, minRows: 100, filter: true } });
    e.setFilters([{ colKey: 'n', operator: 'gt', value: 60 }]);
    await settle();
    expect(w.log.some((m) => m.type === 'filter')).toBe(true);
    const seen = w.log.length;
    e.setSortOptions({ sortWorker: undefined });
    e.setFilters([{ colKey: 'n', operator: 'gt', value: 70 }]);
    await settle();
    expect(w.log.length).toBe(seen);
    expect(ids(e).length).toBeGreaterThan(0);
  });
});

describe('sortWorker filtering while rows change', () => {
  it('does not show a removed row while the worker works on the new rows', async () => {
    const { e } = make();
    e.setFilters([{ colKey: 'n', operator: 'gt', value: 60 }]);
    await settle();
    const gone = ids(e)[0];
    e.removeRows([gone]);
    expect(ids(e)).not.toContain(gone);
    await settle();
    expect(ids(e)).not.toContain(gone);
  });
});

describe('sortWorker grouping', () => {
  it('groups in the worker and gives the groups, counts and totals the page would', async () => {
    const { e, w } = make();
    e.setGrouping({ columns: ['region', 'kind'] });
    await settle();
    const ref = plain();
    ref.registerPipelineHook(createEnterprisePipelineHook<Rec>());
    ref.setGrouping({ columns: ['region', 'kind'] });
    expect(groups(e)).toEqual(groups(ref));
    expect(w.log.filter((m) => m.type === 'group')).toHaveLength(1);
    expect(groups(e).some((g) => g[0] === 'group')).toBe(true);
  });

  it('keeps the last groups while the new ones are on the way, and groups after a filter and a sort without sending the rows again', async () => {
    const { e, w } = make();
    e.setGrouping({ columns: ['region'] });
    await settle();
    const first = groups(e);
    e.setGrouping({ columns: ['kind'] });
    expect(groups(e)).toEqual(first);
    await settle();
    e.setFilters([{ colKey: 'n', operator: 'gt', value: 50 }]);
    await settle();
    e.setSortModel([{ colKey: 'n', direction: 'desc' }]);
    await settle();
    const ref = plain();
    ref.registerPipelineHook(createEnterprisePipelineHook<Rec>());
    ref.setGrouping({ columns: ['kind'] });
    ref.setFilters([{ colKey: 'n', operator: 'gt', value: 50 }]);
    ref.setSortModel([{ colKey: 'n', direction: 'desc' }]);
    expect(groups(e)).toEqual(groups(ref));
    expect(w.log.filter((m) => m.type === 'rows')).toHaveLength(1);
  });

  it('groups on the page when group is off, or a group column has a function', async () => {
    const off = make({ group: false });
    off.e.setGrouping({ columns: ['region'] });
    expect(off.e.getState().visibleRows.some((r) => r.kind === 'group')).toBe(true);
    expect(off.w.log.some((m) => m.type === 'group')).toBe(false);

    const fn = make({}, { columns: [{ key: 'region', title: 'Region', groupBy: (v) => String(v).toLowerCase() }, ...columns.slice(0, 1)] });
    fn.e.setGrouping({ columns: ['region'] });
    expect(fn.e.getState().visibleRows.some((r) => r.kind === 'group')).toBe(true);
    expect(fn.w.log.some((m) => m.type === 'group')).toBe(false);
  });

  it('opens and closes groups, and keeps group filters and order, as it does on the page', async () => {
    const { e } = make();
    e.setGrouping({ columns: ['region'], groupOrder: { region: ['R3', 'R0'] } });
    await settle();
    const ref = plain();
    ref.registerPipelineHook(createEnterprisePipelineHook<Rec>());
    ref.setGrouping({ columns: ['region'], groupOrder: { region: ['R3', 'R0'] } });
    expect(groups(e)).toEqual(groups(ref));
    e.toggleGroupExpanded('region=R3');
    ref.toggleGroupExpanded('region=R3');
    expect(groups(e)).toEqual(groups(ref));
  });
});
