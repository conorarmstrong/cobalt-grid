import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { GridOptions } from '../types.js';

type Rec = Record<string, unknown>;

const columns = [
  { key: 'region', title: 'Region' },
  { key: 'team', title: 'Team' },
  { key: 'n', title: 'N', dataType: 'number' as const },
];
const data = [
  { id: 'a', parent: null, region: 'East', team: 'x', n: 5 },
  { id: 'b', parent: 'a', region: 'West', team: 'y', n: 3 },
  { id: 'c', parent: 'a', region: 'East', team: 'y', n: 9 },
  { id: 'd', parent: null, region: 'West', team: 'x', n: 1 },
  { id: 'e', parent: 'd', region: 'East', team: 'x', n: 7 },
  { id: 'f', parent: 'd', region: 'North', team: 'y', n: 2 },
];
const base = { columns, rows: data, getRowId: (r: Rec) => String(r.id) };
const filtered = {
  filters: [{ colKey: 'n', operator: 'greaterThan', value: 1 }],
  sortModel: [{ colKey: 'n', direction: 'desc' as const }],
};

const cases: Record<string, Partial<GridOptions<Rec>>> = {
  grouped: { grouping: { columns: ['region'], expandedGroups: {}, defaultExpanded: true } },
  tree: { treeData: { enabled: true, idField: 'id', parentIdField: 'parent', defaultExpanded: true } as never },
  pivot: { pivot: { enabled: true, rowGroupColumns: ['region'], pivotColumns: ['team'], valueColumns: [{ colKey: 'n', aggFunc: 'sum' }] } as never },
};

beforeEach(() => vi.resetModules());

async function fresh() {
  const { GridEngine } = await import('../grid-engine.js');
  const { createLazyEnterpriseHook } = await import('../enterprise-hook.js');
  const parts = await import('../internal/lazy-parts.js');
  const make = (extra: Partial<GridOptions<Rec>>) => {
    const e = new GridEngine<Rec>({ ...base, ...filtered, ...extra } as never);
    e.registerPipelineHook(createLazyEnterpriseHook<Rec>());
    return e;
  };
  const shape = (e: InstanceType<typeof GridEngine<Rec>>) => e.getState().visibleRows.map((r) => [r.id, r.groupValue ?? '', r.groupChildCount ?? 0]);
  return { make, shape, ...parts };
}

/** The rows after each step, from a grid whose grouping code has loaded. `withPipeline` loads the filter and sort part too, and when not the part never arrives. */
async function steps(extra: Partial<GridOptions<Rec>>, withPipeline: boolean) {
  vi.resetModules();
  vi.doUnmock('../pipeline-part.js');
  if (!withPipeline) vi.doMock('../pipeline-part.js', () => new Promise(() => undefined));
  const { make, shape, enterprisePart, pipelinePart } = await fresh();
  await enterprisePart.load();
  if (withPipeline) await pipelinePart.load();
  const e = make(extra);
  const out = [shape(e)];
  const pending = [e.isLoadingParts()];
  e.setFilters([{ colKey: 'n', operator: 'greaterThan', value: 2 }]);
  out.push(shape(e));
  pending.push(e.isLoadingParts());
  e.setQuickSearch('e');
  out.push(shape(e));
  pending.push(e.isLoadingParts());
  e.setSortModel([{ colKey: 'n', direction: 'asc' }]);
  out.push(shape(e));
  pending.push(e.isLoadingParts());
  return { out, pending, loaded: pipelinePart.get() !== undefined };
}

describe('grouping, tree and pivot with the grouping code loaded and the filter and sort code not', () => {
  for (const [name, extra] of Object.entries(cases)) {
    it(`${name} grid is never pending, and lays out the rows the filter and sort part would`, async () => {
      const without = await steps(extra, false);
      expect(without.loaded).toBe(false);
      expect(without.pending).toEqual([false, false, false, false]);
      const reference = await steps(extra, true);
      expect(reference.pending).toEqual([false, false, false, false]);
      expect(without.out).toEqual(reference.out);
      expect(without.out[0].length).toBeGreaterThan(0);
      expect(without.out[3]).not.toEqual(without.out[0]);
    });
  }

  it('a plain grid still waits for the filter and sort part', async () => {
    const { make, enterprisePart, pipelinePart } = await fresh();
    await enterprisePart.load();
    const e = make({});
    expect(e.isLoadingParts()).toBe(true);
    await pipelinePart.load();
    expect(e.isLoadingParts()).toBe(false);
  });

  it('a grouped grid whose grouping code has not loaded still waits for the filter and sort part', async () => {
    const { make, pipelinePart } = await fresh();
    const e = make(cases.grouped);
    expect(e.isLoadingParts()).toBe(true);
    await e.ready();
    expect(pipelinePart.get()).toBeDefined();
  });
});
