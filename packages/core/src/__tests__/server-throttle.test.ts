import { describe, it, expect, vi, afterEach } from 'vitest';
import { GridEngine, type ColumnDef, type ServerBlockRequest, type ServerDataSource } from '../index';

interface Rec {
  id: string;
  n: number;
}
const cols: ColumnDef<Rec>[] = [{ key: 'n', title: 'n' }];
const flush = () => new Promise<void>((r) => setTimeout(r, 0));

function setup(extra: Partial<ServerDataSource<Rec>> = {}, total = 100) {
  const calls: Array<{ req: ServerBlockRequest; answer: () => void }> = [];
  const engine = new GridEngine<Rec>({
    rows: [],
    columns: cols,
    serverSide: {
      blockSize: 10,
      maxCachedBlocks: 50,
      getRows: (req) =>
        new Promise((resolve) => {
          calls.push({
            req,
            answer: () => {
              const rows: Rec[] = [];
              for (let i = req.startRow; i < Math.min(req.endRow, total); i++) rows.push({ id: `r${i}`, n: i });
              resolve({ rows, totalRows: total });
            },
          });
        }),
      ...extra,
    },
  });
  const starts = () => calls.map((c) => c.req.startRow);
  return { engine, calls, starts };
}

afterEach(() => vi.useRealTimers());

describe('loadAhead', () => {
  it('asks for blocks past the viewport, down the way the user scrolls', async () => {
    const { engine, calls, starts } = setup({ loadAhead: 2 });
    calls.forEach((c) => c.answer());
    await flush();
    calls.length = 0;
    engine.ensureRowsLoaded(30, 35);
    expect(starts().sort((a, b) => a - b)).toEqual([30, 40, 50]);
  });

  it('goes up when the viewport moves up', async () => {
    const { engine, calls, starts } = setup({ loadAhead: 1 });
    calls.forEach((c) => c.answer());
    await flush();
    calls.length = 0;
    engine.ensureRowsLoaded(60, 65);
    calls.forEach((c) => c.answer());
    await flush();
    calls.length = 0;
    engine.ensureRowsLoaded(30, 35);
    expect(starts().sort((a, b) => a - b)).toEqual([20, 30]);
  });

  it('stops at the last block once the total is known', async () => {
    const { engine, calls, starts } = setup({ loadAhead: 3, maxCachedBlocks: 2 }, 25);
    expect(starts()).toEqual([0, 10, 20, 30]);
    calls.forEach((c) => c.answer());
    await flush();
    calls.length = 0;
    engine.ensureRowsLoaded(0, 5);
    calls.forEach((c) => c.answer());
    await flush();
    calls.length = 0;
    engine.ensureRowsLoaded(10, 15);
    expect(starts().filter((s) => s > 20)).toEqual([]);
  });
});

describe('maxConcurrentRequests', () => {
  it('holds blocks back, those in view first, and sends them as others finish', async () => {
    const { engine, calls, starts } = setup({ loadAhead: 3, maxConcurrentRequests: 2 });
    expect(starts()).toEqual([0, 10]);
    calls[0].answer();
    await flush();
    expect(starts()).toEqual([0, 10, 20]);
    expect(engine.getServerSideInfo().pendingBlocks).toBe(2);
    calls[1].answer();
    await flush();
    expect(starts()).toEqual([0, 10, 20, 30]);
  });

  it('sends the rows in view before the blocks ahead', async () => {
    const { engine, calls, starts } = setup({ loadAhead: 2, maxConcurrentRequests: 1 });
    for (let i = 0; i < 3; i++) {
      calls.forEach((c) => c.answer());
      await flush();
    }
    calls.length = 0;
    engine.ensureRowsLoaded(70, 85);
    expect(starts()).toEqual([70]);
    calls[0].answer();
    await flush();
    expect(starts()).toEqual([70, 80]);
  });
});

describe('requestDelay', () => {
  it('sends the first blocks at once and waits to send blocks for a new place', async () => {
    vi.useFakeTimers();
    const { engine, calls, starts } = setup({ requestDelay: 100 });
    expect(starts()).toEqual([0]);
    calls[0].answer();
    await vi.advanceTimersByTimeAsync(0);
    calls.length = 0;
    engine.ensureRowsLoaded(30, 35);
    engine.ensureRowsLoaded(50, 55);
    engine.ensureRowsLoaded(70, 75);
    expect(calls).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(99);
    expect(calls).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(2);
    expect(starts()).toEqual([70]);
  });
});
