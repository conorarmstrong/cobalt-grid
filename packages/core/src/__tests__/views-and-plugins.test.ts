import { describe, it, expect, vi } from 'vitest';
import {
  GridEngine,
  PluginManager,
  applyNaturalLanguageQuery,
  computeAutoMergeSpans,
  createEnterprisePipelineHook,
  exportToPdfBytes,
  transposeGrid,
  type ColumnDef,
  type GridRow,
} from '../index';

interface Deal {
  id: string;
  name: string;
  region: string;
  revenue: number;
  units: number;
  status: string | null;
  dueDate: string;
  active: boolean;
}

const cols: ColumnDef<Deal>[] = [
  { key: 'name', title: 'Name' },
  { key: 'region', title: 'Sales Region' },
  { key: 'revenue', title: 'Revenue', dataType: 'currency' },
  { key: 'units', title: 'Units', dataType: 'number' },
  { key: 'status', title: 'Status' },
  { key: 'dueDate', title: 'Due Date', dataType: 'date' },
  { key: 'active', title: 'Active', dataType: 'boolean' },
];

const deals: Deal[] = [
  { id: '1', name: 'Alpha Cloud', region: 'EMEA', revenue: 120000, units: 12, status: 'Done', dueDate: '2024-01-10', active: true },
  { id: '2', name: 'Beta Rock and Roll', region: 'AMER', revenue: 45000, units: 3, status: 'Todo', dueDate: '2024-03-01', active: false },
  { id: '3', name: 'Gamma Cloud', region: 'EMEA', revenue: 250000, units: 30, status: 'In Progress', dueDate: '2024-02-15', active: true },
  { id: '4', name: 'Delta', region: 'APAC', revenue: 9000, units: 1, status: null, dueDate: '2024-05-20', active: true },
  { id: '5', name: 'Epsilon', region: 'AMER', revenue: 60000, units: 6, status: 'Done', dueDate: '2023-12-31', active: false },
];

const make = () => {
  const engine = new GridEngine<Deal>({ rows: deals, columns: cols });
  engine.registerPipelineHook(createEnterprisePipelineHook<Deal>());
  return engine;
};
const names = (e: GridEngine<Deal>) =>
  e.getState().visibleRows.filter((r) => r.kind !== 'group').map((r) => r.data.name);

describe('PluginManager', () => {
  it('registers hooks and state listeners and removes them on unregister', () => {
    const engine = make();
    const pm = new PluginManager(engine);
    const transform = vi.fn((rows: GridRow<Deal>[]) => rows.slice(0, 2));
    const onState = vi.fn();
    const onInit = vi.fn();
    const onDestroy = vi.fn();
    pm.register({ name: 'p', pipelineHook: { transformRows: transform }, onStateChange: onState, onInit, onDestroy });
    expect(onInit).toHaveBeenCalledWith(engine);
    expect(engine.getState().visibleRows).toHaveLength(2);

    engine.setQuickSearch('');
    expect(onState).toHaveBeenCalled();
    expect(pm.unregister('p')).toBe(true);
    expect(onDestroy).toHaveBeenCalledTimes(1);
    expect(engine.getState().visibleRows).toHaveLength(5);
    const calls = onState.mock.calls.length;
    engine.setQuickSearch('x');
    expect(onState.mock.calls.length).toBe(calls);
    expect(pm.unregister('p')).toBe(false);
  });

  it('re-registering a name replaces the old plugin and destroys it first', () => {
    const engine = make();
    const pm = new PluginManager(engine);
    const d1 = vi.fn();
    pm.register({ name: 'p', onDestroy: d1 });
    pm.register({ name: 'p' });
    expect(d1).toHaveBeenCalledTimes(1);
    expect(pm.list()).toEqual(['p']);
  });

  it('rolls back a plugin whose onInit throws', () => {
    const engine = make();
    const pm = new PluginManager(engine);
    const onDestroy = vi.fn();
    expect(() =>
      pm.register({
        name: 'bad',
        pipelineHook: { transformRows: (r) => r.slice(0, 1) },
        onInit: () => {
          throw new Error('nope');
        },
        onDestroy,
      })
    ).toThrow('nope');
    expect(pm.list()).toEqual([]);
    expect(onDestroy).toHaveBeenCalled();
    expect(engine.getState().visibleRows).toHaveLength(5);
  });

  it('destroyAll destroys every plugin even if one throws, then reports the error', () => {
    const engine = make();
    const pm = new PluginManager(engine);
    const d2 = vi.fn();
    pm.register({ name: 'a', onDestroy: () => { throw new Error('a failed'); } });
    pm.register({ name: 'b', onDestroy: d2 });
    expect(() => pm.destroyAll()).toThrow('a failed');
    expect(d2).toHaveBeenCalled();
    expect(pm.list()).toEqual([]);
  });
});

