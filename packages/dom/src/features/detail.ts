import type { GridRow } from '@cobalt-grid/core';
import type { FeatureHooks, RenderFeature, RowKindWriter } from '../contracts/feature.js';
import type { VNode } from '../contracts/vnode.js';
import { expandButton } from './shared.js';

/** Master-detail: the button of a master row, and the detail row under it */
export const detailFeature = <T>(): RenderFeature<T> => ({
  id: 'detail',
  part: 'rows',
  cssParts: [],
  deps: 2 | 1,
  needed: (_o, s) => s.masterDetail.enabled,
  install(ctx): FeatureHooks<T> {
    const writer = (row: GridRow<T>, ri: number): RowKindWriter<T> => ({
      kind: 'detail',
      model() {
        const slot = ctx.wantsRow('detail');
        const json = slot ? '' : JSON.stringify(row.data, null, 2);
        const inner: VNode = {
          tag: 'div',
          cls: 'cg-detail-inner',
          attrs: { role: 'gridcell' },
          children: slot ? undefined : [{ tag: 'pre', cls: 'cg-detail-json', text: json }],
        };
        return {
          body: { feature: 'detail', data: null, slot: slot ? { kind: 'detail', params: { row, rowIndex: ri }, into: [0] } : undefined },
          keepCells: false,
          bare: true,
          lead: [inner],
          key: `detail|${slot}|${json}`,
        };
      },
    });
    return {
      rowKind: (row, ri) => (row.kind === 'detail' ? writer(row, ri) : null),
      rowModel(m, row, ri) {
        if (row.kind === 'data' && m.kind !== 'pinnedTop' && m.kind !== 'pinnedBottom' && !m.icon && !ctx.engine.getState().treeData.enabled && ctx.wantsRow('expandIcon')) {
          m.icon = { params: { row, rowIndex: ri, kind: 'detail', expanded: ctx.engine.getState().expandedMasterRows.has(row.id) }, into: [0, 0], cell: 0 };
          return 'masterIcon';
        }
        if (row.kind !== 'detail') return '';
        // A detail row is not numbered and cannot be selected: it has a place in the row count but no attributes of a row of data
        m.cls = ['cg-row', 'cg-row-detail'];
        m.attrs = { 'data-ri': m.attrs['data-ri'], 'aria-rowindex': undefined };
        return 'detail';
      },
      cellModel(m, p) {
        const row = p.row;
        if (p.colIndex !== 0 || m.attrs['data-ci'] === undefined || row.kind !== 'data' || m.wrap) return '';
        const open = ctx.engine.getState().expandedMasterRows.has(row.id);
        m.wrap = {
          node: { tag: 'span', cls: 'cg-tree-cell', children: [expandButton(ctx.options(), row, open, 'toggleDetail', 'toggle-detail', false, ctx.wantsRow('expandIcon'))] },
          contentAt: [],
        };
        return `master|${ctx.wantsRow('expandIcon')}|${open}`;
      },
      actions: {
        'toggle-detail': (hit) => {
          const row = ctx.engine.getState().visibleRows[hit.ri];
          if (!row) return;
          const o = ctx.options();
          if (o.toggleDetail) o.toggleDetail(row);
          else ctx.engine.toggleMasterRowExpanded(row.id);
        },
      },
    };
  },
});
