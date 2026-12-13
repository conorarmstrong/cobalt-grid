import type { GridRow } from '@cobalt-grid/core';
import type { CellModel, CellParams, RowModel } from '../contracts/model.js';
import type { BodySlotHost, CellSlot } from '../contracts/slots.js';
import { cssValue } from '../model/css-value.js';
import { createCellRec, patchCell } from './cell-patch.js';
import { make, syncAttrs, syncOrdered, syncStyle } from './dom-util.js';
import { MAX_FREE_CELLS, RowRec, slotRuns } from './row-rec.js';
import { SlotRowImpl } from './slot-row.js';

// The row record and its framework slots live in row-rec.ts, which the first load holds. This file is the slow path.
export { MAX_FREE_CELLS, RowRec };
import { createVNode, patchNodes } from './vnode-patch.js';

export interface PatchContext<T> {
  doc: Document;
  slots: BodySlotHost<T> | undefined;
  /** The params a framework cell is drawn from */
  paramsOf(row: GridRow<T>, ri: number, ci: number): CellParams<T>;
  /** Pinned rows have no `data-ri`, `aria-rowindex` or `top`, as in the React grid */
  pinnedZone: boolean;
  /** Bumped when the slot host or the renderer changed, so every framework cell runs its renderer again */
  slotEpoch: number;
  /** The editing cell of this column is drawn by the framework */
  editorSlot(ci: number): boolean;
}

/**
 * Writes a row model into its element. A row whose key is the same writes nothing, apart from the framework cells' params, which the
 * key does not hold. Plain cells are kept by key and written with `patchCell`. Framework cells get no element here: they are recorded in
 * the row's `SlotRow`, and the slot host draws them.
 */
export function patchRowRec<T>(rec: RowRec<T>, m: RowModel, row: GridRow<T>, cx: PatchContext<T>): void {
  const same = rec.model !== null && rec.model.key === m.key;
  rec.model = m;
  rec.written = true;
  if (same && !rec.slotRow && !hasSlot(m, cx.slots)) return;
  if (!same) writeShell(rec, m, cx);
  if (!same && (m.lead || rec.leadNodes.length > 0)) {
    rec.leadNodes = patchNodes(cx.doc, rec.leadNodes, rec.lead, m.lead ?? []);
    rec.lead = m.lead ?? [];
  }
  // Plain cells and the cell lists of each container, in DOM order
  const lead: HTMLElement[] = [];
  const left: HTMLElement[] = [];
  const centre: HTMLElement[] = [];
  const right: HTMLElement[] = [];
  const trail: HTMLElement[] = [];
  const live = new Set<string>();
  const wanted = new Map<string, { model: CellModel; kind: CellSlot<T>['kind']; host: HTMLElement }>();
  const runs = slotRuns(rec, cx.doc);

  const place = (c: CellModel, utility: boolean) => {
    const key = utility ? `u${c.utility}` : `c${c.ci}`;
    const into = c.zone === 'left' ? (utility ? lead : left) : c.zone === 'right' ? (utility ? trail : right) : centre;
    if (c.content.kind === 'slot') {
      wanted.set(key, { model: c, kind: c.content.slotKind === 'groupCell' ? 'groupCell' : c.content.slotKind === 'loadingCell' ? 'loadingCell' : 'cell', host: runs.slot(into, key) });
      return;
    }
    if (c.content.kind === 'editor' && cx.editorSlot(c.ci)) {
      wanted.set(`editor:${c.colKey}`, { model: c, kind: 'editor', host: runs.slot(into, `editor:${c.colKey}`) });
      return;
    }
    runs.plain();
    let cr = rec.cells.get(key);
    if (!cr) {
      cr = rec.free.pop() ?? createCellRec(cx.doc);
      cr.model = null;
      rec.cells.set(key, cr);
    }
    patchCell(cr, c);
    live.add(key);
    into.push(cr.el);
  };
  for (const c of m.utility) place(c, true);
  for (const c of m.cells) place(c, false);
  if (same && rec.cells.size === live.size) {
    // Nothing about the plain cells changed, only the framework cells may have
    syncSlotRow(rec, wanted, row, cx);
    syncRowSlot(rec, m, cx);
    syncIconSlot(rec, m, cx);
    return;
  }
  for (const [key, cr] of rec.cells) {
    if (live.has(key)) continue;
    rec.cells.delete(key);
    if (rec.free.length < MAX_FREE_CELLS) rec.free.push(cr);
  }
  syncSlotRow(rec, wanted, row, cx);
  syncRowSlot(rec, m, cx);
  syncIconSlot(rec, m, cx);
  const anchor = syncAnchor(rec, m, cx.doc);
  const rowKids: Node[] = m.bare ? [...rec.leadNodes] : [...rec.leadNodes, ...lead, ...(anchor ? [anchor] : []), ...left, rec.center, ...right, ...trail];
  if (m.body?.slot && !m.body.slot.into && rec.slotRow?.rowHost) rowKids.push(rec.slotRow.rowHost);
  syncOrdered(rec.center, centre);
  syncOrdered(rec.el, rowKids);
}

