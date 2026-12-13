import { describe, it, expect } from 'vitest';
import {
  GridEngine,
  deletePivotLayout,
  getPivotLayout,
  getPivotLayoutNames,
  getPivotLayouts,
  loadPivotLayout,
  onPivotChanged,
  savePivotLayout,
  setPivotLayout,
  setPivotLayouts,
  createEnterprisePipelineHook,
  pivotDatePart,
  pivotHeatMap,
  type ColumnDef,
  type GridRow,
  type PivotChangedEvent,
  type PivotConfig,
} from '../index';
import { buildPivotTable } from '../enterprise-engine.js';

interface Sale {
  id: string;
  region: string;
  country: string;
  product: string;
  when: string;
  revenue: number;
}

const data: Sale[] = [
  { id: '1', region: 'EMEA', country: 'UK', product: 'A', when: '2023-02-14', revenue: 100 },
  { id: '2', region: 'EMEA', country: 'UK', product: 'B', when: '2024-01-03', revenue: 40 },
  { id: '3', region: 'EMEA', country: 'FR', product: 'A', when: '2024-05-20', revenue: 60 },
  { id: '4', region: 'AMER', country: 'US', product: 'A', when: '2023-11-30', revenue: 300 },
  { id: '5', region: 'AMER', country: 'CA', product: 'B', when: '2024-02-29', revenue: 20 },
];
const rows: GridRow<Sale>[] = data.map((d) => ({ id: d.id, data: d, kind: 'data' }));
const cols: ColumnDef<Sale>[] = [
  { key: 'region', title: 'Region' },
  { key: 'country', title: 'Country' },
  { key: 'product', title: 'Product', pivotable: false },
  { key: 'when', title: 'When', dataType: 'date' },
  { key: 'revenue', title: 'Revenue', dataType: 'number', aggFunc: 'sum' },
];
const cfg = (extra: Partial<PivotConfig> = {}): PivotConfig => ({
  enabled: true,
  rowGroupColumns: ['region'],
  pivotColumns: ['country'],
  valueColumns: [{ colKey: 'revenue', aggFunc: 'sum' }],
  showRowTotals: true,
  showGrandTotal: true,
  ...extra,
});
const cell = (r: GridRow<Sale>, k: string) => (r.data as Record<string, unknown>)[k];
const make = () => {
  const engine = new GridEngine<Sale>({ rows: data, columns: cols });
  engine.registerPipelineHook(createEnterprisePipelineHook<Sale>());
  return engine;
};

describe('7.117 grand total position', () => {
  it('puts the grand total row first with grandTotalRow top', () => {
    const out = buildPivotTable(rows, cols, cfg({ grandTotalRow: 'top' })).rows;
    expect(out[0].id).toBe('pivot-grand-total');
    expect(out).toHaveLength(3);
  });

  it('keeps it last by default', () => {
    const out = buildPivotTable(rows, cols, cfg()).rows;
    expect(out[out.length - 1].id).toBe('pivot-grand-total');
  });

  it('puts the total columns after the row labels with grandTotalColumn left', () => {
    const keys = buildPivotTable(rows, cols, cfg({ grandTotalColumn: 'left' })).columns.map((c) => c.key);
    expect(keys[0]).toBe('region');
    expect(keys[1]).toBe('pivot::TOTAL::revenue::sum');
    expect(keys[keys.length - 1]).not.toBe('pivot::TOTAL::revenue::sum');
    const right = buildPivotTable(rows, cols, cfg()).columns.map((c) => c.key);
    expect(right[right.length - 1]).toBe('pivot::TOTAL::revenue::sum');
  });

  it('pins a left total to the left', () => {
    const total = buildPivotTable(rows, cols, cfg({ grandTotalColumn: 'left' })).columns[1];
    expect(total.pinned).toBe('left');
  });
});

