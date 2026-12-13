import type { ColumnDef } from './types.js';

/** Runs a header setting that may be a function. A function that throws gives undefined. */
function resolve<R>(value: R | ((p: { column: never; context?: unknown }) => R), column: unknown, context?: unknown): R | undefined {
  if (typeof value !== 'function') return value;
  try {
    return (value as (p: { column: unknown; context?: unknown }) => R)({ column, context });
  } catch {
    return undefined;
  }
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
