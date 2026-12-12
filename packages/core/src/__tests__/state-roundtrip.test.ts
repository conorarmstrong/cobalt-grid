import { describe, it, expect, vi } from 'vitest';
import { GridEngine, createEnterprisePipelineHook, type ColumnDef, type ServerBlockRequest, type ServerBlockResponse, type ServerDataSource } from '../index';

interface Sale {
  id: string;
  region: string;
  team: string;
  revenue: number;
  addr?: { city: string };
}

const data: Sale[] = [
  { id: '1', region: 'EMEA', team: 'A', revenue: 100 },
  { id: '2', region: 'AMER', team: 'A', revenue: 50 },
  { id: '3', region: 'EMEA', team: 'B', revenue: 25 },
];
const columns: ColumnDef<Sale>[] = [
  { key: 'region', title: 'Region' },
  { key: 'team', title: 'Team' },
  { key: 'revenue', title: 'Revenue', dataType: 'number', aggFunc: 'sum' },
];
const make = (options: Record<string, unknown> = {}, cols = columns) => {
  const e = new GridEngine<Sale>({ rows: data, columns: cols, getRowId: (r) => r.id, ...options });
  e.registerPipelineHook(createEnterprisePipelineHook<Sale>());
  return e;
};
const flush = () => new Promise<void>((r) => setTimeout(r, 0));

describe('serializeState round trip', () => {
  const full = () => {
    const e = make({ pivot: { enabled: false, rowGroupColumns: [], pivotColumns: [], valueColumns: [] } });
    e.setPivot({
      enabled: true,
      rowGroupColumns: ['region', 'team'],
      pivotColumns: ['team'],
      valueColumns: [{ colKey: 'revenue', aggFunc: 'sum' }],
      processColumn: () => ({ title: 'x' }),
      rowSubtotals: 'top',
      columnSubtotals: 'end',
      sortColumns: 'desc',
      defaultRowsExpanded: false,
      expandedRows: { a: true },
      filters: [{ colKey: 'region', values: ['EMEA'] }],
    });
    e.setCompoundFilter({ logic: 'OR', conditions: [{ colKey: 'region', operator: 'equals', value: 'EMEA' }, { colKey: 'team', operator: 'in', value: ['A'] }] });
    e.setColumnAggFunc('revenue', 'max');
    e.setGrouping({ columns: ['region'], expandLevel: 0 });
    return e;
  };

  it('survives structuredClone and JSON, and restores every part', () => {
    const e = full();
    const snap = e.serializeState();
    expect(snap.version).toBe(2);
    expect(snap.pivot).not.toHaveProperty('processColumn');
    const viaClone = structuredClone(snap);
    const viaJson = JSON.parse(JSON.stringify(snap));
    for (const copy of [viaClone, viaJson]) {
      const t = make();
      expect(t.restoreState(copy)).toEqual({ dropped: [] });
      const s = t.getState();
      expect(s.compoundFilter).toEqual(snap.compoundFilter);
      expect(s.pivot).toMatchObject({ rowSubtotals: 'top', columnSubtotals: 'end', sortColumns: 'desc', defaultRowsExpanded: false, expandedRows: { a: true }, filters: [{ colKey: 'region', values: ['EMEA'] }] });
      expect(s.columns.find((c) => c.key === 'revenue')?.aggFunc).toBe('max');
      expect(t.serializeState()).toEqual(JSON.parse(JSON.stringify(snap)));
    }
  });

  it('keeps the tree state', () => {
    const e = make();
    e.setTreeData({ enabled: false, expandedIds: { n1: true }, defaultExpanded: true, expandLevel: 2 });
    const t = make();
    t.restoreState(JSON.parse(JSON.stringify(e.serializeState())));
    expect(t.getState().treeData).toMatchObject({ expandedIds: { n1: true }, defaultExpanded: true, expandLevel: 2 });
  });

  it('clears the compound filter with filters: []', () => {
    const e = full();
    e.restoreState({ filters: [] });
    expect(e.getState().compoundFilter).toBeNull();
  });

  it('clears an expand level the saved state does not have', () => {
    const e = make({ grouping: { columns: ['region'], expandedGroups: {} } });
    e.expandToLevel(1);
    expect(e.getState().grouping.expandLevel).toBe(1);
    const snap = JSON.parse(JSON.stringify({ ...e.serializeState(), grouping: { ...e.serializeState().grouping, expandLevel: undefined } }));
    e.restoreState(snap);
    expect(e.getState().grouping.expandLevel).toBeUndefined();
  });

  it('does not share filter values with the grid', () => {
    const e = make();
    e.setColumnFilter({ colKey: 'team', operator: 'in', value: ['A'] });
    const snap = e.serializeState();
    (snap.filters[0].value as string[]).push('B');
    expect(e.getState().filters[0].value).toEqual(['A']);
    const input = { filters: [{ colKey: 'team', operator: 'in', value: ['A'] }] };
    e.restoreState(input);
    (input.filters[0].value as string[]).push('Z');
    expect(e.getState().filters[0].value).toEqual(['A']);
  });

  it('accepts an older version and reports a newer one', () => {
    const e = make();
    expect(e.restoreState({ version: 1, quickSearch: 'a' })).toEqual({ dropped: [] });
    expect(e.getState().quickSearch).toBe('a');
    const r = e.restoreState({ version: 99, quickSearch: 'b', futureThing: 1 } as never);
    expect(r.dropped.map((d) => d.path)).toEqual(['version']);
    expect(e.getState().quickSearch).toBe('b');
  });

  it('keeps a total chosen from the column menu, and null for none', () => {
    const e = make();
    e.setColumnAggFunc('revenue', 'avg');
    e.setColumnAggFunc('team', null);
    const snap = JSON.parse(JSON.stringify(e.serializeState()));
    expect(snap.columnTotals).toEqual({ revenue: 'avg', team: null });
    const t = make();
    t.restoreState(snap);
    expect(t.getState().columns.find((c) => c.key === 'revenue')?.aggFunc).toBe('avg');
    expect(t.serializeState().columnTotals).toEqual({ revenue: 'avg', team: null });
    const bad = t.restoreState({ columnTotals: { revenue: 'nope', gone: 'sum' } } as never);
    expect(bad.dropped).toHaveLength(2);
  });

  it('puts a column the saved order omits last so it can move', () => {
    const e = make();
    e.restoreState({ columnOrder: ['revenue', 'team'] });
    expect(e.getState().columnOrder).toEqual(['revenue', 'team', 'region']);
    e.moveColumn('region', 'revenue');
    expect(e.getState().columnOrder[0]).toBe('region');
  });
});

