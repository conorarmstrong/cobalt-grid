/* eslint-disable @typescript-eslint/no-explicit-any -- the detail rows are not typed like the master rows */
import React, { useEffect, useRef, useState } from 'react';
import type { GridRow } from '@cobalt-grid/core';
import type { CobaltGridProps } from '../CobaltGrid.js';
import type { DetailGridConfig } from './detailRows.js';

type Grid = (props: CobaltGridProps<any>) => React.ReactElement | null;

/** The grid inside a detail panel. It reads the rows of its master row, then draws a grid with the columns of its level. */
export function DetailGrid({ config, row, grid: Grid }: { config: DetailGridConfig; row: GridRow<any>; grid: Grid }) {
  const [rows, setRows] = useState<any[] | null>(null);
  // The detail row carries the master row's data. `getRows` is given it as the master row.
  const masterId = row.masterRowId ?? row.id;
  const master = useRef(row);
  master.current = { ...row, id: masterId, kind: 'data', masterRowId: undefined };
  const getRows = useRef(config.getRows);
  getRows.current = config.getRows;
  useEffect(() => {
    let live = true;
    setRows(null);
    Promise.resolve()
      .then(() => getRows.current(master.current))
      .then(
        (found) => live && setRows(found ?? []),
        () => live && setRows([])
      );
    return () => {
      live = false;
    };
  }, [masterId]);
  const nested = config.detailGrid;
  return (
    <div className="cg-detail-grid" style={{ height: '100%' }}>
      <Grid
        height="100%"
        {...config.gridProps}
        columns={config.columns}
        rows={rows ?? []}
        loading={rows === null}
        detailGrid={nested}
      />
    </div>
  );
}
