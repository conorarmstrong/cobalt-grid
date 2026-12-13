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

/** True unless the feature is switched off */
export const featureOn = (features: GridFeatures | undefined, name: keyof GridFeatures): boolean => features?.[name] !== false;

/**
 * The columns with the switched-off features written into them, so the header, the menus and the
 * engine all see one answer. The same array comes back while no column setting changes.
 */
export function useFeatureColumns<C extends object>(columns: C[], features: GridFeatures | undefined): C[] {
  const sorting = featureOn(features, 'sorting');
  const filtering = featureOn(features, 'filtering');
  const resizing = featureOn(features, 'resizing');
  const moving = featureOn(features, 'moving');
  const pinning = featureOn(features, 'pinning');
  const hiding = featureOn(features, 'hiding');
  const grouping = featureOn(features, 'grouping');
  return useMemo(() => {
    if (sorting && filtering && resizing && moving && pinning && hiding && grouping) return columns;
    const off: Record<string, false> = {};
    if (!sorting) off.sortable = false;
    if (!filtering) off.filterable = false;
    if (!resizing) off.resizable = false;
    if (!moving) off.reorderable = false;
    if (!pinning) off.pinnable = false;
    if (!hiding) off.hideable = false;
    if (!grouping) off.groupable = false;
    return columns.map((c) => ({ ...c, ...off }));
  }, [columns, sorting, filtering, resizing, moving, pinning, hiding, grouping]);
}
