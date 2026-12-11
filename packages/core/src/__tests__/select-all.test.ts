import { describe, it, expect, vi } from 'vitest';
import { GridEngine, type ColumnDef, type ServerBlockRequest, type ServerBlockResponse, type ServerDataSource } from '../index';

interface Rec {
  id: string;
  n: number;
}
const cols: ColumnDef<Rec>[] = [{ key: 'n', title: 'N', dataType: 'number' }];
const rows: Rec[] = Array.from({ length: 25 }, (_, i) => ({ id: `r${i}`, n: i }));
const flush = () => new Promise<void>((r) => setTimeout(r, 0));

describe('selectAllScope', () => {
  const make = (scope?: 'filtered' | 'page' | 'all') =>
    new GridEngine<Rec>({
      rows,
      columns: cols,
      selectAllScope: scope,
      pagination: { enabled: true, pageIndex: 0, pageSize: 10 },
      filters: [{ colKey: 'n', operator: 'gt', value: 4 }],
    });

  it('covers the filtered rows on every page by default', () => {
    const e = make();
    e.selectAllRows(true);
    expect(e.getState().selectedRowIds.size).toBe(20);
  });

  it('covers only the page shown', () => {
    const e = make('page');
    e.selectAllRows(true);
    expect([...e.getState().selectedRowIds]).toEqual(e.getState().visibleRows.map((r) => r.id));
    expect(e.getState().selectedRowIds.size).toBe(10);
  });

  it('covers rows the filters hide', () => {
    const e = make('all');
    e.selectAllRows(true);
    expect(e.getState().selectedRowIds.size).toBe(25);
    e.selectAllRows(false);
    expect(e.getState().selectedRowIds.size).toBe(0);
  });

  it('changes with setSelectionOptions', () => {
    const e = make();
    e.setSelectionOptions({ selectAllScope: 'page' });
    expect(e.getSelectAllScope()).toBe('page');
    e.setSelectionOptions({ selectAllScope: undefined });
    expect(e.getSelectAllScope()).toBe('filtered');
  });
});

describe('select-all with rows not loaded', () => {
  const all = Array.from({ length: 1000 }, (_, i) => ({ id: `s${i}`, n: i }));
  const source = (getRowIds?: ServerDataSource<Rec>['getRowIds']): ServerDataSource<Rec> => ({
    blockSize: 20,
    maxCachedBlocks: 2,
    getRows: async (req: ServerBlockRequest): Promise<ServerBlockResponse<Rec>> => ({ rows: all.slice(req.startRow, req.endRow), totalRows: all.length }),
    getRowIds,
  });

  it('selects every id the server returns', async () => {
    const getRowIds = vi.fn(async () => all.map((r) => r.id));
    const e = new GridEngine<Rec>({ columns: cols, serverSide: source(getRowIds) });
    await flush();
    e.selectAllRows(true);
    expect(e.getState().selectedRowIds.size).toBeLessThan(1000);
    await flush();
    expect(getRowIds).toHaveBeenCalledTimes(1);
    expect(e.getState().selectedRowIds.size).toBe(1000);
  });

  it('selects only the rows loaded without getRowIds', async () => {
    const e = new GridEngine<Rec>({ columns: cols, serverSide: source() });
    await flush();
    e.selectAllRows(true);
    await flush();
    expect(e.getState().selectedRowIds.size).toBeLessThan(1000);
  });

  it('drops a late answer when the selection changed meanwhile', async () => {
    let finish: (ids: string[]) => void = () => undefined;
    const e = new GridEngine<Rec>({ columns: cols, serverSide: source(() => new Promise((r) => (finish = r))) });
    await flush();
    e.selectAllRows(true);
    e.selectAllRows(false);
    finish(all.map((r) => r.id));
    await flush();
    expect(e.getState().selectedRowIds.size).toBe(0);
  });

  it('asks without the filters for scope all, and not at all for page', async () => {
    const getRowIds = vi.fn(async () => ['s1']);
    const e = new GridEngine<Rec>({ columns: cols, selectAllScope: 'all', quickSearch: undefined, serverSide: source(getRowIds) });
    await flush();
    e.setQuickSearch('7');
    await flush();
    e.selectAllRows(true);
    expect(getRowIds.mock.calls[0]).toEqual([expect.objectContaining({ quickSearch: '', filters: [] })]);
    e.setSelectionOptions({ selectAllScope: 'page' });
    e.selectAllRows(true);
    expect(getRowIds).toHaveBeenCalledTimes(1);
  });

  it('survives a failing getRowIds', async () => {
    const e = new GridEngine<Rec>({ columns: cols, serverSide: source(() => Promise.reject(new Error('x'))) });
    await flush();
    e.selectAllRows(true);
    await flush();
    expect(e.getState().selectedRowIds.size).toBeGreaterThan(0);
  });
});
