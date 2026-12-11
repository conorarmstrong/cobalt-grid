import React from 'react';
import type { IconName } from './icons.js';
import type { Translate } from './locale.js';
import type { SideBarPanel, SideBarPanelParams } from './panelTypes.js';
import { ColumnsToolPanel } from './ColumnsToolPanel.js';

/** A panel the grid provides, picked by name in `sideBar.panels`. */
export interface BuiltInPanel {
  title: (t: Translate) => string;
  icon: IconName;
  // The registry holds panels for any row type
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  render: (params: SideBarPanelParams<any>) => React.ReactNode;
}

/**
 * The panels the grid provides, in the order `sideBar: true` shows them.
 *
 * MERGE POINT: the filters panel and the pivot panel each add one line here, after `columns`:
 *   filters: { title: (t) => t('...'), icon: 'filter', render: (p) => <FiltersPanel {...p} /> },
 *   pivot: { title: (t) => t('...'), icon: 'pivot', render: (p) => <PivotPanel {...p} /> },
 * They load with the side bar, never with the first paint.
 */
export const BUILT_IN_PANELS: Record<string, BuiltInPanel> = {
  columns: { title: (t) => t('columns'), icon: 'columns', render: (p) => <ColumnsToolPanel {...p} /> },
};

/** The panels a `sideBar` option asks for. Names the grid does not provide are left out. */
export function resolvePanels<T>(
  wanted: Array<string | SideBarPanel<T>> | undefined,
  t: Translate
): Array<SideBarPanel<T>> {
  const list = wanted ?? Object.keys(BUILT_IN_PANELS);
  const out: Array<SideBarPanel<T>> = [];
  for (const item of list) {
    if (typeof item !== 'string') {
      out.push(item);
      continue;
    }
    const built = Object.prototype.hasOwnProperty.call(BUILT_IN_PANELS, item) ? BUILT_IN_PANELS[item] : undefined;
    if (built) out.push({ key: item, title: built.title(t), icon: built.icon, render: built.render });
  }
  return out;
}
