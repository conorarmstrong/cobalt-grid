import { describe, it, expect } from 'vitest';
import { GridEngine, createEnterprisePipelineHook, type ServerBlockRequest, type ServerBlockResponse, type ServerDataSource, type ColumnDef } from '../index';

interface Rec {
  id: string;
  n: number;
  m: number;
}

const flush = () => new Promise<void>((r) => setTimeout(r, 0));

function setup(opts: { cols?: ColumnDef<Rec>[]; ds?: Partial<ServerDataSource<Rec>>; grandTotal?: 'top' | 'bottom'; grouping?: string[] } = {}) {
  const calls: Array<{ req: ServerBlockRequest; answer: (r: Partial<ServerBlockResponse<Rec>>) => void }> = [];
  const ds: ServerDataSource<Rec> = {
    blockSize: 10,
    getRows: (req) =>
      new Promise((resolve) => {
        calls.push({
          req,
          answer: (r) => resolve({ rows: Array.from({ length: 3 }, (_, i) => ({ id: `r${i}`, n: i, m: 1 })), totalRows: 3, ...r }),
        });
      }),
    ...opts.ds,
  };
  const cols = opts.cols ?? [
    { key: 'n', title: 'n', aggFunc: 'sum' },
    { key: 'm', title: 'm', aggFunc: 'max' },
  ];
  const engine = new GridEngine<Rec>({
    rows: [],
    columns: cols,
    serverSide: ds,
    ...(opts.grandTotal ? { grandTotal: opts.grandTotal } : {}),
    ...(opts.grouping ? { grouping: { columns: opts.grouping } } : {}),
  } as never);
  engine.registerPipelineHook(createEnterprisePipelineHook<Rec>());
  return { engine, calls };
}

describe('server grand total', () => {
  it('asks for aggregates and pins the row the server sends', async () => {
    const { engine, calls } = setup({ grandTotal: 'bottom' });
    expect(calls[0].req.aggregates).toEqual([
      { colKey: 'n', fn: 'sum' },
      { colKey: 'm', fn: 'max' },
    ]);
    calls[0].answer({ grandTotal: { n: 300, m: 9 } });
    await flush();
    const pinned = engine.getState().pinnedBottomRows;
    expect(pinned).toHaveLength(1);
    expect(pinned[0]).toMatchObject({ total: 'grand', data: { n: 300, m: 9 } });
    expect(engine.getState().totalRowCount).toBe(3);
  });

  it('puts it at the top, and takes it away when turned off', async () => {
    const { engine, calls } = setup({ grandTotal: 'top' });
    calls[0].answer({ grandTotal: { n: 1, m: 2 } });
    await flush();
    expect(engine.getState().pinnedTopRows[0]?.total).toBe('grand');
    engine.setTotals({ grandTotal: null });
    expect(engine.getState().pinnedTopRows).toHaveLength(0);
  });

  it('sends no aggregates, and shows no row, when the grand total is off', async () => {
    const { engine, calls } = setup();
    expect(calls[0].req.aggregates).toBeUndefined();
    calls[0].answer({ grandTotal: { n: 1, m: 2 } });
    await flush();
    expect(engine.getState().pinnedBottomRows).toHaveLength(0);
  });

  it('drops the old total when the query changes, and ignores a late answer to the old query', async () => {
    const { engine, calls } = setup({ grandTotal: 'bottom' });
    calls[0].answer({ grandTotal: { n: 1, m: 1 } });
    await flush();
    engine.setQuickSearch('x');
    expect(engine.getState().pinnedBottomRows).toHaveLength(0);
    engine.setQuickSearch('y');
    calls[1].answer({ grandTotal: { n: 111, m: 1 } });
    await flush();
    expect(engine.getState().pinnedBottomRows).toHaveLength(0);
    calls[2].answer({ grandTotal: { n: 222, m: 1 } });
    await flush();
    expect(engine.getState().pinnedBottomRows[0].data).toMatchObject({ n: 222 });
  });

  it('reads the total from the outermost group level', async () => {
    const { engine, calls } = setup({ grandTotal: 'bottom', grouping: ['m'] });
    calls[0].answer({ rows: [], groups: [{ key: 1, count: 3 }], totalRows: 1, grandTotal: { n: 3, m: 1 } });
    await flush();
    expect(engine.getState().pinnedBottomRows[0]).toMatchObject({ total: 'grand', data: { n: 3 } });
  });
});

describe('customAggregates', () => {
  const cols: ColumnDef<Rec>[] = [
    { key: 'n', title: 'n', aggFunc: 'sum' },
    { key: 'm', title: 'm', aggFunc: 'distinctCount' },
    { key: 'x', title: 'x', aggFunc: () => 1 } as ColumnDef<Rec>,
  ];

  it('sends the other aggregate names, and functions as custom, only when asked', async () => {
    const off = setup({ cols, grandTotal: 'bottom' });
    expect(off.calls[0].req.aggregates).toEqual([{ colKey: 'n', fn: 'sum' }]);
    const on = setup({ cols, grandTotal: 'bottom', ds: { customAggregates: true } });
    expect(on.calls[0].req.aggregates).toEqual([
      { colKey: 'n', fn: 'sum' },
      { colKey: 'm', fn: 'distinctCount' },
      { colKey: 'x', fn: 'custom' },
    ]);
  });

  it('sends them for group rows too', async () => {
    const on = setup({ cols, grouping: ['n'], ds: { customAggregates: true } });
    expect(on.calls[0].req.aggregates).toHaveLength(3);
    const off = setup({ cols, grouping: ['n'] });
    expect(off.calls[0].req.aggregates).toEqual([{ colKey: 'n', fn: 'sum' }]);
  });
});
