import type { ColumnDef, GridRow, TotalsPosition } from './types.js';

/**
 * Put the grand totals row into a list of pinned rows, or take it out. A row already there
 * from an earlier pass is replaced. Returns the same array when nothing changes.
 */
export function withGrandTotal<T>(rows: GridRow<T>[], total: GridRow<T> | null, at: TotalsPosition): GridRow<T>[] {
  const had = rows.find((r) => r.total === 'grand') ?? null;
  if (had === total) return rows;
  const rest = rows.filter((r) => r.total !== 'grand');
  if (!total) return rest;
  return at === 'top' ? [total, ...rest] : [...rest, total];
}

/**
 * Totals rows for a file. The label goes into the first of `columns` that shows no total of its
 * own, so a CSV carries it too. A row whose label would not land in the first column becomes a
 * plain row, because group rows write their label there.
 */
export function labelTotalRows<T>(rows: GridRow<T>[], columns: ColumnDef<T>[]): GridRow<T>[] {
  if (!rows.some((r) => r.total)) return rows;
  const at = columns.findIndex((c) => c.aggFunc === undefined);
  const col = columns[at];
  if (!col) return rows;
  const field = col.field ?? col.key;
  return rows.map((r) => {
    if (!r.total) return r;
    const row = { ...r, data: { ...(r.data as Record<string, unknown>), [field]: r.groupValue } as T };
    return at === 0 ? row : { ...row, kind: 'data' as const };
  });
}
