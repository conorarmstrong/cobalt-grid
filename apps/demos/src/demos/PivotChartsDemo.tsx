import React, { useCallback, useMemo, useState, useSyncExternalStore } from 'react';
import { CobaltGrid, IntegratedChart, type ChartDatum, type ChartType, type CobaltGridApi } from '@cobalt-grid/react';
import type {
  AggregationFnName,
  ColumnDef,
  CustomAggregationFn,
  GridEngine,
  GridRow,
  GridState,
  PivotConfig,
} from '@cobalt-grid/core';
import { generateSales, SALES_REGIONS, type SaleRow } from './sample-data';

type Mode = 'flat' | 'pivot' | 'chart';
type Agg = Extract<AggregationFnName, 'sum' | 'avg' | 'min' | 'max' | 'count'>;
type Field = Extract<keyof SaleRow, 'region' | 'country' | 'channel' | 'productLine' | 'product' | 'salesperson' | 'quarter' | 'month'>;
type Measure = Extract<keyof SaleRow, 'units' | 'revenue' | 'cost' | 'margin'>;

const MUTED = '#94a3b8';

const FIELDS: Array<{ key: Field; title: string }> = [
  { key: 'region', title: 'Region' },
  { key: 'country', title: 'Country' },
  { key: 'channel', title: 'Channel' },
  { key: 'productLine', title: 'Product line' },
  { key: 'product', title: 'Product' },
  { key: 'salesperson', title: 'Salesperson' },
  { key: 'quarter', title: 'Quarter' },
  { key: 'month', title: 'Month' },
];

const MEASURES: Array<{ key: Measure; title: string }> = [
  { key: 'revenue', title: 'Revenue' },
  { key: 'margin', title: 'Margin' },
  { key: 'cost', title: 'Cost' },
  { key: 'units', title: 'Units' },
];

const AGGS: Array<{ key: Agg; title: string }> = [
  { key: 'sum', title: 'Sum' },
  { key: 'avg', title: 'Average' },
  { key: 'min', title: 'Minimum' },
  { key: 'max', title: 'Maximum' },
  { key: 'count', title: 'Count' },
];

const GROUP_PRESETS: Array<{ label: string; columns: Field[] }> = [
  { label: 'No grouping', columns: [] },
  { label: 'Region, then country', columns: ['region', 'country'] },
  { label: 'Product line, then product', columns: ['productLine', 'product'] },
  { label: 'Channel, then quarter', columns: ['channel', 'quarter'] },
];

/** Dimensions where the natural order matters more than size */
const ORDERED_FIELDS: ReadonlySet<Field> = new Set<Field>(['quarter', 'month']);

const titleOf = (key: string): string =>
  FIELDS.find((f) => f.key === key)?.title ?? MEASURES.find((m) => m.key === key)?.title ?? key;

/** Margin rate across a group, weighted by revenue rather than a plain average of row rates */
const weightedMargin: CustomAggregationFn<SaleRow> = (_values, rows) => {
  let margin = 0;
  let revenue = 0;
  for (const row of rows) {
    margin += row.data.margin;
    revenue += row.data.revenue;
  }
  return revenue === 0 ? 0 : margin / revenue;
};

// ---------- Engine helpers ----------

