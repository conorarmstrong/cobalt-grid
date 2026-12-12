import { describe, it, expect } from 'vitest';
import { GridEngine, createEnterprisePipelineHook, getPivotRecords, type ColumnDef, type GridRow, type PivotConfig } from '../index';
import { buildPivotTable } from '../enterprise-engine.js';

interface Sale {
  id: string;
  region: string;
  country: string;
  year: string;
  quarter: string;
  revenue: number;
}

const data: Sale[] = [
  { id: '1', region: 'EMEA', country: 'UK', year: '2023', quarter: 'Q1', revenue: 100 },
  { id: '2', region: 'EMEA', country: 'UK', year: '2024', quarter: 'Q1', revenue: 40 },
  { id: '3', region: 'EMEA', country: 'FR', year: '2024', quarter: 'Q2', revenue: 60 },
  { id: '4', region: 'AMER', country: 'US', year: '2023', quarter: 'Q2', revenue: 300 },
  { id: '5', region: 'AMER', country: 'CA', year: '2024', quarter: 'Q1', revenue: 20 },
  { id: '6', region: 'APAC', country: 'JP', year: '2024', quarter: 'Q2', revenue: 5 },
];
const rows: GridRow<Sale>[] = data.map((d) => ({ id: d.id, data: d, kind: 'data' }));
const cols: ColumnDef<Sale>[] = [
  { key: 'region', title: 'Region' },
  { key: 'country', title: 'Country' },
  { key: 'year', title: 'Year' },
  { key: 'quarter', title: 'Quarter' },
  { key: 'revenue', title: 'Revenue', dataType: 'number', aggFunc: 'sum' },
];
const cfg = (extra: Partial<PivotConfig> = {}): PivotConfig => ({
  enabled: true,
  rowGroupColumns: ['region'],
  pivotColumns: ['year'],
  valueColumns: [{ colKey: 'revenue', aggFunc: 'sum' }],
  showRowTotals: true,
  showGrandTotal: true,
  ...extra,
});
const cell = (r: GridRow<Sale>, k: string) => (r.data as Record<string, unknown>)[k];
const regions = (out: GridRow<Sale>[]) => out.map((r) => String(cell(r, 'region')));

describe('7.93 sort the result and change its columns', () => {
  it('sorts the rows by a column the pivot made', () => {
    const sort = [{ colKey: 'pivot::TOTAL::revenue::sum', direction: 'desc' as const }];
    const out = buildPivotTable(rows, cols, cfg(), undefined, sort).rows;
    expect(regions(out)).toEqual(['AMER', 'EMEA', 'APAC', 'Grand Total']);
  });

  it('leaves the order alone when the sort is on a source column', () => {
    const sort = [{ colKey: 'region', direction: 'desc' as const }];
    const plain = buildPivotTable(rows, cols, cfg()).rows;
    expect(buildPivotTable(rows, cols, cfg(), undefined, sort).rows).toEqual(plain);
  });

  it('orders the made columns down with sortColumns', () => {
    const keys = buildPivotTable(rows, cols, cfg({ sortColumns: 'desc' })).columns.map((c) => c.key);
    expect(keys.indexOf('pivot::2024::revenue::sum')).toBeLessThan(keys.indexOf('pivot::2023::revenue::sum'));
  });

  it('lets processColumn change a column but not its key', () => {
    const seen: string[] = [];
    const { columns } = buildPivotTable(
      rows,
      cols,
      cfg({
        processColumn: ({ column, kind, pivotValues }) => {
          seen.push(`${kind}:${pivotValues.join('/')}`);
          return { title: `${column.title}!`, key: 'hacked', width: 77 };
        },
      })
    );
    const col = columns.find((c) => c.key === 'pivot::2023::revenue::sum')!;
    expect(col.title).toBe('2023!');
    expect(col.width).toBe(77);
    expect(columns.some((c) => c.key === 'hacked')).toBe(false);
    expect(seen).toContain('value:2023');
    expect(seen).toContain('rowTotal:');
  });

  it('sorts through the engine from a header toggle', () => {
    const engine = new GridEngine<Sale>({ rows: data, columns: cols });
    engine.registerPipelineHook(createEnterprisePipelineHook<Sale>());
    engine.setPivot(cfg());
    engine.toggleSort('pivot::TOTAL::revenue::sum');
    expect(regions(engine.getState().visibleRows)).toEqual(['APAC', 'EMEA', 'AMER', 'Grand Total']);
  });
});

