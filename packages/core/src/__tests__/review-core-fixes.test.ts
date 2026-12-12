import { afterEach, describe, expect, it, vi } from 'vitest';
import { ServerSideRowModel } from '../enterprise-engine.js';
import { GridEngine, createEnterprisePipelineHook, exportToCSV, exportToJSON, exportToPdfBytes, exportToTSV, exportToXlsxBytes, exportToXlsxStream, filterRows } from '../index.js';

type Rec = Record<string, unknown>;
const cols = [
  { key: 'region', title: 'Region' },
  { key: 'team', title: 'Team' },
  { key: 'revenue', title: 'Revenue', dataType: 'number' as const, aggFunc: 'sum' as const },
  { key: 'd', title: 'D', dataType: 'date' as const },
];
const rows = [
  { id: '1', region: 'E', team: 'A', revenue: 1, d: '2024-03-04' },
  { id: '2', region: 'W', team: 'B', revenue: 2, d: '2024-03-12' },
];
const pivotBase = { enabled: true, rowGroupColumns: ['region'], pivotColumns: ['team'], valueColumns: [{ colKey: 'revenue', aggFunc: 'sum' }] };
const make = () => {
  const e = new GridEngine<Rec>({ columns: cols, rows } as never);
  e.registerPipelineHook(createEnterprisePipelineHook());
  return e;
};

afterEach(() => vi.useRealTimers());

describe('restoreState pivot validation', () => {
  for (const bad of [5, { a: 1 }, true]) {
    it(`drops a pivot filter whose values is ${JSON.stringify(bad)}`, () => {
      const e = make();
      let report: ReturnType<typeof e.restoreState> | undefined;
      expect(() => {
        report = e.restoreState({ version: 2, pivot: { ...pivotBase, filters: [{ colKey: 'region', values: bad }] } } as never);
      }).not.toThrow();
      expect(report!.dropped.some((d) => d.path.startsWith('pivot.filters[0]'))).toBe(true);
      expect(e.getState().pivot.filters ?? []).toHaveLength(0);
    });
  }
  it('drops malformed label, top and total filters and keeps a good one', () => {
    const e = make();
    const { dropped } = e.restoreState({
      version: 2,
      pivot: {
        ...pivotBase,
        filters: [
          { colKey: 'region', label: { operator: 'equals', value: 5 } },
          { colKey: 'region', top: { n: 'x' } },
          { colKey: 'region', total: 7 },
          { colKey: 'region', values: ['E'] },
        ],
      },
    } as never);
    expect(dropped.map((d) => d.path)).toEqual(['pivot.filters[0].label', 'pivot.filters[1].top', 'pivot.filters[2].total']);
    expect(e.getState().pivot.filters).toEqual([{ colKey: 'region', values: ['E'] }]);
  });
  it('drops a value column with an unknown aggFunc', () => {
    const e = make();
    const { dropped } = e.restoreState({ version: 2, pivot: { ...pivotBase, valueColumns: [{ colKey: 'revenue', aggFunc: 'nope' }] } } as never);
    expect(dropped.map((d) => d.path)).toEqual(['pivot.valueColumns[0]']);
  });
  it('rolls back to the previous state when the recompute throws', () => {
    const e = make();
    e.restoreState({ version: 2, quickSearch: 'keep', pivot: { ...pivotBase, enabled: false } } as never);
    const real = e.recompute.bind(e);
    const spy = vi.spyOn(e, 'recompute').mockImplementationOnce(() => {
      throw new Error('boom');
    });
    const report = e.restoreState({ version: 2, quickSearch: 'changed', pivot: pivotBase } as never);
    spy.mockRestore();
    expect(report.dropped.some((d) => d.path === 'state' && d.reason.includes('boom'))).toBe(true);
    expect(e.getState().quickSearch).toBe('keep');
    expect(e.getState().pivot.enabled).toBe(false);
    expect(() => real(true)).not.toThrow();
  });
});

describe('restoreState compound filter', () => {
  const compound = { logic: 'AND', conditions: [{ colKey: 'region', operator: 'equals', value: 'E' }] };
  it('is kept by a restore of only filters', () => {
    const e = new GridEngine<Rec>({ columns: cols, rows } as never);
    e.restoreState({ compoundFilter: compound } as never);
    e.restoreState({ filters: [] } as never, { only: ['filters'] });
    expect(e.getState().compoundFilter).not.toBeNull();
  });
  it('is cleared by a whole-state restore with no compound filter', () => {
    const e = new GridEngine<Rec>({ columns: cols, rows } as never);
    e.restoreState({ compoundFilter: compound } as never);
    e.restoreState({ version: 2, filters: [] } as never);
    expect(e.getState().compoundFilter).toBeNull();
  });
});

