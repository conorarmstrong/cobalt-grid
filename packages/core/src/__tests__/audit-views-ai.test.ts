import { describe, it, expect } from 'vitest';
import { GridEngine, PluginManager, applyNaturalLanguageQuery, type ColumnDef } from '../index';

interface R {
  id: string;
  rank: number;
  group: string;
  orderDate: number;
}

const cols: ColumnDef<R>[] = [
  { key: 'rank', title: 'Rank', dataType: 'number' },
  { key: 'group', title: 'Group' },
  { key: 'orderDate', title: 'Order Date', dataType: 'number' },
];
const rows: R[] = [1, 3, 6, 8].map((n) => ({ id: String(n), rank: n, group: 'g' + n, orderDate: n }));
const make = () => new GridEngine<R>({ rows, columns: cols });

describe('audit: natural language filters on command-word columns', () => {
  it('filters Rank > 5', () => {
    const e = make();
    const r = applyNaturalLanguageQuery(e, 'Rank > 5');
    expect(r.type).toBe('filter');
    expect(e.getState().visibleRows.length).toBe(2);
  });
  it('filters Order Date > 6', () => {
    const e = make();
    const r = applyNaturalLanguageQuery(e, 'Order Date > 6');
    expect(r.type).toBe('filter');
    expect(e.getState().visibleRows.length).toBe(1);
  });
  it('filters on a Group column', () => {
    const e = make();
    const r = applyNaturalLanguageQuery(e, 'Group = g3');
    expect(r.type).toBe('filter');
    expect(e.getState().visibleRows.length).toBe(1);
  });
  it('still sorts by rank', () => {
    const e = make();
    const r = applyNaturalLanguageQuery(e, 'sort by rank desc');
    expect(r.type).toBe('sort');
  });
});

describe('audit: PluginManager hook failure', () => {
  it('does not leak a throwing pipeline hook', () => {
    const e = make();
    const pm = new PluginManager(e);
    expect(() =>
      pm.register({
        name: 'bad',
        pipelineHook: {
          transformRows: () => {
            throw new Error('boom');
          },
        },
      })
    ).toThrow('boom');
    expect(pm.list()).toEqual([]);
    expect(() => e.setQuickSearch('x')).not.toThrow();
  });
});

describe('audit: NL clear limit', () => {
  it('leaves user pagination alone when no NL limit was applied', () => {
    const e = new GridEngine<R>({
      rows,
      columns: cols,
      pagination: { enabled: true, pageSize: 2, pageIndex: 1 },
    } as never);
    applyNaturalLanguageQuery(e, 'clear limit');
    expect(e.getState().pagination).toMatchObject({ enabled: true, pageSize: 2, pageIndex: 1 });
  });
});