describe('7.284 layouts', () => {
  const two = (extra: Partial<PivotConfig> = {}) => cfg({ rowGroupColumns: ['region', 'country'], pivotColumns: [], ...extra });

  it('tabular repeats every label and has no group rows', () => {
    const out = buildPivotTable(rows, cols, two({ layout: 'tabular' })).rows;
    expect(out.filter((r) => r.kind === 'group')).toHaveLength(1);
    expect(out.map((r) => cell(r, 'region'))).toEqual(['EMEA', 'EMEA', 'AMER', 'AMER', 'Grand Total']);
    expect(cell(out[1], 'region')).toBe('EMEA');
  });

  it('outline adds a row for each region and blanks the parent label of a record', () => {
    const out = buildPivotTable(rows, cols, two({ layout: 'outline' })).rows;
    const groups = out.filter((r) => r.kind === 'group' && r.groupKey !== 'pivot-grand-total');
    expect(groups.map((r) => cell(r, 'region'))).toEqual(['EMEA', 'AMER']);
    const leaf = out.find((r) => r.kind === 'data')!;
    expect(cell(leaf, 'region')).toBeNull();
    expect(typeof cell(leaf, 'country')).toBe('string');
  });

  it('compact has one label column, indented by depth', () => {
    const made = buildPivotTable(rows, cols, two({ layout: 'compact' }));
    const keys = made.columns.map((c) => c.key);
    expect(keys[0]).toBe('pivot::rows');
    expect(keys).not.toContain('region');
    expect(keys).not.toContain('country');
    const top = made.rows[0];
    expect(cell(top, 'pivot::rows')).toBe('EMEA');
    expect(cell(made.rows[1], 'pivot::rows')).toBe('UK');
    expect(made.rows[1].depth).toBe(1);
    const style = made.columns[0].cellStyle!(undefined, made.rows[1]);
    expect(style).toEqual({ paddingInlineStart: 18 });
    expect(cell(made.rows[made.rows.length - 1], 'pivot::rows')).toBe('Grand Total');
  });

  it('an explicit rowSubtotals still wins, and the default is unchanged', () => {
    const out = buildPivotTable(rows, cols, two({ layout: 'outline', rowSubtotals: 'bottom' })).rows;
    expect(cell(out[out.length - 2], 'region')).toBe('AMER');
    const plain = buildPivotTable(rows, cols, two()).rows;
    expect(plain.filter((r) => r.kind === 'group')).toHaveLength(1);
  });

  it('works through the engine and keeps column identity between recomputes', () => {
    const engine = make();
    engine.setPivot({ ...cfg({ rowGroupColumns: ['region', 'country'], pivotColumns: [], layout: 'compact' }) });
    const first = engine.getState().visibleColumns;
    expect(first[0].key).toBe('pivot::rows');
    engine.updateCell('1', 'revenue', 101);
    expect(engine.getState().visibleColumns[0]).toBe(first[0]);
  });
});

describe('7.263 date parts', () => {
  it('reads year, quarter, month, week and day', () => {
    expect(pivotDatePart('year', '2024-03-07')).toBe('2024');
    expect(pivotDatePart('quarter', '2024-03-07')).toBe('2024 Q1');
    expect(pivotDatePart('month', '2024-03-07')).toBe('2024-03');
    expect(pivotDatePart('day', '2024-03-07')).toBe('2024-03-07');
    expect(pivotDatePart('week', '2024-03-07')).toBe('2024-W10');
    expect(pivotDatePart('year', 'nope')).toBeNull();
  });

  it('uses the ISO year for the first and last days of a year', () => {
    expect(pivotDatePart('week', '2021-01-01')).toBe('2020-W53');
    expect(pivotDatePart('week', '2024-12-30')).toBe('2025-W01');
  });

  it('groups rows by a date part of a date column', () => {
    const out = buildPivotTable(rows, cols, cfg({ rowGroupColumns: ['when::year'], pivotColumns: [] })).rows;
    expect(out.map((r) => cell(r, 'when::year'))).toEqual(['2023', '2024', 'Grand Total']);
    expect(cell(out[0], 'pivot::All::revenue::sum')).toBe(400);
  });

  it('pivots by a date part and gives the field a title', () => {
    const made = buildPivotTable(rows, cols, cfg({ rowGroupColumns: ['region'], pivotColumns: ['when::quarter'] }));
    expect(made.columns.map((c) => c.key)).toContain('pivot::2024 Q1::revenue::sum');
    expect(made.columns[0].title).toBe('Region');
    const gr = buildPivotTable(rows, cols, cfg({ rowGroupColumns: ['when::month'], pivotColumns: [] }));
    expect(gr.columns[0].title).toBe('When (Month)');
  });

  it('works through the engine and survives restoreState', () => {
    const engine = make();
    engine.setPivot(cfg({ rowGroupColumns: ['when::year'], pivotColumns: [] }));
    expect(engine.getState().visibleRows.map((r) => cell(r, 'when::year'))).toEqual(['2023', '2024', 'Grand Total']);
    const saved = engine.serializeState();
    const other = make();
    const report = other.restoreState(saved);
    expect(report.dropped).toEqual([]);
    expect(other.getState().pivot.rowGroupColumns).toEqual(['when::year']);
  });

  it('drops a date part of a column that does not exist', () => {
    const engine = make();
    const report = setPivotLayout(engine, { rowGroupColumns: ['nope::year', 'when::month'] });
    expect(report.dropped.map((d) => d.path)).toContain('pivot.rowGroupColumns');
    expect(engine.getState().pivot.rowGroupColumns).toEqual(['when::month']);
  });
});

