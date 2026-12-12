import { describe, expect, it } from 'vitest';
import { GridEngine } from '../grid-engine.js';
import { filterRows, validateFilter } from '../data-pipeline.js';
import type { ColumnDef, ColumnFilter, ServerBlockRequest } from '../types.js';

type Rec = Record<string, unknown>;

const cols: ColumnDef<Rec>[] = [
  { key: 'name', title: 'Name' },
  { key: 'n', title: 'N', dataType: 'number' },
  { key: 'p', title: 'P', dataType: 'percent' },
  { key: 'd', title: 'D', dataType: 'date' },
];
const rows = [
  { id: 1, name: 'alpha', n: 1, p: 0.1, d: '2024-01-01' },
  { id: 2, name: 'beta', n: 5, p: 0.5, d: '2024-03-01' },
  { id: 3, name: 'gamma', n: 9, p: 0.9, d: '2024-06-01' },
].map((data) => ({ id: data.id, data }));

const ids = (f: ColumnFilter[]) => filterRows(rows, cols, { filters: f }).map((r) => r.id);

describe('several conditions on one column', () => {
  it('AND by default', () => {
    expect(ids([{ colKey: 'n', operator: 'gt', value: 2, extraConditions: [{ operator: 'lt', value: 9 }] }])).toEqual([2]);
  });
  it('OR', () => {
    const f: ColumnFilter = { colKey: 'n', operator: 'lt', value: 2, extraLogic: 'OR', extraConditions: [{ operator: 'gt', value: 8 }] };
    expect(ids([f])).toEqual([1, 3]);
  });
  it('applies percent ratios and date days to each condition', () => {
    expect(ids([{ colKey: 'p', operator: 'lt', value: 0.2, extraLogic: 'OR', extraConditions: [{ operator: 'gt', value: 0.8 }] }])).toEqual([1, 3]);
    expect(
      ids([{ colKey: 'd', operator: 'equals', value: '2024-01-01', extraLogic: 'OR', extraConditions: [{ operator: 'equals', value: '2024-06-01' }] }])
    ).toEqual([1, 3]);
  });
  it('a filter with no extra conditions is unchanged', () => {
    expect(ids([{ colKey: 'n', operator: 'gt', value: 2 }])).toEqual([2, 3]);
  });
  it('reports a problem in any condition', () => {
    const f: ColumnFilter = { colKey: 'n', operator: 'gt', value: 2, extraConditions: [{ operator: 'nope' }] };
    expect(validateFilter(f, cols)).toBe('unknownOperator');
    const e = new GridEngine<Rec>({ columns: cols, rows: rows.map((r) => r.data), filters: [f] });
    expect(e.getFilterProblems()).toEqual([{ colKey: 'n', operator: 'nope', reason: 'unknownOperator' }]);
    expect(validateFilter({ colKey: 'n', operator: 'gt', extraConditions: 'x' as never }, cols)).toBe('unknownOperator');
  });
  it('survives serializeState and restoreState, and drops a bad condition', () => {
    const f: ColumnFilter = { colKey: 'n', operator: 'gt', value: 2, extraLogic: 'OR', extraConditions: [{ operator: 'lt', value: 1 }] };
    const a = new GridEngine<Rec>({ columns: cols, rows: rows.map((r) => r.data), filters: [f] });
    const saved = JSON.parse(JSON.stringify(a.serializeState()));
    const b = new GridEngine<Rec>({ columns: cols, rows: rows.map((r) => r.data) });
    b.restoreState(saved);
    expect(b.getState().filters).toEqual([f]);
    saved.filters[0].extraConditions[0].operator = 'bogus';
    const c = new GridEngine<Rec>({ columns: cols, rows: rows.map((r) => r.data) });
    const report = c.restoreState(saved);
    expect(c.getState().filters).toEqual([]);
    expect(report.dropped.length).toBe(1);
  });
  it('an old saved state still restores', () => {
    const a = new GridEngine<Rec>({ columns: cols, rows: rows.map((r) => r.data) });
    a.restoreState({ ...a.serializeState(), filters: [{ colKey: 'n', operator: 'gt', value: 5 }] });
    expect(a.getState().visibleRows.map((r) => r.id)).toEqual([3]);
  });
});

