import { describe, it, expect } from 'vitest';
import { GridEngine, createEnterprisePipelineHook, type ColumnDef } from '../index';

interface Sale {
  id: string;
  region: string;
  team: string;
  revenue: number;
}

const data: Sale[] = [
  { id: '1', region: 'EMEA', team: 'A', revenue: 100 },
  { id: '2', region: 'AMER', team: 'A', revenue: 50 },
  { id: '3', region: 'EMEA', team: 'B', revenue: 25 },
];
const columns: ColumnDef<Sale>[] = [
  { key: 'region', title: 'Region' },
  { key: 'team', title: 'Team' },
  { key: 'revenue', title: 'Revenue', dataType: 'number', aggFunc: 'sum' },
];

function make(options: Record<string, unknown>) {
  const engine = new GridEngine<Sale>({ rows: data, columns, ...options });
  engine.registerPipelineHook(createEnterprisePipelineHook<Sale>());
  return engine;
}
const view = (e: GridEngine<Sale>) => e.getState().visibleRows.map((r) => (r.kind === 'group' ? `G:${String(r.groupValue)}` : r.id));

describe('expandAll, collapseAll and expandToLevel', () => {
  const grouping = { columns: ['region', 'team'], expandedGroups: {}, defaultExpanded: true };

  it('collapses every group, then opens them all again', () => {
    const e = make({ grouping });
    e.collapseAll();
    expect(view(e)).toEqual(['G:EMEA', 'G:AMER']);
    e.expandAll();
    expect(view(e)).toEqual(['G:EMEA', 'G:A', '1', 'G:B', '3', 'G:AMER', 'G:A', '2']);
  });

  it('opens to a level', () => {
    const e = make({ grouping });
    e.expandToLevel(1);
    expect(view(e)).toEqual(['G:EMEA', 'G:A', 'G:B', 'G:AMER', 'G:A']);
    e.expandToLevel(2);
    expect(view(e)).toHaveLength(8);
  });

  it('forgets groups the user opened or closed before', () => {
    const e = make({ grouping });
    e.toggleGroupExpanded('region=EMEA');
    e.expandToLevel(1);
    expect(view(e)[1]).toBe('G:A');
  });

  it('lets a group opened after the call keep its own setting', () => {
    const e = make({ grouping });
    e.collapseAll();
    e.toggleGroupExpanded('region=AMER');
    expect(view(e)).toEqual(['G:EMEA', 'G:AMER', 'G:A']);
  });

  it('survives saving and restoring the state', () => {
    const e = make({ grouping });
    e.expandToLevel(1);
    const saved = e.serializeState();
    const f = make({ grouping });
    f.restoreState(saved);
    expect(view(f)).toEqual(view(e));
  });

  it('ignores a level that is not a number', () => {
    const e = make({ grouping });
    e.expandToLevel(NaN);
    expect(view(e)).toHaveLength(8);
  });

  it('works on tree data', () => {
    const rows = [
      { id: 'a', name: 'a', parent: '' },
      { id: 'b', name: 'b', parent: 'a' },
      { id: 'c', name: 'c', parent: 'b' },
    ];
    const e = new GridEngine<(typeof rows)[number]>({
      rows,
      columns: [{ key: 'name', title: 'Name' }],
      treeData: { enabled: true, idField: 'id', parentIdField: 'parent' },
    });
    e.registerPipelineHook(createEnterprisePipelineHook());
    const ids = () => e.getState().visibleRows.map((r) => r.id);
    expect(ids()).toEqual(['a', 'b', 'c']);
    e.collapseAll();
    expect(ids()).toEqual(['a']);
    e.expandToLevel(1);
    expect(ids()).toEqual(['a', 'b']);
    e.expandAll();
    expect(ids()).toEqual(['a', 'b', 'c']);
  });
});
