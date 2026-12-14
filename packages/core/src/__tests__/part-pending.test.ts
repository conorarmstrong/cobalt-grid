import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Rec = Record<string, unknown>;

const columns = [
  { key: 'name', title: 'Name' },
  { key: 'n', title: 'N', dataType: 'number' as const },
];
const data = [
  { name: 'c', n: 3 },
  { name: 'a', n: 1 },
  { name: 'b', n: 2 },
];

// Each test gets its own copy of the modules, so the filter and sort code has not loaded yet
beforeEach(() => vi.resetModules());
afterEach(() => {
  vi.useRealTimers();
  vi.doUnmock('../pipeline-part.js');
  vi.doUnmock('../infer-types.js');
  vi.doUnmock('../transaction-queue.js');
  vi.restoreAllMocks();
});

async function fresh() {
  const { GridEngine } = await import('../grid-engine.js');
  const parts = await import('../internal/lazy-parts.js');
  const names = (e: InstanceType<typeof GridEngine<Rec>>) => e.getState().visibleRows.map((r) => (r.data as Rec).name);
  return { GridEngine, ...parts, names };
}

describe('rows while the filter and sort code loads', () => {
  it('show the rows as they are, unsorted, and are sorted when it has arrived', async () => {
    const { GridEngine, pipelinePart, names } = await fresh();
    const e = new GridEngine<Rec>({ columns, rows: data, sortModel: [{ colKey: 'n', direction: 'asc' }] });
    expect(names(e)).toEqual(['c', 'a', 'b']);
    expect(e.isLoadingParts()).toBe(true);
    await pipelinePart.load();
    expect(names(e)).toEqual(['a', 'b', 'c']);
    expect(e.isLoadingParts()).toBe(false);
  });

  it('keep the selection, the active cell and the page the user had', async () => {
    const { GridEngine, pipelinePart } = await fresh();
    const e = new GridEngine<Rec>({ columns, rows: data });
    e.setPagination({ enabled: true, pageSize: 2 });
    e.setPageIndex(1);
    const id = e.getState().visibleRows[0]!.id;
    e.setActiveCell({ rowIndex: 0, colIndex: 1 });
    e.setSortModel([{ colKey: 'n', direction: 'asc' }]);
    expect(e.getState().activeCell?.rowId).toBe(id);
    expect(e.getState().pagination.pageIndex).toBe(1);
    await pipelinePart.load();
  });

  it('are the rows that match once it has arrived, though they showed first', async () => {
    const { GridEngine, pipelinePart, names } = await fresh();
    const e = new GridEngine<Rec>({ columns, rows: data });
    e.setQuickSearch('a');
    expect(names(e)).toEqual(['c', 'a', 'b']);
    await pipelinePart.load();
    expect(names(e)).toEqual(['a']);
  });

  it('are waited for by ready()', async () => {
    const { GridEngine, names } = await fresh();
    const e = new GridEngine<Rec>({ columns, rows: data, sortModel: [{ colKey: 'n', direction: 'desc' }] });
    await e.ready();
    expect(names(e)).toEqual(['c', 'b', 'a']);
    await e.ready();
  });
});

