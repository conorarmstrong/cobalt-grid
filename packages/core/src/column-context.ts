import type { ColumnDef } from './types.js';

/**
 * The column with the grid's `context` added as the last argument of each callback that reads
 * cells: `editable`, `valueGetter`, `valueSetter`, `valueFormatter`, `valueParser`, `comparator`,
 * `groupBy`, `colSpan`, `rowSpan`, `cellClass`, `cellStyle`, `tooltip` and `filterTest`. The
 * context is read when the callback runs, so a new one needs no new columns.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
export function withContext<T>(col: ColumnDef<T>, ctx: () => unknown): ColumnDef<T> {
  const c: any = { ...col };
  if (typeof c.editable === 'function') {
    const f = c.editable;
    c.editable = (row: any) => f(row, ctx());
  }
  if (c.valueGetter) {
    const f = c.valueGetter;
    c.valueGetter = (row: any) => f(row, ctx());
  }
  if (c.valueSetter) {
    const f = c.valueSetter;
    c.valueSetter = (row: any, v: unknown) => f(row, v, ctx());
  }
  if (c.valueFormatter) {
    const f = c.valueFormatter;
    c.valueFormatter = (v: unknown, row: any, column: any) => f(v, row, column, ctx());
  }
  if (c.valueParser) {
    const f = c.valueParser;
    c.valueParser = (text: string, row: any, column: any) => f(text, row, column, ctx());
  }
  if (c.comparator) {
    const f = c.comparator;
    c.comparator = (a: unknown, b: unknown, ra: any, rb: any) => f(a, b, ra, rb, ctx());
  }
  if (typeof c.groupBy === 'function') {
    const f = c.groupBy;
    c.groupBy = (v: unknown, row: any) => f(v, row, ctx());
  }
  if (c.colSpan) {
    const f = c.colSpan;
    c.colSpan = (row: any, i: number) => f(row, i, ctx());
  }
  if (c.rowSpan) {
    const f = c.rowSpan;
    c.rowSpan = (row: any, i: number) => f(row, i, ctx());
  }
  if (typeof c.cellClass === 'function') {
    const f = c.cellClass;
    c.cellClass = (v: unknown, row: any) => f(v, row, ctx());
  }
  if (c.cellStyle) {
    const f = c.cellStyle;
    c.cellStyle = (v: unknown, row: any) => f(v, row, ctx());
  }
  if (c.tooltip) {
    const f = c.tooltip;
    c.tooltip = (v: unknown, row: any) => f(v, row, ctx());
  }
  if (c.filterTest) {
    const f = c.filterTest;
    c.filterTest = (v: unknown, fv: unknown, row: any) => f(v, fv, row, ctx());
  }
  return c as ColumnDef<T>;
}