function useEngineSelect<T, R>(engine: GridEngine<T> | null, select: (s: GridState<T>) => R, fallback: R): R {
  const subscribe = useCallback(
    (onChange: () => void) => (engine ? engine.subscribe(() => onChange()) : () => undefined),
    [engine]
  );
  const getSnapshot = (): R => (engine ? select(engine.getState()) : fallback);
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

function groupingFor(columns: Field[], firstLevelValues: string[]) {
  const expandedGroups: Record<string, boolean> = {};
  if (columns.length > 1) for (const v of firstLevelValues) expandedGroups[`${columns[0]}=${v}`] = true;
  return { columns, expandedGroups, defaultExpanded: false };
}

// ---------- Pivot form ----------

interface PivotForm {
  row1: Field | '';
  row2: Field | '';
  col: Field | '';
  m1: Measure;
  a1: Agg;
  m2: Measure | '';
  a2: Agg;
  rowTotals: boolean;
  grandTotal: boolean;
}

const INITIAL_FORM: PivotForm = {
  row1: 'productLine',
  row2: '',
  col: 'quarter',
  m1: 'revenue',
  a1: 'sum',
  m2: '',
  a2: 'sum',
  rowTotals: true,
  grandTotal: true,
};

// snippet:start
function pivotConfig(f: PivotForm): Partial<PivotConfig> {
  const valueColumns: PivotConfig['valueColumns'] = [{ colKey: f.m1, aggFunc: f.a1 }];
  if (f.m2) valueColumns.push({ colKey: f.m2, aggFunc: f.a2 });
  return {
    enabled: true,
    rowGroupColumns: [f.row1, f.row2].filter((k): k is Field => k !== ''),
    pivotColumns: f.col ? [f.col] : [],
    valueColumns,
    showRowTotals: f.rowTotals,
    showGrandTotal: f.grandTotal,
  };
}
// snippet:end

function describePivot(f: PivotForm): string {
  const agg = (a: Agg, m: Measure | ''): string => (m ? `${AGGS.find((x) => x.key === a)?.title.toLowerCase()} of ${titleOf(m).toLowerCase()}` : '');
  const measures = [agg(f.a1, f.m1), agg(f.a2, f.m2)].filter(Boolean).join(' and ');
  const rows = [f.row1, f.row2].filter(Boolean).map(titleOf).join(' then ');
  const cols = f.col ? titleOf(f.col) : '';
  return `${measures.charAt(0).toUpperCase()}${measures.slice(1)}${rows ? `, rows by ${rows.toLowerCase()}` : ''}${cols ? `, columns by ${cols.toLowerCase()}` : ''}.`;
}

// ---------- Chart data ----------

interface ChartSeries {
  data: ChartDatum[];
  full: Array<{ label: string; value: number }>;
  unitLabel: string;
}

function shorten(field: Field, label: string): string {
  if (label.length <= 8) return label;
  if (field === 'salesperson') {
    const [first, ...rest] = label.split(' ');
    return `${first[0]}. ${rest.join(' ')}`.slice(0, 10);
  }
  const words = label.split(' ');
  if (words.length > 1 && (words[0] === 'United' || words[0] === 'South')) return words.map((w) => w[0]).join('');
  return words[0].slice(0, 8);
}

function buildSeries(
  rows: GridRow<SaleRow>[],
  field: Field,
  measure: Measure | 'marginPct',
  agg: Agg
): ChartSeries {
  interface Acc {
    sum: number;
    count: number;
    min: number;
    max: number;
    margin: number;
    revenue: number;
  }
  const groups = new Map<string, Acc>();
  for (const row of rows) {
    if (row.kind !== undefined && row.kind !== 'data') continue;
    const key = String(row.data[field]);
    let acc = groups.get(key);
    if (!acc) {
      acc = { sum: 0, count: 0, min: Infinity, max: -Infinity, margin: 0, revenue: 0 };
      groups.set(key, acc);
    }
    const v = measure === 'marginPct' ? 0 : row.data[measure];
    acc.sum += v;
    acc.count += 1;
    if (v < acc.min) acc.min = v;
    if (v > acc.max) acc.max = v;
    acc.margin += row.data.margin;
    acc.revenue += row.data.revenue;
  }
  let entries = Array.from(groups.entries()).map(([label, acc]) => {
    let value: number;
    if (measure === 'marginPct') value = acc.revenue === 0 ? 0 : (acc.margin / acc.revenue) * 100;
    else if (agg === 'sum') value = acc.sum;
    else if (agg === 'avg') value = acc.count === 0 ? 0 : acc.sum / acc.count;
    else if (agg === 'min') value = acc.min;
    else if (agg === 'max') value = acc.max;
    else value = acc.count;
    return { label, value };
  });
  if (ORDERED_FIELDS.has(field)) entries.sort((a, b) => a.label.localeCompare(b.label));
  else entries = entries.sort((a, b) => b.value - a.value).slice(0, 12);

  const maxValue = entries.reduce((m, e) => Math.max(m, Math.abs(e.value)), 0);
  const money = measure === 'revenue' || measure === 'cost' || measure === 'margin';
  const countLike = agg === 'count' && measure !== 'marginPct';
  let divisor = 1;
  let suffix = '';
  if (!countLike && measure !== 'marginPct') {
    if (maxValue >= 1e6) {
      divisor = 1e6;
      suffix = 'M';
    } else if (maxValue >= 1e3) {
      divisor = 1e3;
      suffix = 'K';
    }
  }
  let unitLabel: string;
  if (measure === 'marginPct') unitLabel = 'percent';
  else if (countLike) unitLabel = 'rows';
  else if (money) unitLabel = suffix ? `$${suffix}` : 'dollars';
  else unitLabel = suffix ? `${suffix} units` : 'units';
  const round = (v: number): number => Math.round((v / divisor) * 100) / 100;
  return {
    data: entries.map((e) => ({ label: shorten(field, e.label), value: round(e.value) })),
    full: entries.map((e) => ({ label: e.label, value: round(e.value) })),
    unitLabel,
  };
}

// ---------- Small UI pieces ----------

interface PickProps<V extends string> {
  label: string;
  value: V | '';
  options: Array<{ key: V; title: string }>;
  allowNone?: boolean;
  onChange: (v: V | '') => void;
}

function Pick<V extends string>({ label, value, options, allowNone, onChange }: PickProps<V>): React.ReactElement {
  return (
    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, color: MUTED }}>
      {label}
      <select className="ctrl-btn" value={value} onChange={(e) => onChange(e.target.value as V | '')}>
        {allowNone && <option value="">None</option>}
        {options.map((o) => (
          <option key={o.key} value={o.key}>
            {o.title}
          </option>
        ))}
      </select>
    </label>
  );
}