describe('7.113 the records behind a pivot cell', () => {
  it('returns the records of a cell, a row total and the grand total', () => {
    const { columns, rows: out } = buildPivotTable(rows, cols, cfg());
    const emea = out.find((r) => cell(r, 'region') === 'EMEA')!;
    const c2024 = columns.find((c) => c.key === 'pivot::2024::revenue::sum')!;
    const total = columns.find((c) => c.key === 'pivot::TOTAL::revenue::sum')!;
    expect(getPivotRecords(emea, c2024).map((r) => r.id)).toEqual(['2', '3']);
    expect(getPivotRecords(emea, total).map((r) => r.id)).toEqual(['1', '2', '3']);
    expect(getPivotRecords(emea).map((r) => r.id)).toEqual(['1', '2', '3']);
    const grand = out[out.length - 1];
    expect(getPivotRecords(grand, c2024)).toHaveLength(4);
  });

  it('is empty for a row that is not from a pivot', () => {
    expect(getPivotRecords(rows[0])).toEqual([]);
    expect(getPivotRecords(undefined)).toEqual([]);
  });

  it('works on the columns and rows the engine shows', () => {
    const engine = new GridEngine<Sale>({ rows: data, columns: cols });
    engine.registerPipelineHook(createEnterprisePipelineHook<Sale>());
    engine.setPivot(cfg());
    const s = engine.getState();
    const col = s.visibleColumns.find((c) => c.key === 'pivot::2023::revenue::sum')!;
    const amer = s.visibleRows.find((r) => cell(r, 'region') === 'AMER')!;
    expect(getPivotRecords(amer, col).map((r) => r.id)).toEqual(['4']);
  });
});

describe('7.116 switching between the pivot and the normal view', () => {
  it('keeps the settings while off and brings the pivot back', () => {
    const engine = new GridEngine<Sale>({ rows: data, columns: cols });
    engine.registerPipelineHook(createEnterprisePipelineHook<Sale>());
    engine.setPivot(cfg());
    expect(engine.getState().visibleColumns.some((c) => c.key.startsWith('pivot::'))).toBe(true);
    engine.setPivot({ enabled: false });
    expect(engine.getState().visibleColumns.map((c) => c.key)).toEqual(cols.map((c) => c.key));
    expect(engine.getState().visibleRows).toHaveLength(6);
    engine.setPivot({ enabled: true });
    expect(engine.getState().visibleRows).toHaveLength(4);
    expect(engine.getState().pivot.valueColumns).toHaveLength(1);
  });
});

