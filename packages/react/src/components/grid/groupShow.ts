import { useEffect, useRef } from 'react';
import { groupShowPlan, hiddenByGroupShow, showGroupKey } from '@cobalt-grid/core/internal';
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
 * column appears. Groups start open, so a `'closed'` column starts hidden.
 */
export function useGroupShowStart<T>(engine: GridEngine<T>, columns: ColumnDef<T>[], collapsed: Record<string, boolean>): void {
  const seen = useRef<Set<string>>(new Set());
  const collapsedRef = useRef(collapsed);
  collapsedRef.current = collapsed;
  useEffect(() => {
    const fresh = columns.filter((c) => c.columnGroupShow && showGroupKey(c) !== '' && !seen.current.has(c.key));
    if (fresh.length === 0) return;
    const hide: string[] = [];
    for (const c of fresh) {
      seen.current.add(c.key);
      if (hiddenByGroupShow(c, collapsedRef.current[showGroupKey(c)] === true)) hide.push(c.key);
    }
    if (hide.length > 0) engine.setColumnsHidden(hide, true);
  }, [engine, columns]);
}
