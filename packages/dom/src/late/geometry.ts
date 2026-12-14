import type { GridEngine } from '@cobalt-grid/core';
import { drawnScale, toLogicalScrollLeft, toNativeScrollLeft } from '@cobalt-grid/core/internal';
import type { CellHit, PointOptions, ViewOptions } from '../contracts/view.js';
import { late } from '../late.js';
import type { RowRec } from '../patch/row-rec.js';
import type { Geometry } from '../view.js';

/** What the geometry calls need of the view, read when a call is made */
export interface GeoCtx<T> {
  host: HTMLElement;
  engine: GridEngine<T>;
  geo: Geometry<T> | null;
  bound: ReadonlyArray<RowRec<T>>;
  /** The frozen rows, drawn in a block of their own, and how many and how tall they are */
  boundFrozen: ReadonlyArray<RowRec<T>>;
  frozenCount: number;
  frozenHeight: number;
  /** The sticky group rows and totals, which are drawn over the rows and take no room of their own */
  stickyOf?: ViewOptions<T>['stickyOf'];
  /** The body, which a hit with no row element reports */
  bodyEl: HTMLElement;
  rtl: boolean;
  cellElOf(rec: RowRec<T>, ci: number): HTMLElement | null;
}

/** Where a column starts, from the start edge of the viewport, and its width */
function columnSpan<T>(g: Geometry<T>, ci: number): { start: number; width: number } {
  const { layout } = g;
  if (ci < layout.leftCount) return { start: layout.stickyLeft[ci], width: layout.widths[ci] };
  if (ci >= layout.centerEnd) return { start: g.width - layout.stickyRight[ci] - layout.widths[ci], width: layout.widths[ci] };
  return { start: layout.leading + layout.leftWidth + layout.centerOffsets[ci] - g.scrollLeft, width: layout.widths[ci] };
}

