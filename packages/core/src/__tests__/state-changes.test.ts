import { describe, expect, it } from 'vitest';
import { createEnterprisePipelineHook } from '../enterprise-engine.js';
import { GridEngine } from '../grid-engine.js';
import { columnFilterChanges, groupSnapshot, groupToggles } from '../internal/state-changes.js';
import type { ColumnFilter } from '../types.js';

const columns = [
  { key: 'team', title: 'Team' },
  { key: 'name', title: 'Name' },
];
const rows = [
  { id: 1, team: 'red', name: 'a' },
  { id: 2, team: 'blue', name: 'b' },
];

describe('groupToggles', () => {
  it('names the group that was closed, with its level', () => {
    const engine = new GridEngine({ columns, rows, grouping: { columns: ['team', 'name'], expandedGroups: {}, defaultExpanded: true } });
    engine.registerPipelineHook(createEnterprisePipelineHook());
    const before = groupSnapshot(engine.getState());
    const key = engine.getState().visibleRows.find((r) => r.kind === 'group' && r.depth === 1)?.groupKey as string;
    engine.toggleGroupExpanded(key);
    expect(groupToggles(before, groupSnapshot(engine.getState()))).toEqual([{ groupKey: key, level: 1, open: false }]);
    const closed = groupSnapshot(engine.getState());
    engine.toggleGroupExpanded(key);
    expect(groupToggles(closed, groupSnapshot(engine.getState()))).toEqual([{ groupKey: key, level: 1, open: true }]);
  });

  it('reports every group that expandToLevel closes while still on show', () => {
    const engine = new GridEngine({ columns, rows, grouping: { columns: ['team', 'name'], expandedGroups: {}, defaultExpanded: true } });
    engine.registerPipelineHook(createEnterprisePipelineHook());
    const before = groupSnapshot(engine.getState());
    engine.expandToLevel(1);
    const got = groupToggles(before, groupSnapshot(engine.getState()));
    // The two top groups stay open. The two inner groups were open and now close.
    expect(got.map((g) => [g.level, g.open])).toEqual([
      [1, false],
      [1, false],
    ]);
    const open = groupSnapshot(engine.getState());
    engine.expandToLevel(0);
    expect(groupToggles(open, groupSnapshot(engine.getState())).map((g) => [g.level, g.open])).toEqual([
      [0, false],
      [0, false],
    ]);
  });

  it('reports a tree node by its row id', () => {
    const data = [
      { id: 1, parentId: null, team: 'a' },
      { id: 2, parentId: 1, team: 'b' },
    ];
    const engine = new GridEngine({ columns, rows: data, treeData: { enabled: true, parentIdField: 'parentId', defaultExpanded: true } });
    engine.registerPipelineHook(createEnterprisePipelineHook());
    const before = groupSnapshot(engine.getState());
    engine.toggleTreeNodeExpanded('1');
    expect(groupToggles(before, groupSnapshot(engine.getState()))).toEqual([{ groupKey: '1', level: 0, open: false }]);
  });

  it('reports nothing when the grouping columns change', () => {
    const engine = new GridEngine({ columns, rows, grouping: { columns: ['team'], expandedGroups: {}, defaultExpanded: true } });
    engine.registerPipelineHook(createEnterprisePipelineHook());
    const before = groupSnapshot(engine.getState());
    engine.setGrouping({ columns: ['name'], expandedGroups: {} });
    expect(groupToggles(before, groupSnapshot(engine.getState()))).toEqual([]);
  });

  it('reports nothing for a toggle that leaves the group as it was', () => {
    const engine = new GridEngine({ columns, rows, grouping: { columns: ['team'], expandedGroups: {}, defaultExpanded: true } });
    engine.registerPipelineHook(createEnterprisePipelineHook());
    const before = groupSnapshot(engine.getState());
    engine.setGrouping({ expandedGroups: { 'team=red': true } });
    expect(groupToggles(before, groupSnapshot(engine.getState()))).toEqual([]);
  });
});

describe('groupSnapshot', () => {
  it('skips rows that are not loaded yet, which are holes in a server-side grid', () => {
    const rows = new Array(5);
    rows[1] = { id: 'g', kind: 'group', groupKey: 'g', isExpanded: true, depth: 0 };
    const snap = groupSnapshot({ grouping: { columns: ['a'] }, treeData: { enabled: false }, visibleRows: rows } as never);
    expect([...snap]).toEqual([['g', { open: true, level: 0 }]]);
  });
});

describe('columnFilterChanges', () => {
  const a: ColumnFilter = { colKey: 'team', operator: 'equals', value: 'red' };
  const b: ColumnFilter = { colKey: 'name', operator: 'equals', value: 'a' };
  it('lists set, changed and cleared columns, and skips the untouched', () => {
    const a2: ColumnFilter = { ...a, value: 'blue' };
    expect(columnFilterChanges([], [a])).toEqual([{ colKey: 'team', filter: a }]);
    expect(columnFilterChanges([a, b], [a2, b])).toEqual([{ colKey: 'team', filter: a2 }]);
    expect(columnFilterChanges([a, b], [b])).toEqual([{ colKey: 'team', filter: null }]);
    const same = [a, b];
    expect(columnFilterChanges(same, same)).toEqual([]);
  });
});
