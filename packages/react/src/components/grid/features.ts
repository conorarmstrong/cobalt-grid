import { useMemo } from 'react';

/**
 * Switches that turn a feature off for the whole grid. Every one is on unless set to `false`. A switch
 * only takes a feature away: the column and grid options that turn a feature on still apply.
 */
export interface GridFeatures {
  /** `false` turns off the column menu and the cell menu: the same as `columnMenu` and `contextMenu` both `false` */
  menus?: boolean;
  /** The menu button on each header, and the right-click menu on a header */
  columnMenu?: boolean;
  /** The right-click menu on body cells */
  contextMenu?: boolean;
  /** The Chart button and the Chart selection entry */
  charts?: boolean;
  /** The fill handle on the selection */
  fillHandle?: boolean;
  /** The find bar */
  find?: boolean;
  /** Sorting by header click, keyboard and menu. `api` and `engine` calls still sort. */
  sorting?: boolean;
  /** Filtering from the header, the floating filters and the menu */
  filtering?: boolean;
  /** Resizing columns by dragging, and the auto size by double click */
  resizing?: boolean;
  /** Moving columns by dragging and by keyboard */
  moving?: boolean;
  /** Pinning columns from the menu and by dragging */
  pinning?: boolean;
  /** Hiding columns from the menu and by dragging */
  hiding?: boolean;
  /** Grouping rows by a column, from the menu and the group panel */
  grouping?: boolean;
}

/** The grid props each switch takes away */
const PROPS: Record<string, string> = {
  menus: 'enableContextMenu enableColumnMenu',
  columnMenu: 'enableColumnMenu',
  contextMenu: 'enableContextMenu',
  charts: 'enableCharts',
  fillHandle: 'enableFillHandle',
  find: 'enableFind',
  filtering: 'showFloatingFilters',
  grouping: 'showGroupPanel',
  pinning: 'dragToPin',
  hiding: 'dragToHide',
};

/** The props with the switched-off features written into them */
export function gateProps<P extends { features?: GridFeatures }>(props: P): P {
  const { features } = props;
  if (!features) return props;
  const out: Record<string, unknown> = { ...props };
  for (const [name, on] of Object.entries(features)) if (on === false) for (const prop of (PROPS[name] ?? '').split(' ')) out[prop] = false;
  return out as P;
}

const COLUMN_OPTION = {
  sorting: 'sortable',
  filtering: 'filterable',
  resizing: 'resizable',
  moving: 'reorderable',
  pinning: 'pinnable',
  hiding: 'hideable',
  grouping: 'groupable',
} as const;

/**
 * The columns with the switched-off features written into them, so the header, the menus and the
 * engine all see one answer. The same array comes back while no column setting changes.
 */
export function useFeatureColumns<C extends object>(columns: C[], features: GridFeatures | undefined): C[] {
  const off = (Object.keys(COLUMN_OPTION) as (keyof typeof COLUMN_OPTION)[]).filter((k) => features?.[k] === false).join();
  return useMemo(
    () => (off ? columns.map((c) => ({ ...c, ...Object.fromEntries(off.split(',').map((k) => [COLUMN_OPTION[k as keyof typeof COLUMN_OPTION], false])) })) : columns),
    [columns, off]
  );
}
