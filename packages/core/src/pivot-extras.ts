import { getCellValue } from './data-pipeline.js';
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
