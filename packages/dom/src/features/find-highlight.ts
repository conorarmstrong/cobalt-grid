import { findCellText } from '@cobalt-grid/core';
import type { FeatureHooks, RenderFeature } from '../contracts/feature.js';
import type { VNode } from '../contracts/vnode.js';
import { Dirty } from '../contracts/view.js';
import { isInteractive } from './cell-nodes.js';

// The marks of a find. A cell that holds a hit is tinted, whatever draws it. Text the grid draws itself, which is plain text and the
// label of a badge or a select, also gets a mark on each hit. A cell a custom renderer draws is only tinted.

/** The text cut at the hits: text nodes between marks, or null when nothing in it matches */
function pieces(text: string, re: RegExp, current: boolean): VNode[] | null {
  if (text === '') return null;
  re.lastIndex = 0;
  const out: VNode[] = [];
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m[0] === '') {
      re.lastIndex++;
      continue;
    }
    if (m.index > last) out.push({ tag: '#text', text: text.slice(last, m.index) });
    out.push({ tag: 'mark', cls: `cg-find-hit${current ? ' cg-find-current' : ''}`, text: m[0] });
    last = m.index + m[0].length;
  }
  if (out.length === 0) return null;
  if (last < text.length) out.push({ tag: '#text', text: text.slice(last) });
  return out;
}

export const findHighlight: RenderFeature<never> = {
  id: 'findHighlight',
  part: 'find',
  cssParts: [],
  deps: Dirty.DATA | Dirty.OPTIONS,
  needed: (options) => Boolean(options.find?.re),
  install(ctx): FeatureHooks<never> {
    return {
      cellModel(m, p) {
        const find = ctx.options().find;
        const re = find?.re;
        if (!re || !isInteractive(m.attrs) || p.row.kind === 'group') return '';
        re.lastIndex = 0;
        if (!re.test(findCellText(p.value, p.row, p.column))) return '';
        re.lastIndex = 0;
        const current = find.current?.rowId === p.row.id && find.current.colKey === p.column.key;
        m.cls.push('cg-find-match');
        if (current) m.cls.push('cg-find-match-current');
        const c = m.content;
        if (c.kind === 'text') {
          const marked = pieces(c.text, re, current);
          if (marked) m.content = { kind: 'nodes', nodes: [{ tag: 'span', cls: 'cg-cell-text', children: marked }] };
        } else if (c.kind === 'nodes' && c.nodes.length === 1 && c.nodes[0].cls === 'cg-badge' && c.nodes[0].text !== undefined) {
          const { text, ...badge } = c.nodes[0];
          const marked = pieces(text!, re, current);
          if (marked) m.content = { kind: 'nodes', nodes: [{ ...badge, children: marked }] };
        }
        // What the cell draws depends on the pattern and the text, which the model key does not hold for nodes
        return `find${current ? '!' : ''}:${re.source}:${m.content.kind === 'nodes' ? JSON.stringify(m.content.nodes) : ''}`;
      },
    };
  },
};
