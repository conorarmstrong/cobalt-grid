/**
 * The framework-free view of the spike. It draws the React grid's markup (`.cg-viewport > .cg-header` and
 * `.cg-body > .cg-body-rows > .cg-row > .cg-center > .cg-cell`) so the same stylesheet applies.
 *
 * Plain cells are written straight to the DOM. A cell whose column wants framework content gets a slot: a host element
 * inside the cell, and a record the adapter turns into a portal.
 */
import { formatCellValue, getCellValue, type ColumnDef, type GridEngine, type GridRow } from '@cobalt-grid/core';
import { computeCenterColumnRange, computeColumnLayout, type ColumnLayout } from '../../../packages/react/src/components/grid/layout';

type Rec = Record<string, unknown>;

export interface Slot {
  key: string;
  host: HTMLElement;
  rowSlot: number;
  ci: number;
  params: { value: unknown; formattedValue: string; row: GridRow<Rec>; column: ColumnDef<Rec>; rowIndex: number; colIndex: number };
  /** Bumped on every rebind, so a memoised bridge component knows to render again */
  rev: number;
  /** The view frame that last bound it, for the commit timing probe */
  boundFrame: number;
  /** The adapter's cached element for this slot at `nodeRev`. The same object lets React skip the portal. */
  node?: unknown;
  nodeRev?: number;
  /** Where the cell sits, for a bridge that draws the cell element itself */
  width: number;
  left: number;
  /** Set by the adapter when the content is in the DOM, for the commit timing probe */
  renderedFrame: number;
}

export interface SlotHost {
  /**
   * `cell`: the view draws the cell element and a host inside it, one portal target per custom cell (the design as written).
   * `row`: the view draws one host for each row, and the adapter draws the cells of custom columns inside it.
   */
  mode: 'cell' | 'row';
  wants(col: ColumnDef<Rec>): boolean;
  attach(slot: Slot): void;
  update(slot: Slot): void;
  detach(slot: Slot): void;
  /** End of the frame: the adapter publishes what changed */
  flush(): void;
}

interface CellRec {
  el: HTMLElement;
  text: Text | null;
  last: string;
  slot: Slot | null;
}

interface RowRec {
  el: HTMLElement;
  center: HTMLElement;
  /** Row mode: the one portal target of the row, made when the first custom cell arrives */
  slotHost: HTMLElement | null;
  slots: Map<number, Slot>;
  ri: number;
  cells: Map<number, CellRec>;
  free: CellRec[];
  /** First and last column drawn */
  cs: number;
  ce: number;
}

export interface ViewOptions {
  engine: GridEngine<Rec>;
  rowHeight: number;
  slots?: SlotHost;
  /** Called once per frame after the rows are patched and the slots are flushed */
  onFrame?: (frame: number) => void;
}

const HEADER_HEIGHT = 40;

export interface GridView {
  destroy(): void;
  /** Paint now if dirty */
  flush(): void;
  stats(): { rows: number; cells: number; frame: number };
}

