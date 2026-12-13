import { describe, it, expect, vi } from 'vitest';
import { GridEngine, createEnterprisePipelineHook, type ColumnDef, type TreeDataConfig } from '../index';

interface Node {
  id: string;
  parent?: string | null;
  name: string;
  kids?: Node[];
  path?: string[];
}

const columns: ColumnDef<Node>[] = [{ key: 'name', title: 'Name', dataType: 'text' }];

function make(rows: Node[], treeData: Partial<TreeDataConfig<Node>>) {
  const engine = new GridEngine<Node>({ rows, columns, treeData: { enabled: true, ...treeData } as TreeDataConfig<Node> });
  engine.registerPipelineHook(createEnterprisePipelineHook<Node>());
  return engine;
}
const ids = (e: GridEngine<Node>) => e.getState().processedRows.map((r) => String(r.id));
const flush = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

const flat: Node[] = [
  { id: 'a', parent: null, name: 'a' },
  { id: 'a1', parent: 'a', name: 'a1' },
  { id: 'a2', parent: 'a', name: 'a2' },
  { id: 'b', parent: null, name: 'b' },
  { id: 'b1', parent: 'b', name: 'b1' },
  { id: 'c', parent: null, name: 'c' },
];

describe('tree accordion', () => {
  it('closes the nodes beside the one that opens', () => {
    const e = make(flat, { parentIdField: 'parent', accordion: true, defaultExpanded: false });
    e.toggleTreeNodeExpanded('a');
    expect(ids(e)).toEqual(['a', 'a1', 'a2', 'b', 'c']);
    e.toggleTreeNodeExpanded('b');
    expect(ids(e)).toEqual(['a', 'b', 'b1', 'c']);
  });

  it('leaves other levels alone', () => {
    const rows: Node[] = [
      { id: 'a', parent: null, name: 'a' },
      { id: 'a1', parent: 'a', name: 'a1' },
      { id: 'a1x', parent: 'a1', name: 'a1x' },
      { id: 'b', parent: null, name: 'b' },
      { id: 'b1', parent: 'b', name: 'b1' },
    ];
    const e = make(rows, { parentIdField: 'parent', accordion: true, defaultExpanded: false });
    e.toggleTreeNodeExpanded('a');
    e.toggleTreeNodeExpanded('a1');
    expect(ids(e)).toEqual(['a', 'a1', 'a1x', 'b']);
    e.toggleTreeNodeExpanded('b');
    expect(ids(e)).toEqual(['a', 'b', 'b1']);
  });

  it('is off by default', () => {
    const e = make(flat, { parentIdField: 'parent', defaultExpanded: false });
    e.toggleTreeNodeExpanded('a');
    e.toggleTreeNodeExpanded('b');
    expect(ids(e)).toEqual(['a', 'a1', 'a2', 'b', 'b1', 'c']);
  });

  it('works for path trees', () => {
    const rows: Node[] = [
      { id: '1', name: 'a1', path: ['a', 'a1'] },
      { id: '2', name: 'b1', path: ['b', 'b1'] },
    ];
    const e = make(rows, { getDataPath: (d) => d.path!, accordion: true, defaultExpanded: false });
    e.toggleTreeNodeExpanded('tree::a');
    e.toggleTreeNodeExpanded('tree::b');
    expect(ids(e)).toEqual(['tree::a', 'tree::b', '2']);
  });
});

