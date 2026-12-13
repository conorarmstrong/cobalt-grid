import type { ColumnDef, GridRow } from '@cobalt-grid/core';
import { isNumericColumn } from './layout.js';
import type { Translate } from './locale.js';
import type { ChartDatum, ChartModel, ChartSeries } from '../IntegratedChart.js';
import { chartFormat, type ChartFormat } from './chartModel.js';

// The points a ChartModel plots, worked out from the grid's rows. It loads with the chart.

/** The most rows a model reads, so a huge grid cannot stall the page */
const MAX_ROWS = 5000;
const MAX_SERIES = 8;

export interface ChartData {
  data: ChartDatum[];
  series: ChartSeries[];
  format?: ChartFormat;
  /** The column the points are by, or undefined when there is none. Used to filter the grid. */
  categoryKey?: string;
}

const isTextual = <T,>(c: ColumnDef<T>) => !c.dataType || c.dataType === 'text' || c.dataType === 'badge' || c.dataType === 'select';
const isDated = <T,>(c: ColumnDef<T>) => c.dataType === 'date' || c.dataType === 'datetime';

/** A time in milliseconds from a date cell, or NaN */
function timeOf(v: unknown): number {
  if (v instanceof Date) return v.getTime();
  if (typeof v === 'number') return v;
  if (typeof v === 'string' && v !== '') return Date.parse(v);
  return NaN;
}

function combine(values: number[], how: Exclude<NonNullable<ChartModel['aggregation']>, 'none'>): number {
  if (how === 'count') return values.length;
  if (values.length === 0) return 0;
  if (how === 'sum') return values.reduce((a, b) => a + b, 0);
  if (how === 'avg') return values.reduce((a, b) => a + b, 0) / values.length;
  return how === 'min' ? Math.min(...values) : Math.max(...values);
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
  t: Translate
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
  const limit = Math.min(rows.length, MAX_ROWS);
  for (let r = 0; r < limit; r++) {
    const row = rows[r];
    if (!row || row.kind === 'detail' || (pivot && row.kind === 'group')) continue;
    const raw = row.kind === 'group' && !pivot ? row.groupValue : catIdx === -1 ? undefined : getValue(r, catIdx);
    const x = timed ? timeOf(raw) : undefined;
    if (timed && !Number.isFinite(x)) continue;
    const label = raw === null || raw === undefined || raw === '' ? t('rowLabel', { n: r + 1 }) : raw instanceof Date ? raw.toISOString().slice(0, 10) : String(raw);
    const id = how === 'none' ? String(r) : timed ? String(x) : label;
    let g = index.get(id);
    if (!g) {
      g = { label, key: raw, x, cells: valIdx.map(() => []), rows: [] };
      index.set(id, g);
      groups.push(g);
    }
    g.rows.push(row);
    valIdx.forEach((vi, k) => {
      const n = Number(getValue(r, vi));
      if (!Number.isNaN(n)) g!.cells[k].push(n);
      else if (how === 'none') g!.cells[k].push(0);
    });
  }
  if (timed) groups.sort((a, b) => (a.x as number) - (b.x as number));

  const value = (g: Group, k: number) => (how === 'none' ? (g.cells[k][0] ?? 0) : combine(g.cells[k], how));
  const data: ChartDatum[] = groups.map((g) => ({ label: g.label, value: value(g, 0), x: g.x, key: g.key }));
  const series = valIdx.length > 1 ? valIdx.map((vi, k) => ({ name: columns[vi].title, values: groups.map((g) => value(g, k)) })) : [];
  const first = groups.map((g) => g.rows[0]);
  // A count is a number of rows, not an amount of the column's currency
  const format = how === 'count' ? undefined : chartFormat(valIdx.map((i) => columns[i]), first);
  return { data, series, format, categoryKey: pivot ? undefined : cat?.key };
}
