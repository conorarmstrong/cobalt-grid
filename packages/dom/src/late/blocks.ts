import type { GridRow } from '@cobalt-grid/core';
import type { ViewOptions } from '../contracts/view.js';
import { late } from '../late.js';
import type { ModelEnv } from '../model/env.js';
import { syncChildren } from '../patch/dom-util.js';
import { make } from '../patch/make.js';
import type { PatchContext } from '../patch/row-patch.js';
import type { RowRec } from '../patch/row-rec.js';

const SEP = '\u0001';

/** The containers of the frozen rows and of the sticky group rows and totals, made when a grid first needs them */
export interface Blocks {
  frozenEl: HTMLElement;
  stickyTopEl: HTMLElement;
  stickySpacer: HTMLElement;
  stickyBottomEl: HTMLElement;
}

function create(doc: Document): Blocks {
  return {
    frozenEl: make(doc, 'div', 'cg-frozen-rows'),
    stickyTopEl: make(doc, 'div', 'cg-sticky-groups', { 'aria-hidden': 'true' }),
    stickySpacer: make(doc, 'div', undefined, { 'aria-hidden': 'true' }),
    stickyBottomEl: make(doc, 'div', 'cg-sticky-totals', { 'aria-hidden': 'true' }),
  };
}

/** What a frame of the blocks needs of the view */
export interface BlocksCtx<T> {
  blocks: Blocks;
  opts: ViewOptions<T>;
  rows: GridRow<T>[];
  virt: { getRowOffset(i: number): number };
  bodyEl: HTMLElement;
  rowsEl: HTMLElement;
  virtualTop: number;
  canvasHeight: number;
  bodyHeight: number;
  headerHeight: number;
  bottomHeight: number;
  frozenCount: number;
  frozenHeight: number;
  menv: ModelEnv<T>;
  stamp: string;
  pcx: PatchContext<T>;
  used: Set<RowRec<T>>;
  /** Takes the pool row of a key, and binds a row to it, written from the top of its own block */
  bind(key: string, ri: number, env: ModelEnv<T>, stamp: string): RowRec<T>;
}

/**
 * Draws the frozen rows in their block under the header, and the sticky group rows and totals in theirs. Their rows are bound as the
 * body's are, from the top of the block, and the containers are put after the rows in the order the React body keeps them.
 * Returns the frozen rows.
 */
function draw<T>(c: BlocksCtx<T>): Array<RowRec<T>> {
  const { frozenEl, stickyTopEl, stickySpacer, stickyBottomEl } = c.blocks;
  const own = (key: string, ri: number, top: number, list: Array<RowRec<T>>) => {
    if (!c.rows[ri]) return;
    const env = { ...c.menv, scale: { ...c.menv.scale, rebase: c.virt.getRowOffset(ri) - top } };
    const rec = c.bind(key, ri, env, `${c.stamp}${SEP}${top}`);
    list.push(rec);
    c.used.add(rec);
  };
  const frozen: Array<RowRec<T>> = [];
  const stickyTop: Array<RowRec<T>> = [];
  const stickyBottom: Array<RowRec<T>> = [];
  for (let ri = 0; ri < c.frozenCount; ri++) own(`fz:${ri}`, ri, c.virt.getRowOffset(ri), frozen);
  const sticky = c.opts.stickyOf?.(c.virtualTop, c.bodyHeight, c.frozenHeight);
  if (sticky) {
    for (const e of sticky.top) own(`st:${e.index}`, e.index, e.offset, stickyTop);
    for (const e of sticky.bottom) own(`sb:${e.index}`, e.index, e.offset - sticky.bottomHeight, stickyBottom);
  }
  const { bodyEl } = c;
  const at = (el: HTMLElement, after: Node | null) => {
    if (el.parentNode !== bodyEl || el.previousSibling !== after) bodyEl.insertBefore(el, after ? after.nextSibling : bodyEl.firstChild);
  };
  syncChildren(frozenEl, frozen.map((r) => r.el));
  if (frozen.length > 0) {
    frozenEl.style.top = `${c.headerHeight}px`;
    if (frozenEl.parentNode !== bodyEl) bodyEl.insertBefore(frozenEl, c.rowsEl.nextSibling);
  } else if (frozenEl.parentNode) frozenEl.remove();
  if (sticky && sticky.top.length > 0) {
    stickyTopEl.style.top = `${c.headerHeight + c.frozenHeight}px`;
    syncChildren(stickyTopEl, stickyTop.map((r) => r.el));
    at(stickyTopEl, frozen.length > 0 ? frozenEl : c.rowsEl);
  } else if (stickyTopEl.parentNode) stickyTopEl.remove();
  if (sticky && sticky.bottom.length > 0) {
    stickySpacer.style.height = `${c.canvasHeight}px`;
    stickyBottomEl.style.bottom = `${c.bottomHeight}px`;
    syncChildren(stickyBottomEl, stickyBottom.map((r) => r.el));
    at(stickySpacer, stickyTopEl.parentNode ? stickyTopEl : frozen.length > 0 ? frozenEl : c.rowsEl);
    at(stickyBottomEl, stickySpacer);
  } else {
    stickySpacer.remove();
    stickyBottomEl.remove();
  }
  return frozen;
}

/** Takes the blocks out of the body */
function remove(b: Blocks): void {
  for (const el of [b.frozenEl, b.stickyTopEl, b.stickySpacer, b.stickyBottomEl]) el.remove();
}

export const blocks = { create, draw, remove };
export type BlocksPath = typeof blocks;

late.blocks = blocks;