describe('select-all filtered scope', () => {
  it('selects the filtered rows of a collapsed grouped grid', () => {
    const e = make({ grouping: { columns: ['region'], expandedGroups: {}, defaultExpanded: false } });
    e.selectAllRows(true);
    expect([...e.getState().selectedRowIds].sort()).toEqual(['1', '2', '3']);
  });
});

describe('server select-all with isRowSelectable', () => {
  it('looks rows up by id instead of scanning the sparse visible rows', async () => {
    const all = Array.from({ length: 2000 }, (_, i) => ({ id: `s${i}`, region: 'x', team: 'y', revenue: i }));
    const source: ServerDataSource<Sale> = {
      blockSize: 20,
      getRows: async (req: ServerBlockRequest): Promise<ServerBlockResponse<Sale>> => ({ rows: all.slice(req.startRow, req.endRow), totalRows: all.length }),
      getRowIds: async () => all.map((r) => r.id),
    };
    const e = new GridEngine<Sale>({ columns, serverSide: source, isRowSelectable: () => true });
    await flush();
    const find = vi.spyOn(Array.prototype, 'find');
    e.selectAllRows(true);
    await flush();
    const big = find.mock.contexts.filter((c) => Array.isArray(c) && c.length >= 2000);
    find.mockRestore();
    expect(big).toHaveLength(0);
    expect(e.getState().selectedRowIds.size).toBe(2000);
  });

  it('reads the block size the model settled on', async () => {
    const all = Array.from({ length: 50 }, (_, i) => ({ id: `s${i}`, region: 'x', team: 'y', revenue: i }));
    const source: ServerDataSource<Sale> = {
      blockSize: 0,
      getRows: async (req: ServerBlockRequest): Promise<ServerBlockResponse<Sale>> => ({ rows: all.slice(req.startRow, req.endRow), totalRows: all.length }),
    };
    const e = new GridEngine<Sale>({ columns, serverSide: source });
    await flush();
    await flush();
    expect(e.getState().visibleRows.filter(Boolean).length).toBeGreaterThan(0);
  });
});

describe('applyExternalUpdate', () => {
  it('writes through the column field, including a dot path', () => {
    const cols: ColumnDef<Sale>[] = [
      { key: 'c', title: 'C', field: 'region' },
      { key: 'd', title: 'D', field: 'addr.city' },
    ];
    const e = make({}, cols);
    e.applyExternalUpdate('1', { c: 'APAC', d: 'Dublin' });
    const row = e.getRowById('1')!;
    expect(row.data.region).toBe('APAC');
    expect(row.data.addr?.city).toBe('Dublin');
    expect(row.data).not.toHaveProperty('c');
    expect(e.getCellValue(row, 'd')).toBe('Dublin');
  });
});

describe('page size', () => {
  it('holds setPageSize and setPagination to 1 to 10000 and ignores NaN', () => {
    const e = make();
    e.setPageSize(20000);
    expect(e.getState().pagination.pageSize).toBe(10000);
    e.setPageSize(Number.NaN);
    expect(e.getState().pagination.pageSize).toBe(10000);
    e.setPagination({ pageSize: 0 });
    expect(e.getState().pagination.pageSize).toBe(1);
    e.setPagination({ pageSize: Number.NaN });
    expect(e.getState().pagination.pageSize).toBe(1);
  });
});

describe('row id changes', () => {
  it('replaceRowId keeps user pins and heights', () => {
    const e = make();
    e.pinRows(['1'], 'top');
    e.setRowHeight('1', 80);
    e.replaceRowId('1', 'new');
    expect(e.getRowPin('new')).toBe('top');
    expect(e.getRowPin('1')).toBeUndefined();
    expect(e.getRowHeightOverrides().get('new')).toBe(80);
  });

  it('removeRows with only unknown ids does not emit', () => {
    const e = make();
    const fn = vi.fn();
    e.subscribe(fn);
    e.removeRows(['nope']);
    expect(fn).not.toHaveBeenCalled();
  });
});