const MODE_COPY: Record<Mode, string> = {
  flat: 'Drag a column header into the bar above the grid, or use a preset. Group rows show sums, and margin is weighted by revenue.',
  pivot: 'Choose rows, a column field and measures. The pivot recalculates from the same 20,000 records.',
  chart: 'The chart reads the grid rows after filtering. Use the search box or floating filters under the chart and it redraws.',
};

// ---------- Demo ----------

export const PivotChartsDemo: React.FC = () => {
  const data = useMemo(() => generateSales(20000), []);
  const [engine, setEngine] = useState<GridEngine<SaleRow> | null>(null);
  const [mode, setMode] = useState<Mode>('flat');
  const [form, setForm] = useState<PivotForm>(INITIAL_FORM);
  const [chartType, setChartType] = useState<ChartType>('bar');
  const [dimension, setDimension] = useState<Field>('region');
  const [measure, setMeasure] = useState<Measure | 'marginPct'>('revenue');
  const [chartAgg, setChartAgg] = useState<Agg>('sum');

  const columns = useMemo<Array<ColumnDef<SaleRow>>>(
    () => [
      { key: 'region', title: 'Region', width: 110 },
      { key: 'country', title: 'Country', width: 160 },
      { key: 'channel', title: 'Channel', width: 110 },
      { key: 'productLine', title: 'Product line', width: 130 },
      { key: 'product', title: 'Product', width: 160 },
      { key: 'salesperson', title: 'Salesperson', width: 160 },
      { key: 'quarter', title: 'Quarter', width: 90 },
      { key: 'month', title: 'Month', width: 100 },
      { key: 'units', title: 'Units', dataType: 'number', width: 100, aggFunc: 'sum' },
      { key: 'revenue', title: 'Revenue', dataType: 'currency', decimals: 0, width: 140, aggFunc: 'sum' },
      { key: 'cost', title: 'Cost', dataType: 'currency', decimals: 0, width: 140, aggFunc: 'sum' },
      { key: 'margin', title: 'Margin', dataType: 'currency', decimals: 0, width: 140, aggFunc: 'sum' },
      { key: 'marginPct', title: 'Margin %', dataType: 'percent', decimals: 1, width: 110, aggFunc: weightedMargin },
    ],
    []
  );

  const initialGrouping = useMemo(() => groupingFor(['region', 'country'], SALES_REGIONS), []);
  const onReady = useCallback((api: CobaltGridApi<SaleRow>) => setEngine(api.engine), []);

  // Its columns are always ones this page grouped by
  const grouping = useEngineSelect(engine, (s) => s.grouping as ReturnType<typeof groupingFor>, initialGrouping);
  const processedRows = useEngineSelect<SaleRow, GridRow<SaleRow>[] | null>(engine, (s) => s.processedRows, null);
  const filteredCount = useEngineSelect(engine, (s) => s.filteredRowCount, data.length);

  const firstLevelValues = (field: Field): string[] =>
    engine ? engine.getDistinctValues(field).map(String) : [];

  /** One batch: pivot off, grouping set, a clean query. */
  const showFlat = (cols: Field[]): void => {
    if (!engine) return;
    engine.batch(() => {
      engine.setPivot({ enabled: false });
      engine.setGrouping(groupingFor(cols, cols.length > 1 ? firstLevelValues(cols[0]) : []));
    });
  };

  const switchMode = (next: Mode): void => {
    setMode(next);
    if (!engine) return;
    engine.batch(() => {
      engine.setSortModel([]);
      engine.clearFilters();
      engine.setQuickSearch('');
      if (next === 'pivot') {
        engine.setGrouping({ columns: [], expandedGroups: {} });
        engine.setPivot(pivotConfig(form));
      } else if (next === 'flat') {
        engine.setPivot({ enabled: false });
        engine.setGrouping(groupingFor(['region', 'country'], firstLevelValues('region')));
      } else {
        engine.setPivot({ enabled: false });
        engine.setGrouping({ columns: [], expandedGroups: {}, defaultExpanded: true });
      }
    });
  };

  const patchForm = (patch: Partial<PivotForm>): void => {
    const next = { ...form, ...patch };
    setForm(next);
    if (mode === 'pivot' && engine) engine.setPivot(pivotConfig(next));
  };

  const setAllExpanded = (expanded: boolean): void => {
    engine?.setGrouping({ expandedGroups: {}, defaultExpanded: expanded });
  };

  const series = useMemo(
    () => (processedRows ? buildSeries(processedRows, dimension, measure, chartAgg) : null),
    [processedRows, dimension, measure, chartAgg]
  );

  const activePreset = GROUP_PRESETS.find((p) => p.columns.join('|') === grouping.columns.join('|'));
  const what =
    measure === 'marginPct'
      ? 'Margin %'
      : chartAgg === 'count'
        ? 'Row count'
        : `${AGGS.find((a) => a.key === chartAgg)?.title} of ${titleOf(measure).toLowerCase()}`;
  const chartTitle = series ? `${what} by ${titleOf(dimension).toLowerCase()} (${series.unitLabel})` : 'Chart';

  return (
    <div className="demo-card">
      <div className="demo-header">
        <div>
          <h2>Pivot, group and chart</h2>
          <p>{MODE_COPY[mode]}</p>
        </div>
        <div className="controls-bar">
          <button type="button" className={`ctrl-btn ${mode === 'flat' ? 'active' : ''}`} onClick={() => switchMode('flat')}>
            Group
          </button>
          <button type="button" className={`ctrl-btn ${mode === 'pivot' ? 'active' : ''}`} onClick={() => switchMode('pivot')}>
            Pivot
          </button>
          <button type="button" className={`ctrl-btn ${mode === 'chart' ? 'active' : ''}`} onClick={() => switchMode('chart')}>
            Chart
          </button>
        </div>
      </div>

      <div className="pill-row" style={{ marginBottom: 12 }}>
        <span className="pill">{data.length.toLocaleString()} sales records</span>
        <span className="pill">{filteredCount.toLocaleString()} rows after filters</span>
        {mode === 'flat' && grouping.columns.length > 0 && (
          <span className="pill">Grouped by {grouping.columns.map(titleOf).join(' then ')}</span>
        )}
      </div>

      {mode === 'flat' && (
        <div className="controls-bar" style={{ marginBottom: 12 }}>
          {GROUP_PRESETS.map((p) => (
            <button
              key={p.label}
              type="button"
              className={`ctrl-btn ${activePreset === p ? 'active' : ''}`}
              onClick={() => showFlat(p.columns)}
            >
              {p.label}
            </button>
          ))}
          <button type="button" className="ctrl-btn" onClick={() => setAllExpanded(true)}>
            Expand all
          </button>
          <button type="button" className="ctrl-btn" onClick={() => setAllExpanded(false)}>
            Collapse all
          </button>
        </div>
      )}

      {mode === 'pivot' && (
        <div style={{ marginBottom: 12 }}>
          <div className="controls-bar" style={{ gap: 14 }}>
            <Pick label="Rows" value={form.row1} options={FIELDS} allowNone onChange={(v) => patchForm({ row1: v })} />
            <Pick label="then" value={form.row2} options={FIELDS} allowNone onChange={(v) => patchForm({ row2: v })} />
            <Pick label="Columns" value={form.col} options={FIELDS} allowNone onChange={(v) => patchForm({ col: v })} />
            <Pick label="Measure" value={form.m1} options={MEASURES} onChange={(v) => v && patchForm({ m1: v })} />
            <Pick label="by" value={form.a1} options={AGGS} onChange={(v) => v && patchForm({ a1: v })} />
            <Pick label="Second measure" value={form.m2} options={MEASURES} allowNone onChange={(v) => patchForm({ m2: v })} />
            {form.m2 && <Pick label="by" value={form.a2} options={AGGS} onChange={(v) => v && patchForm({ a2: v })} />}
            <button type="button" className={`ctrl-btn ${form.rowTotals ? 'active' : ''}`} onClick={() => patchForm({ rowTotals: !form.rowTotals })}>
              Row totals
            </button>
            <button type="button" className={`ctrl-btn ${form.grandTotal ? 'active' : ''}`} onClick={() => patchForm({ grandTotal: !form.grandTotal })}>
              Grand total
            </button>
          </div>
          <div style={{ marginTop: 8, fontSize: 12.5, color: MUTED }}>{describePivot(form)}</div>
        </div>
      )}

      {mode === 'chart' && (
        <>
          <div className="controls-bar" style={{ marginBottom: 12, gap: 14 }}>
            <Pick label="Group by" value={dimension} options={FIELDS} onChange={(v) => v && setDimension(v)} />
            <Pick
              label="Measure"
              value={measure}
              options={[...MEASURES, { key: 'marginPct' as const, title: 'Margin %' }]}
              onChange={(v) => v && setMeasure(v)}
            />
            {measure !== 'marginPct' && <Pick label="Aggregate" value={chartAgg} options={AGGS} onChange={(v) => v && setChartAgg(v)} />}
          </div>
          <div
            className="cg-vars cg-theme-obsidian"
            style={{
              display: 'grid',
              gridTemplateColumns: 'minmax(0, 1fr) 250px',
              gap: 0,
              marginBottom: 12,
              border: '1px solid var(--cg-border)',
              borderRadius: 10,
              overflow: 'hidden',
              background: 'var(--cg-surface)',
              color: 'var(--cg-text)',
            }}
          >
            <IntegratedChart
              data={series?.data ?? []}
              type={chartType}
              title={chartTitle}
              height={240}
              onTypeChange={setChartType}
            />
            <div style={{ padding: '12px 14px', borderLeft: '1px solid var(--cg-border)', fontSize: 12, maxHeight: 300, overflow: 'auto' }}>
              <div style={{ fontWeight: 600, marginBottom: 6 }}>Chart data</div>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <tbody>
                  {(series?.full ?? []).map((r) => (
                    <tr key={r.label}>
                      <td style={{ padding: '2px 0', color: 'var(--cg-text-muted)' }}>{r.label}</td>
                      <td style={{ padding: '2px 0', textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                        {r.value.toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {series && !ORDERED_FIELDS.has(dimension) && series.full.length === 12 && (
                <div style={{ marginTop: 6, color: 'var(--cg-text-muted)' }}>Top 12 shown. The chart draws up to 24 points.</div>
              )}
            </div>
          </div>
        </>
      )}

      <CobaltGrid<SaleRow>
        theme="obsidian"
        rows={data}
        columns={columns}
        grouping={initialGrouping}
        showGroupPanel={mode === 'flat'}
        showFloatingFilters={mode === 'chart'}
        enableCharts={mode === 'flat'}
        onGridReady={onReady}
        height={mode === 'chart' ? 400 : 560}
      />
    </div>
  );
};
