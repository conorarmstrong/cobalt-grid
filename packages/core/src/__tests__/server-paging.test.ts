import { describe, it, expect } from 'vitest';
import { GridEngine, type ServerBlockRequest, type ServerBlockResponse, type ServerDataSource, type ColumnDef } from '../index';

interface Rec {
  id: string;
  n: number;
}

const flush = () => new Promise<void>((r) => setTimeout(r, 0));
const cols: ColumnDef<Rec>[] = [{ key: 'n', title: 'n' }];

/** 23 rows. A cursor is the index of the next row, as text. */
function setup(paging: 'page' | 'cursor', opts: { total?: boolean; pageSize?: number } = {}) {
  const N = 23;
  const calls: Array<{ req: ServerBlockRequest; answer: () => void; fail: (e: unknown) => void }> = [];
  const ds: ServerDataSource<Rec> = {
    paging,
    blockSize: 7,
    getRows: (req) =>
      new Promise<ServerBlockResponse<Rec>>((resolve, reject) => {
        calls.push({
          req,
          fail: reject,
          answer: () => {
            const from = paging === 'cursor' && req.cursor !== undefined ? Number(req.cursor) : req.startRow;
            const size = req.pageSize ?? 0;
            const rows = Array.from({ length: Math.max(0, Math.min(size, N - from)) }, (_, i) => ({ id: `r${from + i}`, n: from + i }));
            const next = from + size < N ? String(from + size) : undefined;
            resolve({
              rows,
              ...(opts.total !== false ? { totalRows: N } : {}),
              ...(paging === 'cursor' ? { nextCursor: next } : {}),
            });
          },
        });
      }),
  };
  const engine = new GridEngine<Rec>({ rows: [], columns: cols, serverSide: ds, pagination: { enabled: true, pageSize: opts.pageSize ?? 10 } });
  return { engine, calls };
}

const ids = (e: GridEngine<Rec>) => e.getState().visibleRows.map((r) => r?.id);

