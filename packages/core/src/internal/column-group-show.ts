import { groupKeyAt, groupPath } from '../column-groups.js';
import type { GridEngine } from '../grid-engine.js';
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

/**
 * Hides or shows the columns that set `columnGroupShow` when their group collapses or expands.
 * Returns false when the group has none, so the caller applies the usual collapse.
 */
export function toggleGroupShow<T>(engine: GridEngine<T>, all: ColumnDef<T>[], groupKey: string, collapsing: boolean): boolean {
  const plan = groupShowPlan(all, groupKey, collapsing);
  if (!plan) return false;
  engine.batch(() => {
    engine.setColumnsHidden(plan.hide, true);
    engine.setColumnsHidden(plan.show, false);
  });
  return true;
}

/** Hides the `'closed'` columns again, as at the start, when every group is open. */
export function hideClosedGroupColumns<T>(engine: GridEngine<T>, all: ColumnDef<T>[]): void {
  const hide = all.filter((c) => c.columnGroupShow && showGroupKey(c) !== '' && hiddenByGroupShow(c, false)).map((c) => c.key);
  if (hide.length > 0) engine.setColumnsHidden(hide, true);
}

/**
 * Puts each column that sets `columnGroupShow` in the state its group is in, the first time the
 * column appears. Groups start open, so a `'closed'` column starts hidden. `seen` holds the
 * columns already placed.
 */
export function startGroupShow<T>(engine: GridEngine<T>, columns: ColumnDef<T>[], seen: Set<string>, collapsed: Record<string, boolean>): void {
  const hide: string[] = [];
  for (const c of columns) {
    if (!c.columnGroupShow || showGroupKey(c) === '' || seen.has(c.key)) continue;
    seen.add(c.key);
    if (hiddenByGroupShow(c, collapsed[showGroupKey(c)] === true)) hide.push(c.key);
  }
  if (hide.length > 0) engine.setColumnsHidden(hide, true);
}
