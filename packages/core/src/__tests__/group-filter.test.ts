import { describe, it, expect } from 'vitest';
import { GridEngine, createEnterprisePipelineHook, type ColumnDef } from '../index';

interface Rec {
  id: number;
  region: string;
  team: string;
  amount: number;
}

const columns: ColumnDef<Rec>[] = [
  { key: 'region', title: 'Region', dataType: 'text' },
  { key: 'team', title: 'Team', dataType: 'text' },
  { key: 'amount', title: 'Amount', dataType: 'number', aggFunc: 'sum' },
];

const rows: Rec[] = [
  { id: 1, region: 'South', team: 'a', amount: 5 },
  { id: 2, region: 'East', team: 'a', amount: 50 },
  { id: 3, region: 'North', team: 'b', amount: 20 },
  { id: 4, region: 'South', team: 'b', amount: 7 },
  { id: 5, region: 'East', team: 'b', amount: 1 },
];

function make(grouping: Record<string, unknown>, totals = false) {
  const engine = new GridEngine<Rec>({
    rows,
    columns,
    grouping: { columns: ['region'], expandedGroups: {}, ...grouping } as never,
    ...(totals ? { groupTotals: 'bottom' } : {}),
  } as never);
  engine.registerPipelineHook(createEnterprisePipelineHook<Rec>());
  return engine;
}
const groups = (e: GridEngine<Rec>) => e.getState().processedRows.filter((r) => r.kind === 'group' && !r.total).map((r) => String(r.groupValue));

describe('group filter', () => {
  it('keeps groups whose aggregate passes', () => {
    expect(groups(make({ groupFilter: [{ colKey: 'amount', operator: 'gt', value: 15 }] }))).toEqual(['East', 'North']);
  });

  it('drops the rows and totals of a failed group', () => {
    const e = make({ groupFilter: [{ colKey: 'amount', operator: 'lt', value: 15 }] }, true);
    const ids = e.getState().processedRows.map((r) => r.id);
    expect(groups(e)).toEqual(['South']);
    expect(ids.filter((i) => String(i).startsWith('total::'))).toEqual(['total::region=South']);
    expect(ids).not.toContain(2);
  });

  it('joins several conditions with AND and takes between', () => {
    const f = [{ colKey: 'amount', operator: 'between', value: 10, valueTo: 30 }, { colKey: 'amount', operator: 'notEquals', value: 20 }];
    expect(groups(make({ groupFilter: f }))).toEqual(['South']);
    expect(groups(make({ groupFilter: [f[0]] }))).toEqual(['South', 'North']);
  });

  it('uses another aggregate than the column has', () => {
    expect(groups(make({ groupFilter: [{ colKey: 'amount', aggFunc: 'count', operator: 'gte', value: 2 }] }))).toEqual(['South', 'East']);
    expect(groups(make({ groupFilter: [{ colKey: 'amount', aggFunc: 'max', operator: 'gte', value: 50 }] }))).toEqual(['East']);
  });

  it('applies to one level, and to nested groups', () => {
    const e = make({ columns: ['region', 'team'], groupFilter: [{ colKey: 'amount', operator: 'gte', value: 20, level: 1 }] });
    expect(groups(e)).toEqual(['South', 'East', 'a', 'North', 'b']);
    const all = make({ columns: ['region', 'team'], groupFilter: [{ colKey: 'amount', operator: 'gte', value: 20 }] });
    expect(groups(all)).toEqual(['East', 'a', 'North', 'b']);
  });

  it('takes a predicate and sees the filtered rows', () => {
    const e = make({ groupFilterFn: (g: { count: number }) => g.count > 1 });
    expect(groups(e)).toEqual(['South', 'East']);
    e.setFilters([{ colKey: 'team', operator: 'equals', value: 'a' }]);
    expect(groups(e)).toEqual([]);
  });

  it('ignores an unknown column and saves with the state', () => {
    expect(groups(make({ groupFilter: [{ colKey: 'nope', operator: 'gt', value: 1 }] }))).toHaveLength(3);
    const e = make({ groupFilter: [{ colKey: 'amount', operator: 'gt', value: 15 }] });
    const saved = JSON.parse(JSON.stringify(e.serializeState()));
    const other = make({});
    other.restoreState(saved);
    expect(groups(other)).toEqual(['East', 'North']);
    other.setGrouping({ groupFilter: undefined });
    expect(groups(other)).toHaveLength(3);
  });
});
