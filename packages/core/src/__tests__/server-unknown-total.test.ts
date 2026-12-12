import { describe, it, expect, vi } from 'vitest';
import { GridEngine, type ColumnDef, type ServerBlockRequest } from '../index';
import { resolveLevelSize } from '../server-blocks';

interface Rec {
  id: string;
  n: number;
}
const cols: ColumnDef<Rec>[] = [{ key: 'n', title: 'N' }];
const flush = () => new Promise<void>((r) => setTimeout(r, 0));

/** A server with `size` rows that never says how many. */
function stream(size: number, blockSize = 10) {
  const getRows = vi.fn(async (req: ServerBlockRequest) => {
    const rows: Rec[] = [];
    for (let i = req.startRow; i < Math.min(req.endRow, size); i++) rows.push({ id: `r${i}`, n: i });
    return { rows, hasMore: req.endRow < size };
  });
  return { getRows, blockSize };
}

describe('resolveLevelSize', () => {
  const prev = { total: 0, more: false };
  it('uses totalRows when given', () => {
    expect(resolveLevelSize({ totalRows: 42 }, 0, 10, 10, prev)).toEqual({ total: 42, more: false });
  });
  it('grows by a full block with hasMore', () => {
    expect(resolveLevelSize({ hasMore: true }, 0, 10, 10, prev)).toEqual({ total: 10, more: true });
  });
  it('ends at a short block, or when hasMore is absent', () => {
    expect(resolveLevelSize({ hasMore: true }, 10, 4, 10, { total: 10, more: true })).toEqual({ total: 14, more: false });
    expect(resolveLevelSize({}, 0, 10, 10, prev)).toEqual({ total: 10, more: false });
  });
  it('does not pull the end back when an earlier block is fetched again', () => {
    const p = { total: 30, more: true };
    expect(resolveLevelSize({ hasMore: true }, 0, 10, 10, p)).toBe(p);
  });
});

describe('unknown total', () => {
  it('shows the known rows and one loading block after them', async () => {
    const e = new GridEngine<Rec>({ columns: cols, serverSide: stream(25) });
    await flush();
    const s = e.getState();
    expect(s.totalRowCount).toBe(10);
    expect(s.serverSide.moreRows).toBe(true);
    expect(s.visibleRows).toHaveLength(20);
    expect(s.visibleRows[10]).toBeUndefined();
  });

  it('loads the next block when the end is in view, and not everything', async () => {
    const src = stream(25);
    const e = new GridEngine<Rec>({ columns: cols, serverSide: src });
    await flush();
    src.getRows.mockClear();
    e.ensureRowsLoaded(15, 19);
    await flush();
    expect(src.getRows).toHaveBeenCalledTimes(1);
    expect(src.getRows.mock.calls[0][0].startRow).toBe(10);
    expect(e.getState().totalRowCount).toBe(20);
    expect(e.getState().visibleRows).toHaveLength(30);
  });

  it('stops growing at the last block and drops the flag', async () => {
    const e = new GridEngine<Rec>({ columns: cols, serverSide: stream(25) });
    await flush();
    e.ensureRowsLoaded(10, 19);
    await flush();
    e.ensureRowsLoaded(20, 29);
    await flush();
    const s = e.getState();
    expect(s.totalRowCount).toBe(25);
    expect(s.serverSide.moreRows).toBeUndefined();
    expect(s.visibleRows).toHaveLength(25);
  });

  it('is empty, not loading forever, when the first block is empty', async () => {
    const e = new GridEngine<Rec>({ columns: cols, serverSide: stream(0) });
    await flush();
    expect(e.getState().totalRowCount).toBe(0);
    expect(e.getState().serverSide.moreRows).toBeUndefined();
  });

  it('keeps the flag off when the server gives a total', async () => {
    const e = new GridEngine<Rec>({
      columns: cols,
      serverSide: {
        blockSize: 10,
        getRows: async (r) => ({ rows: Array.from({ length: 10 }, (_, i) => ({ id: `r${r.startRow + i}`, n: i })), totalRows: 40 }),
      },
    });
    await flush();
    expect(e.getState().serverSide.moreRows).toBeUndefined();
    expect(e.getState().visibleRows).toHaveLength(40);
  });

  it('works for group levels', async () => {
    const getRows = vi.fn(async (req: ServerBlockRequest) => {
      if (req.groupKeys && req.groupKeys.length === 0) {
        const all = ['a', 'b', 'c', 'd', 'e'];
        const groups = all.slice(req.startRow, req.endRow).map((key) => ({ key, count: 1 }));
        return { rows: [], groups, hasMore: req.endRow < all.length };
      }
      return { rows: [{ id: 'x', n: 1 }], totalRows: 1 };
    });
    const e = new GridEngine<Rec & { g?: string }>({
      columns: [...cols, { key: 'g', title: 'G' }],
      serverSide: { getRows, blockSize: 2 },
      grouping: { columns: ['g'], expandedGroups: {}, defaultExpanded: false },
    });
    await flush();
    let s = e.getState();
    expect(s.totalRowCount).toBe(2);
    expect(s.serverSide.moreRows).toBe(true);
    expect(s.visibleRows).toHaveLength(4);
    e.ensureRowsLoaded(2, 3);
    await flush();
    e.ensureRowsLoaded(4, 5);
    await flush();
    s = e.getState();
    expect(s.totalRowCount).toBe(5);
    expect(s.serverSide.moreRows).toBeUndefined();
  });
});