describe('transposeGrid', () => {
  it('turns columns into rows and rows into columns with formatted values', () => {
    const t = transposeGrid(make().getState().rawRows, cols, 'name');
    expect(t.columns.map((c) => c.title)).toEqual(['Field', 'Alpha Cloud', 'Beta Rock and Roll', 'Gamma Cloud', 'Delta', 'Epsilon']);
    expect(t.columns[0]).toMatchObject({ key: '__field__', pinned: 'left' });
    expect(t.rows).toHaveLength(cols.length);
    const rev = t.rows.find((r) => r.id === 'transposed::revenue')!;
    expect(rev.data.__field__).toBe('Revenue');
    expect(rev.data.row_0).toBe('$120,000.00');
    expect(t.rows.find((r) => r.id === 'transposed::dueDate')!.data.row_1).toBe('2024-03-01');
  });

  it('uses the first column as the label by default and falls back to "Row n"', () => {
    const rows = make().getState().rawRows;
    expect(transposeGrid(rows, cols).columns[1].title).toBe('Alpha Cloud');
    expect(transposeGrid(rows, cols, 'missing').columns[1].title).toBe('Row 1');
    const withBlank: GridRow<Deal>[] = [{ id: 'x', data: { ...deals[0], name: undefined as unknown as string }, kind: 'data' }];
    expect(transposeGrid(withBlank, cols).columns[1].title).toBe('Row 1');
  });

  it('skips group and detail rows, keeps column keys unique, and handles empty input', () => {
    const rows: GridRow<Deal>[] = [
      { id: 'g', data: deals[0], kind: 'group' },
      { id: '1', data: deals[0], kind: 'data' },
      { id: 'd', data: deals[0], kind: 'detail' },
      { id: '2', data: deals[0] },
    ];
    const t = transposeGrid(rows, cols);
    expect(t.columns).toHaveLength(3);
    expect(new Set(t.columns.map((c) => c.key)).size).toBe(3);
    const empty = transposeGrid([], cols);
    expect(empty.columns).toHaveLength(1);
    expect(empty.rows).toHaveLength(cols.length);
    expect(transposeGrid(rows, []).rows).toEqual([]);
  });
});

describe('computeAutoMergeSpans', () => {
  const r = (id: string, data: Partial<Deal>, kind: GridRow<Deal>['kind'] = 'data'): GridRow<Deal> => ({
    id,
    data: { ...deals[0], ...data },
    kind,
  });

  it('merges vertically adjacent equal values per requested column only', () => {
    const rows = [r('1', { region: 'A' }), r('2', { region: 'A' }), r('3', { region: 'A' }), r('4', { region: 'B' }), r('5', { region: 'A' })];
    const spans = computeAutoMergeSpans(rows, cols, ['region']);
    expect(spans.get('0:1')).toEqual({ rowSpan: 3, covered: false });
    expect(spans.get('1:1')).toEqual({ rowSpan: 1, covered: true });
    expect(spans.get('2:1')).toEqual({ rowSpan: 1, covered: true });
    expect(spans.has('3:1')).toBe(false);
    expect(spans.has('4:1')).toBe(false);
    // other columns have identical values everywhere but were not requested
    expect([...spans.keys()].every((k) => k.endsWith(':1'))).toBe(true);
  });

  it('supports several merge columns and returns an empty map for degenerate input', () => {
    const rows = [r('1', { region: 'A', status: 'x' }), r('2', { region: 'A', status: 'x' })];
    const spans = computeAutoMergeSpans(rows, cols, ['region', 'status']);
    expect(spans.get('0:1')?.rowSpan).toBe(2);
    expect(spans.get('0:4')?.rowSpan).toBe(2);
    expect(computeAutoMergeSpans(rows, cols, []).size).toBe(0);
    expect(computeAutoMergeSpans([], cols, ['region']).size).toBe(0);
    expect(computeAutoMergeSpans(rows, cols, ['nope']).size).toBe(0);
  });

  it('never merges empty cells', () => {
    const rows = [r('1', { status: null }), r('2', { status: null }), r('3', { status: '' }), r('4', { status: '' })];
    expect(computeAutoMergeSpans(rows, cols, ['status']).size).toBe(0);
  });

  it('does not merge group or detail rows, nor merge across them', () => {
    const rows = [
      r('g', { region: 'A' }, 'group'),
      r('1', { region: 'A' }),
      r('2', { region: 'A' }),
      r('d', { region: 'A' }, 'detail'),
      r('3', { region: 'A' }),
    ];
    const spans = computeAutoMergeSpans(rows, cols, ['region']);
    expect(spans.has('0:1')).toBe(false);
    expect(spans.get('1:1')).toEqual({ rowSpan: 2, covered: false });
    expect(spans.has('3:1')).toBe(false);
    expect(spans.has('4:1')).toBe(false);
  });

  it('compares Dates by time and merges using column valueGetter', () => {
    const dateCols: ColumnDef<Deal>[] = [{ key: 'd', title: 'D', valueGetter: (row) => new Date(row.data.dueDate) }];
    const rows = [r('1', { dueDate: '2024-01-01' }), r('2', { dueDate: '2024-01-01' }), r('3', { dueDate: '2024-01-02' })];
    expect(computeAutoMergeSpans(rows, dateCols, ['d']).get('0:0')?.rowSpan).toBe(2);
  });
});

