import { afterEach, describe, expect, it, vi } from 'vitest';
import { GridEngine } from '../grid-engine.js';
import { applyFilters, filterRows, validateFilter } from '../data-pipeline.js';
import { foldAccents, parseSearchTerms, relativeDateRange } from '../filter-match.js';
import type { ColumnDef, ColumnFilter } from '../types.js';

type Rec = Record<string, unknown>;
const cols: ColumnDef<Rec>[] = [
  { key: 'name', title: 'Name' },
  { key: 'city', title: 'City' },
  { key: 'd', title: 'D', dataType: 'date' },
];
const data = [
  { id: 1, name: 'José Ortiz', city: 'Zürich', d: '2024-03-04' },
  { id: 2, name: 'Jose Smith', city: 'Cork', d: '2024-03-12' },
  { id: 3, name: 'Anna Black', city: 'Cork', d: '2024-04-01' },
];
const rows = data.map((r) => ({ id: r.id, data: r }));
const ids = (f: ColumnFilter[], q = '', opts?: Parameters<typeof applyFilters<Rec>>[6]) =>
  applyFilters(rows, cols, f, null, q, undefined, opts).map((r) => r.id);

describe('ignore accents', () => {
  it('folds accents', () => {
    expect(foldAccents('Zürich é')).toBe('Zurich e');
    expect(foldAccents('plain')).toBe('plain');
  });
  it('is off by default', () => {
    expect(ids([], 'jose')).toEqual([2]);
    expect(ids([{ colKey: 'name', operator: 'contains', value: 'jose' }])).toEqual([2]);
  });
  it('matches quick search and text conditions when on', () => {
    expect(ids([], 'jose', { ignoreAccents: true })).toEqual([1, 2]);
    expect(ids([], 'zurich', { ignoreAccents: true })).toEqual([1]);
    expect(ids([{ colKey: 'name', operator: 'startsWith', value: 'JOSE' }], '', { ignoreAccents: true })).toEqual([1, 2]);
    expect(ids([{ colKey: 'name', operator: 'equals', value: 'jose ortiz' }], '', { ignoreAccents: true })).toEqual([1]);
  });
  it('a column setting wins over the grid', () => {
    const c: ColumnDef<Rec>[] = [{ key: 'name', title: 'N', filterParams: { ignoreAccents: true } }];
    const f: ColumnFilter[] = [{ colKey: 'name', operator: 'contains', value: 'jose' }];
    expect(filterRows(rows, c, { filters: f }).map((r) => r.id)).toEqual([1, 2]);
  });
});

describe('match rules', () => {
  it('filterParams.caseSensitive is the default, a condition overrides it', () => {
    const c: ColumnDef<Rec>[] = [{ key: 'city', title: 'C', filterParams: { caseSensitive: true } }];
    const run = (f: ColumnFilter) => filterRows(rows, c, { filters: [f] }).map((r) => r.id);
    expect(run({ colKey: 'city', operator: 'contains', value: 'cork' })).toEqual([]);
    expect(run({ colKey: 'city', operator: 'contains', value: 'Cork' })).toEqual([2, 3]);
    expect(run({ colKey: 'city', operator: 'contains', value: 'cork', caseSensitive: false })).toEqual([2, 3]);
  });
});

describe('search options', () => {
  it('reads words, phrases and exclusions', () => {
    expect(parseSearchTerms('a "b c" -d -"e f"', { phrases: true, exclude: true })).toEqual({
      include: ['a', 'b c'],
      exclude: ['d', 'e f'],
      any: false,
    });
    expect(parseSearchTerms('a "b c" -d').include).toEqual(['a', '"b', 'c"', '-d']);
    expect(parseSearchTerms('-', { exclude: true }).include).toEqual(['-']);
  });
  it('any word', () => {
    expect(ids([], 'anna zürich', { search: { match: 'any' } })).toEqual([1, 3]);
    expect(ids([], 'anna zürich')).toEqual([]);
  });
  it('phrases', () => {
    expect(ids([], '"jose smith"', { search: { phrases: true } })).toEqual([2]);
    expect(ids([], 'smith jose', { search: { phrases: true } })).toEqual([2]);
    expect(ids([], '"smith jose"', { search: { phrases: true } })).toEqual([]);
  });
  it('exclusions', () => {
    expect(ids([], 'cork -anna', { search: { exclude: true } })).toEqual([2]);
    expect(ids([], '-cork', { search: { exclude: true } })).toEqual([1]);
  });
  it('chosen columns', () => {
    expect(ids([], 'cork', { search: { columns: ['name'] } })).toEqual([]);
    expect(ids([], 'cork', { search: { columns: ['city'] } })).toEqual([2, 3]);
  });
});

