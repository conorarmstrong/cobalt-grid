import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import type { ColumnKey, GridEngine, GridState } from '@cobalt-grid/core';
import { columnsPart } from '../lazyParts.js';

const NONE: ColumnKey[] = [];

/**
 * Applies the columns' `responsive` rules to the grid's own width. Columns that give way are left out with
 * `setResponsiveHidden`. Those without `hide` are returned as `collapsed`, and while there are any the grid turns
 * on its detail rows (unless the app has them on) so a row can show them. `ownsDetail` is true then. The rules
 * run in a lazy part, so a grid without any `responsive` column loads nothing.
 */
export function useResponsiveColumns<T>(engine: GridEngine<T>, state: GridState<T>, gridWidth: number, leading: number, defaultWidth: number) {
  const uses = state.columns.some((c) => c.responsive);
  useSyncExternalStore(columnsPart.subscribe, columnsPart.status, () => 'idle' as const);
  const part = uses ? columnsPart.get() : undefined;
  if (uses && !part) columnsPart.request();
  const found = useMemo(
    () =>
      part && gridWidth > 0
        ? part.responsiveColumns(state.columns, gridWidth, gridWidth - leading, (c) => state.columnWidths[c.key] ?? c.width ?? defaultWidth, state.hiddenColumns)
        : null,
    [part, state.columns, state.columnWidths, state.hiddenColumns, gridWidth, leading, defaultWidth]
  );
  useEffect(() => {
    engine.setResponsiveHidden(found?.left ?? NONE);
  }, [engine, found]);
  const collapsed = found && found.collapsed.length > 0 ? found.collapsed : NONE;

  const owned = useRef(false);
  const want = collapsed.length > 0;
  useEffect(() => {
    const on = engine.getState().masterDetail.enabled;
    if (want && !on) {
      owned.current = true;
      engine.setMasterDetail({ enabled: true, autoDetailHeight: true });
    } else if (!want && owned.current) {
      owned.current = false;
      engine.setMasterDetail({ enabled: false, autoDetailHeight: false });
    }
  }, [engine, want, state.masterDetail.enabled]);
  return { collapsed, ownsDetail: owned.current };
}
