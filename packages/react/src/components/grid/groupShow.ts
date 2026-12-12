import { groupShowPlan, hiddenByGroupShow, showGroupKey } from '@cobalt-grid/core/internal/lazy';
import type { ColumnDef, GridEngine } from '@cobalt-grid/core';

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