describe('applyNaturalLanguageQuery: filters', () => {
  const run = (q: string) => {
    const e = make();
    const res = applyNaturalLanguageQuery(e, q);
    return { e, res };
  };

  it.each([
    ['filter revenue > 100000', ['Alpha Cloud', 'Gamma Cloud']],
    ['filter revenue >= 120000', ['Alpha Cloud', 'Gamma Cloud']],
    ['filter revenue < 10000', ['Delta']],
    ['filter revenue <= 9000', ['Delta']],
    ['filter units = 3', ['Beta Rock and Roll']],
    ['filter units != 3', ['Alpha Cloud', 'Gamma Cloud', 'Delta', 'Epsilon']],
    ['where revenue > 100k', ['Alpha Cloud', 'Gamma Cloud']],
    ['revenue over 100,000', ['Alpha Cloud', 'Gamma Cloud']],
    ['show deals with revenue greater than 100000', ['Alpha Cloud', 'Gamma Cloud']],
    ['show rows where revenue is at least 120000', ['Alpha Cloud', 'Gamma Cloud']],
    ['revenue under $50,000', ['Beta Rock and Roll', 'Delta']],
    ['show revenue less than 10k', ['Delta']],
    ['revenue between 40000 and 70000', ['Beta Rock and Roll', 'Epsilon']],
    ['filter revenue between 40k and 70k', ['Beta Rock and Roll', 'Epsilon']],
    ['Revenues > 200000', ['Gamma Cloud']],
    ['REVENUE > 200000', ['Gamma Cloud']],
    ['filter name contains cloud', ['Alpha Cloud', 'Gamma Cloud']],
    ['name containing "rock and roll"', ['Beta Rock and Roll']],
    ['filter name starts with gam', ['Gamma Cloud']],
    ['name ends with ta', ['Delta']],
    ['name does not contain cloud', ['Beta Rock and Roll', 'Delta', 'Epsilon']],
    ['filter region = EMEA', ['Alpha Cloud', 'Gamma Cloud']],
    ['where region is AMER', ['Beta Rock and Roll', 'Epsilon']],
    ['sales region is not EMEA', ['Beta Rock and Roll', 'Delta', 'Epsilon']],
    ['show region equals "APAC"', ['Delta']],
    ['show region APAC', ['Delta']],
    ['region in EMEA, APAC', ['Alpha Cloud', 'Gamma Cloud', 'Delta']],
    ['region is one of amer or apac', ['Beta Rock and Roll', 'Delta', 'Epsilon']],
    ['status is empty', ['Delta']],
    ['status is not empty', ['Alpha Cloud', 'Beta Rock and Roll', 'Gamma Cloud', 'Epsilon']],
    ['filter due date after 2024-02-01', ['Beta Rock and Roll', 'Gamma Cloud', 'Delta']],
    ['due date before 2024-01-01', ['Epsilon']],
    ['active is false', ['Beta Rock and Roll', 'Epsilon']],
    ['active = yes', ['Alpha Cloud', 'Gamma Cloud', 'Delta']],
  ])('"%s"', (q, expected) => {
    const { e, res } = run(q);
    expect(res.type).toBe('filter');
    // "amer" and "apac" are read as the values the column holds, AMER and APAC
    expect(names(e).sort()).toEqual([...expected].sort());
  });

  it('keeps the original summary format for the classic phrasing', () => {
    expect(run('filter revenue > 100000').res.summary).toBe('Filtered Revenue > 100000');
  });

  it('applies several conditions joined by "and" and keeps both on the same column', () => {
    const { e, res } = run('filter region = EMEA and revenue > 200000');
    expect(res.type).toBe('filter');
    expect(names(e)).toEqual(['Gamma Cloud']);
    const both = run('revenue > 10000 and revenue < 100000');
    expect(names(both.e).sort()).toEqual(['Beta Rock and Roll', 'Epsilon']);
    expect(both.e.getState().filters).toHaveLength(2);
  });

  it('does not split on the "and" inside between or quotes', () => {
    const { e } = run('revenue between 40000 and 70000 and region = AMER');
    expect(e.getState().filters).toHaveLength(2);
    expect(names(e).sort()).toEqual(['Beta Rock and Roll', 'Epsilon']);
    const q = run('name contains "rock and roll" and units > 1');
    expect(names(q.e)).toEqual(['Beta Rock and Roll']);
  });

  it('a new filter on a column replaces the previous one from an earlier query', () => {
    const e = make();
    applyNaturalLanguageQuery(e, 'revenue > 100000');
    applyNaturalLanguageQuery(e, 'region = AMER');
    applyNaturalLanguageQuery(e, 'revenue < 50000');
    expect(e.getState().filters.map((f) => [f.colKey, f.operator])).toEqual([
      ['region', 'equals'],
      ['revenue', 'lt'],
    ]);
    expect(names(e)).toEqual(['Beta Rock and Roll']);
  });

  it('parses number shorthand, percent on percent columns and boolean values', () => {
    const pct = new GridEngine<{ id: string; rate: number }>({
      rows: [{ id: '1', rate: 0.05 }, { id: '2', rate: 0.2 }],
      columns: [{ key: 'rate', title: 'Rate', dataType: 'percent' }],
    });
    applyNaturalLanguageQuery(pct, 'rate > 10%');
    expect(pct.getState().filters[0].value).toBe(0.1);
    expect(pct.getState().visibleRows.map((r) => r.id)).toEqual(['2']);
    // A bare number on a percent column is a percentage too
    applyNaturalLanguageQuery(pct, 'rate > 10');
    expect(pct.getState().filters[0].value).toBe(0.1);
    applyNaturalLanguageQuery(pct, 'rate > 1.1');
    expect(pct.getState().filters[0].value).toBe(0.011);
    const m = run('revenue > 1.5k');
    expect(m.e.getState().filters[0].value).toBe(1500);
    expect(run('active is true').e.getState().filters[0].value).toBe(true);
  });

  it('matches columns by key, title, camelCase key words and plural forms', () => {
    expect(names(run('dueDate > 2024-03-01').e)).toEqual(['Delta']);
    expect(names(run('due dates after 2024-03-01').e)).toEqual(['Delta']);
    expect(names(run('region = EMEA').e)).toEqual(['Alpha Cloud', 'Gamma Cloud']);
    expect(names(run('units > 20').e)).toEqual(['Gamma Cloud']);
  });

  it('reports unknown columns without changing the grid', () => {
    const { e, res } = run('filter nonsense > 5');
    expect(res.type).toBe('unknown');
    expect(e.getState().filters).toHaveLength(0);
    expect(e.getState().quickSearch).toBe('');
  });
});

