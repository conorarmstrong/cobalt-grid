import { describe, it, expect, vi } from 'vitest';
import { GridEngine, type ServerBlockRequest, type ServerDataSource, type ColumnDef } from '../index';

interface Rec {
  id: string;
  n: number;
}

const flush = () => new Promise<void>((r) => setTimeout(r, 0));
const cols: ColumnDef<Rec>[] = [{ key: 'n', title: 'n' }];

function setup(extra: Partial<ServerDataSource<Rec>> = {}) {
  const calls: Array<{ req: ServerBlockRequest; ok: () => void; fail: (e: unknown) => void }> = [];
  const ds: ServerDataSource<Rec> = {
    blockSize: 10,
    getRows: (req) =>
      new Promise((resolve, reject) => {
        calls.push({
          req,
          ok: () => resolve({ rows: Array.from({ length: 10 }, (_, i) => ({ id: `r${req.startRow + i}`, n: i })), totalRows: 30 }),
          fail: reject,
        });
      }),
    ...extra,
  };
  const engine = new GridEngine<Rec>({ rows: [], columns: cols, serverSide: ds });
  return { engine, calls, ds };
}

describe('onLoadError', () => {
  it('reports a failed load once with the cause, range and query', async () => {
    const onLoadError = vi.fn();
    const { engine, calls } = setup({ onLoadError });
    const boom = new Error('down');
    calls[0].fail(boom);
    await flush();
    expect(onLoadError).toHaveBeenCalledTimes(1);
    const p = onLoadError.mock.calls[0][0];
    expect(p.error).toBe(boom);
    expect(p.message).toBe('down');
    expect(p.startRow).toBe(0);
    expect(p.query.sortModel).toEqual([]);
    expect(engine.getState().serverSide.error).toBe('down');
  });

  it('retry asks for the same rows again', async () => {
    const onLoadError = vi.fn();
    const { engine, calls } = setup({ onLoadError });
    calls[0].fail(new Error('down'));
    await flush();
    onLoadError.mock.calls[0][0].retry();
    expect(calls).toHaveLength(2);
    expect(calls[1].req.startRow).toBe(0);
    calls[1].ok();
    await flush();
    expect(engine.getState().serverSide.error).toBeNull();
  });

  it('does not report a failure that answers an old query, and retry then does nothing', async () => {
    const onLoadError = vi.fn();
    const { engine, calls } = setup({ onLoadError });
    calls[0].fail(new Error('first'));
    await flush();
    const retry = onLoadError.mock.calls[0][0].retry;
    engine.setQuickSearch('x');
    const before = calls.length;
    retry();
    expect(calls).toHaveLength(before);
    // the request for the old query fails late
    const late = calls.length;
    engine.setQuickSearch('y');
    calls[late - 1].fail(new Error('late'));
    await flush();
    expect(onLoadError).toHaveBeenCalledTimes(1);
  });

  it('survives a callback that throws', async () => {
    const { engine, calls } = setup({
      onLoadError: () => {
        throw new Error('bad hook');
      },
    });
    calls[0].fail(new Error('down'));
    await flush();
    expect(engine.getState().serverSide.error).toBe('down');
  });
});
