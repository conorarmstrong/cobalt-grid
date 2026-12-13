/* eslint-disable @typescript-eslint/no-explicit-any -- the detail rows are not typed like the master rows */
import { lazy, Suspense, useRef } from 'react';
import { drawnScale } from '@cobalt-grid/core/internal';
import type { GridEngine, GridRow, RowId } from '@cobalt-grid/core';
import { useIsomorphicLayoutEffect } from '../../hooks/useIsomorphicLayoutEffect.js';
import type { CobaltGridProps } from '../CobaltGrid.js';

/**
 * A grid drawn in the detail panel of each master row, with its own columns. A detail grid can have a
 * `detailGrid` of its own, so the levels nest as deep as the data does.
 */
export interface DetailGridConfig {
  /** The columns of the detail grid. */
  columns: NonNullable<CobaltGridProps<any>['columns']>;
  /** The rows of the detail grid for a master row. May return a promise, and the grid shows its loading state until it settles. Called once for each open master row. A panel that scrolls out of the window and back keeps its rows, and closing the master row drops them. */
  getRows: (master: GridRow<any>) => any[] | Promise<any[]>;
  /** The grid below this one, for the rows of the detail grid. Every row of the detail grid then has an expand arrow, unless its `gridProps.masterDetail.isRowMaster` says otherwise. */
  detailGrid?: DetailGridConfig;
  /** Other props of the detail grid, such as `rowHeight`, `theme` or `enableRowSelection`. `columns`, `rows` and `detailGrid` are set from this object. */
  gridProps?: Partial<CobaltGridProps<any>>;
}

const DetailGridLazy = lazy(() => import('./detailGrid.js').then((m) => ({ default: m.DetailGrid })));

/** What a detail grid keeps for a master row while its panel is open: the rows, and the grid's own state. */
export type DetailCache = Map<RowId, { rows?: any[]; state?: unknown }>;
const caches = new WeakMap<object, DetailCache>();

/**
 * The panel of a master row for a `detailGrid`. Its code loads with the first panel. The rows and the sort and
 * filters of the panel are kept by master row while the row stays open, so a panel that scrolls out of the window and
 * back does not fetch again. Closing the master row drops them.
 */
export const detailGridPanel = (config: DetailGridConfig, row: GridRow<any>, grid: unknown, engine: GridEngine<any>) => {
  let cache = caches.get(engine);
  if (!cache) caches.set(engine, (cache = new Map()));
  const open = engine.getState().expandedMasterRows;
  for (const id of cache.keys()) if (!open.has(id)) cache.delete(id);
  return (
    <Suspense>
      <DetailGridLazy config={config} row={row} grid={grid as never} cache={cache} />
    </Suspense>
  );
};

export interface CobaltGridDetailRowProps {
  /**
   * The open detail rows, by master row id. Applied on mount and again when the list changes.
   * With `onExpandedDetailRowsChange` too, it is controlled: answer it by passing the new list.
   */
  expandedDetailRows?: RowId[];
  /** A user opened or closed a detail row. Gets every row that is open after the change. */
  onExpandedDetailRowsChange?: (rowIds: RowId[]) => void;
  /**
   * Draws a grid with its own columns in the detail panel of every master row, and turns master-detail on. It
   * is read as `renderDetailRow` would be, which wins when both are given. See `DetailGridConfig`.
   */
  detailGrid?: DetailGridConfig;
}

/**
 * Opening and closing detail rows. Uncontrolled, the engine holds the set. Controlled (the list and
 * `onExpandedDetailRowsChange` both given), a user's choice goes to the callback and the grid waits
 * for the new `expandedDetailRows`.
 */
export function useDetailRows<T>(engine: GridEngine<T>, props: CobaltGridDetailRowProps) {
  const hasList = props.expandedDetailRows !== undefined;
  const controlled = hasList && props.onExpandedDetailRowsChange !== undefined;
  const key = hasList ? props.expandedDetailRows!.map(String).join('\u0001') : '';

  useIsomorphicLayoutEffect(() => {
    if (props.expandedDetailRows) engine.setExpandedMasterRows(props.expandedDetailRows);
    // The list is compared by content through `key`
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine, key, hasList]);

  const live = useRef(props);
  live.current = props;
  return {
    toggle(row: GridRow<T>) {
      const p = live.current;
      const open = engine.getState().expandedMasterRows;
      const opening = !open.has(row.id);
      const base = controlled ? p.expandedDetailRows! : Array.from(open);
      const next = opening
        ? engine.getState().masterDetail.singleOpen
          ? [row.id]
          : [...base, row.id]
        : base.filter((id) => id !== row.id);
      if (!controlled) engine.toggleMasterRowExpanded(row.id);
      p.onExpandedDetailRowsChange?.(next);
    },
  };
}

/** Wraps a detail panel and reports its height, so the row can be as tall as its content. */
export function DetailMeasure({ onHeight, children }: { onHeight: (height: number) => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const report = useRef(onHeight);
  report.current = onHeight;
  useIsomorphicLayoutEffect(() => {
    const el = ref.current;
    const inner = el?.parentElement;
    if (!el || !inner) return;
    const measure = () => {
      const view = el.ownerDocument.defaultView;
      const pad = view ? view.getComputedStyle(inner) : null;
      const row = inner.parentElement && view ? view.getComputedStyle(inner.parentElement) : null;
      const extra = (pad ? (parseFloat(pad.paddingTop) || 0) + (parseFloat(pad.paddingBottom) || 0) : 0) + (row ? parseFloat(row.borderBottomWidth) || 0 : 0);
      const h = el.getBoundingClientRect().height / drawnScale(el);
      if (h > 0) report.current(h + extra);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={ref} className="cg-detail-measure">
      {children}
    </div>
  );
}
