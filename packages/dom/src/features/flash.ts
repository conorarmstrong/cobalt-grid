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
  /** When the flash now showing started, in milliseconds */
  at: number;
  /** The flash is dimmed because many cells were flashing */
  dim: boolean;
}

// Flashing is limited so the grid cannot flash more than three times in any one second (WCAG 2.3.1). A cell starts a new flash
// at most once in `FLASH_MIN_GAP`, and a change inside the gap joins the flash that is showing. When `FLASH_BURST` cells have
// started a flash within `FLASH_WINDOW`, the ones that follow are dimmed so a busy table does not strobe.
export const FLASH_MIN_GAP = 334;
export const FLASH_WINDOW = 1000;
export const FLASH_BURST = 24;
const DIM_STYLE = { filter: 'opacity(0.35)' };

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
    let starts: number[] = [];
    const dimmed = (now: number): boolean => {
      starts = starts.filter((t) => now - t < FLASH_WINDOW);
      const dim = starts.length >= FLASH_BURST;
      starts.push(now);
      return dim;
    };
    return {
      columns: (col) => (ctx.options().flash?.size ?? 0) > 0 || col.flashOnChange === true,
      cellModel(m, p) {
        const col = p.column;
        if (!isInteractive(m.attrs)) return '';
        const manual = ctx.options().flash?.get(p.row.id)?.get(col.key);
        const watch = col.flashOnChange === true && p.row.kind !== 'group' && p.row.kind !== 'detail';
        if (!manual && !watch) return '';
        const nodes: VNode[] = [];
        const id = `${String(p.row.id)}\u0001${col.key}`;
        // `token` is what the cell shows now: its value, or for a flash asked for the `seq` of the ask. A new one starts a flash, unless
        // the cell started one less than `FLASH_MIN_GAP` ago, when it joins the one showing, which keeps its node and so does not restart.
        const step = (key: string, token: unknown, dir: Seen['dir'], seq?: number): Seen => {
          const prev = seen.get(key);
          let entry = prev;
          if (!prev) entry = seq === undefined ? { value: token, seq: 0, dir, at: 0, dim: false } : { value: token, seq, dir, at: Date.now(), dim: dimmed(Date.now()) };
          else if (prev.value !== token) {
            const now = Date.now();
            if (prev.seq > 0 && now - prev.at < FLASH_MIN_GAP) entry = { ...prev, value: token };
            else entry = { value: token, seq: seq ?? prev.seq + 1, dir, at: now, dim: dimmed(now) };
          }
          if (entry !== prev) {
            if (seen.size >= MAX_SEEN) seen.delete(seen.keys().next().value as string);
            seen.set(key, entry!);
          }
          return entry!;
        };
        if (watch) {
          const prev = seen.get(id);
          const entry = step(id, p.value, prev && Number(p.value) < Number(prev.value) ? 'down' : 'up');
          if (entry.seq > 0) nodes.push({ tag: 'span', key: `f${entry.seq}`, cls: `cg-flash cg-flash-${entry.dir}`, ...(entry.dim ? { style: DIM_STYLE } : {}), attrs: { 'aria-hidden': 'true' } });
        }
        if (manual) {
          // A flash asked for shows at once, so the first sight of a cell starts one
          const entry = step(`m${id}`, manual.seq, 'up', manual.seq);
          nodes.push({ tag: 'span', key: `m${entry.seq}`, cls: `cg-flash cg-flash-${manual.tone}`, style: { 'animation-duration': `${manual.duration}ms`, ...(entry.dim ? DIM_STYLE : {}) }, attrs: { 'aria-hidden': 'true' } });
        }
        m.before.push(...nodes);
        return nodes.map((n) => n.key).join();
      },
    };
  },
};
