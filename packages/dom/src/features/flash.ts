import type { FeatureHooks, RenderFeature } from '../contracts/feature.js';
import type { VNode } from '../contracts/vnode.js';
import { Dirty } from '../contracts/view.js';
import { isInteractive } from './cell-nodes.js';

// Two kinds of flash on a cell: the ones code asked for (`options.flash`, by row id and column key) and the ones a column with
// `flashOnChange` shows when its value goes up or down. A flash is a node before the content that plays its animation when it is
// made. `seq` is its key, so a new flash is a new node and the animation starts again.

interface Seen {
  value: unknown;
  seq: number;
  dir: 'up' | 'down';
}

/** More cells than this are remembered, and the oldest are forgotten, so a long scroll does not hold every row */
const MAX_SEEN = 20000;

export const flash: RenderFeature<never> = {
  id: 'flash',
  part: 'flash',
  cssParts: [],
  deps: Dirty.DATA | Dirty.OPTIONS,
  needed: (options, state) => (options.flash?.size ?? 0) > 0 || state.visibleColumns.some((c) => c.flashOnChange === true),
  install(ctx): FeatureHooks<never> {
    const seen = new Map<string, Seen>();
    return {
      columns: (col) => (ctx.options().flash?.size ?? 0) > 0 || col.flashOnChange === true,
      cellModel(m, p) {
        const col = p.column;
        if (!isInteractive(m.attrs)) return '';
        const manual = ctx.options().flash?.get(p.row.id)?.get(col.key);
        const watch = col.flashOnChange === true && p.row.kind !== 'group' && p.row.kind !== 'detail';
        if (!manual && !watch) return '';
        const nodes: VNode[] = [];
        if (watch) {
          const id = `${String(p.row.id)}\u0001${col.key}`;
          const prev = seen.get(id);
          let entry = prev;
          if (!prev) entry = { value: p.value, seq: 0, dir: 'up' };
          else if (prev.value !== p.value) entry = { value: p.value, seq: prev.seq + 1, dir: Number(p.value) >= Number(prev.value) ? 'up' : 'down' };
          if (entry !== prev) {
            if (seen.size >= MAX_SEEN) seen.delete(seen.keys().next().value as string);
            seen.set(id, entry!);
          }
          if (entry && entry.seq > 0) nodes.push({ tag: 'span', key: `f${entry.seq}`, cls: `cg-flash cg-flash-${entry.dir}`, attrs: { 'aria-hidden': 'true' } });
        }
        if (manual) {
          nodes.push({ tag: 'span', key: `m${manual.seq}`, cls: `cg-flash cg-flash-${manual.tone}`, style: { 'animation-duration': `${manual.duration}ms` }, attrs: { 'aria-hidden': 'true' } });
        }
        m.before.push(...nodes);
        return nodes.map((n) => n.key).join();
      },
    };
  },
};
