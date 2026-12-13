import { formatCellValue, getCellValue, type CellAddress, type ColumnDef, type GridRow } from '@cobalt-grid/core';
import type { CellModel } from '../contracts/model.js';
import type { CellSlot } from '../contracts/slots.js';
import type { ViewOptions } from '../contracts/view.js';
import type { ColumnLayout } from '../layout.js';
import { px } from '../model/header-zone.js';
import { make, syncOrdered, syncStyle } from './dom-util.js';
import { late } from '../late.js';
import type { PatchContext } from './row-patch.js';
import { MAX_FREE_CELLS, slotRuns, type RowRec } from './row-rec.js';

/**
 * A text cell written without a model. A grid that scrolls draws a window of rows again on every frame, and for a plain cell
 * the model costs more than the cell: the classes, attributes and style of a column do not change from row to row, and only the
 * text does. The fast path keeps the parts that belong to the column, and writes the text and the state classes of each bind.
 * Its output is the output of the model path, which `view.test.ts` and the DOM contract snapshots hold it to.
 */
export interface FastCell {
  readonly el: HTMLElement;
  readonly node: Text;
  /** The text last written */
  text: string;
  /** The layout and column the static parts were written for */
  layout: unknown;
  ci: number;
  /** The classes of the column, which the state classes follow */
  base: string;
  /** The class string last written */
  cls: string;
  active: boolean;
  gen: number;
}

export interface Rect {
  r0: number;
  r1: number;
  c0: number;
  c1: number;
}

/** What one frame fixes for every row the fast path writes */
export interface FastFrame<T> {
  layout: ColumnLayout<T>;
  options: ViewOptions<T>;
  colStart: number;
  colEnd: number;
  rects: Rect[];
  active: CellAddress | null;
  editing: CellAddress | null;
  selected: ReadonlySet<string | number>;
  /** The first row number, `aria-rowindex` of row 0 */
  ariaBase: number;
  /** Columns whose cells the fast path may write. The others go through the model. */
  fast: boolean[];
  /** The row the fill handle sits in, or -1 */
  fillRow: number;
  fillCol: number;
  /** The model of one data cell, for the columns the fast path leaves out */
  modelCell(row: GridRow<T>, ri: number, ci: number): CellModel;
  /** The model of the utility cells of a row */
  utility(row: GridRow<T>, ri: number): CellModel[];
  /** Set when a cell was left out because the model path has not loaded, so the view asks for it */
  slowWanted?: boolean;
}

const templates = new WeakMap<Document, HTMLElement>();

/** A cell with its text node, cloned from a prototype: cloning is quicker than making the nodes one by one, and a window has thousands of cells */
function makeFast(doc: Document): FastCell {
  let proto = templates.get(doc);
  if (!proto) {
    proto = make(doc, 'div', undefined, { role: 'gridcell' });
    const span = make(doc, 'span', 'cg-cell-text');
    span.appendChild(doc.createTextNode(''));
    proto.appendChild(span);
    templates.set(doc, proto);
  }
  const el = proto.cloneNode(true) as HTMLElement;
  const node = el.firstChild!.firstChild as Text;
  return { el, node, text: '', layout: null, ci: -1, base: '', cls: '', active: false, gen: 0 };
}

/** The parts of a cell that belong to its column: classes, width, inset, index and the test id */
function writeStatic<T>(c: FastCell, f: FastFrame<T>, ci: number, col: ColumnDef<T>, align: string): void {
  const { layout, options } = f;
  const left = ci < layout.leftCount;
  const right = ci >= layout.centerEnd;
  let base = 'cg-cell';
  const el = c.el;
  const fresh = c.layout === null;
  const w = px(layout.widths[ci]);
  if (left) {
    base += ` cg-pinned-left${ci === layout.leftCount - 1 ? ' cg-pinned-left-last' : ''}`;
    if (fresh) el.style.cssText = `width: ${w}; inset-inline-start: ${px(layout.stickyLeft[ci])};`;
    else {
      el.style.width = w;
      el.style.removeProperty('inset-inline-end');
      el.style.setProperty('inset-inline-start', px(layout.stickyLeft[ci]));
    }
  } else if (right) {
    base += ` cg-pinned-right${ci === layout.centerEnd ? ' cg-pinned-right-first' : ''}`;
    if (fresh) el.style.cssText = `width: ${w}; inset-inline-end: ${px(layout.stickyRight[ci])};`;
    else {
      el.style.width = w;
      el.style.removeProperty('inset-inline-start');
      el.style.setProperty('inset-inline-end', px(layout.stickyRight[ci]));
    }
  } else {
    base += ' cg-cell-center-zone';
    if (fresh) el.style.cssText = `width: ${w}; inset-inline-start: ${px(layout.centerOffsets[ci])};`;
    else {
      el.style.width = w;
      el.style.removeProperty('inset-inline-end');
      el.style.setProperty('inset-inline-start', px(layout.centerOffsets[ci]));
    }
  }
  if (align === 'right') base += ' cg-cell-right';
  else if (align === 'center') base += ' cg-cell-center';
  c.base = base;
  c.cls = '';
  c.ci = ci;
  c.layout = layout;
  el.setAttribute('aria-colindex', String(ci + 1));
  el.setAttribute('data-ci', String(ci));
  if (options.testIds) el.setAttribute('data-col-key', col.key);
  else if (!fresh) el.removeAttribute('data-col-key');
}

