import type { GridEngine, GridRow, RowId } from '@cobalt-grid/core';
import type { CobaltGridRowPinningProps } from './rowPinning.js';
import type { MenuEntry } from './menuTree.js';
import type { Translate } from './locale.js';

// The row menu entries for pinning. They load with the menus, which a menu cannot open without.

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
