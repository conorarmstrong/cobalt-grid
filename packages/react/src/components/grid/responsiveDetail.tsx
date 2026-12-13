import React from 'react';
import type { ColumnKey, GridEngine, GridRow } from '@cobalt-grid/core';

/** The values of the columns that gave way to a narrow grid, in the detail row under their row. */
export function ResponsiveDetail<T>({ engine, row, keys, children }: { engine: GridEngine<T>; row: GridRow<T>; keys: ColumnKey[]; children?: React.ReactNode }) {
  const master = (row.masterRowId !== undefined ? engine.getRowById(row.masterRowId) : undefined) ?? row;
  return (
    <>
      <dl className="cg-responsive-detail">
        {keys.map((key) => {
          const col = engine.getState().columns.find((c) => c.key === key);
          return (
            <div key={key} className="cg-responsive-item" data-col-key={key}>
              <dt>{col?.title ?? key}</dt>
              <dd>{engine.formatCellValue(master, key)}</dd>
            </div>
          );
        })}
      </dl>
      {children}
    </>
  );
}
