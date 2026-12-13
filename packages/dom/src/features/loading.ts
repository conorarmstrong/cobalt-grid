import type { FeatureHooks, RenderFeature, RowKindWriter } from '../contracts/feature.js';
import type { VNode } from '../contracts/vnode.js';
import { px } from '../model/header-zone.js';
import { serializeVNode } from '../serialize.js';

/** The grey bar of a cell that waits for its rows. Its width follows the row and the column, so a block of them does not look ruled. */
const skeleton = (ri: number, ci: number, width?: string): VNode => ({ tag: 'span', cls: 'cg-skeleton', style: { width: width ?? `${35 + ((ri * 7 + ci * 13) % 50)}%` } });

/** Loading rows: the rows a server has not sent yet, drawn as grey bars in the columns */
export const loadingFeature = <T>(): RenderFeature<T> => ({
  id: 'loadingRows',
  part: 'rows',
  cssParts: [],
  deps: 2 | 1,
  needed: (_o, s) => s.serverSide.enabled,
  install(ctx): FeatureHooks<T> {
    const writer = (ri: number): RowKindWriter<T> => ({
      kind: 'loading',
      model(_row, _ri, env) {
        // The app draws the cells: the row keeps its cells, and each takes a framework cell
        if (ctx.wantsRow('loadingCell')) return { body: null, keepCells: true, key: `loading|cells|${ri}` };
        const { layout, colStart, colEnd } = env;
        const lead: VNode[] = [];
        if (layout.leading > 0) lead.push({ tag: 'div', cls: 'cg-cell cg-pinned-left', style: { width: layout.leading, 'inset-inline-start': '0' } });
        for (let ci = 0; ci < layout.leftCount; ci++) {
          lead.push({ tag: 'div', cls: 'cg-cell cg-pinned-left', style: { width: layout.widths[ci], 'inset-inline-start': px(layout.stickyLeft[ci]) }, children: [skeleton(ri, ci)] });
        }
        const centre: VNode[] = [];
        for (let ci = colStart; ci < colEnd; ci++) {
          centre.push({ tag: 'div', cls: 'cg-cell cg-cell-center-zone', style: { width: layout.widths[ci], 'inset-inline-start': px(layout.centerOffsets[ci]) }, children: [skeleton(ri, ci)] });
        }
        lead.push({ tag: 'div', cls: 'cg-center', style: { width: layout.centerWidth }, children: centre });
        for (let ci = layout.centerEnd; ci < layout.columns.length; ci++) {
          lead.push({
            tag: 'div',
            cls: `cg-cell cg-pinned-right${ci === layout.centerEnd ? ' cg-pinned-right-first' : ''}`,
            style: { width: layout.widths[ci], 'inset-inline-end': px(layout.stickyRight[ci]) },
            children: [skeleton(ri, ci, '60%')],
          });
        }
        return { body: null, keepCells: false, bare: true, lead, key: `loading|${ri}|${lead.map(serializeVNode).join('')}` };
      },
    });
    return {
      rowKind: (row, ri) => (row.kind === 'loading' ? writer(ri) : null),
      rowModel(m, row) {
        if (row.kind !== 'loading') return '';
        m.cls = ['cg-row', 'cg-row-loading'];
        m.attrs = { 'aria-busy': 'true' };
        return ctx.wantsRow('loadingCell') ? 'loading|cells' : 'loading';
      },
    };
  },
});
