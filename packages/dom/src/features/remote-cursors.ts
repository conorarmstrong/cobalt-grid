import type { FeatureHooks, RenderFeature } from '../contracts/feature.js';
import type { VNode } from '../contracts/vnode.js';
import { Dirty } from '../contracts/view.js';
import { isInteractive } from './cell-nodes.js';

/**
 * Puts marks in a cell's `after` list: after the copy and read-more buttons a feature put first, and before the marks the core draws
 * for changes and the fill handle.
 */
function addMarks(after: VNode[], marks: VNode[]): void {
  let at = 0;
  while (at < after.length && (after[at].attrs?.['data-cg-part'] === 'copyButton' || after[at].attrs?.['data-cg-part'] === 'readMoreButton')) at++;
  after.splice(at, 0, ...marks);
}

// The outline and name labels of the other users on a cell. One user in two tabs on the same cell shows once. The text for screen readers
// says who is on the cell. Cursors come from `options.remoteCursors`, with `cell.rowId` and `cell.colKey` naming the cell.

/** Other users choose their colour, so anything that could load a file, such as url(), is dropped. */
function safeColor(color: string): string | undefined {
  return /^(?:#[\da-f]{3,8}|[a-z]+|(?:rgb|hsl|oklch|oklab|lab|lch)a?\([\d\s.,%/a-z-]+\))$/i.test(color.trim()) ? color : undefined;
}

type Cursors = NonNullable<import('../contracts/view.js').ViewOptions<never>['remoteCursors']>;

export const remoteCursors: RenderFeature<never> = {
  id: 'remoteCursors',
  part: 'remoteCursors',
  cssParts: [],
  deps: Dirty.DATA | Dirty.OPTIONS,
  needed: (options) => (options.remoteCursors?.length ?? 0) > 0,
  install(ctx): FeatureHooks<never> {
    // The cursors by cell, rebuilt when the list changes
    let from: Cursors | undefined;
    let byCell = new Map<string, Cursors[number][]>();
    const cell = (rowId: string | number, colKey: string) => `${String(rowId)}\u0001${colKey}`;
    const lookup = (): Map<string, Cursors[number][]> => {
      const list = ctx.options().remoteCursors;
      if (list !== from) {
        from = list;
        byCell = new Map();
        for (const c of list ?? []) {
          if (!c.cell) continue;
          const k = cell(c.cell.rowId, c.cell.colKey);
          const at = byCell.get(k);
          if (at) at.push(c);
          else byCell.set(k, [c]);
        }
      }
      return byCell;
    };
    return {
      cellModel(m, p) {
        if (!isInteractive(m.attrs)) return '';
        const hit = lookup().get(cell(p.row.id, p.column.key));
        if (!hit) return '';
        const cursors = hit.filter((c, i) => hit.findIndex((o) => o.name === c.name) === i);
        m.cls.push('cg-cell-remote');
        const t = ctx.t;
        const mark: VNode = {
          tag: 'span',
          key: 'remote',
          cls: 'cg-remote-cursor',
          style: { '--cg-remote-color': safeColor(cursors[0].color) },
          attrs: { 'data-remote-cursor': '' },
          children: [
            {
              tag: 'span',
              cls: 'cg-remote-cursor-labels',
              attrs: { 'aria-hidden': 'true' },
              children: cursors.map((c) => ({ tag: 'span', key: c.name, cls: 'cg-remote-cursor-label', style: { '--cg-remote-color': safeColor(c.color) }, text: c.name })),
            },
            { tag: 'span', cls: 'cg-sr-only', text: cursors.map((c) => t('remoteCursorOn', { name: c.name })).join('. ') },
          ],
        };
        addMarks(m.after, [mark]);
        return cursors.map((c) => `${c.name}:${c.color}`).join();
      },
    };
  },
};