describe('applyNaturalLanguageQuery: sort, top N', () => {
  const run = (q: string) => {
    const e = make();
    return { e, res: applyNaturalLanguageQuery(e, q) };
  };
  const first = (e: GridEngine<Deal>) => names(e)[0];

  it.each([
    ['sort by revenue desc', 'Gamma Cloud', 'desc'],
    ['sort by revenue descending', 'Gamma Cloud', 'desc'],
    ['sort by revenue', 'Delta', 'asc'],
    ['sort by revenue asc', 'Delta', 'asc'],
    ['sort revenue desc', 'Gamma Cloud', 'desc'],
    ['SORT BY Revenue DESC', 'Gamma Cloud', 'desc'],
    ['order by revenue descending', 'Gamma Cloud', 'desc'],
    ['sort revenues high to low', 'Gamma Cloud', 'desc'],
    ['sort by revenue low to high', 'Delta', 'asc'],
    ['sort by revenue highest first', 'Gamma Cloud', 'desc'],
    ['sort by revenue lowest first', 'Delta', 'asc'],
    ['sort by name z to a', 'Gamma Cloud', 'desc'],
    ['sort by name a-z', 'Alpha Cloud', 'asc'],
    ['sort by sales region', 'Beta Rock and Roll', 'asc'],
    ['sort by due date newest first', 'Delta', 'desc'],
    ['sort the table by units in descending order', 'Gamma Cloud', 'desc'],
  ])('"%s"', (q, firstName, dir) => {
    const { e, res } = run(q);
    expect(res.type).toBe('sort');
    expect(first(e)).toBe(firstName);
    expect(e.getState().sortModel[0].direction).toBe(dir);
  });

  it('keeps the classic summary format', () => {
    expect(run('sort by revenue desc').res.summary).toBe('Sorted by Revenue (DESC)');
  });

  it('supports multi key sorting with commas, "then by" and "and"', () => {
    for (const q of [
      'sort by region asc, revenue desc',
      'sort by region then by revenue desc',
      'sort by region and revenue desc',
    ]) {
      const { e, res } = run(q);
      expect(res.type).toBe('sort');
      expect(e.getState().sortModel).toEqual([
        { colKey: 'region', direction: 'asc' },
        { colKey: 'revenue', direction: 'desc' },
      ]);
      expect(names(e)).toEqual(['Epsilon', 'Beta Rock and Roll', 'Delta', 'Gamma Cloud', 'Alpha Cloud']);
    }
  });

  it('top N and bottom N sort and limit the visible rows', () => {
    const top = run('top 2 by revenue');
    expect(top.res.type).toBe('sort');
    expect(names(top.e)).toEqual(['Gamma Cloud', 'Alpha Cloud']);
    expect(top.e.getState().pagination).toMatchObject({ enabled: true, pageSize: 2, pageIndex: 0 });

    expect(names(run('bottom 2 by revenue').e)).toEqual(['Delta', 'Beta Rock and Roll']);
    expect(names(run('show me the top 3 revenue').e)).toEqual(['Gamma Cloud', 'Alpha Cloud', 'Epsilon']);
    expect(names(run('lowest 1 units').e)).toEqual(['Delta']);
    expect(names(run('highest 2 by units').e)).toEqual(['Gamma Cloud', 'Alpha Cloud']);
    expect(run('top 2 of revenue').e.getState().sortModel[0]).toEqual({ colKey: 'revenue', direction: 'desc' });
    expect(run('top 5').e.getState().pagination.pageSize).toBe(5);
    expect(run('top 3 by bogus').res.type).toBe('unknown');
  });

  it('clearing restores the pagination that existed before a top-N query', () => {
    const e = new GridEngine<Deal>({ rows: deals, columns: cols, pagination: { enabled: true, pageSize: 4 } });
    applyNaturalLanguageQuery(e, 'top 2 by revenue');
    expect(e.getState().pagination.pageSize).toBe(2);
    applyNaturalLanguageQuery(e, 'reset');
    expect(e.getState().pagination).toMatchObject({ enabled: true, pageSize: 4 });
    const plain = make();
    applyNaturalLanguageQuery(plain, 'top 2 by revenue');
    applyNaturalLanguageQuery(plain, 'clear');
    expect(plain.getState().pagination.enabled).toBe(false);
    expect(plain.getState().visibleRows).toHaveLength(5);
  });

  it('unknown sort column changes nothing', () => {
    const { e, res } = run('sort by banana');
    expect(res.type).toBe('unknown');
    expect(e.getState().sortModel).toEqual([]);
  });
});

