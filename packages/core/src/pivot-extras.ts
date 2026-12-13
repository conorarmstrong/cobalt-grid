import { getCellValue } from './data-pipeline.js';
import { plainText } from './dates.js';
import { parsePivotDateKey, pivotDateColumn } from './pivot-dates.js';
import { getPivotRecords } from './pivot-view.js';
import { colourScaleDomain, compileColourScales, type ColourScale, type ColourScaleDomain } from './colour-scale.js';
import type { ColumnDef, GridRow, PivotConfig, PivotHeatMap } from './types.js';

// The row layouts and the heat map of a pivot. They shape what `buildPivotTable` made, so the plan of
// the pivot stays the same whichever is chosen.

/** The key of the one row label column of a compact pivot */
export const PIVOT_COMPACT_KEY = 'pivot::rows';

/** Whether the layout makes group rows of its own, as `rowSubtotals` does */
export function layoutIsOutline(pivot: PivotConfig): boolean {
  return pivot.layout === 'compact' || pivot.layout === 'outline';
}

/** The row subtotal mode the pivot is built with: the setting, or `'top'` for an outline or compact layout */
export function effectiveRowSubtotals(pivot: PivotConfig): 'top' | 'bottom' | undefined {
  return pivot.rowSubtotals ?? (layoutIsOutline(pivot) ? 'top' : undefined);
}

/** A compact pivot has one column for the row labels in place of one for each row group column */
export function layoutColumns<T>(columns: ColumnDef<T>[], pivot: PivotConfig, rowLabels: string): ColumnDef<T>[] {
  if (pivot.layout !== 'compact' || pivot.rowGroupColumns.length === 0) return columns;
  const n = pivot.rowGroupColumns.length;
  const first = columns[0];
  const label: ColumnDef<T> = {
    key: PIVOT_COMPACT_KEY,
    title: rowLabels,
    width: Math.max(first?.width ?? 160, 200),
    pinned: 'left',
    sortable: false,
    cellStyle: (_value, row) => ((row.depth ?? 0) > 0 ? { paddingInlineStart: (row.depth ?? 0) * 18 } : undefined),
  };
  return [label, ...columns.slice(n)];
}

/**
 * Sets the label cells of the rows for the layout. Outline leaves the labels of the parents of a
 * record blank. Compact moves the label of each row into the one label column.
 */
export function layoutRows<T>(rows: GridRow<T>[], pivot: PivotConfig): void {
  const keys = pivot.rowGroupColumns;
  if (keys.length === 0 || (pivot.layout !== 'compact' && pivot.layout !== 'outline')) return;
  for (const row of rows) {
    const data = row.data as Record<string, unknown>;
    if (pivot.layout === 'compact') {
      let label: unknown;
      for (const k of keys) if (k in data) label = data[k];
      for (const k of keys) delete data[k];
      data[PIVOT_COMPACT_KEY] = label;
    } else if (row.kind !== 'group') {
      // A record's parents have a row of their own above it
      for (let i = 0; i < keys.length - 1; i++) if (keys[i] in data && row.depth !== undefined) data[keys[i]] = null;
    }
  }
}

const DEFAULT_HEAT: NonNullable<PivotHeatMap['colours']> = ['#ffffcc', '#fd8d3c', '#bd0026'];

/** The columns a heat map shades: those the pivot made for one set of labels. Totals are left out. */
export function isHeatColumn(key: string): boolean {
  return key.startsWith('pivot::') && !key.startsWith('pivot::TOTAL') && key !== PIVOT_COMPACT_KEY;
}

/** What a heat map is drawn from, for the key beside it */
export interface PivotHeatMapInfo {
  scale: ColourScale;
  /** The smallest and largest number over every shaded cell */
  domain: ColourScaleDomain;
  scope: 'table' | 'column';
}

function heatValues<T>(columns: ColumnDef<T>[], rows: GridRow<T>[]): number[] {
  const out: number[] = [];
  for (const c of columns) {
    if (!isHeatColumn(c.key)) continue;
    for (const r of rows) {
      if (r.kind !== undefined && r.kind !== 'data') continue;
      const v = getCellValue(r, c);
      if (typeof v === 'number' && Number.isFinite(v)) out.push(v);
    }
  }
  return out;
}

/**
 * The heat map of a pivot, or null when it is off or no cell holds a number. Give the columns the
 * pivot made and its rows.
 */
