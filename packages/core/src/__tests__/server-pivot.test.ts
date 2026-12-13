import { createLazyEnterpriseHook } from '../enterprise-hook.js';
import { describe, it, expect, vi } from 'vitest';
import { GridEngine, createEnterprisePipelineHook, type ColumnDef, type ServerBlockRequest, type ServerBlockResponse } from '../index';

interface Rec {
  id: string;
  region: string;
  year: string;
  sales: number;
}
const cols: ColumnDef<Rec>[] = [
  { key: 'region', title: 'Region' },
  { key: 'year', title: 'Year' },
  { key: 'sales', title: 'Sales', dataType: 'number' },
];
const flush = () => new Promise<void>((r) => setTimeout(r, 0));

const PIVOT_COLUMNS = [
  { key: 'pv::2023::sales', title: '2023', groupHeader: '2023', valueColumn: 'sales', pivotValues: ['2023'] },
  { key: 'pv::2024::sales', title: '2024', groupHeader: '2024', valueColumn: 'sales', pivotValues: ['2024'] },
  { key: 'pv::TOTAL::sales', title: 'Total Sales', valueColumn: 'sales', kind: 'total' as const },
];

function make(extra: Record<string, unknown> = {}, source: Record<string, unknown> = {}) {
  const calls: ServerBlockRequest[] = [];
  const getRows = vi.fn(async (req: ServerBlockRequest): Promise<ServerBlockResponse<Rec>> => {
    calls.push(req);
    if (req.pivot) {
      const rows = [
        { region: 'East', 'pv::2023::sales': 10, 'pv::2024::sales': 20, 'pv::TOTAL::sales': 30 },
        { region: 'West', 'pv::2023::sales': 5, 'pv::2024::sales': null, 'pv::TOTAL::sales': 5 },
      ];
      return { rows: rows.slice(req.startRow, req.endRow) as never, totalRows: rows.length, pivotColumns: PIVOT_COLUMNS };
    }
    return { rows: [{ id: 'a', region: 'East', year: '2023', sales: 10 }], totalRows: 1 };
  });
  const e = new GridEngine<Rec>({
    rows: [],
    columns: cols,
    getRowId: (r) => r.id,
    serverSide: { getRows, blockSize: 10, pivot: true, ...source },
    ...extra,
  });
  return { e, calls, getRows };
}

const pivotOn = { enabled: true, rowGroupColumns: ['region'], pivotColumns: ['year'], valueColumns: [{ colKey: 'sales', aggFunc: 'sum' as const }], showRowTotals: true };

