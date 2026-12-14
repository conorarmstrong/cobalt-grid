import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ColumnDef } from '../types.js';

type Rec = Record<string, unknown>;

const columns: ColumnDef<Rec>[] = [
  { key: 'name', title: 'Name' },
  { key: 'n', title: 'N', dataType: 'number' },
];
const data = [
  { name: 'c', n: 3 },
  { name: 'a', n: 1 },
  { name: 'b', n: 2 },
];

// Each test gets its own copy of the modules, so the filter and sort part has not loaded yet
beforeEach(() => vi.resetModules());

async function fresh() {
  const { GridEngine } = await import('../grid-engine.js');
  const { pipelinePart } = await import('../internal/lazy-parts.js');
  const { preload } = await import('../lazy.js');
  const names = (e: InstanceType<typeof GridEngine<Rec>>) => e.getState().visibleRows.map((r) => (r.data as Rec).name);
  const arrived = async () => {
    await pipelinePart.load();
    await Promise.resolve();
  };
  return { GridEngine, pipelinePart, preload, names, arrived };
}

describe('the filter and sort part', () => {
  it('is not loaded by a grid with no filter, no search and no sort', async () => {
    const { GridEngine, pipelinePart, names } = await fresh();
    const e = new GridEngine<Rec>({ columns, rows: data });
    expect(names(e)).toEqual(['c', 'a', 'b']);
    expect(e.isLoadingParts()).toBe(false);
    await new Promise((r) => setTimeout(r, 0));
    expect(pipelinePart.status()).toBe('idle');
  });

  it('shows a sort in the first state as pending, then sorted once the part has loaded', async () => {
    const { GridEngine, pipelinePart, names, arrived } = await fresh();
    const e = new GridEngine<Rec>({ columns, rows: data, sortModel: [{ colKey: 'name', direction: 'asc' }] });
    expect(e.getState().visibleRows).toEqual([]);
    expect(e.isLoadingParts()).toBe(true);
    await arrived();
    expect(pipelinePart.get()).toBeDefined();
    expect(names(e)).toEqual(['a', 'b', 'c']);
    expect(e.isLoadingParts()).toBe(false);
  });

  it('is sorted at once when the part was preloaded, which is how a server render gets sorted markup', async () => {
    const { GridEngine, preload, names } = await fresh();
    await preload('pipeline');
    const e = new GridEngine<Rec>({ columns, rows: data, sortModel: [{ colKey: 'n', direction: 'desc' }] });
    expect(names(e)).toEqual(['c', 'b', 'a']);
    expect(e.isLoadingParts()).toBe(false);
  });

  it('keeps filtered-out rows hidden while a filter waits for the part, and notifies when it has loaded', async () => {
    const { GridEngine, names, arrived } = await fresh();
    const e = new GridEngine<Rec>({ columns, rows: data });
    const seen: number[] = [];
    e.subscribe((s) => seen.push(s.visibleRows.length));
    e.setFilters([{ colKey: 'name', operator: 'equals', value: 'b' }]);
    // The state read right after the call is pending: no rows, and the grid says it is loading
    expect(e.getState().visibleRows).toEqual([]);
    expect(e.isLoadingParts()).toBe(true);
    await arrived();
    expect(names(e)).toEqual(['b']);
    expect(seen[seen.length - 1]).toBe(1);
  });

  it('shows quick search and a test of your own as pending too, and clears the pending state on no filter', async () => {
    const { GridEngine, names, arrived } = await fresh();
    const e = new GridEngine<Rec>({ columns, rows: data });
    e.setQuickSearch('a');
    expect(e.getState().visibleRows).toEqual([]);
    await arrived();
    expect(names(e)).toEqual(['a']);
    e.setQuickSearch('');
    expect(names(e)).toEqual(['c', 'a', 'b']);
  });

  it('lays out edits made while it waits, once it has loaded', async () => {
    const { GridEngine, names, arrived } = await fresh();
    const e = new GridEngine<Rec>({ columns, rows: data, deferReordering: true });
    e.setSortModel([{ colKey: 'n', direction: 'asc' }]);
    e.updateCell(e.getState().rawRows[0]!.id, 'n', 0);
    expect(e.getState().visibleRows).toEqual([]);
    await arrived();
    expect(names(e)).toEqual(['c', 'a', 'b']);
  });

  it('holds rows in order while editing, once the part has loaded', async () => {
    const { GridEngine, names, preload } = await fresh();
    await preload('pipeline');
    const e = new GridEngine<Rec>({ columns, rows: data, sortModel: [{ colKey: 'n', direction: 'asc' }], deferReordering: true });
    expect(names(e)).toEqual(['a', 'b', 'c']);
    e.updateCell(e.getState().rawRows.find((r) => (r.data as Rec).name === 'a')!.id, 'n', 9);
    // The changed row stays where it was until the order is refreshed
    expect(names(e)).toEqual(['a', 'b', 'c']);
    e.refreshOrder();
    expect(names(e)).toEqual(['b', 'c', 'a']);
  });

  it('holds an edited row in the same turn the editor opens, with nothing left to load', async () => {
    const { GridEngine, names, preload } = await fresh();
    await preload('pipeline');
    const e = new GridEngine<Rec>({ columns, rows: data, sortModel: [{ colKey: 'n', direction: 'asc' }] });
    const a = e.getState().rawRows.find((r) => (r.data as Rec).name === 'a')!.id;
    e.setEditingCell({ rowId: a, colKey: 'n' });
    e.updateCell(a, 'n', 9);
    expect(names(e)).toEqual(['a', 'b', 'c']);
    expect(e.getState().reorderHeld).toBe(true);
  });

  it('gives empty facet counts before the part, then the real ones', async () => {
    const { GridEngine, arrived } = await fresh();
    const e = new GridEngine<Rec>({ columns, rows: data });
    expect(e.getFilterFacets('name').counts.size).toBe(0);
    await arrived();
    expect(e.getFilterFacets('name').counts.size).toBe(3);
  });

  it('finds a missing column or operator before the part, and the rest once it has loaded', async () => {
    const { GridEngine, arrived } = await fresh();
    const e = new GridEngine<Rec>({ columns, rows: data });
    e.setFilters([
      { colKey: 'name', operator: 'regex', value: '(' },
      { colKey: 'nope', operator: 'equals', value: 1 },
    ]);
    expect(e.getFilterProblems().map((p) => p.reason)).toEqual(['unknownColumn']);
    await arrived();
    expect(e.getFilterProblems().map((p) => p.reason)).toEqual(['invalidRegex', 'unknownColumn']);
  });

  it('restores a saved state with no filter code, dropping what cannot work', async () => {
    const { GridEngine, arrived, names } = await fresh();
    const e = new GridEngine<Rec>({ columns, rows: data });
    e.restoreState({
      filters: [
        { colKey: 'name', operator: 'equals', value: 'a' },
        { colKey: 'name', operator: 'bogus', value: 'a' },
        { colKey: 'nope', operator: 'equals', value: 'a' },
      ],
    } as never);
    expect(e.getState().filters).toHaveLength(1);
    await arrived();
    expect(names(e)).toEqual(['a']);
  });

  it('tries the load again at the next change after a failure', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    let ok = false;
    vi.doMock('../pipeline-part.js', () => {
      if (!ok) throw new Error('offline');
      return import('../filter-apply.js').then((f) => import('../sort-rows.js').then((s) => ({ applyFilters: f.applyFilters, validateFilter: f.validateFilter, sortRows: s.sortRows, computeFacets: () => ({}) })));
    });
    const { GridEngine, pipelinePart, names } = await fresh();
    const e = new GridEngine<Rec>({ columns, rows: data, sortModel: [{ colKey: 'name', direction: 'asc' }] });
    await vi.waitFor(() => expect(pipelinePart.status()).toBe('failed'));
    expect(e.getState().visibleRows).toEqual([]);
    ok = true;
    e.setSortModel([{ colKey: 'name', direction: 'desc' }]);
    await vi.waitFor(() => expect(names(e)).toEqual(['c', 'b', 'a']));
    log.mockRestore();
    vi.doUnmock('../pipeline-part.js');
  });

  describe('is asked for at once, not at idle, by a grid that needs it', () => {
    const cases: Array<[string, (g: typeof import('../grid-engine.js').GridEngine<Rec>) => unknown]> = [
      ['an initial sort', (G) => new G({ columns, rows: data, sortModel: [{ colKey: 'n', direction: 'asc' }] })],
      ['an initial filter', (G) => new G({ columns, rows: data, filters: [{ colKey: 'name', operator: 'equals', value: 'a' }] })],
      ['an initial compound filter', (G) => new G({ columns, rows: data, compoundFilter: { logic: 'and', conditions: [{ colKey: 'name', operator: 'equals', value: 'a' }] } } as never)],
      ['an initial quick search', (G) => new G({ columns, rows: data, quickSearch: 'a' } as never)],
      ['a sort set later', (G) => new G({ columns, rows: data }).setSortModel([{ colKey: 'n', direction: 'asc' }])],
      ['a compound filter set later', (G) => new G({ columns, rows: data }).setCompoundFilter({ logic: 'and', conditions: [{ colKey: 'name', operator: 'equals', value: 'a' }] } as never)],
      ['a restored sort', (G) => new G({ columns, rows: data }).restoreState({ sortModel: [{ colKey: 'n', direction: 'asc' }] } as never)],
    ];
    it.each(cases)('with %s', async (_name, make) => {
      const { GridEngine, pipelinePart } = await fresh();
      expect(pipelinePart.status()).toBe('idle');
      make(GridEngine);
      expect(pipelinePart.status()).toBe('loading');
    });

    it('asks for the column reader when there are no columns', async () => {
      const { GridEngine } = await fresh();
      const { inferPart } = await import('../internal/lazy-parts.js');
      new GridEngine<Rec>({ rows: data });
      expect(inferPart.status()).toBe('loading');
    });

    it('does not ask for the filter and sort code of a grid that needs neither', async () => {
      const { GridEngine, pipelinePart } = await fresh();
      new GridEngine<Rec>({ columns, rows: data });
      expect(pipelinePart.status()).toBe('idle');
    });
  });

  it('is asked for once the page is idle, by the hook the grids register', async () => {
    const idle: Array<() => void> = [];
    vi.stubGlobal('requestIdleCallback', (fn: () => void) => idle.push(fn));
    const { pipelinePart } = await fresh();
    const { createLazyEnterpriseHook } = await import('../enterprise-hook.js');
    createLazyEnterpriseHook();
    expect(pipelinePart.status()).toBe('idle');
    for (const fn of idle) fn();
    await vi.waitFor(() => expect(pipelinePart.status()).toBe('ready'));
    vi.unstubAllGlobals();
  });
});
