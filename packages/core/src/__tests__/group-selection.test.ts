import { describe, it, expect } from 'vitest';
import { GridEngine, createEnterprisePipelineHook, type ColumnDef } from '../index';

interface Rec {
  id: string;
  region: string;
  team: string;
  parent?: string;
}
const data: Rec[] = [
  { id: '1', region: 'EMEA', team: 'A' },
  { id: '2', region: 'AMER', team: 'A' },
  { id: '3', region: 'EMEA', team: 'B' },
  { id: '4', region: 'EMEA', team: 'A' },
];
const columns: ColumnDef<Rec>[] = [
  { key: 'region', title: 'Region' },
  { key: 'team', title: 'Team' },
];

function make(options: Record<string, unknown> = {}) {
  const e = new GridEngine<Rec>({
    rows: data,
    columns,
    groupSelectsChildren: true,
    grouping: { columns: ['region', 'team'], expandedGroups: {}, defaultExpanded: true },
    ...options,
  });
  e.registerPipelineHook(createEnterprisePipelineHook<Rec>());
  return e;
}
const group = (e: GridEngine<Rec>, key: string) => e.getState().processedRows.find((r) => r.groupKey === key)!;
const ids = (e: GridEngine<Rec>) => [...e.getState().selectedRowIds].sort();

describe('groupSelectsChildren', () => {
  it('selects every row under a group, and reads all, some and none', () => {
    const e = make();
    const emea = group(e, 'region=EMEA');
    expect(e.getGroupSelection(emea)).toBe('none');
    expect(e.toggleGroupSelection(emea)).toBe(true);
    expect(ids(e)).toEqual(['1', '3', '4']);
    expect(e.getGroupSelection(emea)).toBe('all');
    expect(e.getGroupSelection(group(e, 'region=EMEA::A'))).toBe('all');
    expect(e.getGroupSelection(group(e, 'region=AMER'))).toBe('none');
    e.toggleRowSelection('3', false);
    expect(e.getGroupSelection(group(e, 'region=EMEA'))).toBe('some');
    expect(e.getGroupSelection(group(e, 'region=EMEA::B'))).toBe('none');
  });

  it('clears the rows when they are all selected, and selects the rest when some are', () => {
    const e = make();
    e.toggleRowSelection('1', true);
    e.toggleGroupSelection(group(e, 'region=EMEA'));
    expect(ids(e)).toEqual(['1', '3', '4']);
    e.toggleGroupSelection(group(e, 'region=EMEA'));
    expect(ids(e)).toEqual([]);
  });

  it('counts the rows of a collapsed group', () => {
    const e = make();
    e.toggleGroupExpanded('region=EMEA');
    expect(e.getState().visibleRows).toHaveLength(2 + 1 + 1);
    e.toggleGroupSelection(group(e, 'region=EMEA'));
    expect(ids(e)).toEqual(['1', '3', '4']);
  });

  it('leaves out rows isRowSelectable refuses', () => {
    const e = make({ isRowSelectable: (r: { id: unknown }) => r.id !== '3' });
    e.toggleGroupSelection(group(e, 'region=EMEA'));
    expect(ids(e)).toEqual(['1', '4']);
    expect(e.getGroupSelection(group(e, 'region=EMEA'))).toBe('all');
  });

  it('follows the filters', () => {
    const e = make();
    e.setQuickSearch('B');
    e.toggleGroupSelection(group(e, 'region=EMEA'));
    expect(ids(e)).toEqual(['3']);
  });

  it('does nothing when off, in single mode, or for a data row', () => {
    const off = make({ groupSelectsChildren: false });
    expect(off.getGroupSelection(group(off, 'region=EMEA'))).toBeNull();
    expect(off.toggleGroupSelection(group(off, 'region=EMEA'))).toBe(false);
    const single = make({ selectionMode: 'single' });
    expect(single.toggleGroupSelection(group(single, 'region=EMEA'))).toBe(false);
    const e = make();
    expect(e.toggleGroupSelection(e.getState().processedRows.find((r) => r.kind !== 'group')!)).toBe(false);
  });

  it('selects a tree parent with its descendants', () => {
    const rows: Rec[] = [
      { id: 'a', region: 'a', team: '', parent: '' },
      { id: 'b', region: 'b', team: '', parent: 'a' },
      { id: 'c', region: 'c', team: '', parent: 'b' },
      { id: 'd', region: 'd', team: '', parent: 'a' },
      { id: 'e', region: 'e', team: '', parent: '' },
    ];
    const e = new GridEngine<Rec>({
      rows,
      columns,
      groupSelectsChildren: true,
      treeData: { enabled: true, idField: 'id', parentIdField: 'parent' },
    });
    e.registerPipelineHook(createEnterprisePipelineHook<Rec>());
    e.collapseAll();
    const a = e.getState().processedRows[0];
    expect(e.toggleGroupSelection(a)).toBe(true);
    expect(ids(e)).toEqual(['a', 'b', 'c', 'd']);
    expect(e.getGroupSelection(a)).toBe('all');
    e.toggleRowSelection('d', false);
    expect(e.getGroupSelection(a)).toBe('some');
    e.expandAll();
    const b = e.getState().processedRows.find((r) => r.id === 'b')!;
    expect(e.getGroupSelection(b)).toBe('all');
  });
});

describe('getGroupRows', () => {
  it('gives the rows under a group, nested too, whether it is open or closed', () => {
    const e = make({ grouping: { columns: ['region', 'team'], expandedGroups: {}, defaultExpanded: false } });
    const ids = (key: string) => e.getGroupRows(group(e, key)).map((r) => r.id);
    expect(ids('region=EMEA')).toEqual(['1', '4', '3']);
    expect(ids('region=AMER')).toEqual(['2']);
  });

  it('is empty for a data row and for a row that is not a group', () => {
    const e = make({ grouping: { columns: ['region'], expandedGroups: {}, defaultExpanded: true } });
    const leaf = e.getState().processedRows.find((r) => r.kind !== 'group')!;
    expect(e.getGroupRows(leaf)).toEqual([]);
  });
});
