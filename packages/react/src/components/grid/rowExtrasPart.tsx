import { lazy, Suspense } from 'react';
import type { GridEngine, GridRow } from '@cobalt-grid/core';
import type { DetailGridConfig } from './detailRows.js';

// The `rowExtras` part: the cell flash and the panel of a `detailGrid`. The grid keeps the flash in a ref slot and reads it while it draws.

export { flashCells } from './cellFlash.js';

const DetailGridLazy = lazy(() => import('./detailGrid.js').then((m) => ({ default: m.DetailGrid })));

/**
 * The panel of a master row for a `detailGrid`. Its code loads with the first panel. The rows and the sort and
 * filters of the panel are kept by master row while the row stays open, so a panel that scrolls out of the window and
 * back does not fetch again. Closing the master row drops them.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the detail rows are not typed like the master rows
export const detailGridPanel = (config: DetailGridConfig, row: GridRow<any>, grid: unknown, engine: GridEngine<any>) => (
  <Suspense>
    <DetailGridLazy config={config} row={row} grid={grid as never} engine={engine} />
  </Suspense>
);