export function pivotHeatMap<T>(pivot: PivotConfig, columns: ColumnDef<T>[], rows: GridRow<T>[]): PivotHeatMapInfo | null {
  const h = pivot.heatMap;
  if (!h) return null;
  const opts: PivotHeatMap = h === true ? {} : h;
  const colours = opts.colours ?? DEFAULT_HEAT;
  const scope = opts.scope ?? 'table';
  const keys = columns.filter((c) => isHeatColumn(c.key)).map((c) => c.key);
  const values = heatValues(columns, rows);
  const domain = colourScaleDomain({ id: 'pivot-heat', colours }, values);
  if (!domain || keys.length === 0) return null;
  const scale: ColourScale =
    scope === 'table'
      ? { id: 'pivot-heat', columns: keys, colours, min: domain.min, mid: 'mid', max: domain.max }
      : { id: 'pivot-heat', columns: keys, colours };
  return { scale, domain, scope };
}

/** The columns with a `cellStyle` that shades the cells of the heat map */
export function applyHeatMap<T>(pivot: PivotConfig, columns: ColumnDef<T>[], rows: GridRow<T>[]): ColumnDef<T>[] {
  const info = pivotHeatMap(pivot, columns, rows);
  if (!info) return columns;
  const style = compileColourScales([info.scale], columns, rows);
  return columns.map((c) => (isHeatColumn(c.key) ? { ...c, cellStyle: (_v, row) => style(row, c) } : c));
}

/**
 * The labels a field of a pivot takes over these records, sorted, for a list of choices such as a
 * filter. A missing value is `(Blank)`. The field can be a column or a date part. An unknown field has none.
 */
export function pivotFieldLabels<T>(rows: GridRow<T>[], columns: ColumnDef<T>[], key: string): string[] {
  let col = columns.find((c) => c.key === key);
  if (!col) {
    const d = parsePivotDateKey(key);
    const base = d && columns.find((c) => c.key === d.colKey);
    if (d && base) col = pivotDateColumn(base, d.part);
  }
  if (!col) return [];
  const seen = new Set<string>();
  for (const row of rows) {
    if (row.kind !== undefined && row.kind !== 'data') continue;
    const v = getCellValue(row, col);
    seen.add(v === null || v === undefined ? '(Blank)' : plainText(v, col.dataType === 'date'));
  }
  return Array.from(seen).sort((a, b) => (a === '(Blank)' ? 1 : b === '(Blank)' ? -1 : a.localeCompare(b, undefined, { numeric: true })));
}

/** What a tree map of a pivot is drawn from: a row of the pivot, the labels of its row groups and its size */
export interface PivotTreeMapLeaf {
  /** The labels of the row group columns, outermost first */
  path: string[];
  /** The total of the chosen value over the row. Never below zero. */
  value: number;
}

/**
 * The rows of a pivot as the leaves of a tree map, sized by one value column. Group rows and the
 * grand total are left out, so nothing is counted twice. A row's labels are read from the records it
 * was made from, so the layout of the pivot does not matter. Give the columns the pivot made and its rows.
 */
export function pivotTreeMapLeaves<T>(
  pivot: PivotConfig,
  sourceColumns: ColumnDef<T>[],
  pivotColumns: ColumnDef<T>[],
  rows: GridRow<T>[],
  valueIndex = 0
): PivotTreeMapLeaf[] {
  const vc = pivot.valueColumns[valueIndex];
  if (!vc || pivot.rowGroupColumns.length === 0) return [];
  const suffix = `::${vc.colKey}::${vc.aggFunc}`;
  const made = pivotColumns.filter((c) => c.key.startsWith('pivot::') && c.key.endsWith(suffix) && c.key !== PIVOT_COMPACT_KEY);
  const total = made.find((c) => c.key.startsWith('pivot::TOTAL::') && c.key.slice('pivot::TOTAL::'.length) === `${vc.colKey}::${vc.aggFunc}`);
  const sized = total ? [total] : made.filter((c) => !c.key.startsWith('pivot::TOTAL::'));
  const fields = pivot.rowGroupColumns.map((k) => {
    const base = sourceColumns.find((c) => c.key === k);
    if (base) return base;
    const d = parsePivotDateKey(k);
    const col = d && sourceColumns.find((c) => c.key === d.colKey);
    return d && col ? pivotDateColumn(col, d.part) : undefined;
  });
  const out: PivotTreeMapLeaf[] = [];
  for (const row of rows) {
    if (row.kind !== undefined && row.kind !== 'data') continue;
    const record = getPivotRecords(row)[0];
    if (!record) continue;
    const path = fields.map((f) => {
      const v = f ? getCellValue(record, f) : undefined;
      return v === null || v === undefined ? '(Blank)' : plainText(v, f?.dataType === 'date');
    });
    let value = 0;
    for (const c of sized) {
      const v = getCellValue(row, c);
      if (typeof v === 'number' && Number.isFinite(v) && v > 0) value += v;
    }
    out.push({ path, value });
  }
  return out;
}
