import { useEffect, useMemo, useRef } from 'react';
import type { ColumnDef, GridEngine, GridState } from '@cobalt-grid/core';
import { columnsPart } from '../lazyParts.js';
import type { ClickMods, ColumnSelectOptions } from './columnSelect.js';

// The small part of the column features that is always loaded. The rest loads with `columnsPart`
// the first time a grid asks for it.

interface DragOptions<T> {
  rootRef: React.MutableRefObject<HTMLElement | null>;
  engine: GridEngine<T>;
  dragToPin: boolean;
  dragToHide: boolean;
  rtl: boolean;
}

/** Header drags that pin and hide, with `dragToPin` and `dragToHide`. */
export function useColumnDragActions<T>({ rootRef, engine, dragToPin, dragToHide, rtl }: DragOptions<T>): void {
  useEffect(() => {
    const root = rootRef.current;
    if (!root || (!dragToPin && !dragToHide)) return;
    let live = true;
    let stop: (() => void) | undefined;
    void columnsPart.load().then(
      (m) => {
        if (live) stop = m.attachColumnDragActions({ root, engine, dragToPin, dragToHide, rtl });
      },
      () => undefined
    );
    return () => {
      live = false;
      stop?.();
    };
  }, [rootRef, engine, dragToPin, dragToHide, rtl]);
}

interface SelectOptions<T> extends ColumnSelectOptions<T> {
  stateRef: React.MutableRefObject<GridState<T>>;
  enabled: boolean;
}

export interface ColumnSelect {
  /** Select the cells of a column from its header. Returns true when it will, so the click does not sort. */
  selectColumn: (colIndex: number, mods: ClickMods) => boolean;
  /** Ctrl+Space: select the cells of the active cell's column. Returns true when it did. */
  onKeyDown: (e: React.KeyboardEvent) => boolean;
}

/** Selecting whole columns, with `selectColumnOnHeaderClick`. */
export function useColumnSelect<T>({ engine, stateRef, enabled, scrollToColumn, focus }: SelectOptions<T>): ColumnSelect {
  useEffect(() => {
    if (enabled) columnsPart.request();
  }, [enabled]);
  return useMemo(() => {
    const o = { engine, stateRef, scrollToColumn, focus };
    return {
      selectColumn(ci, mods) {
        if (!enabled) return false;
        const m = columnsPart.get();
        if (m) return m.selectColumnCells(o, ci, mods);
        // The code is still on its way: the click selects once it arrives
        void columnsPart.load().then((loaded) => loaded.selectColumnCells(o, ci, mods), () => undefined);
        return true;
      },
      onKeyDown(e) {
        const m = enabled ? columnsPart.get() : undefined;
        return m ? m.selectActiveColumn(o, e) : false;
      },
    };
  }, [engine, stateRef, enabled, scrollToColumn, focus]);
}

/** True when some column sets `columnGroupShow`, so the group features have work to do. */
const usesGroupShow = <T>(columns: ColumnDef<T>[]): boolean => columns.some((c) => c.columnGroupShow);

/** Collapses or expands a group's `columnGroupShow` columns. False when it has none. */
export function toggleGroupShow<T>(engine: GridEngine<T>, all: ColumnDef<T>[], groupKey: string, collapsing: boolean): boolean {
  const m = usesGroupShow(all) ? columnsPart.get() : undefined;
  return m ? m.toggleGroupShow(engine, all, groupKey, collapsing) : false;
}

/** Hides the `'closed'` columns again, after the groups were all opened. */
export function resetGroupShow<T>(engine: GridEngine<T>, all: ColumnDef<T>[]): void {
  if (usesGroupShow(all)) columnsPart.get()?.hideClosedGroupColumns(engine, all);
}

/** Puts each `columnGroupShow` column in its group's state the first time it appears. */
export function useGroupShowStart<T>(engine: GridEngine<T>, columns: ColumnDef<T>[], collapsed: Record<string, boolean>): void {
  const seen = useRef<Set<string>>(new Set());
  const collapsedRef = useRef(collapsed);
  collapsedRef.current = collapsed;
  useEffect(() => {
    if (!usesGroupShow(columns)) return;
    let live = true;
    void columnsPart.load().then(
      (m) => {
        if (live) m.startGroupShow(engine, columns, seen.current, collapsedRef.current);
      },
      () => undefined
    );
    return () => {
      live = false;
    };
  }, [engine, columns]);
}
