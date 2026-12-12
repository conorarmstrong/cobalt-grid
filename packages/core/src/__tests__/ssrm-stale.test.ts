import { describe, it, expect, vi } from 'vitest';
import { GridEngine, type ServerBlockRequest, type ColumnDef } from '../index';
import { ServerSideRowModel } from '../enterprise-engine.js';

const query = { sortModel: [], filters: [], quickSearch: '', groupColumns: [] };

interface Rec {
  id: string;
  n: number;
  tag: string;
}

interface Call {
  req: ServerBlockRequest;
  respond: (tag?: string, total?: number) => void;
  fail: (e: Error) => void;
}

function controlled(total = 35) {
  const calls: Call[] = [];
  const getRows = vi.fn(
    (req: ServerBlockRequest) =>
      new Promise<{ rows: Rec[]; totalRows: number }>((resolve, reject) => {
        calls.push({
          req,
          respond: (tag = 'v1', t = total) => {
            const rows: Rec[] = [];
            for (let i = req.startRow; i < Math.min(req.endRow, t); i++) rows.push({ id: `r${i}`, n: i, tag });
            resolve({ rows, totalRows: t });
          },
          fail: reject,
        });
      })
  );
  return { getRows, calls };
}

const flush = () => new Promise<void>((r) => setTimeout(r, 0));
const col = (key: string): ColumnDef<Rec> => ({ key, title: key });

describe('ServerSideRowModel block cache staleness', () => {
  async function loaded() {
    const { getRows, calls } = controlled();
    const m = new ServerSideRowModel<Rec>({ getRows, blockSize: 10 });
    const p = m.ensureRangeLoaded(0, 25, query);
    calls.forEach((c) => c.respond());
    await p;
    calls.length = 0;
    getRows.mockClear();
    return { m, getRows, calls };
  }

  it('keeps old rows while a stale block refetches, then swaps them', async () => {
    const { m, calls } = await loaded();
    m.markStale([1]);
    expect(m.isBlockStale(1)).toBe(true);
    expect(m.getStaleBlockCount()).toBe(1);
    const p = m.ensureRangeLoaded(10, 19, query);
    expect(calls).toHaveLength(1);
    expect(calls[0].req.startRow).toBe(10);
    expect(m.getRow(12)?.data.tag).toBe('v1');
    calls[0].respond('v2');
    await p;
    expect(m.getRow(12)?.data.tag).toBe('v2');
    expect(m.isBlockStale(1)).toBe(false);
  });

  it('marks every cached block stale when no list is given and ignores unknown blocks', async () => {
    const { m } = await loaded();
    m.markStale();
    expect(m.getStaleBlockCount()).toBe(3);
    m.markStale([7]);
    expect(m.getStaleBlockCount()).toBe(3);
  });

  it('de-duplicates refetches of one stale block', async () => {
    const { m, getRows, calls } = await loaded();
    m.markStale([0]);
    const p1 = m.ensureRangeLoaded(0, 5, query);
    const p2 = m.ensureRangeLoaded(2, 8, query);
    expect(getRows).toHaveBeenCalledTimes(1);
    calls[0].respond('v2');
    await Promise.all([p1, p2]);
    expect(getRows).toHaveBeenCalledTimes(1);
  });

  it('does not refetch a block that is not stale', async () => {
    const { m, getRows } = await loaded();
    await m.ensureRangeLoaded(0, 25, query);
    expect(getRows).not.toHaveBeenCalled();
  });

  it('keeps the old rows and the stale mark when the refetch fails', async () => {
    const { m, calls } = await loaded();
    m.markStale([0]);
    const p = m.ensureRangeLoaded(0, 5, query);
    calls[0].fail(new Error('down'));
    await expect(p).rejects.toThrow('down');
    expect(m.getRow(0)?.data.tag).toBe('v1');
    expect(m.isBlockStale(0)).toBe(true);
  });

  it('shows a response requested before a change but keeps the block stale', async () => {
    const { getRows, calls } = controlled();
    const m = new ServerSideRowModel<Rec>({ getRows, blockSize: 10 });
    const p = m.ensureRangeLoaded(0, 5, query);
    m.markStale([0]);
    calls[0].respond('old');
    await p;
    expect(m.getRow(0)?.data.tag).toBe('old');
    expect(m.isBlockStale(0)).toBe(true);
    const q = m.ensureRangeLoaded(0, 5, query);
    calls[1].respond('new');
    await q;
    expect(m.getRow(0)?.data.tag).toBe('new');
    expect(m.isBlockStale(0)).toBe(false);
  });

  it('keeps a refetch stale when a second change lands during it', async () => {
    const { m, calls } = await loaded();
    m.markStale([0]);
    const p = m.ensureRangeLoaded(0, 5, query);
    m.markStale([0]);
    calls[0].respond('mid');
    await p;
    expect(m.getRow(0)?.data.tag).toBe('mid');
    expect(m.isBlockStale(0)).toBe(true);
  });

  it('still drops a response that arrives after invalidate', async () => {
    const { m, calls } = await loaded();
    m.markStale([0]);
    const p = m.ensureRangeLoaded(0, 5, query);
    m.invalidate();
    calls[0].respond('late');
    await p;
    expect(m.getRow(0)).toBeNull();
    expect(m.getStaleBlockCount()).toBe(0);
  });

  it('still drops a response for an old query', async () => {
    const { m, calls } = await loaded();
    m.markStale([0]);
    const p = m.ensureRangeLoaded(0, 5, query);
    const q = m.ensureRangeLoaded(0, 5, { ...query, quickSearch: 'x' });
    calls[0].respond('old-query');
    await p;
    expect(m.getRow(0)).toBeNull();
    calls[1].respond('new-query');
    await q;
    expect(m.getRow(0)?.data.tag).toBe('new-query');
  });

  it('updates a cached row in place by key and notifies', async () => {
    const { m } = await loaded();
    const seen = vi.fn();
    m.subscribe(seen);
    expect(m.updateRow('r12', { tag: 'edited' })).toBe(true);
    expect(m.getRow(12)?.data).toEqual({ id: 'r12', n: 12, tag: 'edited' });
    expect(seen).toHaveBeenCalledTimes(1);
    expect(m.updateRow('r999', { tag: 'x' })).toBe(false);
    expect(seen).toHaveBeenCalledTimes(1);
  });

  it('takes the corrected total from a response and drops blocks past it', async () => {
    const { m, calls } = await loaded();
    m.markStale([0]);
    const p = m.ensureRangeLoaded(0, 5, query);
    calls[0].respond('v2', 15);
    await p;
    expect(m.getTotalRows()).toBe(15);
    expect(m.getRow(20)).toBeNull();
    expect(m.getCachedBlockCount()).toBe(2);
    expect(m.getStaleBlockCount()).toBe(0);
  });

  it('setTotalRows trims blocks past the new total', async () => {
    const { m } = await loaded();
    m.setTotalRows(12);
    expect(m.getTotalRows()).toBe(12);
    expect(m.getRow(20)).toBeNull();
    expect(m.getRow(11)).not.toBeNull();
  });
});

