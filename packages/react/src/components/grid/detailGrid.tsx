/* eslint-disable @typescript-eslint/no-explicit-any -- the detail rows are not typed like the master rows */
import React, { useEffect, useRef, useState } from 'react';
import type { GridEngine, GridRow, RowId } from '@cobalt-grid/core';
import type { CobaltGridApi, CobaltGridProps } from '../CobaltGrid.js';
import type { DetailGridConfig } from './detailRows.js';

type Grid = (props: CobaltGridProps<any>) => React.ReactElement | null;

/** What a detail grid keeps for a master row while its panel is open: the rows, and the grid's own state. */
export type DetailCache = Map<RowId, { rows?: any[]; state?: unknown }>;
const caches = new WeakMap<object, DetailCache>();

/** The cache of a grid's detail panels, without the entries of master rows that are closed */
function cacheOf(engine: GridEngine<any>): DetailCache {
  let cache = caches.get(engine);
  if (!cache) caches.set(engine, (cache = new Map()));
  const open = engine.getState().expandedMasterRows;
  for (const id of cache.keys()) if (!open.has(id)) cache.delete(id);
  return cache;
}

/**
 * The grid inside a detail panel. It reads the rows of its master row, then draws a grid with the columns of its level.
 * The rows and the sort and filters of the grid are kept in `cache` by master row, so a panel scrolled out of the
 * window and back does not fetch again or lose them.
 */
export function DetailGrid({ config, row, grid: Grid, engine, cache = engine && cacheOf(engine) }: { config: DetailGridConfig; row: GridRow<any>; grid: Grid; engine?: GridEngine<any>; cache?: DetailCache }) {
  // The detail row carries the master row's data. `getRows` is given it as the master row.
  const masterId = row.masterRowId ?? row.id;
  const [rows, setRows] = useState<any[] | null>(() => cache?.get(masterId)?.rows ?? null);
  const nestedApi = useRef<CobaltGridApi<any> | null>(null);
  const master = useRef(row);
  master.current = { ...row, id: masterId, kind: 'data', masterRowId: undefined };
  const getRows = useRef(config.getRows);
  getRows.current = config.getRows;
  const entry = (id: RowId) => {
    let e = cache?.get(id);
    if (!e && cache) cache.set(id, (e = {}));
    return e;
  };
  useEffect(() => {
    let live = true;
    const kept = cache?.get(masterId)?.rows;
    if (kept) {
      setRows(kept);
      return;
    }
    setRows(null);
    Promise.resolve()
      .then(() => getRows.current(master.current))
      .then(
        (found) => {
          const list = found ?? [];
          const e = entry(masterId);
          if (e) e.rows = list;
          if (live) setRows(list);
        },
        () => live && setRows([])
      );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [masterId]);
  // The sort and filters the user set in the panel go to the cache when it goes
  useEffect(
    () => () => {
      const e = entry(masterId);
      if (e && nestedApi.current) e.state = nestedApi.current.engine.serializeState();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [masterId]
  );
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
        onGridReady={(api) => {
          nestedApi.current = api;
          const saved = cache?.get(masterId)?.state;
          if (saved) api.engine.restoreState(saved as never);
          config.gridProps?.onGridReady?.(api);
        }}
      />
    </div>
  );
}
