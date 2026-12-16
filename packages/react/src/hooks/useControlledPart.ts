'use client';

import { useEffect, useRef } from 'react';
import type { CellAddress, CellRange, ColumnKey, GridEngine, GridState } from '@cobalt-grid/core';
import { controlledPart } from '../components/partRegistry.js';
import { PART_PROPS } from '../components/partTriggers.js';
import type { CobaltGridControlledProps } from './useControlledGridState.js';
import type { Controlled, ControlledBaseline } from './useControlledGridState.js';
import { useIsomorphicLayoutEffect } from './useIsomorphicLayoutEffect.js';

type Values = Record<string, unknown>;
const GROUPING_KEYS = ['columns', 'defaultExpanded', 'groupOrder', 'groupComparator', 'groupFilter', 'groupFilterFn', 'hideSingleRowGroups', 'allowUnbalancedGroups'];
const differs = (a: unknown, b: unknown): boolean => typeof a === 'function' ? typeof b !== 'function' : JSON.stringify(a) !== JSON.stringify(b);
/** True when a field of the partial value `p` is not what `cur` holds */
const partialDiffers = (p: Values, cur: Values, keys: string[] = Object.keys(p)): boolean => keys.some((k) => k in p && differs(p[k], cur[k]));
const place = <T>(s: GridState<T>, a: { rowId: unknown; colKey: ColumnKey }): CellAddress | null => {
  const rowIndex = s.visibleRows.findIndex((r) => r?.id === a.rowId);
  const colIndex = s.visibleColumns.findIndex((c) => c.key === a.colKey);
  return rowIndex < 0 || colIndex < 0 ? null : ({ rowIndex, colIndex, rowId: a.rowId, colKey: a.colKey } as CellAddress);
};

/**
 * Puts the values of the controlled props into the engine before the first paint, so a grid that controls state draws as it always has
 * while the code that follows later changes (the part `controlled`) loads. It writes only what the engine does not hold yet.
 */
function applyFirstValues<T>(engine: GridEngine<T>, p: Values): void {
  const cur = () => engine.getState() as unknown as Values;
  engine.batch(() => {
    if (p.sortModel && differs(p.sortModel, cur().sortModel)) engine.setSortModel(p.sortModel as never);
    if (p.filters && differs(p.filters, cur().filters)) engine.setFilters(p.filters as never);
    if (p.quickSearch !== undefined && p.quickSearch !== cur().quickSearch) engine.setQuickSearch(p.quickSearch as string);
    const g = p.grouping as Values | undefined;
    if (g && partialDiffers(g, cur().grouping as Values, GROUPING_KEYS)) engine.setGrouping(Object.fromEntries(GROUPING_KEYS.filter((k) => k in g).map((k) => [k, g[k]])) as never);
    const open = p.expandedGroups;
    if (open && differs(open, (cur().grouping as Values).expandedGroups)) engine.setGrouping({ expandedGroups: open as Record<string, boolean> });
    if (p.pivot && partialDiffers(p.pivot as Values, cur().pivot as Values)) engine.setPivot(p.pivot as never);
    if (p.pagination && partialDiffers(p.pagination as Values, cur().pagination as Values)) engine.setPagination(p.pagination as never);
    const c = p.columnState as Values | undefined;
    if (c) {
      const s = engine.getState();
      const widths = c.columnWidths as Record<ColumnKey, number> | undefined;
      const hidden = c.hiddenColumns as ColumnKey[] | undefined;
      const pins = c.pinnedColumns as Record<ColumnKey, string | null> | undefined;
      const moved =
        (c.columnOrder !== undefined && differs(c.columnOrder, s.columnOrder)) ||
        (widths !== undefined && Object.keys(widths).some((k) => widths[k] !== s.columnWidths[k])) ||
        (hidden !== undefined && (hidden.length !== s.hiddenColumns.size || hidden.some((k) => !s.hiddenColumns.has(k)))) ||
        (pins !== undefined && [...new Set([...Object.keys(pins), ...Object.keys(s.pinnedColumns)])].some((k) => (pins[k] ?? null) !== (s.pinnedColumns[k] ?? null)));
      if (moved) {
        const columnWidths = widths ? { ...s.columnWidths, ...widths } : s.columnWidths;
        engine.restoreState({
          columnOrder: (c.columnOrder as ColumnKey[] | undefined) ?? s.columnOrder,
          columnWidths,
          userSizedColumns: Object.keys(columnWidths),
          hiddenColumns: hidden ?? Array.from(s.hiddenColumns),
          pinnedColumns: (pins ?? s.pinnedColumns) as never,
        });
      }
    }
    const cell = p.activeCell as { rowId: unknown; colKey: ColumnKey } | null | undefined;
    if (cell !== undefined) {
      const at = engine.getState().activeCell;
      if (cell ? at?.rowId !== cell.rowId || at?.colKey !== cell.colKey : at) engine.setActiveCell(cell ? place(engine.getState(), cell) : null);
    }
    const ranges = p.cellSelection as Array<{ start: never; end: never }> | undefined;
    if (ranges) {
      const s = engine.getState();
      const next: CellRange[] = [];
      for (const r of ranges) {
        const start = place(s, r.start);
        const end = place(s, r.end);
        if (start && end) next.push({ start, end });
      }
      if (next.length > 0 || s.selectionRanges.length > 0) engine.setSelectionRanges(next);
    }
    const ids = p.selectedRowIds as unknown[] | undefined;
    if (ids) {
      const held = engine.getState().selectedRowIds;
      if (ids.length !== held.size || ids.some((id) => !held.has(id as never))) engine.setSelectedRowIds(ids as never);
    }
  });
}

/**
 * The controlled state of a grid. Its code is the part `controlled`, which `usePartSlots` requests for the props in `partTriggers.ts`.
 * The first values are put into the engine here, before the first paint, so the first frame is the same whether or not the part has
 * loaded. Until it has, a later change of a prop is not applied and a change by the user or the API is not reported or put back. The
 * part then starts where the grid is: it applies the props as they are now, and reports the net change of each piece of state since
 * the first paint, once, as `useColumnEventsPart` does for the column events.
 */
export function useControlledPart<T>(engine: GridEngine<T>, props: CobaltGridControlledProps): void {
  const values = props as Values;
  const from = useRef<ControlledBaseline<T> | null>(null);
  const made = useRef<{ engine: GridEngine<T>; controlled: Controlled<T> } | null>(null);
  const part = controlledPart.get();
  if (part && made.current?.engine !== engine) made.current = { engine, controlled: part.createControlled(engine, from.current ?? undefined) };
  const controlled = made.current?.engine === engine ? made.current.controlled : null;
  controlled?.update(props as never);
  const wanted = PART_PROPS.controlled.some((k) => values[k] !== undefined);
  const mounted = useRef(false);
  useIsomorphicLayoutEffect(() => {
    if (controlled) controlled.layout();
    else if (!mounted.current && wanted) {
      applyFirstValues(engine, values);
      // The engine sets fields of its state in place and copies the state when it tells the app, so what is kept is a copy
      from.current = { state: { ...engine.getState() }, props: props as never };
    }
    mounted.current = true;
  });
  useEffect(() => controlled?.attach(), [controlled]);
}
