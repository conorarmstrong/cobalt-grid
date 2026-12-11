import { describe, it, expect, vi } from 'vitest';
import { GridEngine, type ServerBlockRequest, type ColumnDef } from '../index';

interface Rec {
  id: string;
  n: number;
}
const flush = () => new Promise<void>((r) => setTimeout(r, 0));
const cols: ColumnDef<Rec>[] = [{ key: 'n', title: 'n' }];

function make(total: number | undefined, opts: { blockSize?: number } = {}) {
  const N = 25;
  const getRows = vi.fn(async (req: ServerBlockRequest) => {
    const end = Math.min(req.endRow, N);
    const rows = Array.from({ length: Math.max(0, end - req.startRow) }, (_, i) => ({ id: `r${req.startRow + i}`, n: req.startRow + i }));
    return total === undefined ? { rows, hasMore: end < N } : { rows, totalRows: total };
  });
  const engine = new GridEngine<Rec>({ rows: [], columns: cols, serverSide: { getRows, blockSize: opts.blockSize ?? 10 } });
  return { engine, getRows };
}

describe('fetchServerRows', () => {
  it('reads every row, block by block, under the current query', async () => {
    const { engine, getRows } = make(25);
    await flush();
    engine.setQuickSearch('q');
    await flush();
    getRows.mockClear();
    const progress: number[] = [];
    const res = await engine.fetchServerRows({ onProgress: (p) => progress.push(p.loaded) });
    expect(res.complete).toBe(true);
    expect(res.total).toBe(25);
    expect(res.rows.map((r) => r.id)).toHaveLength(25);
    expect(res.rows[24].id).toBe('r24');
    expect(getRows.mock.calls.map((c) => [c[0].startRow, c[0].quickSearch])).toEqual([[0, 'q'], [10, 'q'], [20, 'q']]);
    expect(progress).toEqual([10, 20, 25]);
    // the grid itself is untouched
    expect(engine.getState().visibleRows.filter(Boolean).length).toBeLessThanOrEqual(25);
  });

  it('works without a total, following hasMore', async () => {
    const { engine } = make(undefined);
    await flush();
    const res = await engine.fetchServerRows({ blockSize: 5 });
    expect(res.rows).toHaveLength(25);
    expect(res.complete).toBe(true);
  });

  it('stops at maxRows and says it is not complete', async () => {
    const { engine } = make(25);
    const res = await engine.fetchServerRows({ maxRows: 12 });
    expect(res.rows).toHaveLength(12);
    expect(res.complete).toBe(false);
  });

  it('stops when aborted, and when a block fails', async () => {
    const { engine, getRows } = make(25);
    const ctl = new AbortController();
    const p = engine.fetchServerRows({ signal: ctl.signal, onProgress: () => ctl.abort() });
    await expect(p).rejects.toMatchObject({ name: 'AbortError' });
    getRows.mockRejectedValueOnce(new Error('down'));
    await expect(engine.fetchServerRows()).rejects.toThrow('down');
  });

  it('refuses without a data source', async () => {
    const e = new GridEngine<Rec>({ rows: [], columns: cols });
    await expect(e.fetchServerRows()).rejects.toThrow();
  });
});