describe('server-side pivot', () => {
  it('asks for pivoted rows and shows the columns the server made', async () => {
    const { e, calls } = make({ pivot: pivotOn });
    await flush();
    expect(calls[0].pivot).toEqual({
      rowColumns: ['region'],
      pivotColumns: ['year'],
      valueColumns: [{ colKey: 'sales', fn: 'sum' }],
      rowTotals: true,
      sortColumns: 'asc',
      grandTotal: true,
    });
    expect(calls[0].groupColumns).toEqual([]);
    expect(e.getState().visibleColumns.map((c) => c.key)).toEqual(['region', 'pv::2023::sales', 'pv::2024::sales', 'pv::TOTAL::sales']);
    const total = e.getState().visibleColumns.at(-1);
    expect(total).toMatchObject({ title: 'Total Sales', pinned: 'right' });
    expect(e.getState().visibleColumns[1]).toMatchObject({ title: '2023', groupHeader: '2023', align: 'right' });
    const rows = e.getState().visibleRows;
    expect(rows.map((r) => r.id)).toEqual(['pivot-row::["East"]', 'pivot-row::["West"]']);
    expect(rows[0].data).toMatchObject({ region: 'East', 'pv::2023::sales': 10 });
    expect(e.getState().totalRowCount).toBe(2);
  });

  it('asks for no grand total with showGrandTotal off, and sends a filter by label values on a text column', async () => {
    const { calls } = make({ pivot: { ...pivotOn, showGrandTotal: false, filters: [{ colKey: 'region', values: ['East'] }, { colKey: 'year', label: { operator: 'equals', value: '2023' } }, { colKey: 'sales', values: ['1'] }] } });
    await flush();
    expect(calls[0].pivot?.grandTotal).toBeUndefined();
    expect(calls[0].pivot?.filters).toEqual([{ colKey: 'region', values: ['East'] }]);
  });

  it('pins the grand total row the server gave, where grandTotalRow says', async () => {
    const getRows = vi.fn(async (req: ServerBlockRequest): Promise<ServerBlockResponse<Rec>> => {
      const rows = [{ region: 'East', 'pv::2023::sales': 10, 'pv::2024::sales': 20, 'pv::TOTAL::sales': 30 }];
      return { rows: rows as never, totalRows: 1, pivotColumns: PIVOT_COLUMNS, grandTotal: { 'pv::2023::sales': 10, 'pv::2024::sales': 20, 'pv::TOTAL::sales': 30 }, ...(req.pivot ? {} : {}) };
    });
    const e = new GridEngine<Rec>({ rows: [], columns: cols, getRowId: (r) => r.id, serverSide: { getRows, blockSize: 10, pivot: true }, pivot: pivotOn });
    e.registerPipelineHook(createEnterprisePipelineHook<Rec>());
    await flush();
    const bottom = e.getState().pinnedBottomRows;
    expect(bottom).toHaveLength(1);
    expect(bottom[0].total).toBe('grand');
    expect(bottom[0].data).toMatchObject({ region: 'Grand Total', 'pv::2023::sales': 10, 'pv::TOTAL::sales': 30 });
    e.setPivot({ grandTotalRow: 'top' });
    await flush();
    expect(e.getState().pinnedTopRows[0]?.total).toBe('grand');
    expect(e.getState().pinnedBottomRows).toHaveLength(0);
    e.setPivot({ showGrandTotal: false });
    await flush();
    expect(e.getState().pinnedTopRows).toHaveLength(0);
  });

  it('sends the sort on a generated column to the server and asks again', async () => {
    const { e, calls } = make({ pivot: pivotOn });
    await flush();
    calls.length = 0;
    e.setSortModel([{ colKey: 'pv::2023::sales', direction: 'desc' }]);
    await flush();
    expect(calls).toHaveLength(1);
    expect(calls[0].sortModel).toEqual([{ colKey: 'pv::2023::sales', direction: 'desc' }]);
  });

  it('asks again when the pivot changes, and goes back to plain rows when it is turned off', async () => {
    const { e, calls } = make({ pivot: pivotOn });
    await flush();
    calls.length = 0;
    e.setPivot({ showRowTotals: false });
    await flush();
    expect(calls[0].pivot?.rowTotals).toBeUndefined();
    e.setPivot({ enabled: false });
    await flush();
    expect(calls.at(-1)?.pivot).toBeUndefined();
    expect(e.getState().visibleColumns.map((c) => c.key)).toEqual(['region', 'year', 'sales']);
  });

  it('applies filters and search to the pivot request', async () => {
    const { e, calls } = make({ pivot: pivotOn });
    await flush();
    calls.length = 0;
    e.setColumnFilter({ colKey: 'region', operator: 'equals', value: 'East' });
    e.setQuickSearch('e');
    await flush();
    expect(calls.at(-1)).toMatchObject({ filters: [{ colKey: 'region', operator: 'equals', value: 'East' }], quickSearch: 'e', pivot: { rowColumns: ['region'] } });
  });

  it('sends rowSubtotals only with pivotSubtotals on the source and two row columns, and shows the subtotal rows as totals rows', async () => {
    const two = { ...pivotOn, rowGroupColumns: ['region', 'year'], pivotColumns: [], rowSubtotals: 'bottom' as const };
    const off = make({ pivot: two });
    await flush();
    expect(off.calls[0].pivot?.rowSubtotals).toBeUndefined();
    const one = make({ pivot: { ...pivotOn, rowSubtotals: 'bottom' } }, { pivotSubtotals: true });
    await flush();
    expect(one.calls[0].pivot?.rowSubtotals).toBeUndefined();
    const calls: ServerBlockRequest[] = [];
    const e = new GridEngine<Rec>({
      rows: [],
      columns: cols,
      getRowId: (r) => r.id,
      pivot: two,
      serverSide: {
        pivotSubtotals: true,
        blockSize: 10,
        pivot: true,
        getRows: async (req) => {
          calls.push(req);
          const rows = [
            { region: 'East', year: '2023', 'pv::all': 10 },
            { region: 'East', year: null, 'pv::all': 10 },
            { region: 'West', year: '2023', 'pv::all': 5 },
            { region: 'West', year: null, 'pv::all': 5 },
          ];
          return { rows: rows as never, totalRows: 4, pivotSubtotalLevels: [0, 1, 0, 1], pivotColumns: [{ key: 'pv::all', title: 'All', valueColumn: 'sales', pivotValues: [] }] };
        },
      },
    });
    await flush();
    expect(calls[0].pivot?.rowSubtotals).toBe('bottom');
    const rows = e.getState().visibleRows;
    expect(rows.map((r) => [r.kind, r.total ?? null, r.depth ?? null, r.groupValue ?? null])).toEqual([
      ['data', null, null, null],
      ['group', 'group', 0, 'Total East'],
      ['data', null, null, null],
      ['group', 'group', 0, 'Total West'],
    ]);
    expect(new Set(rows.map((r) => r.id)).size).toBe(4);
  });

  it('labels server subtotal rows with the grid words for totals', async () => {
    const two = { ...pivotOn, rowGroupColumns: ['region', 'year'], pivotColumns: [], rowSubtotals: 'bottom' as const };
    const hook = createLazyEnterpriseHook<Rec>({ labels: { total: (name: string) => `Summe ${name}` } });
    const e = new GridEngine<Rec>({
      rows: [],
      columns: cols,
      getRowId: (r) => r.id,
      pivot: two,
      serverSide: {
        pivotSubtotals: true,
        blockSize: 10,
        pivot: true,
        getRows: async () => ({
          rows: [{ region: 'East', year: '2023', 'pv::all': 10 }, { region: 'East', year: null, 'pv::all': 10 }] as never,
          totalRows: 2,
          pivotSubtotalLevels: [0, 1],
          pivotColumns: [{ key: 'pv::all', title: 'All', valueColumn: 'sales', pivotValues: [] }],
        }),
      },
    });
    e.registerPipelineHook(hook);
    await flush();
    expect(e.getState().visibleRows.map((r) => r.groupValue ?? null)).toEqual([null, 'Summe East']);
  });

  it('ignores the pivot for a data source that does not say it can pivot', async () => {
    const { e, calls } = make({ pivot: pivotOn }, { pivot: undefined });
    await flush();
    expect(calls[0].pivot).toBeUndefined();
    expect(e.getState().visibleColumns.map((c) => c.key)).toEqual(['region', 'year', 'sales']);
  });

  it('ignores group columns while the server pivots', async () => {
    const { e, calls } = make({ pivot: pivotOn, grouping: { columns: ['region'] } });
    await flush();
    expect(calls[0].groupColumns).toEqual([]);
    expect(e.getState().visibleRows.every((r) => r.kind !== 'group')).toBe(true);
  });
});
