import type { ColumnDef, GridRow } from '../types.js';
import { formatCellValue } from '../data-pipeline.js';
import { toISODate, toWallClockMs } from '../dates.js';
import { isNumericColumn } from './numeric-column.js';

// What the charts of the React grid and the element plot, worked out from the rows. Plain functions and types, so both share them.

/** What a chart says for a key: the translate function of either grid */
export type ChartTranslate = (key: 'rowLabel', vars?: Record<string, string | number>) => string;

export type ChartType = 'bar' | 'line' | 'area' | 'pie' | 'scatter' | 'stacked' | 'donut' | 'histogram' | 'bubble' | 'radar' | 'waterfall' | 'treemap';

/**
 * The look of a chart. Each field sets one of the `--cg-chart-*` variables on the chart, so a theme can also
 * set them in CSS. Fields you leave out keep the grid theme's value.
 */
export interface ChartTheme {
  /** Series and slice colours, in order. The first 8 are used. Any CSS colour. */
  colors?: string[];
  fontFamily?: string;
  /** Size of the axis and label text, in px. Default 10. */
  fontSize?: number;
  /** Colour of labels and the legend */
  textColor?: string;
  /** Colour of axis labels */
  mutedColor?: string;
  gridColor?: string;
  /** Colour of the zero line */
  axisColor?: string;
  background?: string;
  /** Rising bars of a waterfall */
  positiveColor?: string;
  /** Falling bars of a waterfall */
  negativeColor?: string;
}

/** How rows with the same category are combined into one point. */
export type ChartAggregation = 'none' | 'sum' | 'avg' | 'count' | 'min' | 'max';

/**
 * A chart the grid draws from its own rows. Create one with `api.createChart`. Everything in it is plain data, so
 * a list of models can be saved as JSON and restored.
 */
export interface ChartModel {
  /** Names the chart. Made up when `createChart` is given none. */
  id?: string;
  type: ChartType;
  title?: string;
  /**
   * Where the rows come from. `'rows'` (default) is the grid's rows after filters. `'pivot'` is the result of the
   * pivot, with its first column as the category and its value columns as the series. Without an active pivot
   * the chart is empty.
   */
  source?: 'rows' | 'pivot';
  /** Column key of the category. Default: the first text column. A pivot chart uses the pivot's row column. */
  category?: string;
  /** Column keys of the series, at most 8. Default: the first number column. A pivot chart uses the pivot's value columns. */
  series?: string[];
  /** Default `'none'`: one point for each row. */
  aggregation?: ChartAggregation;
  /** Place points by the date in the category column, with ticks on round dates. Rows are sorted by date. */
  timeAxis?: boolean;
  /** Histogram bins. Default: the square root of the number of values. */
  bins?: number;
  /** A click on a bar, slice or point filters the grid to that category. Clicking it again clears the filter. */
  crossFilter?: boolean;
  theme?: ChartTheme;
  height?: number;
}

export interface ChartDatum {
  label: string;
  value: number;
  /** A position for a bubble chart, or the time in milliseconds for a time axis */
  x?: number;
  /** The size of a bubble */
  size?: number;
  /** What the point stands for, such as the category value a click filters by */
  key?: unknown;
}

/** One numeric series. `values[i]` lines up with `data[i]`. */
export interface ChartSeries {
  name: string;
  values: number[];
}

/**
 * The points and series for the chart, from the selected range when it holds more than one cell, else from
 * the first rows. Undefined when there is no number column to plot.
 */
