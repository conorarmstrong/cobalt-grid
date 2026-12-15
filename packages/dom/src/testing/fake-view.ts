import type { ColumnKey, GridEngine, RowId } from '@cobalt-grid/core';
import type { CellHit, DirtyMask, GridView, PointOptions, ViewDom, ViewportSnapshot } from '../contracts/view.js';
import { computeRowScale } from '../layout.js';
import { hitFromTarget } from '../events.js';

export interface FakeLayout {
  rowHeight: number;
  /** Width of each visible column, in column order */
  widths: number[];
  /** How many of the first columns are pinned at the start edge */
  pinnedLeft?: number;
  width: number;
  height: number;
  /** Height of the header above the body. Default 0. */
  headerHeight?: number;
  zoom?: number;
  dir?: 'ltr' | 'rtl';
}

export type FakeView<T> = GridView<T> & {
  /** Every call that changes the view, in order, as `name(args)` */
  calls: string[];
  /** The scroll offsets, which `scrollBy` moves and `scrollToCell` sets */
  scroll: { top: number; left: number };
  /** The node a hit refers to, made on first use with the `data-ri` and `data-ci` the real rows carry */
  nodes: Map<string, HTMLElement>;
};

/**
 * A view for tests of editors, gestures and features, with the real hit testing and none of the painting. `cellAt` is the same walk
 * the real view uses. `pointToCell` and `cellRect` are layout maths over the fixed layout: pinned columns stay at the start edge,
 * the centre scrolls, RTL mirrors the x axis and zoom scales both.
 */
