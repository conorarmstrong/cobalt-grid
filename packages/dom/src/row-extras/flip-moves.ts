/* eslint-disable @typescript-eslint/no-explicit-any -- the grid's row type is not known here */
import type { GridRow } from '@cobalt-grid/core';
import type { ColumnLayout } from '../layout.js';

/** Elements animated in one move, so a huge view does not start thousands of animations. */
const MAX_MOVED = 800;
const DEFAULT_MS = 200;

interface Seen {
  rows: GridRow<any>[];
  tops: Map<unknown, number>;
  keys: string;
  lefts: Map<string, number>;
}
const seen = new WeakMap<HTMLElement, Seen>();

export interface FlipOptions {
  animateRows?: boolean;
  animateColumns?: boolean;
  animationDuration?: number;
}

const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Slides rows and columns from where they were to where they are, after a sort, filter, move or other change
 * of order. Run after each draw that changed the rows or the columns. It reads where the rows and cells
 * on show now are, compares with the last run, and plays a short animation on each element that moved,
 * from its old place. Nothing is read or animated while the view only scrolls, and only elements that are drawn
 * move. It does nothing for a user who prefers reduced motion, or without the Web Animations API.
 */
export function flipMoves(root: HTMLElement, rows: GridRow<any>[], layout: ColumnLayout<any>, options: FlipOptions): void {
  const before = seen.get(root);
  if (!options.animateRows && !options.animateColumns) {
    seen.delete(root);
    return;
  }
  const duration = options.animationDuration ?? DEFAULT_MS;
  const play = typeof root.animate === 'function' && duration > 0 && !reducedMotion();
  let budget = MAX_MOVED;
  const slide = (el: HTMLElement, axis: 'X' | 'Y', distance: number) => {
    if (!play || budget <= 0 || Math.abs(distance) < 1) return;
    budget--;
    el.animate([{ transform: `translate${axis}(${distance}px)` }, { transform: 'none' }], { duration, easing: 'ease-out' });
  };

  const tops = new Map<unknown, number>();
  const moveRows = options.animateRows && before !== undefined && before.rows !== rows;
  for (const el of root.querySelectorAll<HTMLElement>('.cg-body .cg-body-rows > .cg-row[data-ri], .cg-body .cg-frozen-rows > .cg-row[data-ri]')) {
    const row = rows[Number(el.dataset.ri)];
    const top = parseFloat(el.style.top);
    if (!row || Number.isNaN(top)) continue;
    const was = before?.tops.get(row.id);
    tops.set(row.id, top);
    if (moveRows && was !== undefined) slide(el, 'Y', was - top);
  }

  const keys = layout.columns.map((c) => c.key).join('\u0001');
  const lefts = new Map<string, number>();
  const moveColumns = options.animateColumns && before !== undefined && before.keys !== keys;
  if (options.animateColumns) {
    const rtl = getComputedStyle(root).direction === 'rtl';
    const pieces = root.querySelectorAll<HTMLElement>('.cg-header-cell.cg-cell-center-zone[data-col-key], .cg-body .cg-cell-center-zone[data-ci]');
    for (const el of pieces) {
      const key = el.dataset.colKey ?? layout.columns[Number(el.dataset.ci)]?.key;
      const ci = key === undefined ? -1 : layout.columns.findIndex((c) => c.key === key);
      if (ci < 0) continue;
      const left = layout.centerOffsets[ci];
      lefts.set(key!, left);
      const was = before?.lefts.get(key!);
      if (moveColumns && was !== undefined) slide(el, 'X', rtl ? left - was : was - left);
    }
  }
  seen.set(root, { rows, tops, keys, lefts });
}
