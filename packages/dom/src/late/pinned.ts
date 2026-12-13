import type { GridRow } from '@cobalt-grid/core';
import type { RowModel } from '../contracts/model.js';
import type { BodySlotHost } from '../contracts/slots.js';
import { late } from '../late.js';
import type { ModelEnv } from '../model/env.js';
import type { RowZone } from '../model/row-model.js';
import { syncChildren } from '../patch/dom-util.js';
import type { PatchContext } from '../patch/row-patch.js';
import { RowRec } from '../patch/row-rec.js';
import { slow } from './slow.js';

const SEP = '\u0001';

/** What the pinned rows need of the view */
export interface PinnedCtx<T> {
  doc: Document;
  slots: BodySlotHost<T> | undefined;
  pool: Map<string, RowRec<T>>;
  epoch: number;
  pcx: PatchContext<T>;
  needsOrder(m: RowModel, pcx: PatchContext<T>): boolean;
  applyOrder(m: RowModel, rec: RowRec<T>, layout: ModelEnv<T>['layout']): void;
  /** The app's version of a row, which draws it again when it changes */
  rowVersion?: (row: GridRow<T>) => number;
  /** The host after the pinned bottom rows, when the adapter draws there */
  bottomHost?: HTMLElement;
}

/** Draws the pinned top or bottom rows into their container, and drops the rows that are no longer pinned */
function bindPinned<T>(cx: PinnedCtx<T>, menv: ModelEnv<T>, zone: RowZone, rows: GridRow<T>[], container: HTMLElement): void {
  const list: Array<RowRec<T>> = [];
  const keep = new Set<string>();
  const { pool, pcx } = cx;
  rows.forEach((row, i) => {
    const key = `${zone === 'pinnedTop' ? 'pt' : 'pb'}:${String(row.id)}`;
    keep.add(key);
    let rec = pool.get(key);
    if (!rec) {
      rec = new RowRec<T>(cx.doc, key, zone);
      pool.set(key, rec);
    }
    const stamp = `${cx.epoch}${SEP}${menv.colStart}${SEP}${menv.colEnd}${SEP}${menv.layout.totalWidth}${SEP}${i}`;
    const version = cx.rowVersion ? cx.rowVersion(row) : 0;
    if (rec.row !== row || rec.stamp !== stamp || rec.model === null || rec.version !== version) {
      rec.version = version;
      const m = slow.buildRowModel(menv, row, i, zone);
      if (cx.needsOrder(m, pcx)) cx.applyOrder(m, rec, menv.layout);
      rec.ri = i;
      rec.row = row;
      rec.stamp = stamp;
      slow.patchRowRec(rec, m, row, pcx);
    }
    list.push(rec);
  });
  for (const [key, rec] of pool) {
    if (!key.startsWith(zone === 'pinnedTop' ? 'pt:' : 'pb:') || keep.has(key)) continue;
    pool.delete(key);
    slow.releaseSlots(rec, cx.slots);
    rec.el.remove();
  }
  syncChildren(container, [...list.map((r) => r.el), ...(zone === 'pinnedBottom' && cx.bottomHost ? [cx.bottomHost] : [])]);
}

export const pinned = { bindPinned };
export type PinnedPath = typeof pinned;

late.pinned = pinned;
