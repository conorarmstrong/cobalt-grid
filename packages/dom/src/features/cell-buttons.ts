import type { FeatureHooks, RenderFeature } from '../contracts/feature.js';
import { Dirty } from '../contracts/view.js';
import type { VNode } from '../contracts/vnode.js';
import { iconNode, isInteractive } from './cell-nodes.js';

// The copy button of a column with `copyButton` and the read-more button of a column with `longText`. They sit after the cell's content.
// Neither is drawn in a cell that is being edited, in a group or total row, or in a pinned row.

type Flags = { copyButton?: boolean; longText?: boolean; dataType?: string };

export const cellButtons: RenderFeature<never> = {
  id: 'cellButtons',
  part: 'cellButtons',
  cssParts: [],
  deps: Dirty.COLUMNS | Dirty.OPTIONS,
  needed: (options, state) => options.cellButtons !== undefined && state.visibleColumns.some((c) => Boolean((c as Flags).copyButton || (c as Flags).longText)),
  install(ctx): FeatureHooks<never> {
    return {
      columns: (col) => Boolean((col as Flags).copyButton || (col as Flags).longText),
      cellModel(m, p) {
        const col = p.column as Flags & { title: string };
        const row = p.row;
        if (m.content.kind === 'editor' || !isInteractive(m.attrs) || row.kind === 'group' || row.total) return '';
        const t = ctx.t;
        const nodes: VNode[] = [];
        if (col.copyButton && col.dataType !== 'button' && col.dataType !== 'actions') {
          nodes.push({
            tag: 'button',
            key: 'copy',
            cls: 'cg-copy-btn',
            attrs: { type: 'button', tabindex: -1, 'aria-label': `${t('copyCell')}: ${col.title}`, title: t('copyCell'), 'data-cg-part': 'copyButton', 'data-cg-action': 'copy-cell' },
            children: [iconNode('copy', 11)],
          });
        }
        if (col.longText) {
          nodes.push({
            tag: 'button',
            key: 'read',
            cls: 'cg-readmore-btn',
            attrs: { type: 'button', tabindex: -1, 'aria-label': `${t('showFullText')}: ${col.title}`, title: t('showFullText'), 'data-cg-part': 'readMoreButton', 'data-cg-action': 'read-more' },
            children: [iconNode('expand', 11)],
          });
        }
        if (nodes.length === 0) return '';
        // The buttons come before the marks the core draws after a cell
        m.after.unshift(...nodes);
        return nodes.map((n) => String(n.key)).join();
      },
      actions: {
        'copy-cell': (hit) => ctx.options().cellButtons?.copy(hit.ri, hit.ci),
        'read-more': (hit, e) => {
          const button = e.target instanceof Element ? e.target.closest<HTMLElement>('.cg-readmore-btn') : null;
          if (button) ctx.options().cellButtons?.read(hit.ri, hit.ci, button);
        },
      },
    };
  },
};
