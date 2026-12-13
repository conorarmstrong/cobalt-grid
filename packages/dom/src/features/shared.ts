import type { GridEngine, GridRow } from '@cobalt-grid/core';
import type { VNode } from '../contracts/vnode.js';
import type { ViewOptions } from '../contracts/view.js';

const PATHS = {
  chevronRight: 'M6 3.5 10.5 8 6 12.5',
  chevronDown: 'M3.5 6 8 10.5 12.5 6',
  redo: 'M10.5 3l3 3-3 3M13.5 6H6.5a4 4 0 0 0 0 8H10',
} as const;

/** An icon of the grid's own set as nodes, the same markup the React `Icon` draws */
export function iconNode(name: keyof typeof PATHS, size: number): VNode {
  return {
    tag: 'svg',
    ns: 'svg',
    cls: name === 'chevronRight' ? 'cg-icon cg-icon-dir' : 'cg-icon',
    attrs: { width: size, height: size, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.5', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', focusable: 'false' },
    children: [{ tag: 'path', ns: 'svg', attrs: { d: PATHS[name] } }],
  };
}

/** The mark that opens and closes a group, a tree node or a detail row: a spinner while children load, the redo mark when they failed */
export function expandMark<T>(row: GridRow<T>, expanded: boolean): VNode {
  if (row.loadingChildren === true) return { tag: 'span', cls: 'cg-spinner cg-spinner-sm' };
  return iconNode(row.childrenError === true ? 'redo' : expanded ? 'chevronDown' : 'chevronRight', 12);
}

/** The expand button of a group, tree node or detail row */
export function expandButton<T>(o: ViewOptions<T>, row: GridRow<T>, expanded: boolean, label: 'toggleGroup' | 'toggleDetail', action: string | null, withBusy: boolean, framework = false): VNode {
  return {
    tag: 'button',
    cls: 'cg-expand-btn',
    attrs: {
      type: 'button',
      tabindex: -1,
      'aria-label': o.t(label),
      'aria-expanded': String(expanded),
      'aria-busy': withBusy && row.loadingChildren ? 'true' : undefined,
      title: withBusy && row.childrenError ? o.t('treeLoadFailed') : undefined,
      'data-cg-part': 'expand',
      'data-cg-action': action ?? undefined,
    },
    // The app draws the mark in a host that goes in the empty button
    children: framework ? undefined : [expandMark(row, expanded)],
  };
}

/** Opens or closes a group or tree node. Tree mode also uses group rows for path segments with no row of their own. */
export function toggleExpand<T>(engine: GridEngine<T>, row: GridRow<T>): void {
  if (engine.getState().treeData.enabled) engine.toggleTreeNodeExpanded(String(row.groupKey ?? row.id));
  else if (row.groupKey) engine.toggleGroupExpanded(row.groupKey);
  else engine.toggleTreeNodeExpanded(String(row.id));
}

/** The attributes a row has for its place in a group or tree */
export function levelAttrs<T>(attrs: Record<string, string | undefined>, row: GridRow<T>): string {
  const group = row.kind === 'group' && row.total === undefined;
  if (row.depth !== undefined) attrs['aria-level'] = String(row.depth + 1);
  if (group || row.hasChildren) attrs['aria-expanded'] = String(row.isExpanded ?? true);
  return `${row.depth ?? ''}|${row.isExpanded ?? ''}|${row.hasChildren ?? ''}`;
}
