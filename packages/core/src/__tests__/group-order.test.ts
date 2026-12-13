import { describe, it, expect } from 'vitest';
import { GridEngine, createEnterprisePipelineHook, type ColumnDef } from '../index';

interface Rec {
  id: number;
  region: string | null;
  team: string | null;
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
  { id: 5, region: 'West', team: null, amount: 1 },
  { id: 6, region: null, team: 'a', amount: 3 },
];

function make(grouping: Record<string, unknown>, data: Rec[] = rows) {
  const engine = new GridEngine<Rec>({ rows: data, columns, grouping: { columns: ['region'], expandedGroups: {}, ...grouping } as never });
  engine.registerPipelineHook(createEnterprisePipelineHook<Rec>());
  return engine;
}

const labels = (e: GridEngine<Rec>) => e.getState().processedRows.filter((r) => r.kind === 'group').map((r) => String(r.groupValue));
const shape = (e: GridEngine<Rec>) => e.getState().processedRows.map((r) => (r.kind === 'group' ? `G:${r.groupValue}` : `R${r.id}@${r.depth}`));

describe('group order', () => {
  it('keeps the order the rows hold by default', () => {
    expect(labels(make({}))).toEqual(['South', 'East', 'North', 'West', '(Blank)']);
  });

  it('puts listed groups first, then the rest in row order', () => {
    expect(labels(make({ groupOrder: { region: ['North', 'South'] } }))).toEqual(['North', 'South', 'East', 'West', '(Blank)']);
  });

  it('keeps a manual order when rows change', () => {
    const e = make({ groupOrder: { region: ['West', 'East'] } });
    e.setRows([...rows, { id: 7, region: 'Arctic', team: 'a', amount: 1 }]);
    expect(labels(e)).toEqual(['West', 'East', 'South', 'North', '(Blank)', 'Arctic']);
    e.addRow({ id: 8, region: 'West', team: 'a', amount: 1 });
    expect(labels(e).slice(0, 2)).toEqual(['West', 'East']);
  });

  it('orders the rest with a comparator, using the aggregates', () => {
    const e = make({ groupComparator: (a: { aggregates: Record<string, unknown> }, b: { aggregates: Record<string, unknown> }) => Number(b.aggregates.amount) - Number(a.aggregates.amount) });
    expect(labels(e)).toEqual(['East', 'North', 'South', '(Blank)', 'West']);
  });

  it('lets a manual order win over the comparator', () => {
    const e = make({ groupOrder: { region: ['West'] }, groupComparator: (a: { label: string }, b: { label: string }) => a.label.localeCompare(b.label) });
    expect(labels(e)).toEqual(['West', '(Blank)', 'East', 'North', 'South']);
  });

  it('orders each level by its own column', () => {
    const e = make({ columns: ['region', 'team'], groupOrder: { team: ['b', 'a'] }, defaultExpanded: true });
    const south = e.getState().processedRows.filter((r) => r.kind === 'group' && String(r.groupKey).startsWith('region=South::'));
    expect(south.map((r) => r.groupValue)).toEqual(['b', 'a']);
  });

  it('sets and clears an order through the engine', () => {
    const e = make({});
    e.setGroupOrder('region', ['West']);
    expect(labels(e)[0]).toBe('West');
    expect(e.getState().grouping.groupOrder).toEqual({ region: ['West'] });
    e.setGroupOrder('region', null);
    expect(e.getState().grouping.groupOrder).toBeUndefined();
    expect(labels(e)[0]).toBe('South');
  });

  it('saves and restores the order, and drops a bad one', () => {
    const e = make({ groupOrder: { region: ['North'] } });
    const saved = JSON.parse(JSON.stringify(e.serializeState()));
    expect(saved.grouping.groupOrder).toEqual({ region: ['North'] });
    const f = make({});
    f.restoreState(saved);
    expect(labels(f)[0]).toBe('North');
    const g = make({});
    const report = g.restoreState({ ...saved, grouping: { ...saved.grouping, groupOrder: { region: [1] } } });
    expect(JSON.stringify(report)).toContain('groupOrder');
    expect(labels(g)[0]).toBe('South');
  });
});

describe('uneven groups', () => {
  it('draws a group of one row as the row', () => {
    const e = make({ hideSingleRowGroups: true });
    expect(shape(e)).toEqual(['G:South', 'R1@1', 'R4@1', 'R2@0', 'R3@0', 'R5@0', 'R6@0']);
  });

  it('flattens single-row groups at any level', () => {
    const e = make({ columns: ['region', 'team'], hideSingleRowGroups: true });
    expect(shape(e)).toEqual(['G:South', 'R1@1', 'R4@1', 'R2@0', 'R3@0', 'R5@0', 'R6@0']);
  });

  it('puts rows with no value at the shallower level, after the groups', () => {
    const e = make({ columns: ['region', 'team'], allowUnbalancedGroups: true });
    const s = shape(e);
    expect(s).not.toContain('G:(Blank)');
    const west = s.indexOf('G:West');
    expect(s[west + 1]).toBe('R5@1');
    expect(s[s.length - 1]).toBe('R6@0');
  });

  it('keeps the blank group by default', () => {
    expect(labels(make({ columns: ['region', 'team'] }))).toContain('(Blank)');
  });
});
