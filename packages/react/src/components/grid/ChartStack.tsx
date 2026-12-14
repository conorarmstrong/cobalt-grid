import React, { useEffect, useMemo, useRef, useState } from 'react';
import { applyFilters } from '@cobalt-grid/core/internal/lazy';
import { buildChartData, chartModel, type ChartData } from '@cobalt-grid/core/internal/charts';
import { getCellValue, type ColumnDef, type ColumnFilter, type GridEngine, type GridRow, type GridState } from '@cobalt-grid/core';
import { IntegratedChart, type ChartAggregation, type ChartModel, type ChartType } from '../IntegratedChart.js';
import type { ChartModelsHook } from '../../hooks/useChartModels.js';
import { isNumericColumn } from './layout.js';
import type { Translate } from './locale.js';
import type { LocaleText } from './locale.js';

// The charts made from models, and the builder that sets one up. They load with the chart.

export interface ChartStackProps<T> {
  charts: ChartModelsHook;
  state: GridState<T>;
  engine: GridEngine<T>;
  getValue: (rowIndex: number, colIndex: number) => unknown;
  t: Translate;
  locale?: string;
  localeText?: Partial<LocaleText>;
  /** The chart of the selected range: whether it is open, and its type */
  selection: { open: boolean; type: ChartType };
  setSelection: React.Dispatch<React.SetStateAction<{ open: boolean; type: ChartType }>>;
  /** The selected range, as rows and columns */
  rect: { r0: number; r1: number; c0: number; c1: number } | null;
}

/**
 * Keeps the chart models in the engine's saved state, so `serializeState` and `persistState` have them, and takes
 * models back when `restoreState` sets them. A model needs a `type` text. What is not a model is left out.
 */
function useChartState<T>(engine: GridEngine<T>, charts: ChartModelsHook, version: number): void {
  const synced = useRef<unknown>(undefined);
  const { models, api } = charts;
  useEffect(() => {
    const saved = engine.getStateExtra('chartModels');
    if (saved !== synced.current) {
      synced.current = saved;
      if (saved) api.setChartModels(JSON.parse(JSON.stringify(Array.isArray(saved) ? saved.filter((m) => typeof m?.type === 'string') : [])) as ChartModel[]);
    } else if ((models.length > 0 ? models : undefined) !== saved) engine.setStateExtra('chartModels', (synced.current = models.length > 0 ? models : undefined) as Array<Record<string, unknown>> | undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine, models, version]);
}

/** What each chart and the builder read from the stack's props */
interface Host<T> {
  models: ChartModel[];
  builder: string | null;
  setBuilder: (builder: string | null) => void;
  create: (model: ChartModel) => ChartModel;
  update: (id: string, changes: Partial<ChartModel>) => boolean;
  remove: (id: string) => boolean;
  engine: GridEngine<T>;
  rows: GridRow<T>[];
  columns: ColumnDef<T>[];
  filters: ColumnFilter[];
  getValue: (rowIndex: number, colIndex: number) => unknown;
  t: Translate;
  locale?: string;
  localeText?: Partial<LocaleText>;
}

interface Selection {
  index: number;
  colKey: string;
  value: unknown;
}

function ChartCard<T>({ model, p }: { model: ChartModel; p: Host<T> }) {
  const [sel, setSel] = useState<Selection | null>(null);
  const active = sel !== null && p.filters.some((f) => f.colKey === sel.colKey && f.operator === 'equals' && f.value === sel.value);
  useEffect(() => {
    if (sel && !active) setSel(null);
  }, [sel, active]);
  // With a point picked, the chart is drawn from the rows that pass every filter but the one it set, so the other points stay in view and edits show
  const state = p.engine.getState();
  const rows = useMemo(
    () =>
      sel && active
        ? applyFilters(
            state.hiddenRowIds.size > 0 ? state.rawRows.filter((r) => !state.hiddenRowIds.has(r.id)) : state.rawRows,
            state.columns,
            state.filters.filter((f) => !(f.colKey === sel.colKey && f.operator === 'equals' && f.value === sel.value)),
            state.compoundFilter,
            state.quickSearch
          )
        : p.rows,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sel, active, p.rows, p.columns, state.rawRows, state.hiddenRowIds, state.filters, state.compoundFilter, state.quickSearch, state.dataVersion]
  );
  const own = rows !== p.rows;
  const shown = useMemo(
    // Rows the grid does not show have no evaluated cells to read by position, so they are read from the row
    () => buildChartData(model, rows, p.columns, own ? (r, c) => getCellValue(rows[r], p.columns[c]) : p.getValue, p.t),
    [model, rows, own, p.columns, p.getValue, p.t]
  );
  const pivotKey = p.engine.getState().pivot.rowGroupColumns[0];
  const filterKey = model.source === 'pivot' ? pivotKey : shown.categoryKey;
  const canFilter = model.crossFilter === true && filterKey !== undefined && model.type !== 'histogram';
  const pick = (index: number, datum: { label: string; key?: unknown }) => {
    if (!filterKey) return;
    if (sel && sel.index === index) {
      p.engine.setColumnFilter(null, sel.colKey);
      setSel(null);
      return;
    }
    const value = model.source === 'pivot' ? datum.label : datum.key;
    p.engine.setColumnFilter({ colKey: filterKey, operator: 'equals', value } as ColumnFilter);
    setSel({ index, colKey: filterKey, value });
  };
  const clear = () => {
    if (sel) p.engine.setColumnFilter(null, sel.colKey);
    setSel(null);
  };
  return (
    <>
    <IntegratedChart
      data={shown.data}
      series={shown.series.length > 1 ? shown.series : undefined}
      type={model.type}
      title={model.title}
      locale={p.locale}
      localeText={p.localeText}
      formatValue={shown.format}
      height={model.height}
      theme={model.theme}
      timeAxis={model.timeAxis}
      bins={model.bins}
      selectedIndex={sel && active ? sel.index : null}
      onPointClick={canFilter ? pick : undefined}
      onClearSelection={canFilter ? clear : undefined}
      onSettings={() => p.setBuilder(model.id as string)}
      onTypeChange={(type) => p.update(model.id as string, { type })}
      onClose={() => {
        clear();
        p.remove(model.id as string);
      }}
    />
    {shown.truncated && (
      <p className="cg-chart-note" role="status">
        {p.t('chartTruncated')}
      </p>
    )}
    </>
  );
}