describe('folders first', () => {
  const mixed: Node[] = [
    { id: 'x', parent: null, name: 'x leaf' },
    { id: 'f', parent: null, name: 'f folder' },
    { id: 'f1', parent: 'f', name: 'f1' },
    { id: 'y', parent: 'f', name: 'y leaf' },
    { id: 'g', parent: 'f', name: 'g folder' },
    { id: 'g1', parent: 'g', name: 'g1' },
  ];

  it('puts parents before leaves at every level, keeping the order inside each part', () => {
    expect(ids(make(mixed, { parentIdField: 'parent' }))).toEqual(['x', 'f', 'f1', 'y', 'g', 'g1']);
    expect(ids(make(mixed, { parentIdField: 'parent', foldersFirst: true }))).toEqual(['f', 'g', 'g1', 'f1', 'y', 'x']);
  });

  it('works for path trees', () => {
    const rows: Node[] = [
      { id: '1', name: 'leaf', path: ['leaf'] },
      { id: '2', name: 'k', path: ['dir', 'k'] },
    ];
    const e = make(rows, { getDataPath: (d) => d.path!, foldersFirst: true });
    expect(ids(e)).toEqual(['tree::dir', '2', '1']);
  });
});

describe('lazy tree children', () => {
  const roots: Node[] = [
    { id: 'a', parent: null, name: 'a' },
    { id: 'b', parent: null, name: 'b' },
  ];

  it('shows an opener, loads on open and keeps the rows', async () => {
    const getChildren = vi.fn(async (p: { id: string | number }) => [{ id: `${p.id}1`, name: 'kid' }, { id: `${p.id}2`, name: 'kid2' }]);
    const e = make(roots, { parentIdField: 'parent', getChildren });
    const a = e.getState().processedRows[0];
    expect(a.hasChildren).toBe(true);
    expect(a.isExpanded).toBe(false);
    e.toggleTreeNodeExpanded('a');
    expect(e.getTreeChildrenState('a').status).toBe('loading');
    expect(e.getState().processedRows[0].loadingChildren).toBe(true);
    await flush();
    expect(getChildren).toHaveBeenCalledTimes(1);
    expect(getChildren.mock.calls[0][0].id).toBe('a');
    expect(ids(e)).toEqual(['a', 'a1', 'a2', 'b']);
    expect(e.getTreeChildrenState('a').status).toBe('loaded');
    expect(e.getState().processedRows[1].parentId).toBe('a');
    expect((e.getState().processedRows[1].data as Node).parent).toBe('a');
    // Closing and opening again uses the cache
    e.toggleTreeNodeExpanded('a');
    e.toggleTreeNodeExpanded('a');
    await flush();
    expect(getChildren).toHaveBeenCalledTimes(1);
  });

  it('names loaded rows with a custom getRowId, then idField, then id', async () => {
    const rows: Node[] = [
      { id: 'a', parent: null, name: 'a' },
      { id: 'b', parent: null, name: 'b' },
    ];
    const getChildren = async (p: { id: string | number }) => [{ id: 'same', name: `${p.id}-kid` }];
    const e = new GridEngine<Node>({
      rows,
      columns,
      getRowId: (d) => (d.id === 'same' ? `loaded:${d.name}` : d.id),
      treeData: { enabled: true, parentIdField: 'parent', getChildren } as TreeDataConfig<Node>,
    });
    e.registerPipelineHook(createEnterprisePipelineHook<Node>());
    e.toggleTreeNodeExpanded('a');
    await flush();
    e.toggleTreeNodeExpanded('b');
    await flush();
    // Both children share an id of their own, so only getRowId tells them apart
    expect(ids(e)).toEqual(['a', 'loaded:a-kid', 'b', 'loaded:b-kid']);
  });

  it('loads a second level, and an empty result makes a leaf', async () => {
    const getChildren = vi.fn(async (p: { id: string | number }) => (p.id === 'a' ? [{ id: 'a1', name: 'a1' }] : []));
    const e = make(roots, { parentIdField: 'parent', getChildren });
    e.toggleTreeNodeExpanded('a');
    await flush();
    e.toggleTreeNodeExpanded('a1');
    await flush();
    expect(ids(e)).toEqual(['a', 'a1', 'b']);
    expect(e.getState().processedRows[1].hasChildren).toBe(false);
  });

  it('asks only for rows hasChildren allows', async () => {
    const e = make([{ id: 'a', parent: null, name: 'a' }, { id: 'b', parent: null, name: 'leaf' }], {
      parentIdField: 'parent',
      getChildren: async () => [],
      hasChildren: (d) => d.name !== 'leaf',
    });
    expect(e.getState().processedRows.map((r) => r.hasChildren)).toEqual([true, false]);
  });

  it('shows an error, and loads again when the node is opened again', async () => {
    let fail = true;
    const getChildren = vi.fn(async () => {
      if (fail) throw new Error('down');
      return [{ id: 'a1', name: 'a1' }];
    });
    const e = make(roots, { parentIdField: 'parent', getChildren });
    e.toggleTreeNodeExpanded('a');
    await flush();
    expect(e.getTreeChildrenState('a').status).toBe('error');
    expect((e.getTreeChildrenState('a').error as Error).message).toBe('down');
    expect(e.getState().processedRows[0].childrenError).toBe(true);
    fail = false;
    e.toggleTreeNodeExpanded('a');
    e.toggleTreeNodeExpanded('a');
    await flush();
    expect(e.getTreeChildrenState('a').status).toBe('loaded');
    expect(ids(e)).toEqual(['a', 'a1', 'b']);
  });

  it('refreshes one node, or all', async () => {
    let n = 0;
    const getChildren = vi.fn(async (p: { id: string | number }) => [{ id: `${p.id}-${++n}`, name: 'k' }]);
    const e = make(roots, { parentIdField: 'parent', getChildren });
    e.toggleTreeNodeExpanded('a');
    await flush();
    expect(ids(e)).toEqual(['a', 'a-1', 'b']);
    e.refreshTreeChildren('a');
    await flush();
    expect(ids(e)).toEqual(['a', 'a-2', 'b']);
    e.refreshTreeChildren();
    await flush();
    expect(ids(e)).toEqual(['a', 'a-3', 'b']);
  });

  it('opens a node set open in expandedIds and loads it', async () => {
    const getChildren = vi.fn(async () => [{ id: 'a1', name: 'a1' }]);
    const e = make(roots, { parentIdField: 'parent', getChildren, expandedIds: { a: true } });
    await flush();
    expect(ids(e)).toEqual(['a', 'a1', 'b']);
  });

  it('works with nested rows', async () => {
    const getChildren = vi.fn(async () => [{ id: 'a1', name: 'a1', kids: [{ id: 'a1x', name: 'a1x' }] }]);
    const e = make([{ id: 'a', name: 'a' }], { childrenField: 'kids', getChildren });
    e.toggleTreeNodeExpanded('a');
    await flush();
    // Rows that came with their own children are open as the tree's defaults say
    expect(ids(e)).toEqual(['a', 'a1', 'a1x']);
    e.toggleTreeNodeExpanded('a1');
    expect(ids(e)).toEqual(['a', 'a1']);
  });

  it('forgets loaded rows when the rows are replaced, and drops a stale answer', async () => {
    let release: (v: Node[]) => void = () => undefined;
    const getChildren = vi.fn(() => new Promise<Node[]>((r) => (release = r)));
    const e = make(roots, { parentIdField: 'parent', getChildren });
    e.toggleTreeNodeExpanded('a');
    e.setRows(roots);
    release([{ id: 'late', name: 'late' }]);
    await flush();
    expect(ids(e)).toEqual(['a', 'b']);
    // The node is still open, so it asks again, and the late answer to the first ask is dropped
    expect(e.getTreeChildrenState('a').status).toBe('loading');
    expect(getChildren).toHaveBeenCalledTimes(2);
  });

  it('applies the sort to loaded rows', async () => {
    const e = make(roots, { parentIdField: 'parent', getChildren: async () => [{ id: 'k1', name: 'z' }, { id: 'k2', name: 'm' }] });
    e.setSortModel([{ colKey: 'name', direction: 'asc' }]);
    e.toggleTreeNodeExpanded('a');
    await flush();
    expect(ids(e)).toEqual(['a', 'k2', 'k1', 'b']);
  });
});
