import React, { useEffect, useMemo, useRef } from 'react';
import { responsiveColumns, type ColumnKey, type GridEngine, type GridRow, type GridState } from '@cobalt-grid/core';

const NONE: ReadonlySet<ColumnKey> = new Set();

/**
 * Applies the columns' `responsive` rules to the grid's own width. Columns that give way are left out by a pipeline
 * hook. While some of them are to be shown in the row detail, the grid turns its detail rows on, unless the app has
 * them on. Returns the detail renderer to use, or undefined while no column is collapsed.
 */
export function useResponsiveColumns<T>({
  engine,
  state,
  gridWidth,
  leading,
  defaultWidth,
  render,
  appDetail,
}: {
  engine: GridEngine<T>;
  state: GridState<T>;
  gridWidth: number;
  leading: number;
  defaultWidth: number;
  /** The app's `renderDetailRow`, which the detail row draws below the collapsed columns */
  render: ((row: GridRow<T>) => React.ReactNode) | undefined;
  /** The app turned detail rows on itself */
  appDetail: boolean;
}): ((row: GridRow<T>) => React.ReactNode) | undefined {
  const uses = state.columns.some((c) => c.responsive);
  const found = useMemo(
    () =>
      uses && gridWidth > 0
        ? responsiveColumns(state.columns, gridWidth, gridWidth - leading, (c) => state.columnWidths[c.key] ?? c.width ?? defaultWidth, state.hiddenColumns)
        : null,
    [uses, state.columns, state.columnWidths, state.hiddenColumns, gridWidth, leading, defaultWidth]
  );
  // The columns are left out by a pipeline hook, so the grid's own state (hidden columns, saved layout) is not touched
  const hook = useRef<{ left: ReadonlySet<ColumnKey>; notify: () => void }>({ left: NONE, notify: () => undefined });
  useEffect(
    () =>
      uses
        ? engine.registerPipelineHook({
            transformColumns: (columns) => (hook.current.left.size > 0 ? columns.filter((c) => !hook.current.left.has(c.key)) : columns),
            onReady: (notify) => {
              hook.current.notify = notify;
              return () => undefined;
            },
          })
        : undefined,
    [engine, uses]
  );
  useEffect(() => {
    const left = found?.left ?? NONE;
    const now = hook.current.left;
    if (left.size === now.size && [...left].every((k) => now.has(k))) return;
    hook.current.left = left;
    hook.current.notify();
  }, [engine, found]);

  const owned = useRef(false);
  const want = (found?.collapsed.length ?? 0) > 0;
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
  // Turning the detail rows off again when the grid stops using the rules
  useEffect(
    () => () => {
      if (owned.current) engine.setMasterDetail({ enabled: false, autoDetailHeight: false });
      owned.current = false;
    },
    [engine]
  );

  const latest = useRef({ render, appDetail });
  latest.current = { render, appDetail };
  // The collapsed columns, in the order of the columns, as one text so the renderer keeps its identity while they stay
  const keysText = found ? state.columns.filter((c) => found.collapsed.includes(c.key)).map((c) => c.key).join('\u0000') : '';
  return useMemo(() => {
    if (!keysText) return undefined;
    const keys = keysText.split('\u0000');
    return (row: GridRow<T>) => (
      <ResponsiveDetail engine={engine} row={row} keys={keys}>
        {latest.current.render ? latest.current.render(row) : latest.current.appDetail ? <pre className="cg-detail-json">{JSON.stringify(row.data, null, 2)}</pre> : null}
      </ResponsiveDetail>
    );
  }, [engine, keysText]);
}

/** The values of the columns that gave way to a narrow grid, in the detail row under their row. */
function ResponsiveDetail<T>({ engine, row, keys, children }: { engine: GridEngine<T>; row: GridRow<T>; keys: ColumnKey[]; children?: React.ReactNode }) {
  const master = (row.masterRowId !== undefined ? engine.getRowById(row.masterRowId) : undefined) ?? row;
  return (
    <>
      <dl className="cg-responsive-detail">
        {keys.map((key) => (
          <div key={key} className="cg-responsive-item" data-col-key={key}>
            <dt>{engine.getState().columns.find((c) => c.key === key)?.title ?? key}</dt>
            <dd>{engine.formatCellValue(master, key)}</dd>
          </div>
        ))}
      </dl>
      {children}
    </>
  );
}