describe('relative dates', () => {
  const now = new Date(2024, 2, 13); // Wednesday 13 March 2024
  it('names ranges', () => {
    expect(relativeDateRange('today', now)).toEqual(['2024-03-13', '2024-03-13']);
    expect(relativeDateRange('thisWeek', now)).toEqual(['2024-03-11', '2024-03-17']);
    expect(relativeDateRange('thisWeek', now, 0)).toEqual(['2024-03-10', '2024-03-16']);
    expect(relativeDateRange('lastWeek', now)).toEqual(['2024-03-04', '2024-03-10']);
    expect(relativeDateRange('thisMonth', now)).toEqual(['2024-03-01', '2024-03-31']);
    expect(relativeDateRange('lastMonth', now)).toEqual(['2024-02-01', '2024-02-29']);
    expect(relativeDateRange('nextQuarter', now)).toEqual(['2024-04-01', '2024-06-30']);
    expect(relativeDateRange('lastQuarter', new Date(2024, 0, 5))).toEqual(['2023-10-01', '2023-12-31']);
    expect(relativeDateRange('thisYear', now)).toEqual(['2024-01-01', '2024-12-31']);
    expect(relativeDateRange('last7Days', now)).toEqual(['2024-03-07', '2024-03-13']);
    expect(relativeDateRange('soon', now)).toBeNull();
  });
  it('filters a date column', () => {
    const f = (value: string): ColumnFilter[] => [{ colKey: 'd', operator: 'relative', value }];
    expect(ids(f('thisWeek'), '', { now })).toEqual([2]);
    expect(ids(f('lastWeek'), '', { now })).toEqual([1]);
    expect(ids(f('nextMonth'), '', { now })).toEqual([3]);
  });
  it('reports a name it does not know', () => {
    expect(validateFilter({ colKey: 'd', operator: 'relative', value: 'soon' }, cols)).toBe('unknownRelativeDate');
    expect(validateFilter({ colKey: 'd', operator: 'relative', value: 'today' }, cols)).toBeNull();
    expect(ids([{ colKey: 'd', operator: 'relative', value: 'soon' }])).toEqual([]);
  });
});

describe('engine options', () => {
  const make = (extra: Rec = {}) => new GridEngine<Rec>({ columns: cols, rows: data, ...extra });
  const shown = (e: GridEngine<Rec>) => e.getState().processedRows.map((r) => r.id);
  it('changes nothing without options', () => {
    const e = make();
    expect(e.getState().filterOptions).toBeUndefined();
    e.setQuickSearch('jose');
    expect(shown(e)).toEqual([2]);
  });
  it('takes accents, search options and an external filter at the start', () => {
    const e = make({ ignoreAccents: true, searchOptions: { match: 'any' } });
    e.setQuickSearch('anna zürich');
    expect(shown(e)).toEqual([1, 3]);
  });
  it('changes them live and drops the cached search text', () => {
    const e = make();
    e.setQuickSearch('jose');
    expect(shown(e)).toEqual([2]);
    e.setFilterOptions({ ignoreAccents: true });
    expect(shown(e)).toEqual([1, 2]);
    e.setFilterOptions({});
    expect(shown(e)).toEqual([2]);
    expect(e.getState().filterOptions).toBeUndefined();
  });
  it('runs your own filter with the others, and again on refresh', () => {
    let min = 2;
    const e = make({ externalFilter: (r: { data: Rec }) => Number(r.data.id) >= min });
    expect(shown(e)).toEqual([2, 3]);
    e.setQuickSearch('cork');
    expect(shown(e)).toEqual([2, 3]);
    min = 3;
    e.refreshExternalFilter();
    expect(shown(e)).toEqual([3]);
    expect(e.getState().filteredRowCount).toBe(1);
    e.setFilterOptions({ externalFilter: null });
    expect(shown(e)).toEqual([2, 3]);
  });
  it('re-runs your own filter when a single cell edit changes the result', () => {
    const e = make({ externalFilter: (r: { data: Rec }) => r.data.city === 'Cork' });
    expect(shown(e)).toEqual([2, 3]);
    e.updateCell(2, 'name', 'x');
    e.updateCell(3, 'city', 'Paris');
    expect(shown(e)).toEqual([2]);
    expect(e.getState().filteredRowCount).toBe(1);
  });
});