/** The node that holds the row's resize handle. It is made again when its model changes, which is rare. */
function syncAnchor<T>(rec: RowRec<T>, m: RowModel, doc: Document): HTMLElement | null {
  const key = m.anchor ? JSON.stringify(m.anchor) : '';
  if (key === rec.anchorKey) return rec.anchorEl;
  rec.anchorKey = key;
  rec.anchorEl = m.anchor ? (createVNode(doc, m.anchor) as HTMLElement) : null;
  return rec.anchorEl;
}

function hasSlot<T>(m: RowModel, slots: BodySlotHost<T> | undefined): boolean {
  if (!slots) return false;
  if (m.body?.slot || m.icon) return true;
  for (const c of m.cells) if (c.content.kind === 'slot' || c.content.kind === 'editor') return true;
  return false;
}

/** The row element's own class, attributes and style, and the width of the centre */
function writeShell<T>(rec: RowRec<T>, m: RowModel, cx: PatchContext<T>): void {
  const { el } = rec;
  const cls = m.cls.join(' ');
  if (rec.cls !== cls) {
    el.className = cls;
    rec.cls = cls;
  }
  const attrs: Record<string, string | null> = { role: 'row' };
  if (!cx.pinnedZone) attrs['aria-rowindex'] = String(m.ariaRowIndex);
  for (const k of Object.keys(m.attrs)) {
    if (cx.pinnedZone && k === 'data-ri') continue;
    attrs[k] = m.attrs[k] ?? null;
  }
  syncAttrs(el, attrs, rec.attrs);
  const style: Record<string, string> = {};
  for (const k of Object.keys(m.style)) {
    if (cx.pinnedZone && k === 'top') continue;
    const v = cssValue(k, m.style[k]);
    if (v !== null) style[k] = v;
  }
  syncStyle(el, style, rec.style);
  // The fast path keeps its own record of the top, height and width, which this write has changed
  rec.h = -1;
  rec.t = Number.NaN;
  rec.w = -1;
  const w = `${m.centerWidth}px`;
  if (rec.centerWidth !== w) {
    rec.center.style.width = w;
    rec.centerWidth = w;
  }
}

/** Takes away the hosts that no cell a framework draws is in any more */
export function dropSlotHosts(rec: { slotHosts: Map<string, HTMLElement> }, keep: ReadonlySet<HTMLElement>): void {
  for (const [key, h] of rec.slotHosts) {
    if (keep.has(h)) continue;
    h.remove();
    rec.slotHosts.delete(key);
  }
}

/** Keeps the row's `SlotRow` in step with the framework cells of the model, and tells the slot host what changed */
export function syncSlotRow<T>(rec: RowRec<T>, wanted: Map<string, { model: CellModel; kind: CellSlot<T>['kind']; host: HTMLElement }>, row: GridRow<T>, cx: PatchContext<T>): void {
  const slots = cx.slots;
  if (!slots) return;
  if (wanted.size === 0 && !rec.slotRow) return;
  let sr = rec.slotRow;
  const changed = new Set<string>();
  let fresh = false;
  if (!sr) {
    sr = new SlotRowImpl<T>(rec.slotId, rec.kind, make(cx.doc, 'div', 'cg-row-slots'));
    sr.host.style.display = 'contents';
    rec.slotRow = sr;
    fresh = true;
  }
  for (const [key, { model, kind, host }] of wanted) {
    const params = cx.paramsOf(row, rec.ri, model.ci);
    let have = sr.cells.get(key);
    if (!have) {
      sr.cells.set(key, { key, kind, model, params, host, paramsRev: 1, modelRev: 1 });
      changed.add(key);
      continue;
    }
    let touched = false;
    // A cell moves to another host when the cells before it were drawn or left out, as the run it is in changes
    if (have.host !== host) {
      have = { ...have, host, modelRev: have.modelRev + 1 };
      sr.cells.set(key, have);
      touched = true;
    }
    if (have.model.key !== model.key) {
      have.model = model;
      have.modelRev++;
      touched = true;
    }
    const p = have.params;
    if (p.row !== params.row || p.value !== params.value || p.formattedValue !== params.formattedValue || p.rowIndex !== params.rowIndex || p.colIndex !== params.colIndex || p.column !== params.column || p.context !== params.context) {
      have.params = params;
      have.paramsRev++;
      touched = true;
    }
    if (touched) changed.add(key);
  }
  for (const key of [...sr.cells.keys()]) {
    if (wanted.has(key)) continue;
    sr.cells.delete(key);
    changed.add(key);
  }
  dropSlotHosts(rec, new Set([...wanted.values()].map((w) => w.host)));
  if (cx.slotEpoch !== sr.epoch) {
    sr.epoch = cx.slotEpoch;
    for (const s of sr.cells.values()) {
      s.paramsRev++;
      changed.add(s.key);
    }
  }
  if (fresh) {
    sr.version++;
    slots.attachRow(sr);
  } else if (changed.size > 0) {
    sr.version++;
    slots.updateRow(sr, changed);
  }
}

