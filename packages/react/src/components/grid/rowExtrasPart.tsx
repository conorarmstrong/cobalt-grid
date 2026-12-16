import { lazy, Suspense } from 'react';
import type { GridEngine, GridRow, RowHeightCache } from '@cobalt-grid/core';
import { useAutoRowHeight, type UseAutoRowHeightOptions } from '../../hooks/useAutoRowHeight.js';
import { useIsomorphicLayoutEffect } from '../../hooks/useIsomorphicLayoutEffect.js';
import type { DetailGridConfig } from './detailRows.js';

// The `rowExtras` part: automatic row height, the cell flash and the panel of a `detailGrid`. The grid keeps a `RowExtrasSlot` in a
// ref, and reads what is in it while it draws. A part that has not loaded leaves the rows at their set height and the flash empty.

export { flashCells } from './cellFlash.js';

/** What the grid keeps for the row extras */
export interface RowExtrasSlot {
  /** Changes whenever measured heights change, for the memos that work out row offsets */
  version: number;
  /** Draws the grid again */
  bump: () => void;
  /** The measured heights, kept here so they stay when the grid stops measuring and starts again */
  cache?: RowHeightCache;
}

/**
 * Measures the rows that wrap and gives their heights to the engine. It draws nothing. It is a child of the grid so its hooks run
 * only once the part has loaded, and it tells the grid when the heights change.
 */
export function AutoRowHeight<T>({ slot, windowKey, ...opts }: UseAutoRowHeightOptions<T> & { slot: RowExtrasSlot; windowKey: string }): null {
  const result = useAutoRowHeight<T>(opts);
  result.windowKeyRef.current = windowKey;
  useIsomorphicLayoutEffect(() => {
    if (slot.version === result.version) return;
    slot.version = result.version;
    slot.bump();
  }, [slot, result.version]);
  return null;
}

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