describe('a load that fails', () => {
  it('is tried again, and the grid sorts when a later try works', async () => {
    vi.useFakeTimers();
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    let ok = false;
    vi.doMock('../pipeline-part.js', () => {
      if (!ok) throw new Error('offline');
      return import('../filter-apply.js').then((f) => import('../sort-rows.js').then((s) => ({ applyFilters: f.applyFilters, validateFilter: f.validateFilter, sortRows: s.sortRows, computeFacets: () => ({}) })));
    });
    const { GridEngine, pipelinePart, names } = await fresh();
    const e = new GridEngine<Rec>({ columns, rows: data, sortModel: [{ colKey: 'n', direction: 'asc' }] });
    await vi.advanceTimersByTimeAsync(10);
    expect(pipelinePart.status()).toBe('failed');
    expect(e.isLoadingParts()).toBe(true);
    ok = true;
    await vi.advanceTimersByTimeAsync(10_000);
    await vi.waitFor(() => expect(pipelinePart.status()).toBe('ready'));
    expect(names(e)).toEqual(['a', 'b', 'c']);
    expect(e.getPartError()).toBeNull();
    log.mockRestore();
  });

  it('is given up on, shows the rows unsorted with an error, and retryParts() tries again', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    let ok = false;
    vi.doMock('../pipeline-part.js', () => {
      if (!ok) throw new Error('offline');
      return import('../filter-apply.js').then((f) => import('../sort-rows.js').then((s) => ({ applyFilters: f.applyFilters, validateFilter: f.validateFilter, sortRows: s.sortRows, computeFacets: () => ({}) })));
    });
    const { GridEngine, names } = await fresh();
    const e = new GridEngine<Rec>({ columns, rows: data, sortModel: [{ colKey: 'n', direction: 'asc' }] });
    let heard = 0;
    e.subscribe(() => heard++);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(e.getPartError()).toBeInstanceOf(Error);
    expect(e.isLoadingParts()).toBe(false);
    expect(names(e)).toEqual(['c', 'a', 'b']);
    expect(heard).toBeGreaterThan(0);
    await expect(e.ready()).rejects.toThrow();
    ok = true;
    e.retryParts();
    await vi.advanceTimersByTimeAsync(10);
    await vi.waitFor(() => expect(names(e)).toEqual(['a', 'b', 'c']));
    expect(e.getPartError()).toBeNull();
    expect(names(e)).toEqual(['a', 'b', 'c']);
  });

  it('selectAllRows selects nothing after the filter code failed, as the rows shown are not the filtered rows', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.doMock('../pipeline-part.js', () => {
      throw new Error('offline');
    });
    const { GridEngine } = await fresh();
    const e = new GridEngine<Rec>({ columns, rows: data, selectionMode: 'multiple', quickSearch: 'a' });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(e.getPartError()).toBeInstanceOf(Error);
    e.selectAllRows(true);
    expect(e.getState().selectedRowIds.size).toBe(0);
    e.selectAllRows(false);
  });

  it('does not touch a grid that was destroyed while it loaded', async () => {
    const { GridEngine, pipelinePart, names } = await fresh();
    const e = new GridEngine<Rec>({ columns, rows: data, sortModel: [{ colKey: 'n', direction: 'asc' }] });
    e.destroy();
    await pipelinePart.load();
    await Promise.resolve();
    expect(names(e)).toEqual(['c', 'a', 'b']);
  });

  it('leaves queued transactions able to run after a failed load of the queue', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    let ok = false;
    vi.doMock('../transaction-queue.js', async () => {
      if (!ok) throw new Error('offline');
      return vi.importActual('../transaction-queue.js');
    });
    const { GridEngine } = await fresh();
    const e = new GridEngine<Rec>({ columns, rows: data, getRowId: (r: Rec) => String(r.name) } as never);
    await expect(e.queueTransaction({ add: [{ name: 'z', n: 0 }] })).rejects.toThrow();
    ok = true;
    await e.queueTransaction({ add: [{ name: 'z', n: 0 }] });
    expect(e.getState().rawRows).toHaveLength(4);
    e.flushTransactions();
    log.mockRestore();
  });
});

describe('a grid given no columns', () => {
  it('holds restoreState until the columns are read, then applies it whole', async () => {
    const { GridEngine, inferPart, pipelinePart } = await fresh();
    const e = new GridEngine<Rec>({ rows: data });
    expect(e.isLoadingParts()).toBe(true);
    const report = e.restoreState({ sortModel: [{ colKey: 'n', direction: 'desc' }], filters: [{ colKey: 'name', operator: 'equals', value: 'a' }] } as never);
    expect(report.dropped).toEqual([]);
    await inferPart.load();
    await pipelinePart.load();
    await e.ready();
    expect(e.getState().sortModel).toEqual([{ colKey: 'n', direction: 'desc' }]);
    expect(e.getState().filters).toHaveLength(1);
    expect(e.isLoadingParts()).toBe(false);
  });
});
