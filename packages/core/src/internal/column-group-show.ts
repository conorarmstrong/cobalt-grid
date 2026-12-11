import { groupKeyAt, groupPath } from '../column-groups.js';
import type { ColumnDef } from '../types.js';

type Flagged = Pick<ColumnDef, 'key' | 'groupHeader' | 'columnGroupShow'>;

/** The group a column's `columnGroupShow` refers to: the innermost one it sits in. Empty when none. */
export function showGroupKey(col: Flagged): string {
  const path = groupPath(col);
  return path.length > 0 ? groupKeyAt(path, path.length - 1) : '';
}

/** True when the column is hidden while its group is in this state, by `columnGroupShow`. */
export function hiddenByGroupShow(col: Flagged, collapsed: boolean): boolean {
  return col.columnGroupShow === 'open' ? collapsed : col.columnGroupShow === 'closed' ? !collapsed : false;
}

/**
 * What to hide and show when group `groupKey` is collapsed or expanded, for the columns that set
 * `columnGroupShow` on that group. Null when none do, so the caller keeps the usual rule that a
 * collapsed group keeps its first column.
 */
export function groupShowPlan(all: ReadonlyArray<Flagged>, groupKey: string, collapsing: boolean): { hide: string[]; show: string[] } | null {
  const flagged = all.filter((c) => c.columnGroupShow && showGroupKey(c) === groupKey);
  if (flagged.length === 0) return null;
  const hide: string[] = [];
  const show: string[] = [];
  for (const c of flagged) (hiddenByGroupShow(c, collapsing) ? hide : show).push(c.key);
  return { hide, show };
}