describe('7.117 and 7.137 subtotals, and opening and closing groups', () => {
  const sub = (extra: Partial<PivotConfig> = {}) =>
    cfg({ rowGroupColumns: ['region', 'country'], rowSubtotals: 'top', ...extra });

  it('adds a subtotal row above each group', () => {
    const out = buildPivotTable(rows, cols, sub()).rows;
    expect(out.map((r) => `${r.kind}:${r.id}`)).toEqual([
      'group:pivot-group::EMEA',
      'data:pivot-row::EMEA::UK',
      'data:pivot-row::EMEA::FR',
      'group:pivot-group::AMER',
      'data:pivot-row::AMER::US',
      'data:pivot-row::AMER::CA',
      'group:pivot-group::APAC',
      'data:pivot-row::APAC::JP',
      'group:pivot-grand-total',
    ]);
    const emea = out[0];
    expect(cell(emea, 'pivot::TOTAL::revenue::sum')).toBe(200);
    expect(cell(emea, 'pivot::2024::revenue::sum')).toBe(100);
    expect(emea.groupField).toBe('region');
    expect(emea.groupChildCount).toBe(3);
    expect(emea.isExpanded).toBe(true);
  });

  it('places the subtotal below the group', () => {
    const out = buildPivotTable(rows, cols, sub({ rowSubtotals: 'bottom' })).rows;
    expect(out.slice(0, 3).map((r) => r.id)).toEqual(['pivot-row::EMEA::UK', 'pivot-row::EMEA::FR', 'pivot-group::EMEA']);
  });

  it('shows a closed group as its own row and opens it again from the engine', () => {
    const engine = new GridEngine<Sale>({ rows: data, columns: cols });
    engine.registerPipelineHook(createEnterprisePipelineHook<Sale>());
    engine.setPivot(sub());
    engine.toggleGroupExpanded('pivot-group::EMEA');
    expect(engine.getState().visibleRows.map((r) => r.id)).toEqual([
      'pivot-group::EMEA',
      'pivot-group::AMER',
      'pivot-row::AMER::US',
      'pivot-row::AMER::CA',
      'pivot-group::APAC',
      'pivot-row::APAC::JP',
      'pivot-grand-total',
    ]);
    expect(engine.getState().visibleRows[0].isExpanded).toBe(false);
    engine.toggleGroupExpanded('pivot-group::EMEA');
    expect(engine.getState().visibleRows).toHaveLength(9);
    engine.setPivotRowsExpanded(false);
    expect(engine.getState().visibleRows.map((r) => r.id)).toEqual([
      'pivot-group::EMEA',
      'pivot-group::AMER',
      'pivot-group::APAC',
      'pivot-grand-total',
    ]);
  });

  it('sorts groups by their totals and rows inside each group', () => {
    const sort = [{ colKey: 'pivot::TOTAL::revenue::sum', direction: 'desc' as const }];
    const out = buildPivotTable(rows, cols, sub(), undefined, sort).rows;
    expect(out.map((r) => r.id).filter((id) => String(id).startsWith('pivot-group::'))).toEqual([
      'pivot-group::AMER',
      'pivot-group::EMEA',
      'pivot-group::APAC',
    ]);
    expect(out[1].id).toBe('pivot-row::AMER::US');
  });

  it('remembers the records of a subtotal row', () => {
    const { columns, rows: out } = buildPivotTable(rows, cols, sub());
    const col = columns.find((c) => c.key === 'pivot::2024::revenue::sum')!;
    expect(getPivotRecords(out[0], col).map((r) => r.id)).toEqual(['2', '3']);
  });

  it('adds a subtotal column for each group of pivot columns, at the end or the start', () => {
    const pc = { pivotColumns: ['year', 'quarter'] };
    const end = buildPivotTable(rows, cols, cfg({ ...pc, columnSubtotals: 'end', showRowTotals: false }));
    expect(end.columns.slice(1).map((c) => c.key)).toEqual([
      'pivot::2023 / Q1::revenue::sum',
      'pivot::2023 / Q2::revenue::sum',
      'pivot::TOTAL::2023::revenue::sum',
      'pivot::2024 / Q1::revenue::sum',
      'pivot::2024 / Q2::revenue::sum',
      'pivot::TOTAL::2024::revenue::sum',
    ]);
    const start = buildPivotTable(rows, cols, cfg({ ...pc, columnSubtotals: 'start', showRowTotals: false }));
    expect(start.columns.slice(1).map((c) => c.key)[0]).toBe('pivot::TOTAL::2023::revenue::sum');
    const sub24 = end.columns.find((c) => c.key === 'pivot::TOTAL::2024::revenue::sum')!;
    expect(sub24.title).toBe('Total 2024');
    expect(sub24.groupHeader).toEqual(['2024']);
    const q1 = end.columns.find((c) => c.key === 'pivot::2024 / Q1::revenue::sum')!;
    expect(q1.title).toBe('Q1');
    expect(q1.groupHeader).toEqual(['2024']);
    const emea = end.rows.find((r) => cell(r, 'region') === 'EMEA')!;
    expect(cell(emea, 'pivot::TOTAL::2024::revenue::sum')).toBe(100);
    expect(cell(emea, 'pivot::TOTAL::2023::revenue::sum')).toBe(100);
    expect(getPivotRecords(emea, sub24).map((r) => r.id)).toEqual(['2', '3']);
  });

  it('keeps the old columns when no subtotal is asked for', () => {
    const { columns } = buildPivotTable(rows, cols, cfg({ pivotColumns: ['year', 'quarter'] }));
    expect(columns.find((c) => c.key === 'pivot::2024 / Q1::revenue::sum')!.groupHeader).toBe('2024 / Q1');
  });

  it('hides a column the pivot made in the engine', () => {
    const engine = new GridEngine<Sale>({ rows: data, columns: cols });
    engine.registerPipelineHook(createEnterprisePipelineHook<Sale>());
    engine.setPivot(cfg());
    engine.setColumnsHidden(['pivot::2023::revenue::sum'], true);
    expect(engine.getState().visibleColumns.some((c) => c.key === 'pivot::2023::revenue::sum')).toBe(false);
    expect(engine.getState().visibleColumns.some((c) => c.key === 'pivot::2024::revenue::sum')).toBe(true);
  });
});