export function chartModel<T>(
  rows: GridRow<T>[],
  columns: ColumnDef<T>[],
  rect: { r0: number; r1: number; c0: number; c1: number } | null,
  getEvaluatedValue: (rowIndex: number, colIndex: number) => unknown,
  t: ChartTranslate
): { data: ChartDatum[]; series: ChartSeries[]; format?: ChartFormat } | undefined {
  const cols = columns;
  let rowFrom = 0;
  let rowTo = Math.min(rows.length, 24) - 1;
  let labelIdx = cols.findIndex((c) => !c.dataType || c.dataType === 'text' || c.dataType === 'badge' || c.dataType === 'select');
  let valueIdx = cols.findIndex((c) => isNumericColumn(c));
  let valueIdxs = valueIdx === -1 ? [] : [valueIdx];
  if (rect && (rect.r1 > rect.r0 || rect.c1 > rect.c0)) {
    rowFrom = rect.r0;
    rowTo = Math.min(rect.r1, rect.r0 + 23);
    valueIdxs = [];
    for (let c = rect.c0; c <= rect.c1; c++) {
      if (isNumericColumn(cols[c])) valueIdxs.push(c);
    }
    valueIdxs = valueIdxs.slice(0, 8);
    valueIdx = valueIdxs.length ? valueIdxs[0] : -1;
    for (let c = rect.c0; c <= rect.c1; c++) {
      if (!isNumericColumn(cols[c]) && cols[c].dataType !== 'sparkline') {
        labelIdx = c;
        break;
      }
    }
  }
  if (valueIdx === -1) return undefined;
  if (labelIdx === -1) labelIdx = 0;
  const out: ChartDatum[] = [];
  const rowsAt: GridRow<T>[] = [];
  const extra: number[][] = valueIdxs.map(() => []);
  for (let r = rowFrom; r <= rowTo; r++) {
    const row = rows[r];
    if (!row || row.kind === 'detail') continue;
    const val = Number(getEvaluatedValue(r, valueIdx));
    const label = row.kind === 'group' ? row.groupValue : getEvaluatedValue(r, labelIdx);
    out.push({ label: String(label ?? t('rowLabel', { n: r + 1 })), value: Number.isNaN(val) ? 0 : val });
    rowsAt.push(row);
    valueIdxs.forEach((vi, k) => {
      const n = Number(getEvaluatedValue(r, vi));
      extra[k].push(Number.isNaN(n) ? 0 : n);
    });
  }
  const series = valueIdxs.length > 1 ? valueIdxs.map((vi, k) => ({ name: cols[vi].title, values: extra[k] })) : [];
  const valueCols = (valueIdxs.length ? valueIdxs : [valueIdx]).map((i) => cols[i]);
  return { data: out, series, format: chartFormat(valueCols, rowsAt) };
}

export type ChartFormat = (value: number, series: number, index?: number) => string;

/**
 * Chart text in the format of the column each series comes from. Currency and
 * percent columns, and columns with decimals or a valueFormatter, show as the
 * grid shows them. Other columns return undefined so the chart uses the locale.
 */
export function chartFormat<T>(cols: ColumnDef<T>[], rows: GridRow<T>[]): ChartFormat | undefined {
  const own = (c: ColumnDef<T>) =>
    c.valueFormatter || c.dataType === 'currency' || c.dataType === 'percent' || c.decimals !== undefined;
  if (!cols.some(own)) return undefined;
  return (value, series, index) => {
    const col = cols[Math.min(series, cols.length - 1)];
    if (!own(col)) return value.toLocaleString(col.locale);
    // An axis tick belongs to no row, so a valueFormatter is not run for it
    const useFormatter = index !== undefined;
    return formatCellValue(value, rows[index ?? 0], useFormatter ? col : { ...col, valueFormatter: undefined });
  };
}

/** The most points a chart draws, and the most rows a chart of one point for each row reads, so a huge grid cannot stall the page */
const MAX_ROWS = 5000;
const MAX_SERIES = 8;

export interface ChartData {
  data: ChartDatum[];
  series: ChartSeries[];
  format?: ChartFormat;
  /** The column the points are by, or undefined when there is none. Used to filter the grid. */
  categoryKey?: string;
  /** True when the chart drew fewer points than the rows held, because of the cap on points */
  truncated?: boolean;
}

const isTextual = <T,>(c: ColumnDef<T>) => !c.dataType || c.dataType === 'text' || c.dataType === 'badge' || c.dataType === 'select';
const isDated = <T,>(c: ColumnDef<T>) => c.dataType === 'date' || c.dataType === 'datetime';

/** The time in milliseconds a date cell shows on the calendar and clock, or NaN */
function timeOf(v: unknown): number {
  if (typeof v === 'number') return v;
  return toWallClockMs(v) ?? NaN;
}

function combine(values: number[], how: Exclude<NonNullable<ChartModel['aggregation']>, 'none'>): number {
  if (how === 'count') return values.length;
  if (values.length === 0) return 0;
  if (how === 'sum') return values.reduce((a, b) => a + b, 0);
  if (how === 'avg') return values.reduce((a, b) => a + b, 0) / values.length;
  let out = values[0];
  for (const v of values) if (how === 'min' ? v < out : v > out) out = v;
  return out;
}

