import type { FeatureHooks, RenderFeature } from '../contracts/feature.js';
import type { SelectionMark } from '../contracts/view.js';
import type { VNode } from '../contracts/vnode.js';
import { Dirty } from '../contracts/view.js';

/** The marks that cross each row, worked out once for a list of marks */
function byRow(marks: ReadonlyArray<SelectionMark>): Map<number, SelectionMark[]> {
  const out = new Map<number, SelectionMark[]>();
  for (const m of marks) {
    for (let r = m.r0; r <= m.r1; r++) {
      const list = out.get(r);
      if (list) list.push(m);
      else out.set(r, [m]);
    }
  }
  return out;
}

/** The boxes of one cell: a piece of each mark that crosses it, with the edges that fall on the cell */
export function marksOfCell(marks: ReadonlyArray<SelectionMark>, ri: number, ci: number): VNode[] {
  const out: VNode[] = [];
  for (const m of marks) {
    if (ri < m.r0 || ri > m.r1 || ci < m.c0 || ci > m.c1) continue;
    let cls = `cg-mark cg-mark-${m.kind}`;
    if (ri === m.r0) cls += ' cg-mark-top';
    if (ri === m.r1) cls += ' cg-mark-bottom';
    if (ci === m.c0) cls += ' cg-mark-start';
    if (ci === m.c1) cls += ' cg-mark-end';
    const label = m.label && ri === m.r0 && ci === m.c0 ? m.label : '';
    out.push({
      tag: 'span',
      cls,
      key: `mark${out.length}`,
      attrs: { 'data-mark': m.kind },
      style: m.color ? { '--cg-mark-color': m.color } : undefined,
      children: label ? [{ tag: 'span', cls: 'cg-sr-only', text: label }] : undefined,
    });
  }
  return out;
}

/**
 * Boxes drawn over cells: range highlights, the copy outline and the cells a paste would change. The adapter works out the boxes and
 * passes them as the `marks` option. This module only draws them, and is not loaded for a grid that has none.
 */
export const selectionMarks = <T>(): RenderFeature<T> => ({
  id: 'selectionMarks',
  part: 'selectionTools',
  cssParts: ['selection-tools'],
  needed: (options) => (options.marks?.length ?? 0) > 0,
  deps: Dirty.OPTIONS,
  install(ctx): FeatureHooks<T> {
    let seen: ReadonlyArray<SelectionMark> | undefined;
    let rows = new Map<number, SelectionMark[]>();
    return {
      cellModel(m, _p, ri) {
        const marks = ctx.options().marks;
        if (!marks || marks.length === 0 || m.ci < 0) return '';
        if (marks !== seen) {
          seen = marks;
          rows = byRow(marks);
        }
        const here = rows.get(ri);
        if (!here) return '';
        const nodes = marksOfCell(here, ri, m.ci);
        if (nodes.length === 0) return '';
        m.after.unshift(...nodes);
        return nodes.map((n) => n.cls).join('|');
      },
    };
  },
});