describe('7.138 filter by label, by total or to the top N', () => {
  it('filters by label', () => {
    const out = buildPivotTable(rows, cols, cfg({ filters: [{ colKey: 'region', label: { operator: 'startsWith', value: 'a' } }] })).rows;
    expect(regions(out)).toEqual(['AMER', 'APAC', 'Grand Total']);
    const grand = out[out.length - 1];
    expect(cell(grand, 'pivot::TOTAL::revenue::sum')).toBe(325);
  });

  it('filters to chosen values', () => {
    const out = buildPivotTable(rows, cols, cfg({ filters: [{ colKey: 'region', values: ['EMEA'] }] })).rows;
    expect(regions(out)).toEqual(['EMEA', 'Grand Total']);
  });

  it('filters by total', () => {
    const out = buildPivotTable(rows, cols, cfg({ filters: [{ colKey: 'region', total: { operator: 'gte', value: 200 } }] })).rows;
    expect(regions(out)).toEqual(['EMEA', 'AMER', 'Grand Total']);
    const between = buildPivotTable(rows, cols, cfg({ filters: [{ colKey: 'region', total: { operator: 'between', value: 1, value2: 10 } }] })).rows;
    expect(regions(between)).toEqual(['APAC', 'Grand Total']);
  });

  it('keeps the top and bottom N', () => {
    const top = buildPivotTable(rows, cols, cfg({ filters: [{ colKey: 'region', top: { n: 2 } }] })).rows;
    expect(regions(top)).toEqual(['EMEA', 'AMER', 'Grand Total']);
    const bottom = buildPivotTable(rows, cols, cfg({ filters: [{ colKey: 'region', top: { n: 1, bottom: true } }] })).rows;
    expect(regions(bottom)).toEqual(['APAC', 'Grand Total']);
  });

  it('ranks a deeper column among the labels that share its parent', () => {
    const out = buildPivotTable(
      rows,
      cols,
      cfg({ rowGroupColumns: ['region', 'country'], filters: [{ colKey: 'country', top: { n: 1 } }] })
    ).rows;
    expect(out.map((r) => String(cell(r, 'country') ?? '')).filter(Boolean)).toEqual(['UK', 'US', 'JP']);
  });

  it('filters pivot columns, and the columns follow in the engine', () => {
    const engine = new GridEngine<Sale>({ rows: data, columns: cols });
    engine.registerPipelineHook(createEnterprisePipelineHook<Sale>());
    engine.setPivot(cfg({ filters: [{ colKey: 'year', values: ['2024'] }] }));
    const keys = engine.getState().visibleColumns.map((c) => c.key);
    expect(keys).toContain('pivot::2024::revenue::sum');
    expect(keys).not.toContain('pivot::2023::revenue::sum');
    expect(regions(engine.getState().visibleRows)).toEqual(['EMEA', 'AMER', 'APAC', 'Grand Total']);
  });

  it('applies filters one after another', () => {
    const out = buildPivotTable(
      rows,
      cols,
      cfg({ filters: [{ colKey: 'region', label: { operator: 'notEquals', value: 'AMER' } }, { colKey: 'region', top: { n: 1 } }] })
    ).rows;
    expect(regions(out)).toEqual(['EMEA', 'Grand Total']);
  });
});

describe('pivot work is kept between recomputes', () => {
  const make = (processColumn: PivotConfig['processColumn']) => {
    const e = new GridEngine<Sale>({ rows: data, columns: cols, pagination: { enabled: true, pageSize: 2, pageIndex: 0 } });
    e.registerPipelineHook(createEnterprisePipelineHook());
    e.setPivot(cfg({ processColumn }));
    return e;
  };
  it('does not plan or build the pivot again for paging, and keeps the columns and rows', () => {
    let calls = 0;
    const e = make(() => {
      calls++;
      return undefined;
    });
    const planned = calls;
    expect(planned).toBeGreaterThan(0);
    const columns = e.getState().visibleColumns;
    const processed = e.getState().processedRows;
    e.setPagination({ pageIndex: 1 });
    e.setQuickSearch('');
    expect(calls).toBe(planned);
    expect(e.getState().visibleColumns).toBe(columns);
    expect(e.getState().processedRows).toBe(processed);
  });
  it('keeps the column objects when an edit leaves the pivot the same shape', () => {
    const e = make(undefined);
    const columns = e.getState().visibleColumns;
    e.updateCell('1', 'revenue', 101);
    expect(e.getState().visibleColumns).toBe(columns);
    const all = e.getState().processedRows;
    expect(Object.values(all[all.length - 1].data as object)).toContain(526);
  });
  it('plans again when the data brings a new pivot column', () => {
    const e = make(undefined);
    e.updateCell('1', 'year', '2030');
    expect(e.getState().visibleColumns.map((c) => c.key).some((k) => k.includes('2030'))).toBe(true);
  });
  it('keeps the filtered rows per cache, so grids do not share or lose them', async () => {
    const { filterPivotRows } = await import('../pivot-view.js');
    const agg = (() => 0) as never;
    const p = cfg({ filters: [{ colKey: 'region', values: ['EMEA'] }] });
    const a = { memo: null };
    const b = { memo: null };
    const first = filterPivotRows(rows, cols, p, agg, a);
    filterPivotRows(rows, cols, cfg({ filters: [{ colKey: 'region', values: ['APAC'] }] }), agg, b);
    expect(filterPivotRows(rows, cols, p, agg, a)).toBe(first);
    expect(filterPivotRows(rows, cols, p, agg)).not.toBe(first);
  });
});
