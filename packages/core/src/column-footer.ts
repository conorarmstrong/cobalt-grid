import { computeAggregation } from './enterprise-engine.js';
import { formatCellValue, getCellValue } from './data-pipeline.js';
import type { ColumnDef, ColumnFooter, GridRow } from './types.js';

/** What a footer cell shows: its text, and the value the text came from. */
export interface ColumnFooterCell {
  text: string;
  value: unknown;
}

/** The footer settings of a column as an object, or undefined when it has none. */
export function footerOf<T>(column: ColumnDef<T>): ColumnFooter<T> | undefined {
  const f = column.footer;
  if (f === undefined || f === null) return undefined;
  return typeof f === 'string' ? { label: f } : f;
}

/** True when at least one of the columns has a footer. */
export function hasColumnFooters<T>(columns: ColumnDef<T>[]): boolean {
  for (let i = 0; i < columns.length; i++) if (footerOf(columns[i])) return true;
  return false;
}

const FOOTER_ROW = { id: 'footer', data: {}, kind: 'pinned-bottom' } as GridRow<never>;

/**
 * The footer cells for a list of columns, in the same order. A column without a footer gets `null`.
 * `rows` are the rows that pass the filters. Group, detail, loading and totals rows are left out.
 * With `aggregate: false`, as for server-side rows that are only partly loaded, an `aggFunc` is not
 * worked out and the value is `undefined`.
 */
export function computeColumnFooters<T>(
  columns: ColumnDef<T>[],
  rows: GridRow<T>[],
  options: { aggregate?: boolean } = {}
): Array<ColumnFooterCell | null> {
  const aggregate = options.aggregate ?? true;
  let cached: GridRow<T>[] | null = null;
  const dataRows = () => (cached ??= rows.filter((r) => (r.kind === undefined || r.kind === 'data') && r.total === undefined));
  return columns.map((column) => {
    const footer = footerOf(column);
    if (!footer) return null;
    let value: unknown;
    if (footer.aggFunc !== undefined && aggregate) {
      const data = dataRows();
      const values = new Array<unknown>(data.length);
      for (let i = 0; i < data.length; i++) values[i] = getCellValue(data[i], column);
      try {
        value = computeAggregation(footer.aggFunc, values, data);
      } catch {
        value = undefined;
      }
    }
    let body = '';
    if (footer.format) {
      try {
        body = footer.format({ column, value, rows: dataRows() });
      } catch {
        body = '';
      }
    } else if (value !== undefined && value !== null) {
      const plain = footer.aggFunc === 'count' || footer.aggFunc === 'distinctCount';
      body =
        plain && typeof value === 'number' ? value.toLocaleString(column.locale) : formatCellValue(value, FOOTER_ROW as GridRow<T>, column);
    }
    const text = footer.label && body ? `${footer.label} ${body}` : (footer.label ?? body);
    return { text, value };
  });
}