describe('applyNaturalLanguageQuery: group, columns, clear, search, combined', () => {
  const run = (q: string, e = make()) => ({ e, res: applyNaturalLanguageQuery(e, q) });

  it('groups by one or several columns', () => {
    const one = run('group by region');
    expect(one.res).toMatchObject({ type: 'group', summary: 'Grouped rows by Sales Region' });
    expect(one.e.getState().grouping.columns).toEqual(['region']);
    expect(one.e.getState().visibleRows.filter((r) => r.kind === 'group')).toHaveLength(3);

    for (const q of ['group by region then status', 'group by region and status', 'group by region, status', 'group region, status']) {
      expect(run(q).e.getState().grouping.columns).toEqual(['region', 'status']);
    }
    expect(run('group by bogus').res.type).toBe('unknown');
  });

  it('ungroup and clear grouping', () => {
    const e = make();
    run('group by region', e);
    expect(run('ungroup', e).res.type).toBe('clear');
    expect(e.getState().grouping.columns).toEqual([]);
    run('group by region', e);
    run('clear grouping', e);
    expect(e.getState().grouping.columns).toEqual([]);
  });

  it('hides and shows columns by name, including lists and all', () => {
    const e = make();
    expect(run('hide units', e).res.type).toBe('column');
    expect(e.getState().hiddenColumns.has('units')).toBe(true);
    run('hide the revenue column and status', e);
    expect([...e.getState().hiddenColumns].sort()).toEqual(['revenue', 'status', 'units']);
    expect(e.getState().visibleColumns.map((c) => c.key)).not.toContain('revenue');
    run('show column units', e);
    expect(e.getState().hiddenColumns.has('units')).toBe(false);
    run('show status', e);
    expect(e.getState().hiddenColumns.has('status')).toBe(false);
    run('show all columns', e);
    expect(e.getState().hiddenColumns.size).toBe(0);
    run('remove units column', e);
    expect(e.getState().hiddenColumns.has('units')).toBe(true);
    expect(run('hide bogus', e).res.type).toBe('unknown');
  });

  it('clear and reset wipe filters, sort, grouping, pivot and search', () => {
    for (const word of ['clear', 'reset', 'show all', 'Clear everything', 'clear all']) {
      const e = make();
      run('revenue > 1000 and sort by revenue desc and group by region', e);
      e.setQuickSearch('cloud');
      const res = run(word, e);
      expect(res.res.type).toBe('clear');
      expect(e.getState().filters).toEqual([]);
      expect(e.getState().sortModel).toEqual([]);
      expect(e.getState().grouping.columns).toEqual([]);
      expect(e.getState().quickSearch).toBe('');
    }
  });

  it('targeted clears only touch their own area', () => {
    const e = make();
    run('revenue > 1000 then sort by units desc then group by region', e);
    run('clear sort', e);
    expect(e.getState().sortModel).toEqual([]);
    expect(e.getState().filters).toHaveLength(1);
    expect(e.getState().grouping.columns).toEqual(['region']);
    run('clear filters', e);
    expect(e.getState().filters).toEqual([]);
    expect(e.getState().grouping.columns).toEqual(['region']);
    e.setQuickSearch('abc');
    run('clear search', e);
    expect(e.getState().quickSearch).toBe('');
  });

  it('search verbs and free text become quick search, keeping "and" inside the phrase', () => {
    const a = run('search cloud');
    expect(a.res.type).toBe('search');
    expect(a.e.getState().quickSearch).toBe('cloud');
    expect(run('search for rock and roll').e.getState().quickSearch).toBe('rock and roll');
    expect(run('look for "delta"').e.getState().quickSearch).toBe('delta');
    const free = run('Epsilon');
    expect(free.res.type).toBe('search');
    expect(names(free.e)).toEqual(['Epsilon']);
    expect(run('rock and roll').e.getState().quickSearch).toBe('rock and roll');
    expect(run('find delta').e.getState().quickSearch).toBe('delta');
  });

  it('empty input is reported, not searched', () => {
    const { e, res } = run('   ');
    expect(res.type).toBe('unknown');
    expect(e.getState().quickSearch).toBe('');
  });

  it('applies combined clauses in one query and reports each action', () => {
    const e = make();
    const res = applyNaturalLanguageQuery(e, 'filter region = EMEA and sort by revenue desc then hide units');
    expect(res.type).toBe('multi');
    expect(res.actions?.map((a) => a.type).sort()).toEqual(['column', 'filter', 'sort']);
    expect(names(e)).toEqual(['Gamma Cloud', 'Alpha Cloud']);
    expect(e.getState().hiddenColumns.has('units')).toBe(true);
    expect(res.summary).toContain('Sorted by Revenue (DESC)');
  });

  it('applies a clear followed by new clauses in a single query', () => {
    const e = make();
    run('region = AMER', e);
    run('clear then sort by units desc', e);
    expect(e.getState().filters).toEqual([]);
    expect(e.getState().sortModel).toEqual([{ colKey: 'units', direction: 'desc' }]);
  });

  it('ignores clauses it cannot parse but applies the rest', () => {
    const e = make();
    const res = applyNaturalLanguageQuery(e, 'sort by revenue desc and sort by banana');
    expect(res.type).toBe('sort');
    expect(res.summary).toContain('ignored');
    expect(e.getState().sortModel).toEqual([{ colKey: 'revenue', direction: 'desc' }]);
  });
});

