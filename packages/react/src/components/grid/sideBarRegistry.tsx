import React from 'react';
import type { IconName } from './icons.js';
import type { Translate } from './locale.js';
import type { SideBarPanel, SideBarPanelParams } from './panelTypes.js';
import { ColumnsToolPanel } from './ColumnsToolPanel.js';
import { FiltersPanel } from './FiltersPanel.js';
import { PivotPanelView } from '../PivotPanelView.js';
import { GroupsPanel } from './GroupsPanel.js';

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
 * They load with the side bar, never with the first paint.
 */
export const BUILT_IN_PANELS: Record<string, BuiltInPanel> = {
  columns: { title: (t) => t('columns'), icon: 'columns', render: (p) => <ColumnsToolPanel {...p} /> },
  filters: { title: (t) => t('filter'), icon: 'filter', render: (p) => <FiltersPanel engine={p.engine} localeText={p.localeText} locale={p.locale} savedFilters={p.savedFilters} expression={p.filterExpression} /> },
  pivot: { title: (t) => t('pivot'), icon: 'pivot', render: (p) => <PivotPanelView engine={p.engine} localeText={p.localeText} /> },
  // Not in the default list: it is added by `groupPanelPosition="sideBar"`, or named in `panels`
  groups: { title: (t) => t('groupsPanelTitle'), icon: 'group', render: (p) => <GroupsPanel engine={p.engine} state={p.state} t={p.t} /> },
};

/**
 * The panels a `sideBar` option asks for. Names the grid does not provide are left out. `groups` is
 * `groupPanel` when the group panel is set to live in the side bar: then it is added if missing, and
 * left out when it is `'never'`, or `'onlyWhenGrouping'` with no rows grouped.
 */
export function resolvePanels<T>(
  wanted: Array<string | SideBarPanel<T>> | undefined,
  t: Translate,
  groupPanel?: 'always' | 'onlyWhenGrouping' | 'never',
  grouped = false
): Array<SideBarPanel<T>> {
  let list: Array<string | SideBarPanel<T>> = wanted ?? Object.keys(BUILT_IN_PANELS).filter((k) => k !== 'groups');
  if (groupPanel) {
    const show = groupPanel === 'always' || (groupPanel === 'onlyWhenGrouping' && grouped);
    list = list.filter((p) => p !== 'groups');
    if (show) list = [...list, 'groups'];
  }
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