describe('7.50 pivotable', () => {
  it('keeps a column with pivotable false out of every list of a layout', () => {
    const engine = make();
    const report = setPivotLayout(engine, {
      rowGroupColumns: ['product', 'region'],
      pivotColumns: ['product'],
      filterColumns: ['product'],
      valueColumns: [{ colKey: 'revenue', aggFunc: 'sum' }, { colKey: 'product', aggFunc: 'count' }],
      filters: [{ colKey: 'product', values: ['A'] }],
    });
    const pivot = engine.getState().pivot;
    expect(pivot.rowGroupColumns).toEqual(['region']);
    expect(pivot.pivotColumns).toEqual([]);
    expect(pivot.filterColumns).toEqual([]);
    expect(pivot.valueColumns.map((v) => v.colKey)).toEqual(['revenue']);
    expect(pivot.filters).toEqual([]);
    expect(report.dropped.map((d) => d.path)).toEqual(
      expect.arrayContaining(['pivot.rowGroupColumns', 'pivot.pivotColumns', 'pivot.filterColumns', 'pivot.valueColumns', 'pivot.filters'])
    );
  });

  it('drops it from a restored layout', () => {
    const engine = make();
    const report = setPivotLayout(engine, { rowGroupColumns: ['product', 'region'], valueColumns: [{ colKey: 'revenue', aggFunc: 'sum' }] });
    expect(engine.getState().pivot.rowGroupColumns).toEqual(['region']);
    expect(report.dropped.length).toBeGreaterThan(0);
  });
});

describe('7.138 report filters', () => {
  it('filters the records by a field that is neither a row nor a column', () => {
    const out = buildPivotTable(rows, cols, cfg({ pivotColumns: [], filterColumns: ['country'], filters: [{ colKey: 'country', values: ['UK'] }] })).rows;
    expect(cell(out[out.length - 1], 'pivot::All::revenue::sum')).toBe(140);
    expect(out).toHaveLength(2);
  });

  it('ignores a filter on a field that is in no list', () => {
    const out = buildPivotTable(rows, cols, cfg({ pivotColumns: [], filters: [{ colKey: 'country', values: ['UK'] }] })).rows;
    expect(cell(out[out.length - 1], 'pivot::All::revenue::sum')).toBe(520);
  });

  it('is restored with the layout', () => {
    const engine = make();
    engine.setPivot(cfg({ filterColumns: ['country'], filters: [{ colKey: 'country', values: ['UK'] }] }));
    const other = make();
    other.restoreState(engine.serializeState());
    expect(other.getState().pivot.filterColumns).toEqual(['country']);
  });
});

