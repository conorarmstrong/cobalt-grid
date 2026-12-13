import { describe, it, expect } from 'vitest';
import { GridEngine, type ServerBlockRequest, type ServerBlockResponse, type ServerDataSource, type ColumnDef } from '../index';

interface Rec {
  id: string;
  dept: string;
  n: number;
  kids?: number;
}

const flush = () => new Promise<void>((r) => setTimeout(r, 0));
const cols: ColumnDef<Rec>[] = [
  { key: 'dept', title: 'Dept' },
  { key: 'n', title: 'N' },
];
const md = { enabled: true, detailHeight: 100 };
const kinds = (e: GridEngine<Rec>) => e.getState().visibleRows.map((r) => (r ? (r.kind === 'detail' ? `detail:${String(r.masterRowId)}` : String(r.id)) : '.'));

describe('detail rows under server-side groups', () => {
  const rows: Rec[] = [
    ...Array.from({ length: 3 }, (_, i) => ({ id: `a${i}`, dept: 'a', n: i })),
    ...Array.from({ length: 2 }, (_, i) => ({ id: `b${i}`, dept: 'b', n: 10 + i })),
  ];
  const make = () => {
    const calls: ServerBlockRequest[] = [];
    const getRows = async (req: ServerBlockRequest): Promise<ServerBlockResponse<Rec>> => {
      calls.push(req);
      const keys = req.groupKeys ?? [];
      if (keys.length === 0) {
        const groups = ['a', 'b'].map((key) => ({ key, count: rows.filter((r) => r.dept === key).length }));
        return { rows: [], groups, totalRows: groups.length };
      }
      const mine = rows.filter((r) => r.dept === keys[0]);
      return { rows: mine.slice(req.startRow, req.endRow), totalRows: mine.length };
    };
    const e = new GridEngine<Rec>({ rows: [], columns: cols, getRowId: (r) => r.id, defaultRowHeight: 20, serverSide: { blockSize: 10, getRows }, grouping: { columns: ['dept'] }, masterDetail: md });
    return { e, calls };
  };

  it('puts a detail row under an open master row inside an open group', async () => {
    const { e } = make();
    await flush();
    e.toggleGroupExpanded('dept="a"');
    await flush();
    expect(kinds(e)).toEqual(['group::dept="a"', 'a0', 'a1', 'a2', 'group::dept="b"']);
    e.toggleMasterRowExpanded('a1');
    expect(kinds(e)).toEqual(['group::dept="a"', 'a0', 'a1', 'detail:a1', 'a2', 'group::dept="b"']);
    expect(e.getVirtualizer().getRowHeight(3)).toBe(100);
  });

  it('moves the detail row with its master as other groups open, and drops it with the group', async () => {
    const { e } = make();
    await flush();
    e.toggleGroupExpanded('dept="b"');
    await flush();
    e.toggleMasterRowExpanded('b0');
    expect(kinds(e)).toEqual(['group::dept="a"', 'group::dept="b"', 'b0', 'detail:b0', 'b1']);
    e.toggleGroupExpanded('dept="a"');
    await flush();
    expect(kinds(e)).toEqual(['group::dept="a"', 'a0', 'a1', 'a2', 'group::dept="b"', 'b0', 'detail:b0', 'b1']);
    e.toggleGroupExpanded('dept="b"');
    await flush();
    expect(kinds(e)).toEqual(['group::dept="a"', 'a0', 'a1', 'a2', 'group::dept="b"']);
    e.toggleGroupExpanded('dept="b"');
    await flush();
    expect(kinds(e)).toContain('detail:b0');
  });

  it('asks for the blocks of the layout rows, not of positions shifted by detail rows', async () => {
    const big = Array.from({ length: 12 }, (_, i) => ({ id: `a${i}`, dept: 'a', n: i }));
    const calls: ServerBlockRequest[] = [];
    const getRows = async (req: ServerBlockRequest): Promise<ServerBlockResponse<Rec>> => {
      calls.push(req);
      if ((req.groupKeys ?? []).length === 0) return { rows: [], groups: [{ key: 'a', count: 12 }], totalRows: 1 };
      return { rows: big.slice(req.startRow, req.endRow), totalRows: 12 };
    };
    const e = new GridEngine<Rec>({ rows: [], columns: cols, getRowId: (r) => r.id, serverSide: { blockSize: 4, getRows }, grouping: { columns: ['dept'] }, masterDetail: md });
    await flush();
    e.toggleGroupExpanded('dept="a"');
    await flush();
    e.toggleMasterRowExpanded('a0');
    calls.length = 0;
    // Position 9 is the detail row and the group row above it taken out: leaf 7, in the block that starts at 4
    e.ensureRowsLoaded(9, 9);
    await flush();
    expect(calls.map((c) => c.startRow)).toEqual([4]);
  });

  it('never makes a detail row of a group row', async () => {
    const { e } = make();
    await flush();
    e.toggleMasterRowExpanded('group::dept="a"');
    expect(kinds(e)).toEqual(['group::dept="a"', 'group::dept="b"']);
  });
});

