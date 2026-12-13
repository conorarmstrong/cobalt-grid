import { formatCellValue, type ColumnDef, type GridRow } from '@cobalt-grid/core';
import { isNumericColumn } from './layout.js';
import type { Translate } from './locale.js';
import type { ChartDatum, ChartSeries } from '../IntegratedChart.js';

// What the grid's chart plots. It loads with the chart.

/**
 * The points and series for the chart, from the selected range when it holds more than one cell, else from
 * the first rows. Undefined when there is no number column to plot.
 */
export function chartModel<T>(
  rows: GridRow<T>[],
  columns: ColumnDef<T>[],
  rect: { r0: number; r1: number; c0: number; c1: number } | null,
  getEvaluatedValue: (rowIndex: number, colIndex: number) => unknown,
  t: Translate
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
