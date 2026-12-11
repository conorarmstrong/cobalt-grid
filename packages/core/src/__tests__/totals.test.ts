import { describe, it, expect, vi } from 'vitest';
import { GridEngine, createEnterprisePipelineHook, type ColumnDef } from '../index';

interface Sale {
  id: string;
  region: string;
  team: string;
  revenue: number;
  units: number;
}

const data: Sale[] = [
  { id: '1', region: 'EMEA', team: 'A', revenue: 100, units: 1 },
  { id: '2', region: 'AMER', team: 'A', revenue: 50, units: 2 },
  { id: '3', region: 'EMEA', team: 'B', revenue: 25, units: 3 },
  { id: '4', region: 'EMEA', team: 'A', revenue: 5, units: 4 },
];

const cols = (extra: Partial<ColumnDef<Sale>> = {}): ColumnDef<Sale>[] => [
  { key: 'region', title: 'Region' },
  { key: 'team', title: 'Team' },
  { key: 'revenue', title: 'Revenue', dataType: 'number', aggFunc: 'sum', ...extra },
  { key: 'units', title: 'Units', dataType: 'number', aggFunc: 'avg' },
];

function make(options: Record<string, unknown> = {}, columns = cols()) {
  const engine = new GridEngine<Sale>({ rows: data, columns, ...options });
  engine.registerPipelineHook(createEnterprisePipelineHook<Sale>());
  return engine;
}

const view = (e: GridEngine<Sale>) =>
  e.getState().visibleRows.map((r) => (r.total ? `T:${String(r.groupValue)}:${(r.data as Record<string, unknown>).revenue}` : r.kind === 'group' ? `G:${r.groupValue}` : r.id));

describe('group totals', () => {
  it('adds a totals row at the bottom of each open group', () => {
    const e = make({ grouping: { columns: ['region'], expandedGroups: {}, defaultExpanded: true }, groupTotals: 'bottom' });
    expect(view(e)).toEqual(['G:EMEA', '1', '3', '4', 'T:Total EMEA:130', 'G:AMER', '2', 'T:Total AMER:50']);
  });

  it('adds it at the top', () => {
    const e = make({ grouping: { columns: ['region'], expandedGroups: {}, defaultExpanded: true }, groupTotals: 'top' });
    expect(view(e).slice(0, 3)).toEqual(['G:EMEA', 'T:Total EMEA:130', '1']);
  });

  it('works at any depth and skips collapsed groups', () => {
    const e = make({
      grouping: { columns: ['region', 'team'], expandedGroups: { 'region=EMEA::B': false }, defaultExpanded: true },
      groupTotals: 'bottom',
    });
    expect(view(e)).toEqual([
      'G:EMEA',
      'G:A',
      '1',
      '4',
      'T:Total A:105',
      'G:B',
      'T:Total EMEA:130',
      'G:AMER',
      'G:A',
      '2',
      'T:Total A:50',
      'T:Total AMER:50',
    ]);
  });

  it('is a group row that cannot be edited, has no key to toggle, and carries aggregates', () => {
    const e = make({ grouping: { columns: ['region'], expandedGroups: {}, defaultExpanded: true }, groupTotals: 'bottom' });
    const t = e.getState().visibleRows.find((r) => r.total === 'group')!;
    expect(t.kind).toBe('group');
    expect(t.groupKey).toBeUndefined();
    expect((t.data as Record<string, unknown>).units).toBeCloseTo(8 / 3);
  });

  it('does not run an aggregate again for the totals row', () => {
    const fn = vi.fn((values: unknown[]) => values.length);
    const columns = cols({ aggFunc: fn });
    const without = make({ grouping: { columns: ['region'], expandedGroups: {}, defaultExpanded: true } }, columns);
    const base = fn.mock.calls.length;
    fn.mockClear();
    make({ grouping: { columns: ['region'], expandedGroups: {}, defaultExpanded: true }, groupTotals: 'bottom' }, columns);
    expect(fn.mock.calls.length).toBe(base);
    expect(without).toBeDefined();
  });

  it('can be switched on later, and leaves flat data alone', () => {
    const e = make();
    e.setTotals({ groupTotals: 'bottom' });
    expect(e.getState().visibleRows).toHaveLength(4);
    e.setGrouping({ columns: ['region'] });
    expect(e.getState().visibleRows.some((r) => r.total === 'group')).toBe(true);
    e.setTotals({ groupTotals: null });
    expect(e.getState().visibleRows.some((r) => r.total)).toBe(false);
  });

  it('does not change a grid that does not use it', () => {
    const e = make({ grouping: { columns: ['region'], expandedGroups: {}, defaultExpanded: true } });
    expect(e.getState().visibleRows.some((r) => r.total)).toBe(false);
    expect(e.getState().totals).toEqual({ groupTotals: null, grandTotal: null });
  });
});

