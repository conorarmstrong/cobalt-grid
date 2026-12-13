import { describe, it, expect, vi } from 'vitest';
import { GridEngine, type ColumnDef, type ServerBlockRequest, type ServerViewportPush } from '../index';

interface Rec {
  id: string;
  n: number;
}
const cols: ColumnDef<Rec>[] = [{ key: 'n', title: 'n' }];
const flush = () => new Promise<void>((r) => setTimeout(r, 0));

/** A server that holds a window and pushes it, with a total of 100 rows. */
function make(extra: Record<string, unknown> = {}) {
  let receive: (p: ServerViewportPush<Rec>) => void = () => undefined;
  const windows: ServerBlockRequest[] = [];
  const stop = vi.fn();
  const rowsFor = (from: number, to: number): Rec[] =>
    Array.from({ length: Math.max(0, Math.min(to, 100) - from) }, (_, i) => ({ id: `r${from + i}`, n: from + i }));
  const getRows = vi.fn(async () => ({ rows: [], totalRows: 0 }));
  const e = new GridEngine<Rec>({
    rows: [],
    columns: cols,
    getRowId: (r) => r.id,
    defaultRowHeight: 20,
    serverSide: {
      blockSize: 10,
      getRows,
      viewport: {
        setViewport: (r) => windows.push(r),
        connect: (fn) => {
          receive = fn;
          return stop;
        },
      },
    },
    ...extra,
  });
  const push = (from: number, to: number, total = 100) => receive({ startRow: from, rows: rowsFor(from, to), totalRows: total });
  return { e, windows, push, getRows, stop, receive: (p: ServerViewportPush<Rec>) => receive(p) };
}

describe('viewport row model', () => {
  it('tells the server the window instead of asking for blocks, and shows what it pushes', async () => {
    const { e, windows, push, getRows } = make();
    await flush();
    expect(windows).toHaveLength(1);
    expect(windows[0]).toMatchObject({ startRow: 0, endRow: 10, sortModel: [], quickSearch: '' });
    expect(e.getState().visibleRows.filter(Boolean)).toHaveLength(0);
    expect(e.getState().serverSide.loading).toBe(true);
    push(0, 10);
    await flush();
    expect(e.getState().visibleRows.filter(Boolean).map((r) => r.id)).toEqual(Array.from({ length: 10 }, (_, i) => `r${i}`));
    expect(e.getState().totalRowCount).toBe(100);
    expect(e.getState().serverSide.loading).toBe(false);
    expect(getRows).not.toHaveBeenCalled();
  });

  it('moves the window as the grid scrolls, and drops rows outside it', async () => {
    const { e, windows, push } = make();
    await flush();
    push(0, 10);
    await flush();
    e.ensureRowsLoaded(35, 52);
    await flush();
    expect(windows.at(-1)).toMatchObject({ startRow: 30, endRow: 60 });
    push(30, 60);
    await flush();
    const rows = e.getState().visibleRows;
    expect(rows[0]).toBeUndefined();
    expect(rows[35]?.id).toBe('r35');
    expect(rows[59]?.id).toBe('r59');
    expect(e.getServerSideInfo().cachedBlocks).toBe(3);
  });

  it('does not repeat a window it has sent, and ignores rows from before the window moved', async () => {
    const { e, windows, push } = make();
    await flush();
    push(0, 10);
    await flush();
    e.ensureRowsLoaded(0, 9);
    await flush();
    expect(windows).toHaveLength(1);
    e.ensureRowsLoaded(50, 59);
    await flush();
    push(0, 10);
    await flush();
    expect(e.getState().visibleRows[0]).toBeUndefined();
  });

  it('puts a pushed change to one row in place', async () => {
    const { e, push, receive } = make();
    await flush();
    push(0, 10);
    await flush();
    receive({ startRow: 3, rows: [{ id: 'r3', n: 999 }] });
    expect(e.getState().visibleRows[3]?.data.n).toBe(999);
    expect(e.getState().visibleRows[4]?.data.n).toBe(4);
  });

  it('sends the window again after a new sort, and when blocks go stale', async () => {
    const { e, windows, push } = make();
    await flush();
    push(0, 10);
    await flush();
    e.setSortModel([{ colKey: 'n', direction: 'desc' }]);
    await flush();
    expect(windows.at(-1)?.sortModel).toEqual([{ colKey: 'n', direction: 'desc' }]);
    push(0, 10);
    await flush();
    const before = windows.length;
    e.markServerBlocksStale();
    await flush();
    expect(windows.length).toBe(before + 1);
    push(0, 10);
    await flush();
    expect(e.getServerSideInfo().staleBlocks).toBe(0);
  });

  it('follows the total the server pushes', async () => {
    const { e, push } = make();
    await flush();
    push(0, 10, 100);
    await flush();
    push(0, 10, 8);
    await flush();
    expect(e.getState().totalRowCount).toBe(8);
  });

  it('stops the pushes when the data source is taken away', async () => {
    const { e, stop } = make();
    await flush();
    e.setServerSide(null);
    expect(stop).toHaveBeenCalled();
  });
});