const sameParams = (a: unknown, b: unknown): boolean => {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  const x = a as Record<string, unknown>;
  const y = b as Record<string, unknown>;
  const kx = Object.keys(x);
  if (kx.length !== Object.keys(y).length) return false;
  for (const k of kx) if (!Object.is(x[k], y[k])) return false;
  return true;
};

/**
 * The whole-row content the framework draws (a group label, a detail panel, a full-width row). It goes in its own host, which sits
 * where the model says, below the row's `lead`. The content is asked for again when its params changed.
 */
function syncRowSlot<T>(rec: RowRec<T>, m: RowModel, cx: PatchContext<T>): void {
  const slots = cx.slots;
  const want = m.body?.slot;
  let sr = rec.slotRow;
  if (!slots || (!want && !sr?.row)) return;
  let fresh = false;
  if (!sr) {
    sr = new SlotRowImpl<T>(rec.slotId, rec.kind, make(cx.doc, 'div', 'cg-row-slots'));
    sr.host.style.display = 'contents';
    rec.slotRow = sr;
    fresh = true;
  }
  let changed = false;
  if (want) {
    if (!sr.rowHost) {
      sr.rowHost = make(cx.doc, 'div', 'cg-row-slots');
      sr.rowHost.style.display = 'contents';
    }
    // Without a path the host is a child of the row itself, after everything else
    if (want.into) {
      let target: Node | undefined = rec.leadNodes[want.into[0]];
      for (const i of want.into.slice(1)) target = target?.childNodes[i];
      if (target && sr.rowHost.parentNode !== target) target.appendChild(sr.rowHost);
    }
    const have = sr.row;
    if (!have || have.kind !== want.kind || !sameParams(have.params, want.params) || cx.slotEpoch !== sr.epoch) {
      sr.row = { kind: want.kind as 'groupRow' | 'detail' | 'fullWidth' | 'caption', params: want.params, rev: (have?.rev ?? 0) + 1 };
      changed = true;
    }
  } else if (sr.row) {
    sr.row = undefined;
    sr.rowHost?.remove();
    changed = true;
  }
  if (cx.slotEpoch !== sr.epoch) sr.epoch = cx.slotEpoch;
  if (fresh) {
    sr.version++;
    slots.attachRow(sr);
  } else if (changed) {
    sr.version++;
    slots.updateRow(sr, new Set(['*row']));
  }
}

/**
 * The expand mark the app draws, in the button the model names. It goes in a host of its own, and is asked for again when its params
 * changed. The button is found again on every patch, because the cell may have made it again.
 */
function syncIconSlot<T>(rec: RowRec<T>, m: RowModel, cx: PatchContext<T>): void {
  const slots = cx.slots;
  const want = m.icon;
  let sr = rec.slotRow;
  if (!slots || (!want && !sr?.icon)) return;
  let fresh = false;
  if (!sr) {
    sr = new SlotRowImpl<T>(rec.slotId, rec.kind, make(cx.doc, 'div', 'cg-row-slots'));
    sr.host.style.display = 'contents';
    rec.slotRow = sr;
    fresh = true;
  }
  let changed = false;
  if (want) {
    if (!sr.iconHost) {
      sr.iconHost = make(cx.doc, 'div', 'cg-row-slots');
      sr.iconHost.style.display = 'contents';
    }
    let target: Node | undefined | null = want.cell !== undefined ? rec.cells.get(`c${want.cell}`)?.el ?? rec.el.querySelector(`[data-ci="${want.cell}"]`) : rec.leadNodes[want.into[0]];
    for (const i of want.cell !== undefined ? want.into : want.into.slice(1)) target = target?.childNodes[i];
    if (target && sr.iconHost.parentNode !== target) target.appendChild(sr.iconHost);
    const have = sr.icon;
    if (!have || !sameParams(have.params, want.params) || cx.slotEpoch !== sr.epoch) {
      sr.icon = { params: want.params, rev: (have?.rev ?? 0) + 1 };
      changed = true;
    }
  } else if (sr.icon) {
    sr.icon = undefined;
    sr.iconHost?.remove();
    changed = true;
  }
  if (cx.slotEpoch !== sr.epoch) sr.epoch = cx.slotEpoch;
  if (fresh) {
    sr.version++;
    slots.attachRow(sr);
  } else if (changed) {
    sr.version++;
    slots.updateRow(sr, new Set(['*row']));
  }
}

/** Hands the row's framework content back and removes its hosts */
export function releaseSlots<T>(rec: RowRec<T>, slots: BodySlotHost<T> | undefined): void {
  const sr = rec.slotRow;
  if (!sr) return;
  rec.slotRow = null;
  slots?.detachRow(sr);
  sr.host.remove();
  dropSlotHosts(rec, new Set());
  sr.rowHost?.remove();
  sr.iconHost?.remove();
}