describe('relative filters across midnight in memos', () => {
  it('facet counts follow the new day', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2024, 2, 4, 23, 59));
    const e = new GridEngine<Rec>({ columns: cols, rows } as never);
    e.setFilters([{ colKey: 'd', operator: 'relative', value: 'today' }]);
    expect([...e.getFilterFacets('region').counts.keys()]).toEqual(['E']);
    vi.setSystemTime(new Date(2024, 2, 12, 0, 1));
    expect([...e.getFilterFacets('region').counts.keys()]).toEqual(['W']);
  });
  it('the pivot columns follow the new day', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2024, 2, 4, 23, 59));
    const e = make();
    e.restoreState({ version: 2, pivot: pivotBase } as never);
    e.setFilters([{ colKey: 'd', operator: 'relative', value: 'today' }]);
    const teams = () => e.getState().visibleColumns.map((c) => c.key).filter((k) => k.startsWith('pivot::') && !k.includes('TOTAL'));
    expect(teams().join()).toContain('A');
    expect(teams().join()).not.toContain('B');
    vi.setSystemTime(new Date(2024, 2, 12, 0, 1));
    e.setPagination({ pageIndex: 0 });
    expect(teams().join()).toContain('B');
    expect(teams().join()).not.toContain('A');
  });
});

describe('options arguments must be objects', () => {
  const rows = [{ id: '1', kind: 'data', data: { region: 'E' } }] as never[];
  const columns = [{ key: 'region', title: 'Region' }] as never[];
  const calls: Array<[string, (bad: unknown) => unknown]> = [
    ['exportToXlsxBytes', (b) => exportToXlsxBytes(rows, columns, b as never)],
    ['exportToXlsxStream', (b) => exportToXlsxStream(rows, columns, b as never)],
    ['exportToJSON', (b) => exportToJSON(rows, columns, b as never)],
    ['exportToPdfBytes', (b) => exportToPdfBytes(rows, columns, b as never)],
    ['exportToCSV', (b) => exportToCSV(rows, columns, b as never)],
    ['exportToTSV', (b) => exportToTSV(rows, columns, b as never)],
  ];
  for (const [name, call] of calls) {
    it(`${name} throws a TypeError for a string, and takes an object or nothing`, () => {
      expect(() => call('Sheet')).toThrow(TypeError);
      expect(() => call('Sheet')).toThrow(new RegExp(name));
      expect(() => call(undefined)).not.toThrow();
      expect(() => call({})).not.toThrow();
    });
  }
  it('filterRows throws for an array query', () => {
    expect(() => filterRows(rows, columns, [] as never)).toThrow(TypeError);
    expect(() => filterRows(rows, columns, {})).not.toThrow();
  });
});

describe('applyExternalUpdate', () => {
  it('writes the raw value and does not run valueSetter', () => {
    const setter = vi.fn((row: { data: Rec }, v: unknown) => ({ ...row.data, region: `set:${String(v)}` }));
    const e = new GridEngine<Rec>({ columns: [{ key: 'region', title: 'R', valueSetter: setter }], rows } as never);
    e.applyExternalUpdate('1', { region: 'pushed' });
    expect(setter).not.toHaveBeenCalled();
    expect(e.getRowById('1')!.data.region).toBe('pushed');
    e.updateCell('1', 'region', 'typed');
    expect(e.getRowById('1')!.data.region).toBe('set:typed');
  });
});

describe('pivot columns keep their identity', () => {
  it('when the data changes and the pivot has nested column groups', () => {
    const e = new GridEngine<Rec>({ columns: [...cols, { key: 'q', title: 'Q' }], rows: rows.map((r) => ({ ...r, q: 'Q1' })) } as never);
    e.registerPipelineHook(createEnterprisePipelineHook());
    e.restoreState({ version: 2, pivot: { ...pivotBase, pivotColumns: ['team', 'q', 'd'], columnSubtotals: 'end' } } as never);
    const first = [...e.getState().visibleColumns];
    expect(first.some((c) => Array.isArray(c.groupHeader))).toBe(true);
    e.setRows(rows.map((r) => ({ ...r, q: 'Q1', revenue: 9 })) as never);
    const after = e.getState().visibleColumns;
    expect(after).toHaveLength(first.length);
    first.forEach((c, i) => expect(after[i]).toBe(c));
  });
});

describe('server groups keep a duplicate id findable after a key change', () => {
  it('finds the second row of a key once the first row changes key', async () => {
    const getRows = async (req: { groupKeys?: unknown[]; groupColumns: string[] }) =>
      (req.groupKeys?.length ?? 0) < req.groupColumns.length
        ? { rows: [], groups: [{ key: 'a', count: 1 }, { key: 'b', count: 1 }], totalRows: 2 }
        : { rows: [{ id: 'dup', g: String(req.groupKeys?.[0]), v: 1 }], totalRows: 1 };
    const tree = new ServerSideRowModel<Rec>({ getRows: getRows as never, blockSize: 10 }).groups;
    const query = { sortModel: [], filters: [], quickSearch: '', groupColumns: ['g'] };
    await tree.ensureRangeLoaded(0, 10, query, () => true);
    await tree.ensureRangeLoaded(0, 10, query, () => true);
    expect(tree.mapRow('dup', (r) => ({ ...r, id: 'renamed' }))).toBe(true);
    expect(tree.mapRow('dup', (r) => r)).toBe(true);
  });
});