const AGGREGATIONS: ChartAggregation[] = ['none', 'sum', 'avg', 'count', 'min', 'max'];
const AGG_KEYS = { none: 'chartAggNone', sum: 'chartAggSum', avg: 'chartAggAvg', count: 'chartAggCount', min: 'chartAggMin', max: 'chartAggMax' } as const;
const TYPES: ChartType[] = ['bar', 'line', 'area', 'pie', 'scatter', 'stacked', 'donut', 'histogram', 'bubble', 'radar', 'waterfall', 'treemap'];
const TYPE_KEYS = {
  bar: 'chartTypeBar', line: 'chartTypeLine', area: 'chartTypeArea', pie: 'chartTypePie', scatter: 'chartTypeScatter', stacked: 'chartTypeStacked',
  donut: 'chartTypeDonut', histogram: 'chartTypeHistogram', bubble: 'chartTypeBubble', radar: 'chartTypeRadar', waterfall: 'chartTypeWaterfall', treemap: 'chartTypeTreemap',
} as const;

/** The panel that sets up a chart: type, category, series, aggregation and options, with a preview that follows each change. */
function ChartBuilder<T>({ p, existing }: { p: Host<T>; existing: ChartModel | undefined }) {
  const { t } = p;
  const pivotOn = p.engine.getState().pivot.enabled && p.columns.some((c) => c.key.startsWith('pivot::'));
  const [draft, setDraft] = useState<ChartModel>(() => existing ?? { type: 'bar', aggregation: 'sum' });
  const set = (changes: Partial<ChartModel>) => setDraft((d) => ({ ...d, ...changes }));
  const pivot = draft.source === 'pivot';
  const cols = p.columns.filter((c) => c.dataType !== 'actions' && c.dataType !== 'sparkline');
  const categories = cols.filter((c) => !isNumericColumn(c) && !c.key.startsWith('pivot::'));
  const numbers = cols.filter((c) => isNumericColumn(c) && (!pivot || (c.key.startsWith('pivot::') && !c.key.startsWith('pivot::TOTAL::'))));
  const category = draft.category ?? categories[0]?.key ?? '';
  const chosen = draft.series ?? (pivot ? numbers.map((c) => c.key) : numbers.slice(0, 1).map((c) => c.key));
  const dated = cols.find((c) => c.key === category)?.dataType === 'date' || cols.find((c) => c.key === category)?.dataType === 'datetime';
  const preview = useMemo(() => buildChartData(draft, p.rows, p.columns, p.getValue, t), [draft, p.rows, p.columns, p.getValue, t]);
  const toggle = (key: string) => set({ series: chosen.includes(key) ? chosen.filter((k) => k !== key) : [...chosen, key].slice(0, 8) });
  const apply = () => {
    const model: ChartModel = { ...draft, category: pivot ? undefined : category || undefined, series: chosen };
    if (existing) p.update(existing.id as string, model);
    else p.create(model);
    p.setBuilder(null);
  };
  const id = React.useId();
  const field = (name: string, label: string, control: React.ReactNode) => (
    <div className="cg-chart-field">
      <label htmlFor={`${id}-${name}`}>{label}</label>
      {control}
    </div>
  );
  return (
    <div className="cg-chart-builder" role="group" aria-label={t('chartBuilder')}>
      <div className="cg-chart-builder-form">
        <strong>{t('chartBuilder')}</strong>
        {field('type', t('chartBuilderType'), (
          <select id={`${id}-type`} className="cg-input" value={draft.type} onChange={(e) => set({ type: e.target.value as ChartType })}>
            {TYPES.map((c) => (
              <option key={c} value={c}>
                {t(TYPE_KEYS[c])}
              </option>
            ))}
          </select>
        ))}
        {pivotOn &&
          field('source', t('chartBuilderSource'), (
            <select id={`${id}-source`} className="cg-input" value={draft.source ?? 'rows'} onChange={(e) => set({ source: e.target.value as 'rows' | 'pivot', category: undefined, series: undefined })}>
              <option value="rows">{t('chartSourceRows')}</option>
              <option value="pivot">{t('chartSourcePivot')}</option>
            </select>
          ))}
        {field('title', t('chartBuilderTitle'), (
          <input id={`${id}-title`} className="cg-input" value={draft.title ?? ''} onChange={(e) => set({ title: e.target.value || undefined })} />
        ))}
        {!pivot &&
          field('category', t('chartBuilderCategory'), (
            <select id={`${id}-category`} className="cg-input" value={category} onChange={(e) => set({ category: e.target.value })}>
              {cols.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.title}
                </option>
              ))}
            </select>
          ))}
        <fieldset className="cg-chart-series">
          <legend>{t('chartBuilderSeries')}</legend>
          {numbers.map((c) => (
            <label key={c.key}>
              <input type="checkbox" checked={chosen.includes(c.key)} onChange={() => toggle(c.key)} /> {c.title}
            </label>
          ))}
        </fieldset>
        {!pivot &&
          field('aggregation', t('chartBuilderAggregation'), (
            <select id={`${id}-aggregation`} className="cg-input" value={draft.aggregation ?? 'none'} onChange={(e) => set({ aggregation: e.target.value as ChartAggregation })}>
              {AGGREGATIONS.map((a) => (
                <option key={a} value={a}>
                  {t(AGG_KEYS[a])}
                </option>
              ))}
            </select>
          ))}
        {dated && !pivot && (
          <label>
            <input type="checkbox" checked={draft.timeAxis === true} onChange={(e) => set({ timeAxis: e.target.checked })} /> {t('chartTimeAxis')}
          </label>
        )}
        {draft.type === 'histogram' &&
          field('bins', t('chartBins'), (
            <input
              id={`${id}-bins`}
              className="cg-input"
              type="number"
              min={1}
              max={200}
              step={1}
              value={draft.bins ?? ''}
              placeholder={t('chartAuto')}
              onChange={(e) => set({ bins: e.target.value === '' || !(Number(e.target.value) >= 1) ? undefined : Math.min(200, Math.floor(Number(e.target.value))) })}
            />
          ))}
        <label>
          <input type="checkbox" checked={draft.crossFilter === true} onChange={(e) => set({ crossFilter: e.target.checked })} /> {t('chartCrossFilter')}
        </label>
        <div className="cg-chart-builder-actions">
          <button type="button" className="cg-btn cg-btn-primary" onClick={apply}>
            {existing ? t('chartApply') : t('chartAdd')}
          </button>
          <button type="button" className="cg-btn" onClick={() => p.setBuilder(null)}>
            {t('chartCancel')}
          </button>
        </div>
      </div>
      <div className="cg-chart-builder-preview" aria-live="polite">
        <IntegratedChart
          data={preview.data}
          series={preview.series.length > 1 ? preview.series : undefined}
          type={draft.type}
          title={draft.title}
          locale={p.locale}
          localeText={p.localeText}
          formatValue={preview.format}
          theme={draft.theme}
          timeAxis={draft.timeAxis}
          bins={draft.bins}
          height={180}
          onTypeChange={(type) => set({ type })}
        />
      </div>
    </div>
  );
}