export function createGridView(host: HTMLElement, opts: ViewOptions): GridView {
  const { engine, rowHeight } = opts;
  const virtualizer = engine.getVirtualizer();
  const state = engine.getState();
  const layout: ColumnLayout<Rec> = computeColumnLayout(state as never, 100, false, false) as ColumnLayout<Rec>;
  const columns = layout.columns as ColumnDef<Rec>[];
  const rows = state.visibleRows as GridRow<Rec>[];
  const wantsSlot = columns.map((c) => Boolean(opts.slots?.wants(c)));

  host.setAttribute('role', 'grid');
  host.setAttribute('aria-colcount', String(columns.length));
  host.setAttribute('aria-rowcount', String(rows.length + 1));

  // header
  const header = document.createElement('div');
  header.className = 'cg-header';
  header.setAttribute('role', 'rowgroup');
  header.style.width = `${layout.totalWidth}px`;
  const headerRow = document.createElement('div');
  headerRow.className = 'cg-header-row';
  headerRow.setAttribute('role', 'row');
  headerRow.setAttribute('aria-rowindex', '1');
  const headerCenter = document.createElement('div');
  headerCenter.className = 'cg-center';
  headerCenter.style.width = `${layout.centerWidth}px`;
  headerRow.appendChild(headerCenter);
  header.appendChild(headerRow);

  // body
  const body = document.createElement('div');
  body.className = 'cg-body';
  body.setAttribute('role', 'rowgroup');
  const canvas = rows.length === 0 ? 0 : virtualizer.getRowOffset(rows.length - 1) + virtualizer.getRowHeight(rows.length - 1);
  body.style.height = `${canvas}px`;
  body.style.width = `${layout.totalWidth}px`;
  const bodyRows = document.createElement('div');
  bodyRows.className = 'cg-body-rows';
  body.appendChild(bodyRows);
  host.append(header, body);

  const pool = new Map<number, RowRec>();
  const headerCells = new Map<number, HTMLElement>();
  let poolSize = 0;
  let hcs = -1;
  let hce = -1;
  let frame = 0;
  let raf = 0;
  let dirty = true;
  let destroyed = false;
  let slotSeq = 0;

  function makeCell(ci: number, rr: RowRec): CellRec {
    const free = rr.free.pop();
    const el = free?.el ?? document.createElement('div');
    if (!free) {
      el.setAttribute('role', 'gridcell');
      el.className = 'cg-cell cg-cell-center-zone';
    }
    el.setAttribute('aria-colindex', String(ci + 1));
    el.setAttribute('data-ci', String(ci));
    el.style.width = `${layout.widths[ci]}px`;
    el.style.insetInlineStart = `${layout.centerOffsets[ci]}px`;
    const rec: CellRec = { el, text: null, last: '', slot: null };
    if (wantsSlot[ci]) {
      el.replaceChildren();
      const hostEl = document.createElement('span');
      hostEl.className = 'cg-cell-content';
      hostEl.style.display = 'contents';
      el.appendChild(hostEl);
      rec.slot = { key: `s${++slotSeq}`, host: hostEl, rowSlot: -1, ci, params: null as never, rev: 0, boundFrame: 0, width: layout.widths[ci], left: layout.centerOffsets[ci], renderedFrame: 0 };
    } else {
      if (!free || !free.text) {
        el.replaceChildren();
        const span = document.createElement('span');
        span.className = 'cg-cell-text';
        rec.text = document.createTextNode('');
        span.appendChild(rec.text);
        el.appendChild(span);
      } else {
        rec.text = free.text;
        rec.last = '';
        rec.text.data = '';
        if (!el.firstChild) {
          const span = document.createElement('span');
          span.className = 'cg-cell-text';
          span.appendChild(rec.text);
          el.appendChild(span);
        }
      }
    }
    rr.center.appendChild(el);
    return rec;
  }

  function releaseCell(rr: RowRec, ci: number, rec: CellRec): void {
    rec.el.remove();
    if (rec.slot) opts.slots?.detach(rec.slot);
    else rr.free.push(rec);
  }

  function bindCells(rr: RowRec, slotId: number, row: GridRow<Rec>, ri: number, cs: number, ce: number): void {
    const rowMode = opts.slots?.mode === 'row';
    // columns that left the window
    if (rr.cells.size) {
      for (const [ci, rec] of rr.cells) {
        if (ci < cs || ci >= ce) {
          rr.cells.delete(ci);
          releaseCell(rr, ci, rec);
        }
      }
    }
    if (rr.slots.size) {
      for (const [ci, s] of rr.slots) {
        if (ci < cs || ci >= ce) {
          rr.slots.delete(ci);
          opts.slots!.detach(s);
        }
      }
    }
    for (let ci = cs; ci < ce; ci++) {
      const col = columns[ci];
      const value = getCellValue(row, col);
      const formatted = formatCellValue(value, row, col);
      if (rowMode && wantsSlot[ci]) {
        let s = rr.slots.get(ci);
        const fresh = !s;
        if (!s) {
          if (!rr.slotHost) {
            rr.slotHost = document.createElement('div');
            rr.slotHost.className = 'cg-slot-host';
            rr.slotHost.style.display = 'contents';
            rr.center.appendChild(rr.slotHost);
          }
          s = { key: `c${ci}`, host: rr.slotHost, rowSlot: slotId, ci, params: null as never, rev: 0, boundFrame: 0, width: layout.widths[ci], left: layout.centerOffsets[ci], renderedFrame: 0 };
          rr.slots.set(ci, s);
        }
        s.params = { value, formattedValue: formatted, row, column: col, rowIndex: ri, colIndex: ci };
        s.rev++;
        s.boundFrame = frame;
        if (fresh) opts.slots!.attach(s);
        else opts.slots!.update(s);
        continue;
      }
      let rec = rr.cells.get(ci);
      if (!rec) {
        rec = makeCell(ci, rr);
        rr.cells.set(ci, rec);
        if (rec.slot) rec.slot.rowSlot = slotId;
      }
      if (rec.slot) {
        const s = rec.slot;
        const fresh = s.params === null;
        s.params = { value, formattedValue: formatted, row, column: col, rowIndex: ri, colIndex: ci };
        s.rev++;
        s.boundFrame = frame;
        if (fresh) opts.slots!.attach(s);
        else opts.slots!.update(s);
      } else if (rec.last !== formatted) {
        rec.text!.data = formatted;
        rec.last = formatted;
      }
    }
    rr.cs = cs;
    rr.ce = ce;
  }

  function bindRow(rr: RowRec, slotId: number, ri: number, cs: number, ce: number): void {
    const row = rows[ri];
    const el = rr.el;
    el.style.top = `${virtualizer.getRowOffset(ri)}px`;
    el.setAttribute('aria-rowindex', String(ri + 2));
    el.setAttribute('data-ri', String(ri));
    const cls = ri % 2 === 0 ? 'cg-row cg-row-even' : 'cg-row cg-row-odd';
    if (el.className !== cls) el.className = cls;
    rr.ri = ri;
    bindCells(rr, slotId, row, ri, cs, ce);
  }

  function makeRow(): RowRec {
    const el = document.createElement('div');
    el.setAttribute('role', 'row');
    el.style.height = `${rowHeight}px`;
    el.style.width = `${layout.totalWidth}px`;
    const center = document.createElement('div');
    center.className = 'cg-center';
    center.style.width = `${layout.centerWidth}px`;
    el.appendChild(center);
    bodyRows.appendChild(el);
    return { el, center, slotHost: null, slots: new Map(), ri: -1, cells: new Map(), free: [], cs: -1, ce: -1 };
  }

  function paintHeader(cs: number, ce: number): void {
    if (cs === hcs && ce === hce) return;
    for (const [ci, el] of headerCells) {
      if (ci < cs || ci >= ce) {
        el.remove();
        headerCells.delete(ci);
      }
    }
    for (let ci = cs; ci < ce; ci++) {
      if (headerCells.has(ci)) continue;
      const el = document.createElement('div');
      el.setAttribute('role', 'columnheader');
      el.setAttribute('aria-colindex', String(ci + 1));
      el.setAttribute('aria-sort', 'none');
      el.className = 'cg-header-cell cg-cell-center-zone';
      el.style.width = `${layout.widths[ci]}px`;
      el.style.insetInlineStart = `${layout.centerOffsets[ci]}px`;
      el.setAttribute('data-col-key', columns[ci].key);
      const label = document.createElement('span');
      label.className = 'cg-header-label';
      label.textContent = columns[ci].title ?? columns[ci].key;
      el.appendChild(label);
      headerCenter.appendChild(el);
      headerCells.set(ci, el);
    }
    hcs = cs;
    hce = ce;
  }

  function paint(): void {
    raf = 0;
    if (destroyed) return;
    const t0 = performance.now();
    dirty = false;
    frame++;
    const width = host.clientWidth || 960;
    const height = host.clientHeight || 420;
    const top = host.scrollTop;
    const left = Math.abs(host.scrollLeft);
    const bodyH = Math.max(1, height - HEADER_HEIGHT);
    const vp = virtualizer.computeViewport(top, 0, bodyH, width);
    const start = vp.rowRange.startIndex;
    const end = Math.min(rows.length - 1, vp.rowRange.endIndex);
    const [cs, ce] = computeCenterColumnRange(layout, left, width);
    paintHeader(cs, ce);

    const need = end - start + 1;
    if (need > poolSize) poolSize = need + 8;
    for (let ri = start; ri <= end; ri++) {
      const slotId = ri % poolSize;
      let rr = pool.get(slotId);
      if (!rr) {
        rr = makeRow();
        pool.set(slotId, rr);
      }
      if (!rr.el.isConnected) bodyRows.appendChild(rr.el);
      if (rr.ri !== ri) bindRow(rr, slotId, ri, cs, ce);
      else if (rr.cs !== cs || rr.ce !== ce) bindCells(rr, slotId, rows[ri], ri, cs, ce);
    }
    // Pool rows outside the window leave the DOM and keep their cells, ready to be bound again
    for (const rr of pool.values()) if (rr.ri < start || rr.ri > end) rr.el.remove();
    const t1 = performance.now();
    opts.slots?.flush();
    const w = window as unknown as { __paintMs?: number[] };
    (w.__paintMs ??= []).push(t1 - t0, performance.now() - t1);
    opts.onFrame?.(frame);
  }

  const schedule = (): void => {
    dirty = true;
    if (!raf) raf = requestAnimationFrame(paint);
  };
  const onScroll = (): void => schedule();
  host.addEventListener('scroll', onScroll, { passive: true });
  const ro = new ResizeObserver(schedule);
  ro.observe(host);
  // The first frame is synchronous, as the adapter's layout effect needs the DOM to be current
  paint();

  return {
    destroy() {
      destroyed = true;
      host.removeEventListener('scroll', onScroll);
      ro.disconnect();
      if (raf) cancelAnimationFrame(raf);
      for (const rr of pool.values()) {
        for (const rec of rr.cells.values()) if (rec.slot) opts.slots?.detach(rec.slot);
        for (const sl of rr.slots.values()) opts.slots?.detach(sl);
      }
      host.replaceChildren();
      pool.clear();
    },
    flush() {
      if (dirty) paint();
    },
    stats() {
      let cells = 0;
      for (const rr of pool.values()) cells += rr.cells.size + rr.slots.size;
      return { rows: pool.size, cells, frame };
    },
  };
}