/** The attributes the fast path writes to a row, which it keeps when the model path wrote the row last */
const FAST_ATTRS = new Set(['role', 'aria-rowindex', 'data-ri', 'data-row-id', 'aria-selected']);

/**
 * Binds a plain data row to its element without building its model. The cells of columns the frame marks as fast are written
 * directly. Cells that need a model (framework content, an editor, a box, the fill handle) and the utility cells go through
 * `patchCell` and the slot rows, as the model path writes them.
 */
export function bindFastRow<T>(rec: RowRec<T>, row: GridRow<T>, ri: number, f: FastFrame<T>, cx: PatchContext<T>, top: number, height: number, alignOf: (col: ColumnDef<T>) => string): void {
  const { layout, options } = f;
  const { el } = rec;
  const selected = f.selected.has(row.id);

  // ---- the row element
  const cls = ri % 2 === 0 ? (selected ? 'cg-row cg-row-even cg-row-selected' : 'cg-row cg-row-even') : selected ? 'cg-row cg-row-odd cg-row-selected' : 'cg-row cg-row-odd';
  if (rec.cls !== cls) {
    el.className = cls;
    rec.cls = cls;
  }
  const A = rec.attrs;
  if (rec.model !== null) {
    // The model path wrote this row last. What only it writes is taken off, and the fast path's records start again.
    for (const k of Object.keys(A)) {
      if (FAST_ATTRS.has(k)) continue;
      if (A[k] !== null) el.removeAttribute(k);
      delete A[k];
    }
    syncStyle(el, {}, rec.style);
    rec.h = -1;
    rec.t = Number.NaN;
    rec.w = -1;
  }
  const aria = String(ri + f.ariaBase);
  if (A['aria-rowindex'] !== aria) {
    el.setAttribute('aria-rowindex', aria);
    A['aria-rowindex'] = aria;
  }
  const dri = String(ri);
  if (A['data-ri'] !== dri) {
    el.setAttribute('data-ri', dri);
    A['data-ri'] = dri;
  }
  if (A.role !== 'row') {
    el.setAttribute('role', 'row');
    A.role = 'row';
  }
  if (options.testIds) {
    const id = String(row.id);
    if (A['data-row-id'] !== id) {
      el.setAttribute('data-row-id', id);
      A['data-row-id'] = id;
    }
  } else if (A['data-row-id']) {
    el.removeAttribute('data-row-id');
    A['data-row-id'] = null;
  }
  if (layout.selectsRows) {
    const sel = String(selected);
    if (A['aria-selected'] !== sel) {
      el.setAttribute('aria-selected', sel);
      A['aria-selected'] = sel;
    }
  } else if (A['aria-selected']) {
    el.removeAttribute('aria-selected');
    A['aria-selected'] = null;
  }
  if (rec.h !== height) {
    el.style.height = `${height}px`;
    rec.h = height;
  }
  if (rec.t !== top) {
    el.style.top = `${top}px`;
    rec.t = top;
  }
  if (rec.w !== layout.totalWidth) {
    el.style.width = `${layout.totalWidth}px`;
    rec.w = layout.totalWidth;
  }
  const cw = `${layout.centerWidth}px`;
  if (rec.centerWidth !== cw) {
    rec.center.style.width = cw;
    rec.centerWidth = cw;
  }

  // ---- the cells
  const gen = ++rec.gen;
  const lead: HTMLElement[] = [];
  const left: HTMLElement[] = [];
  const centre: HTMLElement[] = [];
  const right: HTMLElement[] = [];
  const trail: HTMLElement[] = [];
  const wanted = cx.slots ? new Map<string, { model: CellModel; kind: CellSlot<T>['kind']; host: HTMLElement }>() : new Map<string, { model: CellModel; kind: CellSlot<T>['kind']; host: HTMLElement }>();

  const runs = slotRuns(rec, cx.doc);
  const model = (m: CellModel, utility: boolean) => {
    const key = utility ? `u${m.utility}` : `c${m.ci}`;
    const into = m.zone === 'left' ? (utility ? lead : left) : m.zone === 'right' ? (utility ? trail : right) : centre;
    if (m.content.kind === 'slot') {
      wanted.set(key, { model: m, kind: 'cell', host: runs.slot(into, key) });
      return;
    }
    if (m.content.kind === 'editor' && cx.editorSlot(m.ci)) {
      wanted.set(`editor:${m.colKey}`, { model: m, kind: 'editor', host: runs.slot(into, `editor:${m.colKey}`) });
      return;
    }
    runs.plain();
    let cr = rec.cells.get(key);
    if (!cr) {
      cr = rec.free.pop() ?? late.slow!.createCellRec(cx.doc);
      cr.model = null;
      rec.cells.set(key, cr);
    }
    cr.gen = gen;
    late.slow!.patchCell(cr, m);
    into.push(cr.el);
  };

  const rects = f.rects;
  let rowRects = rects;
  if (rects.length > 0) rowRects = rects.filter((r) => ri >= r.r0 && ri <= r.r1);
  const act = f.active;
  const activeCol = act !== null && act.rowIndex === ri ? act.colIndex : -1;
  const editing = f.editing;
  const editCol = editing !== null && editing.rowIndex === ri ? editing.colIndex : -1;
  const fillCol = f.fillRow === ri ? f.fillCol : -1;
  const getValue = options.cellValue;

  const cell = (ci: number) => {
    const col = layout.columns[ci];
    if (!f.fast[ci] || ci === editCol || ci === fillCol || (editCol >= 0 && options.rowEdit?.(row, col) === true)) {
      // The model path keeps this column's cell, so a fast cell of the same column is given up
      const was = rec.fast.get(ci);
      if (was) {
        rec.fast.delete(ci);
        if (rec.freeFast.length < MAX_FREE_CELLS) rec.freeFast.push(was);
      }
      // The model path is a part that loads when a grid needs it. The cell is drawn when it is in.
      if (late.slow) model(f.modelCell(row, ri, ci), false);
      else f.slowWanted = true;
      return;
    }
    let c = rec.fast.get(ci);
    if (!c) {
      const had = rec.cells.get(`c${ci}`);
      if (had) {
        rec.cells.delete(`c${ci}`);
        if (rec.free.length < MAX_FREE_CELLS) rec.free.push(had);
      }
      c = rec.freeFast.pop() ?? makeFast(cx.doc);
      c.layout = null;
      if (c.active) {
        c.el.removeAttribute('id');
        c.el.removeAttribute('aria-selected');
        c.active = false;
      }
      rec.fast.set(ci, c);
    }
    c.gen = gen;
    if (c.layout !== layout || c.ci !== ci) writeStatic(c, f, ci, col, alignOf(col));
    const value = getValue ? getValue(ri, ci) : getCellValue(row, col);
    const text = formatCellValue(value, row, col);
    if (c.text !== text) {
      c.node.data = text;
      c.text = text;
    }
    let state = c.base;
    for (let k = 0; k < rowRects.length; k++) {
      const r = rowRects[k];
      if (ci < r.c0 || ci > r.c1) continue;
      state += ' cg-cell-in-range';
      if (ri === r.r0) state += ' cg-range-top';
      if (ri === r.r1) state += ' cg-range-bottom';
      if (ci === r.c0) state += ' cg-range-left';
      if (ci === r.c1) state += ' cg-range-right';
    }
    const isActive = ci === activeCol;
    if (isActive) state += ' cg-cell-active';
    if (c.cls !== state) {
      c.el.className = state;
      c.cls = state;
    }
    if (isActive !== c.active) {
      if (isActive) {
        c.el.setAttribute('id', `${options.gridId}-active`);
        c.el.setAttribute('aria-selected', 'true');
      } else {
        c.el.removeAttribute('id');
        c.el.removeAttribute('aria-selected');
      }
      c.active = isActive;
    }
    runs.plain();
    (ci < layout.leftCount ? left : ci >= layout.centerEnd ? right : centre).push(c.el);
  };

  if (layout.leading + layout.trailing > 0) {
    if (late.slow) for (const m of f.utility(row, ri)) model(m, true);
    else f.slowWanted = true;
  }
  for (let ci = 0; ci < layout.leftCount; ci++) cell(ci);
  for (let ci = f.colStart; ci < f.colEnd; ci++) cell(ci);
  for (let ci = layout.centerEnd; ci < layout.columns.length; ci++) cell(ci);

  for (const [key, cr] of rec.cells) {
    if (cr.gen === gen) continue;
    rec.cells.delete(key);
    if (rec.free.length < MAX_FREE_CELLS) rec.free.push(cr);
  }
  for (const [ci, c] of rec.fast) {
    if (c.gen === gen) continue;
    rec.fast.delete(ci);
    if (rec.freeFast.length < MAX_FREE_CELLS) rec.freeFast.push(c);
  }
  late.slow?.syncSlotRow(rec, wanted, row, cx);
  const rowKids: HTMLElement[] = lead.length + trail.length + left.length + right.length === 0 ? [rec.center] : [...lead, ...left, rec.center, ...right, ...trail];
  syncOrdered(rec.center, centre);
  syncOrdered(rec.el, rowKids);
  rec.model = null as never;
  rec.written = true;
}
