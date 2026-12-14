import { toISODate } from '../dates.js';
import { PIVOT_DATE_PARTS, pivotDateKey, type PivotDatePart } from '../pivot-date-key.js';
import type { GridEngine } from '../grid-engine.js';
import type { AggregationFnName, ColumnDef, PivotConfig } from '../types.js';

// What the pivot panel of the React grid and of the element share: the fields, the areas, and the changes the panel makes to the pivot.

export type PivotArea = 'rows' | 'columns' | 'values' | 'filters';
export const PIVOT_AREAS: PivotArea[] = ['rows', 'columns', 'values', 'filters'];
/** The functions a value can use, with the locale key of each name */
export const PIVOT_AGGS: Array<[AggregationFnName, string]> = [
  ['sum', 'sum'],
  ['avg', 'avg'],
  ['min', 'min'],
  ['max', 'max'],
  ['count', 'count'],
  ['first', 'pivotAggFirst'],
  ['last', 'pivotAggLast'],
  ['distinctCount', 'pivotAggDistinct'],
];
const NUMERIC = new Set(['number', 'currency', 'percent', 'progress', 'rating']);
const DATE_TYPES = new Set(['date', 'datetime']);
const partTitle = (part: PivotDatePart): string => part[0].toUpperCase() + part.slice(1);

/** The fields of a pivot: every column that may be pivoted, and the parts of each date column */
export function pivotFields<T>(columns: ColumnDef<T>[]): ColumnDef<T>[] {
  const out: ColumnDef<T>[] = [];
  for (const c of columns) {
    if (c.pivotable === false) continue;
    out.push(c);
    if (DATE_TYPES.has(c.dataType ?? '')) {
      for (const part of PIVOT_DATE_PARTS) out.push({ key: pivotDateKey(c.key, part), title: `${c.title} (${partTitle(part)})` } as ColumnDef<T>);
    }
  }
  return out;
}

/** The area a field is in, or null */
export function pivotAreaOf(pivot: PivotConfig, key: string): PivotArea | null {
  if (pivot.rowGroupColumns.includes(key)) return 'rows';
  if (pivot.pivotColumns.includes(key)) return 'columns';
  if (pivot.valueColumns.some((v) => v.colKey === key)) return 'values';
  if (pivot.filterColumns?.includes(key)) return 'filters';
  return null;
}

/** The keys in an area, in order */
export function pivotAreaKeys(pivot: PivotConfig, area: PivotArea): string[] {
  return area === 'rows' ? pivot.rowGroupColumns : area === 'columns' ? pivot.pivotColumns : area === 'filters' ? (pivot.filterColumns ?? []) : pivot.valueColumns.map((v) => v.colKey);
}

/** Puts a field in an area, at `index` or last, and takes it out of every other area. Null takes it out. */
export function movePivotField<T>(engine: GridEngine<T>, key: string, to: PivotArea | null, column: ColumnDef<T> | undefined, index?: number): void {
  const current = engine.getState().pivot;
  const rowGroupColumns = current.rowGroupColumns.filter((k) => k !== key);
  const pivotColumns = current.pivotColumns.filter((k) => k !== key);
  const kept = current.valueColumns.find((v) => v.colKey === key);
  const valueColumns = current.valueColumns.filter((v) => v.colKey !== key);
  const insert = <V,>(list: V[], item: V): void => {
    list.splice(index === undefined ? list.length : Math.max(0, Math.min(index, list.length)), 0, item);
  };
  const filterColumns = (current.filterColumns ?? []).filter((k) => k !== key);
  if (to === 'rows') insert(rowGroupColumns, key);
  else if (to === 'columns') insert(pivotColumns, key);
  else if (to === 'values') insert(valueColumns, kept ?? { colKey: key, aggFunc: column?.dataType && NUMERIC.has(column.dataType) ? 'sum' : 'count' });
  else if (to === 'filters') insert(filterColumns, key);
  // A filter on a field that is not used any more would only confuse a later pivot
  const filters = to === null && current.filters ? current.filters.filter((f) => f.colKey !== key) : current.filters;
  engine.setPivot({ rowGroupColumns, pivotColumns, valueColumns, filterColumns: filterColumns.length > 0 ? filterColumns : undefined, filters });
}

/** Changes the function of a value */
export function setPivotAgg<T>(engine: GridEngine<T>, key: string, aggFunc: AggregationFnName): void {
  const current = engine.getState().pivot;
  engine.setPivot({ valueColumns: current.valueColumns.map((v) => (v.colKey === key ? { ...v, aggFunc } : v)) });
}

/** Sets which labels of a report filter field pass. Undefined lets every label pass. */
export function setPivotFilterValues<T>(engine: GridEngine<T>, fieldKey: string, values: string[] | undefined): void {
  const all = engine.getState().pivot.filters ?? [];
  const rest = all.filter((f) => f.colKey !== fieldKey || f.label || f.total || f.top);
  const own = all.find((f) => f.colKey === fieldKey);
  const kept = own ? rest.map((f) => (f === own || f.colKey === fieldKey ? { ...f, values } : f)) : rest;
  if (!own && values) kept.push({ colKey: fieldKey, values });
  engine.setPivot({ filters: kept.filter((f) => f.values || f.label || f.total || f.top) });
}

/** The text of a record's value in the drill-down table */
export function pivotRecordText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return toISODate(value) ?? String(value);
  return String(value);
}

/** The value an edit in the drill-down table gives: null when the text is empty, a number for a number column, else the text. Undefined when it cannot be read. */
export function readPivotRecordCell<T>(col: ColumnDef<T>, text: string): unknown {
  if (text.trim() === '') return null;
  if (col.dataType && NUMERIC.has(col.dataType)) {
    const n = Number(text);
    return Number.isFinite(n) ? n : undefined;
  }
  return text;
}