/** Minimal PDF reader used to verify structure instead of trusting substrings. */
function parsePdf(bytes: Uint8Array) {
  const text = new TextDecoder('latin1').decode(bytes);
  expect(text.startsWith('%PDF-1.4\n')).toBe(true);
  expect(text.trimEnd().endsWith('%%EOF')).toBe(true);
  const sx = /startxref\n(\d+)\n%%EOF\s*$/.exec(text);
  expect(sx).not.toBeNull();
  const xrefPos = Number(sx![1]);
  expect(text.slice(xrefPos, xrefPos + 5)).toBe('xref\n');
  const header = /^xref\n0 (\d+)\n/.exec(text.slice(xrefPos))!;
  const count = Number(header[1]);
  let p = xrefPos + header[0].length;
  const entries: Array<{ offset: number; gen: number; kind: string }> = [];
  for (let i = 0; i < count; i++) {
    const line = text.slice(p, p + 20);
    expect(line).toMatch(/^\d{10} \d{5} [nf] \n$/);
    entries.push({ offset: Number(line.slice(0, 10)), gen: Number(line.slice(11, 16)), kind: line[17] });
    p += 20;
  }
  expect(text.slice(p, p + 7)).toBe('trailer');
  const trailer = /trailer\n<< ([^>]*) >>/.exec(text.slice(p))![1];
  expect(trailer).toContain(`/Size ${count}`);
  expect(trailer).toContain('/Root 1 0 R');
  expect(entries[0]).toEqual({ offset: 0, gen: 65535, kind: 'f' });
  for (let i = 1; i < count; i++) {
    expect(entries[i].kind).toBe('n');
    expect(text.slice(entries[i].offset, entries[i].offset + `${i} 0 obj\n`.length)).toBe(`${i} 0 obj\n`);
    const end = text.indexOf('endobj', entries[i].offset);
    expect(end).toBeGreaterThan(entries[i].offset);
  }
  const objBody = (i: number) => {
    const s = entries[i].offset;
    return text.slice(s, text.indexOf('endobj', s));
  };
  const pages: number[] = [];
  const streams: string[] = [];
  for (let i = 1; i < count; i++) {
    const body = objBody(i);
    if (/\/Type \/Page /.test(body)) pages.push(i);
    const sm = /<< \/Length (\d+) >>\nstream\n([\s\S]*)\nendstream/.exec(body);
    if (sm) {
      expect(sm[2].length).toBe(Number(sm[1]));
      streams.push(sm[2]);
    }
  }
  const pagesObj = objBody(2);
  const declared = Number(/\/Count (\d+)/.exec(pagesObj)![1]);
  expect(declared).toBe(pages.length);
  const kids = [...pagesObj.matchAll(/(\d+) 0 R/g)].map((m) => Number(m[1]));
  expect(kids).toEqual(pages);
  // every Contents reference points at an object holding a stream
  for (const pg of pages) {
    const ref = Number(/\/Contents (\d+) 0 R/.exec(objBody(pg))![1]);
    expect(objBody(ref)).toContain('stream');
  }
  return { text, pageCount: pages.length, streams, count };
}

