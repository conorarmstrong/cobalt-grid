'use client';

import { columnFilterChanges, groupSnapshot, groupToggles } from '@cobalt-grid/core/internal/state-changes';
import type { ColumnFilter, ColumnKey, GridEngine, GridState } from '@cobalt-grid/core';

/** A filter box opened or closed */
export interface FilterMenuEvent {
  /** `'columnMenu'` is the Filter tab of a column menu, and `'sideBar'` is the side bar's filters panel */
  ui: 'columnMenu' | 'sideBar';
  /** The column of the column menu. Not set for the side bar, which holds every column. */
  colKey?: ColumnKey;
}

export interface ColumnFilterChangedEvent {
  colKey: ColumnKey;
  /** The column's filter now, or `null` once it is cleared */
  filter: ColumnFilter | null;
}

export interface GroupOpenEvent {
  /** The group key, or the row id of a tree node */
  groupKey: string;
  /** Depth of the group or tree node, 0 for the outermost */
  level: number | undefined;
}

export interface FilterGroupEventHandlers {
  onFilterOpened?: (event: FilterMenuEvent) => void;
  onFilterClosed?: (event: FilterMenuEvent) => void;
  onColumnFilterChanged?: (event: ColumnFilterChangedEvent) => void;
  onGroupOpened?: (event: GroupOpenEvent) => void;
  onGroupClosed?: (event: GroupOpenEvent) => void;
}

/**
 * Tells the app when one column's filter changes and when a group opens or closes, whatever caused
 * it: the user, a menu or the API. Nothing is sent for the state the grid starts with. Returns the stop.
 * With `from`, the grid held that state when the events should have started, and what changed since is told at once.
 */
export function createFilterGroupEvents<T>(engine: GridEngine<T>, handlers: { current: FilterGroupEventHandlers }, from?: GridState<T>): () => void {
  // The engine changes its state in place, so what is compared is kept apart
  // Group snapshots walk every row on show, so they are only taken while a group handler is set
  const wantsGroups = () => !!(handlers.current.onGroupOpened || handlers.current.onGroupClosed);
  const start = from ?? engine.getState();
  let filters = start.filters;
  let groups = wantsGroups() ? groupSnapshot(start) : null;
  const check = (s: GridState<T>) => {
    const h = handlers.current;
    const prevFilters = filters;
    const prevGroups = groups;
    filters = s.filters;
    groups = wantsGroups() ? groupSnapshot(s) : null;
    if (h.onColumnFilterChanged) {
      for (const change of columnFilterChanges(prevFilters, filters)) h.onColumnFilterChanged(change);
    }
    if (prevGroups && groups) {
      for (const { groupKey, level, open } of groupToggles(prevGroups, groups)) (open ? h.onGroupOpened : h.onGroupClosed)?.({ groupKey, level });
    }
  };
  if (from) check(engine.getState());
  return engine.subscribe(check);
}
