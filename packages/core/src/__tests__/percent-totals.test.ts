import { describe, it, expect } from 'vitest';
import { GridEngine, createEnterprisePipelineHook, type ColumnDef } from '../index';

interface R {
  id: string;
  region: string;
  team: string;
  amount: number;
}
const rows: R[] = [
  { id: '1', region: 'EMEA', team: 'A', amount: 100 },
  { id: '2', region: 'EMEA', team: 'B', amount: 100 },
  { id: '3', region: 'AMER', team: 'A', amount: 200 },
  { id: '4', region: 'AMER', team: 'A', amount: 100 },
];

function make(totalAs: ColumnDef<R>['totalAs'], extra: Record<string, unknown> = {}) {
  const columns: ColumnDef<R>[] = [
    { key: 'region', title: 'Region' },
    { key: 'team', title: 'Team' },
    { key: 'amount', title: 'Amount', dataType: 'number', aggFunc: 'sum', totalAs, locale: 'en-GB' },
  ];
  const e = new GridEngine<R>({
    rows,
    columns,
    grouping: { columns: ['region', 'team'], expandedGroups: {}, defaultExpanded: true },
    ...extra,
  });
  e.registerPipelineHook(createEnterprisePipelineHook<R>());
  return e;
}
const groups = (e: GridEngine<R>) =>
  e.getState().visibleRows.filter((r) => r.kind === 'group' && !r.total).map((r) => `${String(r.groupValue)}=${String((r.data as unknown as R).amount)}`);

describe('totalAs', () => {
  it('shows each group as a share of every row', () => {
    expect(groups(make('percentOfTotal'))).toEqual(['EMEA=40%', 'A=20%', 'B=20%', 'AMER=60%', 'A=60%']);
  });
  it('shows each group as a share of the group it sits in', () => {
    expect(groups(make('percentOfParent'))).toEqual(['EMEA=40%', 'A=50%', 'B=50%', 'AMER=60%', 'A=100%']);
  });
  it('is unchanged when the column does not ask', () => {
    expect(groups(make(undefined))).toEqual(['EMEA=200', 'A=100', 'B=100', 'AMER=300', 'A=300']);
  });
  it('compares with the filtered rows, and gives null for a whole of zero', () => {
    const e = make('percentOfTotal');
    e.setQuickSearch('AMER');
    expect(groups(e)).toEqual(['AMER=100%', 'A=100%']);
    const zero = new GridEngine<R>({
      rows: [{ id: 'z', region: 'x', team: 'y', amount: 0 }],
      columns: [{ key: 'region', title: 'R' }, { key: 'amount', title: 'A', dataType: 'number', aggFunc: 'sum', totalAs: 'percentOfTotal' }],
      grouping: { columns: ['region'], expandedGroups: {}, defaultExpanded: true },
    });
    zero.registerPipelineHook(createEnterprisePipelineHook<R>());
    expect((zero.getState().visibleRows[0].data as unknown as R).amount).toBeNull();
  });
  it('shows on a group totals row too', () => {
    const e = make('percentOfTotal', { groupTotals: 'bottom' });
    const total = e.getState().visibleRows.find((r) => r.total === 'group')!;
    expect((total.data as unknown as R).amount).toBe('20%');
  });
});
