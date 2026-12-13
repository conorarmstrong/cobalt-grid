import type { GridRow } from '@cobalt-grid/core';
import type { FeatureHooks, RenderFeature, RowKindWriter } from '../contracts/feature.js';
import type { VNode } from '../contracts/vnode.js';

/**
 * Full-width rows: one panel the framework draws in place of the cells, for a row `isFullWidthRow` picks, and for a group row when the
 * app draws the whole of it. Nothing to draw without a framework to draw it.
 */
export const fullWidthFeature = <T>(): RenderFeature<T> => ({
  id: 'fullWidth',
  part: 'rows',
  cssParts: [],
  deps: 2 | 1,
  needed: (o) => Boolean(o.isFullWidthRow || o.groupRowFull),
  install(ctx): FeatureHooks<T> {
    const whole = (row: GridRow<T>): boolean => row.kind === 'group' && row.total === undefined;
    const claims = (row: GridRow<T>): boolean => {
      const o = ctx.options();
      if (!ctx.wantsRow('fullWidth') || row.total !== undefined || row.kind === 'detail') return false;
      return whole(row) ? Boolean(o.groupRowFull) : row.kind !== 'group' && Boolean(o.isFullWidthRow?.(row));
    };
    const writer = (row: GridRow<T>, ri: number): RowKindWriter<T> => ({
      kind: 'fullWidth',
      model() {
        const inner: VNode = { tag: 'div', cls: 'cg-fullwidth-inner', attrs: { role: 'gridcell', 'aria-colspan': ctx.layout().columns.length } };
        return {
          body: { feature: 'fullWidth', data: null, slot: { kind: 'fullWidth', params: { row, rowIndex: ri }, into: [0] } },
          keepCells: false,
          bare: true,
          lead: [inner],
          key: `fullwidth|${ctx.layout().columns.length}`,
        };
      },
    });
    return {
      rowKind: (row, ri) => (claims(row) ? writer(row, ri) : null),
      rowModel(m, row) {
        if (m.kind !== 'fullWidth') return '';
        const group = whole(row);
        m.cls = ['cg-row', 'cg-row-fullwidth', ...(group ? ['cg-row-group'] : []), ...m.cls.filter((c) => c === 'cg-row-selected')];
        m.attrs['data-row-id'] = undefined;
        m.attrs['aria-level'] = undefined;
        m.attrs['aria-expanded'] = undefined;
        m.attrs['aria-busy'] = undefined;
        m.attrs.title = undefined;
        if (group) m.attrs['aria-expanded'] = String(row.isExpanded ?? true);
        return `fw|${group}|${row.isExpanded ?? ''}`;
      },
    };
  },
});