function columnAt<T>(g: Geometry<T>, x: number, clamp: boolean): number {
  const { layout } = g;
  const n = layout.columns.length;
  if (n === 0) return -1;
  const leftEdge = layout.leading + layout.leftWidth;
  const rightEdge = g.width - layout.rightWidth - layout.trailing;
  if (x < leftEdge && layout.leftCount > 0) {
    for (let ci = 0; ci < layout.leftCount; ci++) if (x < layout.stickyLeft[ci] + layout.widths[ci]) return ci;
    return layout.leftCount - 1;
  }
  if (x >= rightEdge && layout.centerEnd < n) {
    for (let ci = layout.centerEnd; ci < n; ci++) if (x >= g.width - layout.stickyRight[ci] - layout.widths[ci]) return ci;
    return n - 1;
  }
  if (layout.centerEnd <= layout.leftCount) return clamp ? (x < leftEdge ? 0 : n - 1) : -1;
  const at = x - leftEdge + g.scrollLeft;
  let lo = layout.leftCount;
  let hi = layout.centerEnd - 1;
  if (at <= layout.centerOffsets[lo]) return lo;
  while (lo < hi) {
    const mid = (lo + hi + 1) >>> 1;
    if (layout.centerOffsets[mid] <= at) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

function hitAt<T>(c: GeoCtx<T>, ri: number, ci: number, zone: CellHit['zone']): CellHit | null {
  const row = c.engine.getState().visibleRows[ri];
  if (!row) return null;
  const rec = c.bound.find((r) => r.ri === ri) ?? c.boundFrozen.find((r) => r.ri === ri);
  const cellEl = rec ? c.cellElOf(rec, ci) : null;
  return { zone, ri, ci, rowId: row.id, colKey: c.engine.getState().visibleColumns[ci]?.key ?? null, part: 'cell', cellEl, rowEl: rec?.el ?? c.bodyEl };
}

function pointToCell<T>(c: GeoCtx<T>, clientX: number, clientY: number, o: PointOptions = {}): CellHit | null {
  const g = c.geo;
  if (!g) return null;
  const state = c.engine.getState();
  const rowCount = state.visibleRows.length;
  if (rowCount === 0 || g.layout.columns.length === 0) return null;
  const rect = c.host.getBoundingClientRect();
  const z = drawnScale(c.host);
  const x0 = (c.rtl ? rect.right - clientX : clientX - rect.left) / z;
  const y0 = (clientY - rect.top) / z - g.headerHeight;
  const inside = x0 >= 0 && x0 < g.width && y0 >= 0 && y0 < g.bodyHeight;
  if (!o.clamp && !inside) return null;
  const y = Math.min(Math.max(y0, 0), Math.max(0, g.bodyHeight - 1));
  const ri = Math.min(rowCount - 1, Math.max(0, c.engine.getVirtualizer().getRowIndexAtOffset(y < c.frozenHeight ? y : g.scale.virtualTop + y)));
  const x = Math.min(Math.max(x0, 0), g.width - 1);
  const ci = columnAt(g, x, Boolean(o.clamp));
  if (ci < 0) return null;
  return hitAt(c, ri, ci, 'body');
}

function cellRect<T>(c: GeoCtx<T>, ri: number, ci: number): DOMRect | null {
  const g = c.geo;
  if (!g) return null;
  const virt = c.engine.getVirtualizer();
  if (ri < 0 || ri >= c.engine.getState().visibleRows.length || ci < 0 || ci >= g.layout.columns.length) return null;
  const rect = c.host.getBoundingClientRect();
  const z = drawnScale(c.host);
  const { start, width } = columnSpan(g, ci);
  const x = c.rtl ? rect.right - (start + width) * z : rect.left + start * z;
  const y = rect.top + (g.headerHeight + virt.getRowOffset(ri) - (ri < c.frozenCount ? 0 : g.scale.virtualTop)) * z;
  return new DOMRect(x, y, width * z, virt.getRowHeight(ri) * z);
}

/** Scrolls the host. The view draws the next frame. */
function scrollToCell<T>(c: GeoCtx<T>, ri: number, ci: number, align: 'nearest' | 'start' | 'center' | 'end'): void {
  const g = c.geo;
  if (!g) return;
  const { host } = c;
  const virt = c.engine.getVirtualizer();
  const count = c.engine.getState().visibleRows.length;
  // A frozen row is always in view, and the rows below it start under the frozen block
  const fh = c.frozenHeight;
  if (ri >= c.frozenCount && ri < count) {
    const offset = virt.getRowOffset(ri);
    const sz = virt.getRowHeight(ri);
    const cur = g.scale.scaled ? g.scale.virtualTop : host.scrollTop;
    // The sticky rows cover the rows under them. With the row put first or last in view, they are the ones it sits under.
    const stack = (top: number) => c.stickyOf?.(top, g.bodyHeight, fh);
    const headH = stack(offset - fh)?.topHeight ?? 0;
    const footH = stack(offset + sz - g.bodyHeight)?.bottomHeight ?? 0;
    const here = stack(cur);
    let target: number | null = null;
    if (align === 'start') target = offset - fh - headH;
    else if (align === 'end') target = offset + sz - g.bodyHeight + footH;
    else if (align === 'center') target = offset + sz / 2 - (fh + headH) - (g.bodyHeight - footH - fh - headH) / 2;
    else if (offset - fh - (here?.topHeight ?? 0) < cur) target = offset - fh - headH;
    else if (offset + sz > cur + g.bodyHeight - (here?.bottomHeight ?? 0)) target = offset + sz - g.bodyHeight + footH;
    if (target !== null) host.scrollTop = g.scale.scaled ? Math.max(0, target) / g.scale.ratio : Math.max(0, target);
  }
  const lay = g.layout;
  if (ci >= lay.leftCount && ci < lay.centerEnd) {
    const x0 = lay.centerOffsets[ci];
    const x1 = x0 + lay.widths[ci];
    const visible = Math.max(0, g.width - lay.leading - lay.leftWidth - lay.rightWidth - lay.trailing);
    const current = toLogicalScrollLeft(host.scrollLeft, c.rtl, host);
    let next: number | null = null;
    if (align === 'start') next = x0;
    else if (align === 'end') next = x1 - visible;
    else if (align === 'center') next = x0 + (x1 - x0) / 2 - visible / 2;
    else if (x0 < current) next = x0;
    else if (x1 > current + visible) next = x1 - visible;
    if (next !== null) host.scrollLeft = toNativeScrollLeft(Math.max(0, next), c.rtl, host);
  }
}

function scrollBy<T>(c: GeoCtx<T>, dx: number, dy: number): void {
  const g = c.geo;
  if (!g) return;
  const { host } = c;
  if (dy) host.scrollTop += dy / (g.scale.scaled ? g.scale.ratio : 1);
  // The steps are towards the screen's left and right. Right to left, the end of the sheet is on the left.
  if (dx) host.scrollLeft = toNativeScrollLeft(Math.max(0, toLogicalScrollLeft(host.scrollLeft, c.rtl, host) + (c.rtl ? -dx : dx)), c.rtl, host);
}

/** Hit testing by point, the rect of a cell, and the scroll calls: the parts of the view's API that take a cell or a point */
export const geometry = { pointToCell, cellRect, scrollToCell, scrollBy };
export type GeometryPath = typeof geometry;

late.geometry = geometry;