describe('grand total', () => {
  it('pins a row at the bottom with no grouping, over the filtered rows', () => {
    const e = make({ grandTotal: 'bottom' });
    const s = e.getState();
    expect(s.visibleRows).toHaveLength(4);
    expect(s.pinnedBottomRows).toHaveLength(1);
    expect(s.pinnedBottomRows[0].total).toBe('grand');
    expect((s.pinnedBottomRows[0].data as Record<string, unknown>).revenue).toBe(180);
    e.setFilters([{ colKey: 'region', operator: 'equals', value: 'EMEA' }]);
    expect((e.getState().pinnedBottomRows[0].data as Record<string, unknown>).revenue).toBe(130);
    expect(e.getState().filteredRowCount).toBe(3);
  });

  it('pins at the top, beside rows the user pinned', () => {
    const e = make({ grandTotal: 'top', pinnedTopRows: [{ id: 'p', region: 'x', team: '', revenue: 1, units: 1 }] });
    expect(e.getState().pinnedTopRows.map((r) => r.id)).toEqual(['total::grand', 'p']);
    e.setPinnedTopRows([{ id: 'q', region: 'x', team: '', revenue: 1, units: 1 }]);
    expect(e.getState().pinnedTopRows.map((r) => r.id)).toEqual(['total::grand', 'q']);
    e.setTotals({ grandTotal: null });
    expect(e.getState().pinnedTopRows.map((r) => r.id)).toEqual(['q']);
  });

  it('covers every page, not the page shown', () => {
    const e = make({ grandTotal: 'bottom', pagination: { enabled: true, pageSize: 2, pageIndex: 0 } });
    expect(e.getState().visibleRows).toHaveLength(2);
    expect((e.getState().pinnedBottomRows[0].data as Record<string, unknown>).revenue).toBe(180);
  });

  it('works with grouping and does not count as a row', () => {
    const e = make({ grandTotal: 'bottom', groupTotals: 'bottom', grouping: { columns: ['region'], expandedGroups: {}, defaultExpanded: false } });
    const s = e.getState();
    expect(s.visibleRows.map((r) => r.kind)).toEqual(['group', 'group']);
    expect((s.pinnedBottomRows[0].data as Record<string, unknown>).revenue).toBe(180);
    expect(s.totalRowCount).toBe(4);
  });

  it('keeps the same row until the data changes, so toggling groups does not aggregate again', () => {
    const e = make({ grandTotal: 'bottom', grouping: { columns: ['region'], expandedGroups: {}, defaultExpanded: true } });
    const first = e.getState().pinnedBottomRows[0];
    e.toggleGroupExpanded('region=EMEA');
    expect(e.getState().pinnedBottomRows[0]).toBe(first);
    e.updateCell('1', 'revenue', 1000);
    expect((e.getState().pinnedBottomRows[0].data as Record<string, unknown>).revenue).toBe(1080);
  });

  it('is left out for tree data', () => {
    const e = make({ grandTotal: 'bottom', treeData: { enabled: true, getDataPath: (d: Sale) => [d.region, d.id] } });
    expect(e.getState().pinnedBottomRows).toHaveLength(0);
  });
});