describe('detail rows under a server-side tree', () => {
  it('puts a detail row under a tree row, and it stays through a row that opens above it', async () => {
    const tree: Record<string, Rec[]> = {
      '': [
        { id: 'a', dept: '', n: 0, kids: 2 },
        { id: 'b', dept: '', n: 1, kids: 0 },
      ],
      a: [
        { id: 'a1', dept: '', n: 2, kids: 0 },
        { id: 'a2', dept: '', n: 3, kids: 0 },
      ],
    };
    const ds: ServerDataSource<Rec> = {
      blockSize: 10,
      tree: { hasChildren: (d) => (d.kids ?? 0) > 0 },
      getRows: async (req) => {
        const all = tree[(req.treePath ?? []).join('/')] ?? [];
        return { rows: all.slice(req.startRow, req.endRow), totalRows: all.length };
      },
    };
    const e = new GridEngine<Rec>({ rows: [], columns: cols, serverSide: ds, treeData: { enabled: true }, getRowId: (d) => d.id, masterDetail: md });
    await flush();
    e.toggleMasterRowExpanded('b');
    expect(kinds(e)).toEqual(['a', 'b', 'detail:b']);
    e.toggleTreeNodeExpanded('a');
    await flush();
    expect(kinds(e)).toEqual(['a', 'a1', 'a2', 'b', 'detail:b']);
  });
});

describe('detail rows on a server-side page', () => {
  const N = 23;
  const make = () => {
    const calls: ServerBlockRequest[] = [];
    const ds: ServerDataSource<Rec> = {
      paging: 'page',
      blockSize: 7,
      getRows: async (req) => {
        calls.push(req);
        const size = req.pageSize ?? 0;
        const rows = Array.from({ length: Math.max(0, Math.min(size, N - req.startRow)) }, (_, i) => ({ id: `r${req.startRow + i}`, dept: '', n: req.startRow + i }));
        return { rows, totalRows: N } as ServerBlockResponse<Rec>;
      },
    };
    const e = new GridEngine<Rec>({ rows: [], columns: cols, serverSide: ds, pagination: { enabled: true, pageSize: 10 }, masterDetail: md });
    return { e, calls };
  };

  it('puts a detail row under an open master row, and the page count is unchanged', async () => {
    const { e } = make();
    await flush();
    e.toggleMasterRowExpanded('r2');
    const rows = kinds(e);
    expect(rows).toHaveLength(11);
    expect(rows.slice(2, 5)).toEqual(['r2', 'detail:r2', 'r3']);
    expect(e.getState().pageCount).toBe(3);
    expect(e.getState().totalRowCount).toBe(N);
  });

  it('shows the detail row again when its page comes back, and not on another page', async () => {
    const { e } = make();
    await flush();
    e.toggleMasterRowExpanded('r2');
    e.setPageIndex(1);
    await flush();
    expect(kinds(e).every((k) => !k.startsWith('detail'))).toBe(true);
    expect(kinds(e)[0]).toBe('r10');
    e.setPageIndex(0);
    await flush();
    expect(kinds(e).slice(2, 4)).toEqual(['r2', 'detail:r2']);
  });
});
