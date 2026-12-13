import type { ColumnDef, GridRow } from '@cobalt-grid/core';
import type { FeatureHooks, RenderFeature } from '../contracts/feature.js';
import type { CellModel, CellParams } from '../contracts/model.js';
import type { ViewOptions } from '../contracts/view.js';
import type { VNode } from '../contracts/vnode.js';
import { px } from '../model/header-zone.js';
import { expandButton, levelAttrs, toggleExpand } from './shared.js';

/** The index of the column a totals row puts its label in: the first that shows no total of its own */
const labelCache = new WeakMap<object, number>();
function totalLabelIndex<T>(columns: ReadonlyArray<ColumnDef<T>>): number {
  let at = labelCache.get(columns);
  if (at === undefined) {
    at = Math.max(0, columns.findIndex((c) => c.aggFunc === undefined));
    labelCache.set(columns, at);
  }
  return at;
}

const isGroup = <T>(row: GridRow<T>): boolean => row.kind === 'group' && row.total === undefined;

/** The label of a group: the column it groups by, its value and the number of rows under it */
function labelNodes<T>(o: ViewOptions<T>, row: GridRow<T>, title: string): VNode {
  const blank = row.groupValue === null || row.groupValue === undefined || row.groupValue === '';
  const kids: VNode[] = [];
  if (row.groupField) kids.push({ tag: 'span', cls: 'cg-group-field', text: title });
  kids.push({ tag: 'span', cls: 'cg-group-value', text: blank ? o.t('blanks') : String(row.groupValue) });
  kids.push({ tag: 'span', cls: 'cg-group-count', text: (row.groupChildCount ?? 0).toLocaleString(o.locale) });
  return { tag: 'span', cls: 'cg-group-label', children: kids };
}

/** The label of a group row, drawn once over the row as a sticky overlay */
export function groupOverlay<T>(o: ViewOptions<T>, row: GridRow<T>, inset: number, title: string, framework: boolean, icon = false): VNode {
  const expanded = row.isExpanded ?? true;
  return {
    tag: 'div',
    cls: 'cg-group-overlay',
    attrs: { role: 'gridcell' },
    style: { 'inset-inline-start': px(inset) },
    children: [
      {
        tag: 'span',
        cls: 'cg-group-overlay-inner',
        style: { 'padding-inline-start': px((row.depth ?? 0) * 18) },
        attrs: { 'data-cg-action': 'toggle-group' },
        children: framework ? [expandButton(o, row, expanded, 'toggleGroup', null, false, icon)] : [expandButton(o, row, expanded, 'toggleGroup', null, false, icon), labelNodes(o, row, title)],
      },
    ],
  };
}

/** Group rows, totals rows and the levels of the rows under them. Draws what the React body draws for them. */
export const groupFeature = <T>(): RenderFeature<T> => ({
  id: 'groupRows',
  part: 'rows',
  cssParts: [],
  deps: 2 | 1,
  needed: (_o, s) => s.grouping.columns.length > 0 || s.pivot.enabled || Boolean(s.totals.groupTotals) || Boolean(s.totals.grandTotal) || s.treeData.enabled,
  install(ctx): FeatureHooks<T> {
    const toggle = (row: GridRow<T>) => (ctx.options().toggleExpand ?? ((r) => toggleExpand(ctx.engine, r)))(row);
    return {
      rowModel(m, row, ri) {
        const level = levelAttrs(m.attrs, row);
        if (!isGroup(row) || m.kind === 'fullWidth') return level;
        const o = ctx.options();
        const title = row.groupField ? (ctx.engine.getState().columns.find((c) => c.key === row.groupField)?.title ?? row.groupField) : '';
        const framework = ctx.wantsRow('groupRow');
        const icon = ctx.wantsRow('expandIcon');
        m.lead = [groupOverlay(o, row, ctx.layout().leading, title, framework, icon)];
        if (icon) m.icon = { params: { row, rowIndex: ri, kind: 'group', expanded: row.isExpanded ?? true }, into: [0, 0, 0] };
        if (framework) m.body = { feature: 'groupRows', data: null, slot: { kind: 'groupRow', params: { row, rowIndex: ri }, into: [0, 0] } };
        return `${level}|${framework}|${icon}|g|${row.groupValue}|${row.groupField}|${row.groupChildCount}|${ctx.layout().leading}|${title}|${o.locale ?? ''}`;
      },
      cellModel(m: CellModel, p: CellParams<T>) {
        const row = p.row;
        const total = row.total !== undefined;
        if (!total && !isGroup(row)) return '';
        const cols = ctx.layout().columns;
        if (total && p.colIndex === totalLabelIndex(cols)) {
          m.content = { kind: 'nodes', nodes: [{ tag: 'span', cls: 'cg-total-label', style: { 'padding-inline-start': px((row.depth ?? 0) * 18) }, text: String(row.groupValue ?? '') }] };
          return `tl${row.depth ?? 0}${row.groupValue}`;
        }
        if (!total && (p.colIndex === 0 || p.column.key === row.groupField)) {
          m.content = { kind: 'empty' };
          delete m.attrs['data-cg-slot'];
          return 'g0';
        }
        return '';
      },
      actions: {
        'toggle-group': (hit) => {
          const row = ctx.engine.getState().visibleRows[hit.ri];
          if (row) toggle(row);
        },
      },
    };
  },
});