describe('own operators and filter test', () => {
  const own: ColumnDef<Rec>[] = [
    {
      key: 'name',
      title: 'Name',
      filterOperators: ['contains', { key: 'vowel', label: 'Starts with a vowel', test: (v) => /^[aeiou]/i.test(String(v)), valueless: true }],
      filterTest: (v, fv) => String(v).length === Number(fv),
    },
  ];
  it('runs the test by key', () => {
    expect(filterRows(rows, own, { filters: [{ colKey: 'name', operator: 'vowel' }] }).map((r) => r.id)).toEqual([1]);
  });
  it('runs filterTest for the custom operator', () => {
    expect(filterRows(rows, own, { filters: [{ colKey: 'name', operator: 'custom', value: 4 }] }).map((r) => r.id)).toEqual([2]);
  });
  it('a key the column does not own is a problem', () => {
    expect(validateFilter({ colKey: 'name', operator: 'vowel' }, [{ key: 'name', title: 'N' }])).toBe('unknownOperator');
    expect(validateFilter({ colKey: 'name', operator: 'vowel' }, own)).toBeNull();
  });
  it('a throwing test matches nothing', () => {
    const bad: ColumnDef<Rec>[] = [{ key: 'name', title: 'N', filterOperators: [{ key: 'x', label: 'x', test: () => { throw new Error('no'); } }] }];
    expect(filterRows(rows, bad, { filters: [{ colKey: 'name', operator: 'x' }] })).toEqual([]);
  });
});

describe('server-side request', () => {
  async function seen(filters: ColumnFilter[], compound?: ServerBlockRequest['compoundFilter']) {
    const requests: Array<Omit<ServerBlockRequest, never>> = [];
    const e = new GridEngine<Rec>({
      columns: cols,
      filters,
      compoundFilter: compound ?? null,
      serverSide: {
        blockSize: 10,
        getRows: async (r) => {
          requests.push(r);
          return { rows: [], totalRows: 0 };
        },
      },
    });
    await new Promise((r) => setTimeout(r, 20));
    return { e, requests };
  }
  it('keeps filters of one condition, and sends nothing extra, when nothing is compound', async () => {
    const { requests } = await seen([{ colKey: 'n', operator: 'gt', value: 1 }]);
    expect(requests[0].filters).toHaveLength(1);
    expect('compoundFilter' in requests[0]).toBe(false);
  });
  it('moves multi-condition filters into compoundFilter', async () => {
    const { requests } = await seen([
      { colKey: 'n', operator: 'gt', value: 1 },
      { colKey: 'n', operator: 'lt', value: 2, extraLogic: 'OR', extraConditions: [{ operator: 'gt', value: 8 }] },
    ]);
    expect(requests[0].filters).toHaveLength(1);
    expect(requests[0].compoundFilter).toEqual({
      logic: 'OR',
      conditions: [
        { colKey: 'n', operator: 'lt', value: 2 },
        { colKey: 'n', operator: 'gt', value: 8 },
      ],
    });
  });
  it('sends the compound filter, and a change refetches', async () => {
    const { e, requests } = await seen([], { logic: 'OR', conditions: [{ colKey: 'n', operator: 'gt', value: 1 }, { colKey: 'n', operator: 'lt', value: 0 }] });
    expect(requests[0].compoundFilter?.logic).toBe('OR');
    const before = requests.length;
    e.setCompoundFilter({ logic: 'AND', conditions: [{ colKey: 'n', operator: 'gt', value: 1 }] });
    await new Promise((r) => setTimeout(r, 20));
    expect(requests.length).toBeGreaterThan(before);
  });
});
