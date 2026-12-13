import { isWrapColumn } from '@cobalt-grid/core';
import type { FeatureHooks, RenderFeature } from '../contracts/feature.js';
import { Dirty } from '../contracts/view.js';
import { isInteractive } from './cell-nodes.js';

// Cells of a column that wraps its text. They get `cg-cell-wrap`, and `data-ck` with the column key, which the row measurer reads to
// find the cells whose content decides the height of a row.

export const wrapText: RenderFeature<never> = {
  id: 'wrapText',
  part: 'wrapText',
  cssParts: [],
  deps: Dirty.COLUMNS,
  needed: (_options, state) => state.visibleColumns.some((c) => isWrapColumn(c)),
  install(): FeatureHooks<never> {
    return {
      columns: (col) => isWrapColumn(col),
      cellModel(m, p) {
        if (!isWrapColumn(p.column)) return '';
        m.cls.push('cg-cell-wrap');
        if (isInteractive(m.attrs)) m.attrs['data-ck'] = p.column.key;
        return '';
      },
    };
  },
};
