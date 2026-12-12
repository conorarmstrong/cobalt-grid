import { describe, it, expect } from 'vitest';
import { GridEngine, createEnterprisePipelineHook, type ColumnDef } from '../index';

type Rec = Record<string, unknown>;
const cols: ColumnDef<Rec>[] = [{ key: 'name', title: 'Name' }];

describe('bug 1: capped group selection deselects', () => {
  const rows = [1, 2, 3, 4].map((i) => ({ id: String(i), region: 'EMEA' }));
  function make() {
    const e = new GridEngine<Rec>({
      rows,
      columns: [{ key: 'region', title: 'Region' }],
      groupSelectsChildren: true,
      maxSelectedRows: 2,
      grouping: { columns: ['region'], expandedGroups: {}, defaultExpanded: true },
    });
    e.registerPipelineHook(createEnterprisePipelineHook<Rec>());
    return e;
  }
  it('second toggle clears, and a blocked toggle does not emit', () => {
    const e = make();
    const g = () => e.getState().processedRows.find((r) => r.groupKey === 'region=EMEA')!;
    e.toggleGroupSelection(g());
    expect(e.getState().selectedRowIds.size).toBe(2);
    e.toggleGroupSelection(g());
    expect(e.getState().selectedRowIds.size).toBe(0);
    // forced select at the limit changes nothing and does not emit
    e.toggleGroupSelection(g());
    let n = 0;
    e.subscribe(() => n++);
    e.toggleGroupSelection(g(), true);
    expect(n).toBe(0);
  });
});

describe('bugs 2 and 11: auto row ids never collide', () => {
  it('setRows with nested tree', () => {
    const e = new GridEngine<Rec>({ rows: [], columns: cols, treeData: { enabled: true, childrenField: 'children' } });
    e.setRows([{ name: 'Root', children: [{ name: 'C1' }, { name: 'C2' }] }]);
    e.addRow({ name: 'New' });
    const ids = e.getState().rawRows.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it('setTreeData after removals', () => {
    const rows: Rec[] = Array.from({ length: 10 }, (_, i) => ({ name: `n${i}`, ...(i === 9 ? { children: [{ name: 'C1' }] } : {}) }));
    const e = new GridEngine<Rec>({ rows, columns: cols });
    e.removeRows(['row-0', 'row-1', 'row-2', 'row-3', 'row-4', 'row-5', 'row-6', 'row-7']);
    e.setTreeData({ enabled: true, childrenField: 'children' });
    e.addRow({ name: 'New' });
    const ids = e.getState().rawRows.map((r) => r.id);
    expect(ids).toHaveLength(4);
    expect(new Set(ids).size).toBe(4);
  });
});

describe('bug 13: replaceRowId migrates children and hidden rows', () => {
  it('nested tree children follow the new id', () => {
    const e = new GridEngine<Rec>({
      rows: [{ id: 'tmp-1', name: 'P', children: [{ id: 'k', name: 'K' }] }],
      columns: cols,
      treeData: { enabled: true, childrenField: 'children' },
    });
    e.replaceRowId('tmp-1', 'srv-1');
    expect(e.getState().rawRows.find((r) => r.id === 'k')!.parentId).toBe('srv-1');
  });
  it('hidden rows stay hidden', () => {
    const e = new GridEngine<Rec>({ rows: [{ id: 'tmp-1', name: 'a' }, { id: 'b', name: 'b' }], columns: cols });
    e.hideRows(['tmp-1']);
    e.replaceRowId('tmp-1', 'srv-1');
    expect(e.getState().visibleRows.map((r) => r.id)).toEqual(['b']);
    expect(e.getState().hiddenRowIds.has('srv-1')).toBe(true);
    expect(e.getState().hiddenRowIds.has('tmp-1')).toBe(false);
  });
});

describe('bug 17: restoreState keeps auto columns', () => {
  it('infers columns after applyState', () => {
    const e = new GridEngine<Rec>({ rows: [] });
    e.restoreState(e.serializeState());
    e.setRows([{ id: 1, name: 'Alice' }]);
    expect(e.getState().columns.length).toBeGreaterThan(0);
  });
});

describe('bugs 22 and 23: deferred order follows tree filterMode', () => {
  const rows = [
    { id: 'p', parent: null, name: 'match' },
    { id: 'c', parent: 'p', name: 'other' },
    { id: 'x', parent: null, name: 'zzz' },
  ];
  function make(filterMode: 'strict' | 'includeParents' | 'includeChildren') {
    const e = new GridEngine<Rec>({
      rows,
      columns: cols,
      deferReordering: true,
      treeData: { enabled: true, idField: 'id', parentIdField: 'parent', filterMode },
    });
    e.registerPipelineHook(createEnterprisePipelineHook<Rec>());
    e.setColumnFilter({ colKey: 'name', operator: 'equals', value: 'other' });
    return e;
  }
  const ids = (e: GridEngine<Rec>) => e.getState().processedRows.map((r) => String(r.id));
  it('22: changing filterMode releases the hold', () => {
    const e = make('strict');
    expect(ids(e)).toEqual(['c']);
    e.updateCell('x', 'name', 'zzz2');
    e.setTreeData({ filterMode: 'includeParents' });
    expect(ids(e)).toEqual(['p', 'c']);
  });
  it('23: rows added during a hold honour filterMode', () => {
    const e = make('includeChildren');
    e.setColumnFilter({ colKey: 'name', operator: 'equals', value: 'match' });
    e.updateCell('x', 'name', 'zzz2');
    e.addRow({ id: 'c2', parent: 'p', name: 'other2' });
    expect(ids(e)).toContain('c2');
  });
});

describe('review fix: setColumns([]) returns to inferred columns', () => {
  it('infers columns from the rows after explicit columns are cleared', () => {
    const e = new GridEngine<Rec>({ rows: [{ id: '1', name: 'A', age: 3 }], columns: cols });
    e.setColumns([]);
    expect(e.getState().columns.map((c) => c.key)).toEqual(expect.arrayContaining(['name', 'age']));
    e.setRows([{ id: '2', name: 'B', age: 4, city: 'X' }]);
    expect(e.getState().columns.map((c) => c.key)).toContain('name');
  });
});