describe('GridEngine pushed changes in server-side mode', () => {
  const cols = [col('id'), col('n'), col('tag')];

  async function ready(total = 35) {
    const { getRows, calls } = controlled(total);
    const e = new GridEngine<Rec>({ columns: cols, serverSide: { getRows, blockSize: 10 } });
    calls[0].respond();
    await flush();
    e.ensureRowsLoaded(10, 25);
    calls.slice(1).forEach((c) => c.respond());
    await flush();
    calls.length = 0;
    return { e, getRows, calls };
  }

  it('updates a loaded row in place by key', async () => {
    const { e, calls } = await ready();
    expect(e.updateServerRow('r12', { tag: 'edited' })).toBe(true);
    expect(e.getState().visibleRows[12].data.tag).toBe('edited');
    expect(calls).toHaveLength(0);
    expect(e.updateServerRow('nope', { tag: 'x' })).toBe(false);
    e.destroy();
  });

  it('refetches stale blocks in view at once and keeps old rows until the response', async () => {
    const { e, calls } = await ready();
    e.ensureRowsLoaded(10, 19);
    e.markServerBlocksStale();
    expect(e.getServerSideInfo().staleBlocks).toBe(3);
    expect(calls.map((c) => c.req.startRow)).toEqual([10]);
    expect(e.getState().visibleRows).toHaveLength(35);
    expect(e.getState().visibleRows[12].data.tag).toBe('v1');
    expect(e.getState().visibleRows[0].data.tag).toBe('v1');
    calls[0].respond('v2');
    await flush();
    expect(e.getState().visibleRows[12].data.tag).toBe('v2');
    expect(e.getServerSideInfo().staleBlocks).toBe(2);
    e.destroy();
  });

  it('refetches the other stale blocks when they come into view, once', async () => {
    const { e, calls } = await ready();
    e.ensureRowsLoaded(10, 19);
    e.markServerBlocksStale();
    calls[0].respond('v2');
    await flush();
    calls.length = 0;
    e.ensureRowsLoaded(0, 9);
    expect(calls.map((c) => c.req.startRow)).toEqual([0]);
    e.ensureRowsLoaded(0, 9);
    expect(calls).toHaveLength(1);
    e.destroy();
  });

  it('corrects totalRows from the refetch', async () => {
    const { e, calls } = await ready();
    e.ensureRowsLoaded(20, 29);
    e.markServerBlocksStale([2]);
    expect(calls.map((c) => c.req.startRow)).toEqual([20]);
    calls[0].respond('v2', 28);
    await flush();
    expect(e.getState().totalRowCount).toBe(28);
    expect(e.getState().visibleRows).toHaveLength(28);
    expect(e.getState().visibleRows[25].data.tag).toBe('v2');
    e.destroy();
  });

  it('keeps stale rows on screen and tracked when the refetch fails', async () => {
    const { e, calls } = await ready();
    e.ensureRowsLoaded(0, 9);
    e.markServerBlocksStale([0]);
    calls[0].fail(new Error('down'));
    await flush();
    expect(e.getState().serverSide.error).toBe('down');
    expect(e.getState().visibleRows[0].data.tag).toBe('v1');
    expect(e.getServerSideInfo().staleBlocks).toBe(1);
    calls.length = 0;
    e.ensureRowsLoaded(0, 9);
    expect(calls).toHaveLength(1);
    e.destroy();
  });

  it('drops a stale refetch response after the query changes', async () => {
    const { e, calls } = await ready();
    e.ensureRowsLoaded(0, 9);
    e.markServerBlocksStale([0]);
    const old = calls[0];
    e.setQuickSearch('x');
    old.respond('old-query');
    await flush();
    expect(e.getState().visibleRows[0]?.data.tag).not.toBe('old-query');
    e.destroy();
  });

  it('is a no-op without a server-side model', () => {
    const e = new GridEngine<Rec>({ columns: cols, rows: [] });
    expect(e.updateServerRow('a', {})).toBe(false);
    expect(() => e.markServerBlocksStale()).not.toThrow();
    e.destroy();
  });

  it('setServerTotalRows corrects the total', async () => {
    const { e } = await ready();
    e.setServerTotalRows(12);
    expect(e.getState().totalRowCount).toBe(12);
    e.destroy();
  });
});