describe('exportToPdfBytes', () => {
  it('produces a structurally valid PDF with correct xref offsets and stream lengths', () => {
    const pdf = parsePdf(exportToPdfBytes(make().getState().rawRows, cols, { title: 'Deals Report' }));
    expect(pdf.pageCount).toBe(1);
    expect(pdf.streams[0]).toContain('(Deals Report) Tj');
    expect(pdf.streams[0]).toContain('(Alpha Cloud) Tj');
    expect(pdf.streams[0]).toContain('(Page 1 of 1) Tj');
  });

  it('escapes parentheses and backslashes in titles and cells', () => {
    const rows: GridRow<Deal>[] = [{ id: '1', data: { ...deals[0], name: 'A (b) \\ c)' }, kind: 'data' }];
    const pdf = parsePdf(exportToPdfBytes(rows, cols, { title: 'Q1 (draft) \\ final' }));
    expect(pdf.streams[0]).toContain('(Q1 \\(draft\\) \\\\ final) Tj');
    expect(pdf.streams[0]).toContain('(A \\(b\\) \\\\ c\\)) Tj');
    // no unescaped paren can unbalance the string: strip escapes, then parens must pair up
    for (const line of pdf.streams[0].split('\n')) {
      const stripped = line.replace(/\\[\\()]/g, '');
      expect((stripped.match(/\(/g) ?? []).length).toBe((stripped.match(/\)/g) ?? []).length);
    }
  });

  it('keeps the file pure ASCII, maps Latin-1 and cp1252 text, and replaces the rest with "?"', () => {
    const rows: GridRow<Deal>[] = [
      { id: '1', data: { ...deals[0], name: 'Café €5 “quoted”' }, kind: 'data' },
      { id: '2', data: { ...deals[0], name: '日本語 😀 tab\there' }, kind: 'data' },
    ];
    const bytes = exportToPdfBytes(rows, [cols[0]], { title: 'Tëst —' });
    expect(bytes.every((b) => b < 0x80)).toBe(true);
    const pdf = parsePdf(bytes);
    expect(pdf.streams[0]).toContain('(Caf\\351 \\2005 \\223quoted\\224) Tj');
    expect(pdf.streams[0]).toContain('(??? ? tab here) Tj');
    expect(pdf.streams[0]).toContain('(T\\353st \\227) Tj');
    expect(pdf.text).toContain('/Encoding /WinAnsiEncoding');
  });

  it('paginates many rows, repeats the header, and numbers the pages', () => {
    const rows: GridRow<Deal>[] = Array.from({ length: 500 }, (_, i) => ({
      id: String(i),
      data: { ...deals[0], name: `Row ${i}` },
      kind: 'data',
    }));
    const pdf = parsePdf(exportToPdfBytes(rows, cols.slice(0, 3)));
    expect(pdf.pageCount).toBeGreaterThan(5);
    for (let i = 0; i < pdf.pageCount; i++) {
      expect(pdf.streams[i]).toContain('(Name) Tj');
      expect(pdf.streams[i]).toContain(`(Page ${i + 1} of ${pdf.pageCount}) Tj`);
    }
    const all = pdf.streams.join('\n');
    for (const i of [0, 59, 60, 61, 250, 499]) expect(all).toContain(`(Row ${i}) Tj`);
    expect((all.match(/\(Row \d+\) Tj/g) ?? []).length).toBe(500);
    // title only on the first page
    expect(pdf.streams[0]).toContain('(Cobalt Grid Export) Tj');
    expect(pdf.streams[1]).not.toContain('(Cobalt Grid Export) Tj');
  });

  it('caps rows via maxRows and says so', () => {
    const rows: GridRow<Deal>[] = Array.from({ length: 50 }, (_, i) => ({ id: String(i), data: { ...deals[0], name: `R${i}` }, kind: 'data' }));
    const pdf = parsePdf(exportToPdfBytes(rows, cols.slice(0, 2), { title: 't', maxRows: 10 }));
    expect(pdf.streams.join('\n')).toContain('(Showing first 10 of 50 rows) Tj');
    expect(pdf.streams.join('\n')).not.toContain('(R10) Tj');
  });

  it('lays out columns inside the page, right-aligns numbers, truncates long text, and skips detail rows', () => {
    const rows: GridRow<Deal>[] = [
      { id: '1', data: { ...deals[0], name: 'An extraordinarily long customer name that cannot fit' }, kind: 'data' },
      { id: 'd', data: { ...deals[0], name: 'DETAIL' }, kind: 'detail' },
    ];
    const pdf = parsePdf(exportToPdfBytes(rows, cols, { title: 'Wide' }));
    const stream = pdf.streams[0];
    expect(stream).not.toContain('DETAIL');
    expect(stream).toContain('...) Tj');
    expect(stream).not.toContain('cannot fit');
    // landscape for wide tables
    expect(pdf.text).toContain('/MediaBox [0 0 792 612]');
    const xs = [...stream.matchAll(/1 0 0 1 ([\d.]+) ([\d.]+) Tm/g)].map((m) => Number(m[1]));
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(36);
    expect(Math.max(...xs)).toBeLessThanOrEqual(792 - 36);
    // currency column text must end at its column's right edge, i.e. start after the column's left edge
    const rev = /\/F1 9 Tf 1 0 0 1 ([\d.]+) [\d.]+ Tm \(\\?\$120,000\.00\) Tj/.exec(stream);
    expect(rev).not.toBeNull();
  });

  it('handles zero rows and zero columns', () => {
    expect(parsePdf(exportToPdfBytes([], cols)).pageCount).toBe(1);
    const noCols = parsePdf(exportToPdfBytes(make().getState().rawRows, []));
    expect(noCols.pageCount).toBeGreaterThanOrEqual(1);
  });

  it('exports 20,000 rows quickly', () => {
    const rows: GridRow<Deal>[] = Array.from({ length: 20000 }, (_, i) => ({ id: String(i), data: { ...deals[0], name: `R${i}` }, kind: 'data' }));
    const t0 = performance.now();
    const bytes = exportToPdfBytes(rows, cols.slice(0, 4));
    const ms = performance.now() - t0;
    expect(parsePdf(bytes).pageCount).toBeGreaterThan(150);
    // Loose budget: catches complexity blow-ups without failing on slow CI runners.
    expect(ms).toBeLessThan(20000);
  });
});

