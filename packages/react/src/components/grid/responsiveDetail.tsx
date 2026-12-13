import React, { useEffect, useMemo, useRef } from 'react';
import { responsiveColumns, type ColumnDef, type ColumnKey, type GridEngine, type GridRow, type GridState } from '@cobalt-grid/core';

/** The columns each grid has left out for now, so the detail row can list them. */
const leftOut = new WeakMap<object, ReadonlySet<ColumnKey>>();
const NONE: ReadonlySet<ColumnKey> = new Set();

/**
 * Applies the columns' `responsive` rules to the grid's own width. Columns that give way are left out with
 * `setResponsiveHidden`. While some of them are to be shown in the row detail, the grid turns its detail rows on,
 * unless the app has them on. Draws nothing. This runs in a lazy part, so a grid without a `responsive` column
 * loads none of it.
 */
export function ResponsiveColumns<T>({ engine, state, gridWidth, leading, defaultWidth }: { engine: GridEngine<T>; state: GridState<T>; gridWidth: number; leading: number; defaultWidth: number }) {
  const found = useMemo(
    () =>
      gridWidth > 0
        ? responsiveColumns(state.columns, gridWidth, gridWidth - leading, (c) => state.columnWidths[c.key] ?? c.width ?? defaultWidth, state.hiddenColumns)
        : null,
    [state.columns, state.columnWidths, state.hiddenColumns, gridWidth, leading, defaultWidth]
  );
  // The columns are left out by a pipeline hook, so the grid's own state (hidden columns, saved layout) is not touched
  const hook = useRef<{ left: ReadonlySet<ColumnKey>; notify: () => void }>({ left: NONE, notify: () => undefined });
  useEffect(
    () =>
      engine.registerPipelineHook({
        transformColumns: (columns) => (hook.current.left.size > 0 ? columns.filter((c) => !hook.current.left.has(c.key)) : columns),
        onReady: (notify) => {
          hook.current.notify = notify;
          return () => undefined;
        },
      }),
    [engine]
  );
  useEffect(() => {
    const left = found?.left ?? NONE;
    const now = hook.current.left;
    if (left.size === now.size && [...left].every((k) => now.has(k))) return;
    hook.current.left = left;
    leftOut.set(engine, left);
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
  return null;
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

/**
 * The detail row of a grid with columns left out, or undefined while none are. It lists them, then draws what
 * the app's `renderDetailRow` draws. `appDetail` is true when the app turned detail rows on itself.
 */
export function responsiveDetail<T>(
  engine: GridEngine<T>,
  columns: ColumnDef<T>[],
  render: ((row: GridRow<T>) => React.ReactNode) | undefined,
  appDetail: boolean
): ((row: GridRow<T>) => React.ReactNode) | undefined {
  const left = leftOut.get(engine) ?? NONE;
  const keys = columns.filter((c) => left.has(c.key) && c.responsive?.hide !== true).map((c) => c.key);
  if (keys.length === 0) return undefined;
  return (row) => (
    <ResponsiveDetail engine={engine} row={row} keys={keys}>
      {render ? render(row) : appDetail ? <pre className="cg-detail-json">{JSON.stringify(row.data, null, 2)}</pre> : null}
    </ResponsiveDetail>
  );
}
