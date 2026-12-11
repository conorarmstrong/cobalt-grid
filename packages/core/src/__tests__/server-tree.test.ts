import { describe, it, expect } from 'vitest';
import { GridEngine, type ServerBlockRequest, type ServerBlockResponse, type ServerDataSource, type ColumnDef } from '../index';

interface Node {
  id: string;
  name: string;
  kids: number;
}

const flush = () => new Promise<void>((r) => setTimeout(r, 0));
const cols: ColumnDef<Node>[] = [{ key: 'name', title: 'name' }];

/** a has 3 children, a1 has 2, b is a leaf */
const tree: Record<string, Node[]> = {
  '': [
    { id: 'a', name: 'A', kids: 3 },
    { id: 'b', name: 'B', kids: 0 },
  ],
  a: [
    { id: 'a1', name: 'A1', kids: 2 },
    { id: 'a2', name: 'A2', kids: 0 },
    { id: 'a3', name: 'A3', kids: 0 },
  ],
  'a/a1': [
    { id: 'a1x', name: 'A1X', kids: 0 },
    { id: 'a1y', name: 'A1Y', kids: 0 },
  ],
};

function setup(extra: Partial<ServerDataSource<Node>> = {}) {
  const calls: Array<{ req: ServerBlockRequest; answer: () => void }> = [];
  const ds: ServerDataSource<Node> = {
    blockSize: 2,
    tree: { hasChildren: (d) => d.kids > 0 },
    getRows: (req) =>
      new Promise<ServerBlockResponse<Node>>((resolve) => {
        calls.push({
          req,
          answer: () => {
            const all = tree[(req.treePath ?? []).join('/')] ?? [];
            resolve({ rows: all.slice(req.startRow, req.endRow), totalRows: all.length });
          },
        });
      }),
    ...extra,
  };
  const engine = new GridEngine<Node>({ rows: [], columns: cols, serverSide: ds, treeData: { enabled: true }, getRowId: (d) => d.id });
  return { engine, calls };
}

const names = (e: GridEngine<Node>) => Array.from(e.getState().visibleRows, (r) => (r ? r.data.name : '.'));

describe('server-side tree data', () => {
  it('asks for the top rows, and marks the rows that have children', async () => {
    const { engine, calls } = setup();
    expect(calls[0].req.treePath).toEqual([]);
    expect(calls[0].req.groupKeys).toBeUndefined();
    calls[0].answer();
    await flush();
    const rows = engine.getState().visibleRows;
    expect(rows.map((r) => [r.id, r.hasChildren, r.isExpanded, r.depth])).toEqual([
      ['a', true, false, 0],
      ['b', false, false, 0],
    ]);
  });

  it('opens a row, shows loading rows at once, and loads its children by the ids on the way down', async () => {
    const { engine, calls } = setup();
    calls[0].answer();
    await flush();
    engine.toggleTreeNodeExpanded('a');
    expect(names(engine)).toEqual(['A', '.', 'B']);
    expect(calls[1].req.treePath).toEqual(['a']);
    calls[1].answer();
    await flush();
    expect(names(engine)).toEqual(['A', 'A1', 'A2', '.', 'B']);
    engine.ensureRowsLoaded(0, 4);
    expect(calls[2].req).toMatchObject({ treePath: ['a'], startRow: 2 });
    calls[2].answer();
    await flush();
    expect(names(engine)).toEqual(['A', 'A1', 'A2', 'A3', 'B']);
    expect(engine.getState().visibleRows[1].depth).toBe(1);
    expect(engine.getState().visibleRows[0].isExpanded).toBe(true);
  });

  it('opens a child, two levels down, and keeps children when a row is closed and reopened', async () => {
    const { engine, calls } = setup({ blockSize: 5 });
    calls[0].answer();
    await flush();
    engine.toggleTreeNodeExpanded('a');
    calls[1].answer();
    await flush();
    engine.toggleTreeNodeExpanded('a1');
    expect(calls[2].req.treePath).toEqual(['a', 'a1']);
    calls[2].answer();
    await flush();
    expect(names(engine)).toEqual(['A', 'A1', 'A1X', 'A1Y', 'A2', 'A3', 'B']);
    engine.toggleTreeNodeExpanded('a');
    expect(names(engine)).toEqual(['A', 'B']);
    const before = calls.length;
    engine.toggleTreeNodeExpanded('a');
    expect(calls).toHaveLength(before);
    expect(names(engine)).toHaveLength(7);
  });

  it('drops every level on a new query, and ignores a late answer to the old one', async () => {
    const { engine, calls } = setup();
    calls[0].answer();
    await flush();
    engine.toggleTreeNodeExpanded('a');
    engine.setQuickSearch('x'); // the answer for 'a' is still out
    calls[1].answer();
    await flush();
    expect(names(engine).includes('A1')).toBe(false);
    expect(calls[calls.length - 1].req.quickSearch).toBe('x');
  });

  it('leaves the grid as it was without a tree option', async () => {
    const calls: ServerBlockRequest[] = [];
    new GridEngine<Node>({
      rows: [],
      columns: cols,
      treeData: { enabled: true },
      serverSide: { getRows: async (r) => (calls.push(r), { rows: [], totalRows: 0 }) },
    });
    await flush();
    expect(calls[0].treePath).toBeUndefined();
  });

  it('can be turned on after the grid is made', async () => {
    const calls: ServerBlockRequest[] = [];
    const e = new GridEngine<Node>({
      rows: [],
      columns: cols,
      serverSide: { tree: { hasChildren: () => false }, getRows: async (r) => (calls.push(r), { rows: [], totalRows: 0 }) },
    });
    await flush();
    expect(calls[0].treePath).toBeUndefined();
    e.setTreeData({ enabled: true });
    await flush();
    expect(calls[calls.length - 1].treePath).toEqual([]);
  });
});