/** The chart of the selected range, every chart made from a model, and the builder when it is open. */
export function ChartStack<T>(props: ChartStackProps<T>) {
  const { charts, state, selection, setSelection } = props;
  const { t, getValue, rect } = props;
  useChartState(props.engine, charts, state.version);
  const points = useMemo<Pick<ChartData, 'data' | 'series' | 'format'>>(() => (selection.open ? chartModel(state.visibleRows, state.visibleColumns, rect, getValue, t) : undefined) ?? { data: [], series: [] }, [selection.open, state.visibleRows, state.visibleColumns, getValue, rect, t]);
  const p: Host<T> = {
    models: charts.models,
    builder: charts.builder,
    setBuilder: charts.setBuilder,
    create: charts.api.createChart,
    update: charts.api.updateChart,
    remove: charts.api.removeChart,
    engine: props.engine,
    rows: state.visibleRows,
    columns: state.visibleColumns,
    filters: state.filters,
    getValue,
    t,
    locale: props.locale,
    localeText: props.localeText,
  };
  const editing = p.builder && p.builder !== 'new' ? p.models.find((m) => m.id === p.builder) : undefined;
  return (
    <>
      {selection.open && (
        <IntegratedChart
          data={points.data}
          series={points.series.length > 1 ? points.series : undefined}
          locale={props.locale}
          localeText={props.localeText}
          formatValue={points.format}
          type={selection.type}
          onSettings={() => charts.setBuilder('new')}
          onTypeChange={(type) => setSelection({ open: true, type })}
          onClose={() => setSelection((c) => ({ ...c, open: false }))}
        />
      )}
      {p.models.map((m) => (
        <ChartCard key={m.id} model={m} p={p} />
      ))}
      {p.builder && <ChartBuilder key={p.builder} p={p} existing={editing} />}
    </>
  );
}