describe('plugins, transpose, auto-merge, NL query and PDF', () => {
  interface Task {
    id: string;
    team: string;
    title: string;
    revenue: number;
    status: string;
  }

  const cols: ColumnDef<Task>[] = [
    { key: 'team', title: 'Team' },
    { key: 'title', title: 'Title' },
    { key: 'revenue', title: 'Revenue', dataType: 'currency' },
    { key: 'status', title: 'Status' },
  ];

  const tasks: Task[] = [
    { id: '1', team: 'Core', title: 'Virtualizer', revenue: 120000, status: 'Done' },
    { id: '2', team: 'Core', title: 'Formula Engine', revenue: 210000, status: 'In Progress' },
    { id: '3', team: 'UI', title: 'Kanban View', revenue: 85000, status: 'Todo' },
  ];

  describe('Stage 8 — RevoGrid-Parity Features (Plugins, Transpose, Auto-Merge, NL Query, PDF)', () => {
    it('registers, invokes, and destroys custom plugins cleanly via PluginManager', () => {
      const engine = new GridEngine<Task>({ rows: tasks, columns: cols });
      const pm = new PluginManager(engine);
      const onInit = vi.fn();
      const onStateChange = vi.fn();
      const onDestroy = vi.fn();

      pm.register({ name: 'logger-plugin', onInit, onStateChange, onDestroy });
      expect(pm.list()).toEqual(['logger-plugin']);
      expect(onInit).toHaveBeenCalledTimes(1);

      engine.setQuickSearch('Core');
      expect(onStateChange).toHaveBeenCalledTimes(1);

      pm.destroyAll();
      expect(onDestroy).toHaveBeenCalledTimes(1);
      expect(pm.list()).toEqual([]);
    });

    it('transposes rows and columns dynamically', () => {
      const engine = new GridEngine<Task>({ rows: tasks, columns: cols });
      const transposed = transposeGrid(engine.getState().rawRows, cols, 'title');
      // 1 Field column + 3 original rows as columns = 4 columns
      expect(transposed.columns).toHaveLength(4);
      expect(transposed.columns[1].title).toBe('Virtualizer');
      // 4 original columns become 4 rows
      expect(transposed.rows).toHaveLength(4);
      expect(transposed.rows[0].data.__field__).toBe('Team');
      expect(transposed.rows[0].data.row_0).toBe('Core');
    });

    it('computes auto-merge spans for identical vertically adjacent cells', () => {
      const engine = new GridEngine<Task>({ rows: tasks, columns: cols });
      const spans = computeAutoMergeSpans(engine.getState().rawRows, cols, ['team']);
      expect(spans.get('0:0')).toEqual({ rowSpan: 2, covered: false });
      expect(spans.get('1:0')).toEqual({ rowSpan: 1, covered: true });
      expect(spans.get('2:0')).toBeUndefined();
    });

    it('executes conversational natural-language queries (filter, sort, group, search, clear)', () => {
      const engine = new GridEngine<Task>({ rows: tasks, columns: cols });
      engine.registerPipelineHook(createEnterprisePipelineHook<Task>());

      const r1 = applyNaturalLanguageQuery(engine, 'filter revenue > 100000');
      expect(r1.type).toBe('filter');
      expect(engine.getState().filteredRowCount).toBe(2);

      const r2 = applyNaturalLanguageQuery(engine, 'sort by revenue desc');
      expect(r2.type).toBe('sort');
      expect(engine.getState().visibleRows[0].data.title).toBe('Formula Engine');

      const r3 = applyNaturalLanguageQuery(engine, 'clear');
      expect(r3.type).toBe('clear');
      expect(engine.getState().filteredRowCount).toBe(3);

      const r4 = applyNaturalLanguageQuery(engine, 'group by team');
      expect(r4.type).toBe('group');
      expect(engine.getState().grouping.columns).toEqual(['team']);
    });

    it('generates a valid zero-dependency PDF 1.4 binary document', () => {
      const engine = new GridEngine<Task>({ rows: tasks, columns: cols });
      const pdfBytes = exportToPdfBytes(engine.getState().rawRows, cols, { title: 'Cobalt Grid Report' });
      const header = new TextDecoder().decode(pdfBytes.slice(0, 8));
      const trailer = new TextDecoder().decode(pdfBytes.slice(-10));
      expect(header).toBe('%PDF-1.4');
      expect(trailer).toContain('%%EOF');
      expect(pdfBytes.length).toBeGreaterThan(300);
    });
  });
});
