import { useRef } from 'react';
import type { GridEngine, RowId } from '@cobalt-grid/core';
import { useIsomorphicLayoutEffect } from '../../hooks/useIsomorphicLayoutEffect.js';

export interface CobaltGridRowPinningProps {
  /** Adds Pin to top, Pin to bottom and Unpin to the row menu, and a menu on the pinned rows. Pinned rows stay in the data and leave the scrolling rows. They show as read-only copies and ignore sort and filter. */
  enableRowPinning?: boolean;
  /** Keep selected rows pinned to the top or bottom while they are selected. Unset leaves the rows where they are. With very many rows each selection change works the rows out again. */
  pinSelectedRows?: 'top' | 'bottom';
  /** Fired after a user pins or unpins rows with the row menu */
  onRowsPinned?: (params: { rowIds: RowId[]; position: 'top' | 'bottom' | null }) => void;
}

/** Hands `pinSelectedRows` to the engine. A grid that never sets it leaves the engine alone. */
export function useRowPinning<T>(engine: GridEngine<T>, props: CobaltGridRowPinningProps): void {
  const used = useRef(false);
  if (props.pinSelectedRows !== undefined) used.current = true;
  useIsomorphicLayoutEffect(() => {
    if (used.current) engine.setPinSelectedRows(props.pinSelectedRows ?? null);
  }, [engine, props.pinSelectedRows]);
}