describe('heat map', () => {
  it('shades value cells across the table and leaves totals alone', () => {
    const made = buildPivotTable(rows, cols, cfg({ heatMap: { colours: ['#000000', '#ffffff'] } }));
    const uk = made.columns.find((c) => c.key === 'pivot::UK::revenue::sum')!;
    const total = made.columns.find((c) => c.key === 'pivot::TOTAL::revenue::sum')!;
    const emea = made.rows.find((r) => cell(r, 'region') === 'EMEA')!;
    expect(uk.cellStyle!(140, emea)).toMatchObject({ backgroundColor: expect.stringMatching(/^#/) });
    expect(total.cellStyle).toBeUndefined();
    const grand = made.rows[made.rows.length - 1];
    expect(uk.cellStyle!(140, grand)).toBeUndefined();
  });

  it('gives the low colour to the smallest cell and the high colour to the largest', () => {
    const made = buildPivotTable(rows, cols, cfg({ heatMap: { colours: ['#000000', '#ffffff'] } }));
    const us = made.columns.find((c) => c.key === 'pivot::US::revenue::sum')!;
    const ca = made.columns.find((c) => c.key === 'pivot::CA::revenue::sum')!;
    const amer = made.rows.find((r) => cell(r, 'region') === 'AMER')!;
    expect(us.cellStyle!(300, amer)).toMatchObject({ backgroundColor: '#ffffff' });
    expect(ca.cellStyle!(20, amer)).toMatchObject({ backgroundColor: '#000000' });
  });

  it('reports the domain for a key', () => {
    const made = buildPivotTable(rows, cols, cfg());
    expect(pivotHeatMap(cfg(), made.columns, made.rows)).toBeNull();
    const info = pivotHeatMap(cfg({ heatMap: true }), made.columns, made.rows)!;
    expect(info.domain.min).toBe(20);
    expect(info.domain.max).toBe(300);
  });

  it('is on the engine columns', () => {
    const engine = make();
    engine.setPivot(cfg({ heatMap: true }));
    const col = engine.getState().visibleColumns.find((c) => c.key === 'pivot::US::revenue::sum')!;
    expect(col.cellStyle).toBeTypeOf('function');
  });
});

describe('7.204 pivot layouts and events', () => {
  it('saves, lists, loads and deletes a named layout', () => {
    const engine = make();
    engine.setPivot(cfg({ layout: 'compact' }));
    savePivotLayout(engine, 'first');
    engine.setPivot({ rowGroupColumns: ['country'], layout: 'tabular' });
    savePivotLayout(engine, 'second');
    expect(getPivotLayoutNames(engine)).toEqual(['first', 'second']);
    expect(loadPivotLayout(engine, 'first')!.dropped).toEqual([]);
    expect(engine.getState().pivot.rowGroupColumns).toEqual(['region']);
    expect(engine.getState().pivot.layout).toBe('compact');
    expect(loadPivotLayout(engine, 'missing')).toBeNull();
    expect(deletePivotLayout(engine, 'first')).toBe(true);
    expect(deletePivotLayout(engine, 'first')).toBe(false);
    expect(getPivotLayoutNames(engine)).toEqual(['second']);
  });

  it('a loaded layout replaces the settings and does not mix', () => {
    const engine = make();
    engine.setPivot(cfg({ layout: 'compact', grandTotalRow: 'top' }));
    setPivotLayout(engine, { rowGroupColumns: ['region'], valueColumns: [{ colKey: 'revenue', aggFunc: 'sum' }] });
    expect(engine.getState().pivot.layout).toBeUndefined();
    expect(engine.getState().pivot.grandTotalRow).toBeUndefined();
    expect(engine.getState().pivot.pivotColumns).toEqual([]);
  });

  it('get returns a copy that can be set back', () => {
    const engine = make();
    engine.setPivot(cfg({ heatMap: { scope: 'column' } }));
    const layout = getPivotLayout(engine);
    expect('processColumn' in layout).toBe(false);
    layout.rowGroupColumns.push('country');
    expect(engine.getState().pivot.rowGroupColumns).toEqual(['region']);
    expect(JSON.parse(JSON.stringify(getPivotLayout(engine)))).toEqual(getPivotLayout(engine));
  });

  it('saved layouts can be stored and set on another engine', () => {
    const engine = make();
    engine.setPivot(cfg());
    expect(getPivotLayouts(engine)).toEqual({});
    savePivotLayout(engine, 'one');
    const stored = JSON.parse(JSON.stringify(getPivotLayouts(engine)));
    const other = make();
    expect(setPivotLayouts(other, stored).dropped).toEqual([]);
    expect(getPivotLayoutNames(other)).toEqual(['one']);
    expect(getPivotLayouts(other).one.rowGroupColumns).toEqual(['region']);
    expect(setPivotLayouts(other, { bad: 5 as never }).dropped).toHaveLength(1);
    expect(getPivotLayoutNames(other)).toEqual([]);
    // The two engines keep their own
    expect(getPivotLayoutNames(engine)).toEqual(['one']);
  });

  it('a saved layout is a copy, so changing the pivot later does not change it', () => {
    const engine = make();
    engine.setPivot(cfg());
    savePivotLayout(engine, 'one');
    engine.setPivot({ rowGroupColumns: ['country'] });
    expect(getPivotLayouts(engine).one.rowGroupColumns).toEqual(['region']);
    getPivotLayouts(engine).one.rowGroupColumns.push('x');
    expect(getPivotLayouts(engine).one.rowGroupColumns).toEqual(['region']);
  });

  it('fires onPivotChanged for a change, a layout load and a layout save', () => {
    const engine = make();
    const seen: PivotChangedEvent[] = [];
    const off = onPivotChanged(engine, (e) => seen.push(e));
    engine.setPivot(cfg());
    expect(seen.map((e) => e.type)).toEqual(['config']);
    expect(seen[0].pivot.enabled).toBe(true);
    savePivotLayout(engine, 'a');
    expect(seen[1]).toMatchObject({ type: 'layouts', layouts: ['a'] });
    loadPivotLayout(engine, 'a');
    expect(seen[2].type).toBe('config');
    deletePivotLayout(engine, 'a');
    expect(seen[3]).toMatchObject({ type: 'layouts', layouts: [] });
    off();
    engine.setPivot({ enabled: false });
    expect(seen).toHaveLength(4);
  });

  it('a listener that throws does not stop the change or the others', async () => {
    const engine = make();
    const seen: string[] = [];
    onPivotChanged(engine, () => {
      throw new Error('boom');
    });
    onPivotChanged(engine, () => seen.push('ok'));
    const errors: unknown[] = [];
    const onError = (e: unknown) => errors.push(e);
    process.once('uncaughtException', onError);
    engine.setPivot(cfg());
    await new Promise((r) => setTimeout(r, 0));
    process.off('uncaughtException', onError);
    expect(seen).toEqual(['ok']);
    expect(engine.getState().pivot.enabled).toBe(true);
  });
});
