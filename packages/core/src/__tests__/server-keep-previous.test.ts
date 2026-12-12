import { describe, it, expect } from 'vitest';
import { GridEngine, type ServerBlockRequest, type ServerDataSource, type ColumnDef } from '../index';
import { ServerSideRowModel } from '../enterprise-engine.js';

interface Rec {
  id: string;
  tag: string;
}

const flush = () => new Promise<void>((r) => setTimeout(r, 0));
const cols: ColumnDef<Rec>[] = [{ key: 'tag', title: 'tag' }];

function setup(keepPreviousRows: boolean) {
  const calls: Array<{ req: ServerBlockRequest; ok: (total?: number) => void; fail: (e: unknown) => void }> = [];
  const ds: ServerDataSource<Rec> = {
    blockSize: 10,
    keepPreviousRows,
    updateRows: async () => undefined,
    getRows: (req) =>
      new Promise((resolve, reject) => {
        calls.push({
          req,
          ok: (total = 30) =>
            resolve({
              rows: Array.from({ length: Math.min(10, total - req.startRow) }, (_, i) => ({ id: `${req.quickSearch}${req.startRow + i}`, tag: req.quickSearch || 'base' })),
              totalRows: total,
            }),
          fail: reject,
        });
      }),
  };
  const engine = new GridEngine<Rec>({ rows: [], columns: cols, serverSide: ds });
  return { engine, calls };
}

const tag = (e: GridEngine<Rec>, i: number) => e.getState().visibleRows[i]?.data.tag;

describe('keepPreviousRows', () => {
  it('shows holes while a new query loads when off', async () => {
    const { engine, calls } = setup(false);
    calls[0].ok();
    await flush();
    expect(tag(engine, 0)).toBe('base');
    engine.setQuickSearch('a');
    expect(tag(engine, 0)).toBeUndefined();
  });

  it('keeps the old rows until the first block of the new query arrives', async () => {
    const { engine, calls } = setup(true);
    calls[0].ok();
    await flush();
    engine.setQuickSearch('a');
    expect(tag(engine, 0)).toBe('base');
    expect(engine.getState().serverSide.showingPrevious).toBe(true);
    calls[1].ok(5);
    await flush();
    expect(tag(engine, 0)).toBe('a');
    expect(tag(engine, 7)).toBeUndefined();
    expect(engine.getState().serverSide.showingPrevious).toBeUndefined();
    expect(engine.getState().totalRowCount).toBe(5);
  });

  it('ignores the answer to a query that was replaced, and keeps the older rows on show', async () => {
    const { engine, calls } = setup(true);
    calls[0].ok();
    await flush();
    engine.setQuickSearch('a');
    engine.setQuickSearch('b');
    expect(tag(engine, 0)).toBe('base');
    calls[1].ok(); // answers 'a', which is no longer asked
    await flush();
    expect(tag(engine, 0)).toBe('base');
    expect(engine.getState().serverSide.showingPrevious).toBe(true);
    calls[2].ok();
    await flush();
    expect(tag(engine, 0)).toBe('b');
  });

  it('keeps the old rows when the new query fails, and drops them after a retry succeeds', async () => {
    const { engine, calls } = setup(true);
    calls[0].ok();
    await flush();
    engine.setQuickSearch('a');
    calls[1].fail(new Error('down'));
    await flush();
    expect(engine.getState().serverSide.error).toBe('down');
    expect(tag(engine, 0)).toBe('base');
    engine.refreshServerSide();
    calls[2].ok();
    await flush();
    expect(tag(engine, 0)).toBe('a');
    expect(engine.getState().serverSide.showingPrevious).toBeUndefined();
  });

  it('refuses edits to rows of the old query', async () => {
    const { engine, calls } = setup(true);
    calls[0].ok();
    await flush();
    engine.setQuickSearch('a');
    expect(engine.updateCell('0', 'tag', 'x')).toBe(false);
    calls[1].ok();
  });
});

describe('keepPreviousRows with cursor paging', () => {
  it('drops the old rows when the pages that can be fetched have arrived', async () => {
    const ds: ServerDataSource<Rec> = {
      blockSize: 10,
      keepPreviousRows: true,
      paging: 'cursor',
      getRows: async (req) => ({
        rows: Array.from({ length: 10 }, (_, i) => ({ id: `${req.quickSearch}${req.startRow + i}`, tag: req.quickSearch || 'base' })),
        nextCursor: 'c',
        hasMore: true,
      }),
    };
    const m = new ServerSideRowModel<Rec>(ds);
    const q = { sortModel: [], filters: [], quickSearch: '', groupColumns: [] };
    await m.ensureRangeLoaded(0, 5, q);
    await m.ensureRangeLoaded(0, 15, { ...q, quickSearch: 'a' });
    expect(m.isShowingPrevious()).toBe(false);
  });
});
