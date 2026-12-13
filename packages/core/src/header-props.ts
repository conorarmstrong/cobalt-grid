import type { ColumnDef } from './types.js';

/** Runs a header setting that may be a function. */
function resolve<R>(value: R | ((p: { column: never; context?: unknown }) => R), column: unknown, context?: unknown): R {
  return typeof value === 'function' ? (value as (p: { column: unknown; context?: unknown }) => R)({ column, context }) : value;
}

/** The CSS class a column's header takes, from `headerClass`. */
export const headerClassOf = <T>(column: ColumnDef<T>, context?: unknown): string | undefined =>
  resolve(column.headerClass, column, context) || undefined;

/** The inline style a column's header takes, from `headerStyle`. */
export const headerStyleOf = <T>(column: ColumnDef<T>, context?: unknown): Record<string, string | number> | undefined =>
  resolve(column.headerStyle, column, context);

/** The tooltip text of a column's header, from `headerTooltip`, then `description`. */
export const headerTooltipOf = <T>(column: ColumnDef<T>, context?: unknown): string | undefined =>
  column.headerTooltip === undefined ? column.description : resolve(column.headerTooltip, column, context);