describe('filter facets', () => {
  const nums: ColumnDef<Rec>[] = [
    { key: 'city', title: 'City' },
    { key: 'n', title: 'N', dataType: 'number' },
    { key: 'd', title: 'D', dataType: 'date' },
  ];
  const recs = [
    { id: 1, city: 'Cork', n: 4, d: '2024-03-04' },
    { id: 2, city: 'Cork', n: 9, d: '2024-05-01' },
    { id: 3, city: 'Oslo', n: 2, d: '2024-01-01' },
    { id: 4, city: '', n: null, d: null },
  ];
  it('counts by value, leaving out the column\'s own filter', () => {
    const e = new GridEngine<Rec>({ columns: nums, rows: recs });
    expect(Object.fromEntries(e.getFilterFacets('city').counts)).toEqual({ Cork: 2, Oslo: 1, null: 1 });
    e.setColumnFilter({ colKey: 'city', operator: 'in', value: ['Oslo'] });
    expect(e.getFilterFacets('city').counts.get('Cork')).toBe(2);
    e.setColumnFilter({ colKey: 'n', operator: 'gt', value: 3 });
    const f = e.getFilterFacets('city');
    expect(f.counts.get('Cork')).toBe(2);
    expect(f.counts.get('Oslo')).toBeUndefined();
  });
  it('keeps the answer until something it depends on changes', () => {
    const e = new GridEngine<Rec>({ columns: nums, rows: recs });
    const first = e.getFilterFacets('city');
    expect(e.getFilterFacets('city')).toBe(first);
    e.setQuickSearch('cork');
    const second = e.getFilterFacets('city');
    expect(second).not.toBe(first);
    expect(second.counts.get('Oslo')).toBeUndefined();
    e.updateCell(3, 'city', 'Cork');
    expect(e.getFilterFacets('city').counts.get('Cork')).toBe(3);
  });
  it('gives the range of numbers and dates', () => {
    const e = new GridEngine<Rec>({ columns: nums, rows: recs });
    expect(e.getFilterFacets('n')).toMatchObject({ min: 2, max: 9 });
    expect(e.getFilterFacets('d')).toMatchObject({ min: '2024-01-01', max: '2024-05-01' });
    expect(e.getFilterFacets('city')).toMatchObject({ min: null, max: null });
  });
  it('is empty on a server-side grid', () => {
    const e = new GridEngine<Rec>({ columns: nums, serverSide: { getRows: async () => ({ rows: [], totalRows: 0 }) } });
    expect(e.getFilterFacets('city').counts.size).toBe(0);
  });
});

describe('relative filters across midnight', () => {
  afterEach(() => vi.useRealTimers());
  it('count from the new day on the next recompute', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2024, 2, 4, 23, 59));
    const e = new GridEngine<Rec>({ columns: cols, rows: data });
    e.setFilters([{ colKey: 'd', operator: 'relative', value: 'today' }]);
    expect(e.getState().processedRows.map((r) => r.id)).toEqual([1]);
    vi.setSystemTime(new Date(2024, 2, 12, 0, 1));
    e.setPagination({ pageIndex: 0 });
    expect(e.getState().processedRows.map((r) => r.id)).toEqual([2]);
  });
});