describe('server paging by page number', () => {
  it('asks for one page of the pager size and shows only that page', async () => {
    const { engine, calls } = setup('page');
    expect(calls).toHaveLength(1);
    expect(calls[0].req).toMatchObject({ page: 0, pageSize: 10, startRow: 0, endRow: 10 });
    calls[0].answer();
    await flush();
    const s = engine.getState();
    expect(ids(engine)).toHaveLength(10);
    expect(s.pageCount).toBe(3);
    expect(s.totalRowCount).toBe(23);
    expect(s.filteredRowCount).toBe(23);
  });

  it('loads a page when the pager moves, with holes until it arrives, and the short last page', async () => {
    const { engine, calls } = setup('page');
    calls[0].answer();
    await flush();
    engine.setPageIndex(2);
    expect(calls[1].req).toMatchObject({ page: 2, startRow: 20, endRow: 30 });
    expect(engine.getState().visibleRows[0]).toBeUndefined();
    calls[1].answer();
    await flush();
    expect(ids(engine)).toEqual(['r20', 'r21', 'r22']);
  });

  it('keeps a page it has, and asks for nothing when returning to it', async () => {
    const { engine, calls } = setup('page');
    calls[0].answer();
    await flush();
    engine.setPageIndex(1);
    calls[1].answer();
    await flush();
    engine.setPageIndex(0);
    expect(calls).toHaveLength(2);
    expect(ids(engine)[0]).toBe('r0');
  });

  it('drops pages and returns to the first when the filter changes', async () => {
    const { engine, calls } = setup('page');
    calls[0].answer();
    await flush();
    engine.setPageIndex(1);
    calls[1].answer();
    await flush();
    engine.setQuickSearch('x');
    expect(engine.getState().pagination.pageIndex).toBe(0);
    expect(calls[2].req).toMatchObject({ page: 0, quickSearch: 'x' });
  });

  it('ignores a page that answers after the query moved on', async () => {
    const { engine, calls } = setup('page');
    calls[0].answer();
    await flush();
    engine.setPageIndex(1);
    engine.setQuickSearch('x');
    calls[1].answer(); // page 1 of the old query
    await flush();
    expect(engine.getState().visibleRows[0]).toBeUndefined();
    calls[2].answer();
    await flush();
    expect(ids(engine)[0]).toBe('r0');
  });

  it('a new page size makes new pages, and answers to the old size are ignored', async () => {
    const { engine, calls } = setup('page');
    engine.setPageSize(5);
    calls[0].answer(); // asked at the old size
    await flush();
    expect(engine.getState().visibleRows.filter(Boolean)).toHaveLength(0);
    const last = calls[calls.length - 1];
    expect(last.req).toMatchObject({ pageSize: 5, page: 0 });
    last.answer();
    await flush();
    expect(ids(engine)).toHaveLength(5);
    expect(engine.getState().pageCount).toBe(5);
  });

  it('puts a page number that is too high back to the last page once the count is known', async () => {
    const { engine, calls } = setup('page');
    engine.setPageIndex(9);
    expect(calls[calls.length - 1].req.page).toBe(9);
    calls[calls.length - 1].answer();
    await flush();
    expect(engine.getState().pagination.pageIndex).toBe(2);
  });

  it('does not ask again for a page that failed, until retried', async () => {
    const { engine, calls } = setup('page');
    calls[0].fail(new Error('down'));
    await flush();
    expect(calls).toHaveLength(1);
    expect(engine.getState().serverSide.error).toBe('down');
    engine.refreshServerSide();
    expect(calls).toHaveLength(2);
  });

  it('does nothing different when paging is not set', async () => {
    const calls: ServerBlockRequest[] = [];
    const engine = new GridEngine<Rec>({
      rows: [],
      columns: cols,
      pagination: { enabled: true, pageSize: 10 },
      serverSide: { blockSize: 7, getRows: async (r) => (calls.push(r), { rows: [], totalRows: 0 }) },
    });
    await flush();
    expect(calls[0]).toMatchObject({ startRow: 0, endRow: 7 });
    expect(calls[0].page).toBeUndefined();
    expect(engine.getState().pageCount).toBe(1);
  });
});

describe('server paging by cursor', () => {
  it('asks with the cursor of the page before, and offers only pages it can reach', async () => {
    const { engine, calls } = setup('cursor', { total: false });
    expect(calls[0].req.cursor).toBeUndefined();
    calls[0].answer();
    await flush();
    expect(engine.getState().pageCount).toBe(2);
    engine.setPageIndex(5);
    expect(engine.getState().pagination.pageIndex).toBe(1);
    expect(calls[1].req).toMatchObject({ page: 1, cursor: '10' });
    calls[1].answer();
    await flush();
    expect(engine.getState().pageCount).toBe(3);
    engine.setPageIndex(2);
    expect(calls[2].req.cursor).toBe('20');
    calls[2].answer();
    await flush();
    expect(ids(engine)).toEqual(['r20', 'r21', 'r22']);
    expect(engine.getState().pageCount).toBe(3);
    expect(engine.getState().serverSide.moreRows).toBeUndefined();
  });

  it('goes back to the first page when refreshed, because the cursors are gone', async () => {
    const { engine, calls } = setup('cursor');
    calls[0].answer();
    await flush();
    engine.setPageIndex(1);
    calls[1].answer();
    await flush();
    engine.refreshServerSide();
    expect(engine.getState().pagination.pageIndex).toBe(0);
    expect(calls[2].req).toMatchObject({ page: 0 });
    expect(calls[2].req.cursor).toBeUndefined();
  });

  it('never asks for a page without its cursor', async () => {
    const { engine, calls } = setup('cursor');
    engine.setPageIndex(2);
    expect(calls).toHaveLength(1);
    expect(calls[0].req.page).toBe(0);
    expect(engine.getState().pagination.pageIndex).toBe(0);
  });
});
