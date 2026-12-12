import { useRef } from 'react';
import { drawnScale } from '@cobalt-grid/core/internal';
import type { GridEngine, GridRow, RowId } from '@cobalt-grid/core';
import { useIsomorphicLayoutEffect } from '../../hooks/useIsomorphicLayoutEffect.js';

export interface CobaltGridDetailRowProps {
  /**
   * The open detail rows, by master row id. Applied on mount and again when the list changes.
   * With `onExpandedDetailRowsChange` too, it is controlled: answer it by passing the new list.
   */
  expandedDetailRows?: RowId[];
  /** A user opened or closed a detail row. Gets every row that is open after the change. */
  onExpandedDetailRowsChange?: (rowIds: RowId[]) => void;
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