/** True for a column the pivot made from its values, not a total */
const isPivotValue = <T,>(c: ColumnDef<T>) => c.key.startsWith('pivot::') && !c.key.startsWith('pivot::TOTAL::');

/**
 * The points and series for a chart model. `getValue(rowIndex, colIndex)` reads the evaluated cell of `rows` by
 * `columns`. Rows are the grid's rows after filters, so a pivot chart reads the pivot's rows and columns.
 */
export function buildChartData<T>(
  model: ChartModel,
  rows: GridRow<T>[],
  columns: ColumnDef<T>[],
  getValue: (rowIndex: number, colIndex: number) => unknown,
  t: ChartTranslate
): ChartData {
  const pivot = model.source === 'pivot';
  const byKey = (k: string) => columns.findIndex((c) => c.key === k);
  let catIdx = model.category !== undefined ? byKey(model.category) : -1;
  if (catIdx === -1) catIdx = columns.findIndex((c) => (pivot ? !c.key.startsWith('pivot::') : isTextual(c)));
  if (catIdx === -1 && !pivot) catIdx = 0;
  let valIdx = (model.series ?? []).map(byKey).filter((i) => i !== -1);
  if (valIdx.length === 0) {
    valIdx = pivot ? columns.flatMap((c, i) => (isPivotValue(c) && isNumericColumn(c) ? [i] : [])) : columns.flatMap((c, i) => (isNumericColumn(c) ? [i] : []));
    if (!pivot) valIdx = valIdx.slice(0, 1);
  }
  valIdx = valIdx.slice(0, MAX_SERIES);
  if (valIdx.length === 0 || (pivot && catIdx === -1)) return { data: [], series: [] };

  const cat = columns[catIdx];
  const timed = model.timeAxis === true && cat !== undefined && isDated(cat);
  const how = model.aggregation ?? 'none';
  type Group = { label: string; key: unknown; x?: number; cells: number[][]; rows: GridRow<T>[] };
  const groups: Group[] = [];
  const index = new Map<string, Group>();
  // One point for each row stops at the cap. An aggregate reads every row, since the cap would change its answer.
  const limit = how === 'none' ? Math.min(rows.length, MAX_ROWS) : rows.length;
  let truncated = how === 'none' && rows.length > MAX_ROWS;
  for (let r = 0; r < limit; r++) {
    const row = rows[r];
    if (!row || row.kind === 'detail' || (pivot && row.kind === 'group')) continue;
    const raw = row.kind === 'group' && !pivot ? row.groupValue : catIdx === -1 ? undefined : getValue(r, catIdx);
    const x = timed ? timeOf(raw) : undefined;
    if (timed && !Number.isFinite(x)) continue;
    const label = raw === null || raw === undefined || raw === '' ? t('rowLabel', { n: r + 1 }) : raw instanceof Date ? (toISODate(raw) ?? String(raw)) : String(raw);
    const id = how === 'none' ? String(r) : timed ? String(x) : label;
    let g = index.get(id);
    if (!g) {
      g = { label, key: raw, x, cells: valIdx.map(() => []), rows: [] };
      index.set(id, g);
      groups.push(g);
    }
    g.rows.push(row);
    valIdx.forEach((vi, k) => {
      const v = getValue(r, vi);
      // A blank is not a zero: Number(null) and Number('') are 0
      const n = v === null || v === undefined || v === '' ? NaN : Number(v);
      if (!Number.isNaN(n)) g!.cells[k].push(n);
      else if (how === 'none') g!.cells[k].push(0);
    });
  }
  if (timed) groups.sort((a, b) => (a.x as number) - (b.x as number));
  if (groups.length > MAX_ROWS) {
    groups.length = MAX_ROWS;
    truncated = true;
  }

  const value = (g: Group, k: number) => (how === 'none' ? (g.cells[k][0] ?? 0) : combine(g.cells[k], how));
  const data: ChartDatum[] = groups.map((g) => ({ label: g.label, value: value(g, 0), x: g.x, key: g.key }));
  const series = valIdx.length > 1 ? valIdx.map((vi, k) => ({ name: columns[vi].title, values: groups.map((g) => value(g, k)) })) : [];
  const first = groups.map((g) => g.rows[0]);
  // A count is a number of rows, not an amount of the column's currency
  const format = how === 'count' ? undefined : chartFormat(valIdx.map((i) => columns[i]), first);
  return { data, series, format, categoryKey: pivot ? undefined : cat?.key, ...(truncated ? { truncated } : {}) };
}
