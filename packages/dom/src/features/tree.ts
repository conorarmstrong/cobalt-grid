import type { GridRow } from '@cobalt-grid/core';
import type { FeatureHooks, RenderFeature } from '../contracts/feature.js';
import { px } from '../model/header-zone.js';
import { expandButton, toggleExpand } from './shared.js';

/** Tree cells: the first column of a row with children gets an expand button, and a row without any is indented to line up with them */
export const treeFeature = <T>(): RenderFeature<T> => ({
  id: 'tree',
  part: 'rows',
  cssParts: [],
  deps: 2 | 1,
  needed: (_o, s) => s.treeData.enabled,
  install(ctx): FeatureHooks<T> {
    return {
      cellModel(m, p) {
        const row: GridRow<T> = p.row;
        // A pinned row has no tree, and neither has a group or a totals row
        if (p.colIndex !== 0 || m.attrs['data-ci'] === undefined || row.total !== undefined || row.kind === 'group') return '';
        const depth = row.depth ?? 0;
        if (row.hasChildren) {
          const expanded = row.isExpanded ?? true;
          m.wrap = {
            node: {
              tag: 'span',
              cls: 'cg-tree-cell',
              style: { '--cg-d': depth, 'padding-inline-start': px(depth * 18) },
              children: [expandButton(ctx.options(), row, expanded, 'toggleGroup', 'toggle-tree', true, ctx.wantsRow('expandIcon'))],
            },
            contentAt: [],
          };
          return `tree|${ctx.wantsRow('expandIcon')}|${depth}|${expanded}|${row.loadingChildren ?? ''}|${row.childrenError ?? ''}`;
        }
        m.wrap = { node: { tag: 'span', cls: 'cg-tree-cell', style: { '--cg-d': depth, 'padding-inline-start': px(depth * 18 + 22) } }, contentAt: [] };
        return `tree|${depth}|leaf`;
      },
      rowModel(m, row, ri) {
        if (m.kind === 'pinnedTop' || m.kind === 'pinnedBottom' || row.total !== undefined || row.kind === 'group' || !row.hasChildren || !ctx.wantsRow('expandIcon')) return '';
        m.icon = { params: { row, rowIndex: ri, kind: 'tree', expanded: row.isExpanded ?? true }, into: [0, 0], cell: 0 };
        return 'treeIcon';
      },
      actions: {
        'toggle-tree': (hit) => {
          const row = ctx.engine.getState().visibleRows[hit.ri];
          if (row) (ctx.options().toggleExpand ?? ((r) => toggleExpand(ctx.engine, r)))(row);
        },
      },
    };
  },
});
