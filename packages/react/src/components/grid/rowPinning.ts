import { useRef } from 'react';
import type { GridEngine, GridRow, RowId } from '@cobalt-grid/core';
import { useIsomorphicLayoutEffect } from '../../hooks/useIsomorphicLayoutEffect.js';
import type { MenuEntry } from './menuTree.js';
import type { Translate } from './locale.js';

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

interface MenuInput<T> {
  engine: GridEngine<T>;
  props: CobaltGridRowPinningProps;
  t: Translate;
}

/** Pin entries for the menu of a scrolling row. Rows chosen by selection act together. */
export function pinMenuItems<T>(input: MenuInput<T>, row: GridRow<T>, selected: ReadonlySet<RowId>): MenuEntry[] {
  const { engine, props, t } = input;
  if (!props.enableRowPinning || engine.isServerSide()) return [];
  const ids = selected.has(row.id) ? Array.from(selected) : [row.id];
  const run = (position: 'top' | 'bottom' | null) => () => {
    if (engine.pinRows(ids, position) > 0) props.onRowsPinned?.({ rowIds: ids, position });
  };
  const items: MenuEntry[] = [
    { key: 'pinRowTop', label: t('pinRowTop'), onSelect: run('top') },
    { key: 'pinRowBottom', label: t('pinRowBottom'), onSelect: run('bottom') },
  ];
  if (engine.getPinnedRowIds().size > 0) {
    items.push({
      key: 'unpinAllRows',
      label: t('unpinAllRows'),
      onSelect: () => {
        const all = Array.from(engine.getPinnedRowIds().keys());
        if (engine.pinRows(all, null) > 0) props.onRowsPinned?.({ rowIds: all, position: null });
      },
    });
  }
  return items;
}

/** The menu of a pinned row. */
export function pinnedRowMenu<T>(input: MenuInput<T>, rowId: RowId): MenuEntry[] {
  const { engine, props, t } = input;
  if (!props.enableRowPinning || !engine.getPinnedRowIds().has(rowId)) return [];
  const run = (position: 'top' | 'bottom' | null) => () => {
    if (engine.pinRows([rowId], position) > 0) props.onRowsPinned?.({ rowIds: [rowId], position });
  };
  const at = engine.getPinnedRowIds().get(rowId);
  return [
    { key: 'unpinRow', label: t('unpinRow'), onSelect: run(null) },
    at === 'top'
      ? { key: 'pinRowBottom', label: t('pinRowBottom'), onSelect: run('bottom') }
      : { key: 'pinRowTop', label: t('pinRowTop'), onSelect: run('top') },
  ];
}