export function fakeView<T>(engine: GridEngine<T>, layout: FakeLayout): FakeView<T> {
  const calls: string[] = [];
  const scroll = { top: 0, left: 0 };
  const nodes = new Map<string, HTMLElement>();
  const doc = document;
  const zoom = layout.zoom ?? 1;
  const rtl = layout.dir === 'rtl';
  const head = layout.headerHeight ?? 0;
  const pinned = Math.min(layout.pinnedLeft ?? 0, layout.widths.length);
  const pinnedWidth = layout.widths.slice(0, pinned).reduce((a, b) => a + b, 0);
  const total = layout.widths.reduce((a, b) => a + b, 0);
  const offsets: number[] = [];
  let acc = 0;
  for (const w of layout.widths) {
    offsets.push(acc);
    acc += w;
  }
  const node = (key: string, attrs: Record<string, string>): HTMLElement => {
    let n = nodes.get(key);
    if (!n) {
      n = doc.createElement('div');
      for (const k of Object.keys(attrs)) n.setAttribute(k, attrs[k]);
      nodes.set(key, n);
    }
    return n;
  };
  const rows = () => engine.getState().visibleRows;
  const virt = () => engine.getVirtualizer();
  const root = doc.createElement('div');
  const dom: ViewDom = {
    viewport: root,
    header: doc.createElement('div'),
    headerHost: doc.createElement('div'),
    body: doc.createElement('div'),
    bottom: doc.createElement('div'),
    bottomHost: doc.createElement('div'),
    headerExtraHost: doc.createElement('div'),
    afterHost: doc.createElement('div'),
    rows: doc.createElement('div'),
    bodyLayer: doc.createElement('div'),
    viewportLayer: doc.createElement('div'),
    popupLayer: () => root,
  };
  const colKey = (ci: number): ColumnKey | null => engine.getState().visibleColumns[ci]?.key ?? null;
  const bodyHeight = () => layout.height - head;
  const scale = () => computeRowScale(rows().length ? virt().getRowOffset(rows().length - 1) + virt().getRowHeight(rows().length - 1) : 0, bodyHeight(), scroll.top, zoom);

  const hitAt = (ri: number, ci: number, part: CellHit['part'] = 'cell'): CellHit | null => {
    const row = rows()[ri];
    if (!row || ci < 0 || ci >= layout.widths.length) return null;
    const rowEl = node(`r${ri}`, { 'data-ri': String(ri), class: 'cg-row' });
    return { zone: 'body', ri, ci, rowId: row.id, colKey: colKey(ci), part, cellEl: node(`c${ri}:${ci}`, { 'data-ci': String(ci) }), rowEl };
  };

  const view: FakeView<T> = {
    calls,
    scroll,
    nodes,
    update: (next) => void calls.push(`update(${Object.keys(next).join(',')})`),
    dispatch: (type) => {
      calls.push(`dispatch(${type})`);
      return false;
    },
    flush: () => void calls.push('flush()'),
    hold: (fn) => fn(),
    viewport(): ViewportSnapshot {
      const sc = scale();
      return {
        scrollTop: scroll.top,
        scrollLeft: scroll.left,
        width: layout.width,
        height: layout.height,
        bodyHeight: bodyHeight(),
        headerHeight: head,
        bottomHeight: 0,
        rowStart: Math.max(0, virt().getRowIndexAtOffset(sc.virtualTop)),
        rowEnd: Math.min(rows().length - 1, virt().getRowIndexAtOffset(sc.virtualTop + bodyHeight())),
        colStart: pinned,
        colEnd: layout.widths.length,
        scale: sc,
        zoom,
        dir: layout.dir ?? 'ltr',
        frame: 0,
      };
    },
    subscribeViewport: () => () => undefined,

    // Nodes a test builds by hand need not sit inside the view's host, so the walk runs from the document for them
    cellAt: (target: EventTarget | null) =>
      hitFromTarget(target, target instanceof Node && dom.viewport.contains(target) ? dom.viewport : doc.documentElement, { rowId: (_z, ri): RowId | undefined => rows()[ri]?.id, colKey }),
    pointToCell(clientX: number, clientY: number, opts: PointOptions = {}): CellHit | null {
      // The x axis, from the start edge. RTL mirrors it, and zoom scales client pixels to layout pixels.
      const x0 = (rtl ? layout.width - clientX : clientX) / zoom;
      const y0 = clientY / zoom - head;
      const maxRi = rows().length - 1;
      const maxCi = layout.widths.length - 1;
      if (maxRi < 0 || maxCi < 0) return null;
      const inX = x0 >= 0 && x0 < layout.width / zoom;
      const inY = y0 >= 0 && y0 < bodyHeight() / zoom;
      if (!opts.clamp && (!inX || !inY)) return null;
      const y = Math.min(Math.max(y0, 0), bodyHeight() - 1);
      const ri = Math.min(maxRi, Math.max(0, virt().getRowIndexAtOffset(y + scroll.top)));
      // Pinned columns sit at the start edge. Past them, the centre moves with the scroll.
      const x = Math.min(Math.max(x0, 0), layout.width - 1);
      let ci: number;
      if (x < pinnedWidth) ci = offsets.findIndex((o, i) => i < pinned && x < o + layout.widths[i]);
      else {
        const at = x - pinnedWidth + scroll.left + pinnedWidth;
        ci = offsets.findIndex((o, i) => i >= pinned && at >= o && at < o + layout.widths[i]);
        if (ci < 0) ci = at >= total ? maxCi : pinned;
      }
      return hitAt(ri, ci);
    },
    cellRect(ri, ci) {
      if (ri < 0 || ri >= rows().length || ci < 0 || ci >= layout.widths.length) return null;
      const left = ci < pinned ? offsets[ci] : offsets[ci] - scroll.left;
      const x = rtl ? layout.width - (left + layout.widths[ci]) * zoom : left * zoom;
      return new DOMRect(x, (head + virt().getRowOffset(ri) - scroll.top) * zoom, layout.widths[ci] * zoom, virt().getRowHeight(ri) * zoom);
    },
    getCellEl: (ri, ci) => hitAt(ri, ci)?.cellEl ?? null,
    getRowEl: (ri) => hitAt(ri, 0)?.rowEl ?? null,

    scrollToCell(ri, ci, align = 'nearest') {
      calls.push(`scrollToCell(${ri},${ci},${align})`);
      const top = virt().getRowOffset(ri);
      const h = virt().getRowHeight(ri);
      if (align === 'start') scroll.top = top;
      else if (align === 'end') scroll.top = top + h - bodyHeight();
      else if (align === 'center') scroll.top = top + h / 2 - bodyHeight() / 2;
      else if (top < scroll.top) scroll.top = top;
      else if (top + h > scroll.top + bodyHeight()) scroll.top = top + h - bodyHeight();
      scroll.top = Math.max(0, scroll.top);
      if (ci >= pinned) {
        const left = offsets[ci] - pinnedWidth;
        const w = layout.widths[ci];
        const room = layout.width - pinnedWidth;
        if (left < scroll.left) scroll.left = left;
        else if (left + w > scroll.left + room) scroll.left = left + w - room;
        scroll.left = Math.max(0, scroll.left);
      }
    },
    scrollBy(dx, dy) {
      calls.push(`scrollBy(${dx},${dy})`);
      scroll.left = Math.max(0, scroll.left + dx);
      scroll.top = Math.max(0, scroll.top + dy);
    },
    keepAlive(rowId, reason) {
      calls.push(`keepAlive(${String(rowId)},${reason})`);
      return () => void calls.push(`release(${String(rowId)},${reason})`);
    },
    invalidate: (mask: DirtyMask, rowIds) => void calls.push(`invalidate(${mask}${rowIds ? `,${[...rowIds].join('|')}` : ''})`),
    dom,
    destroy: () => void calls.push('destroy()'),
  };

  return view;
}
