import { useEffect, useRef } from 'react';
import type { GridVirtualizer } from '@cobalt-grid/core';
import type { ViewportSnapshot } from '@cobalt-grid/dom/internal';
import type { ColumnLayout } from './layout.js';

/** Where the sheet is scrolled to, in pixels of the sheet. In a scaled grid of very many rows this is not the scroll bar's own position. */
export interface ScrollPosition {
  top: number;
  left: number;
}

/** What `onBodyScroll` carries */
export interface BodyScrollParams extends ScrollPosition {
  /** Which way the sheet moved since the last event, or `null` when that axis did not move */
  direction: { vertical: 'up' | 'down' | null; horizontal: 'start' | 'end' | null };
}

/** The rows and columns that can be seen. Indexes are into `visibleRows` and `visibleColumns`. A row or column only partly in view counts. */
export interface ViewportChangedParams {
  firstRow: number;
  lastRow: number;
  firstColumn: number;
  lastColumn: number;
}

export interface ScrollEventHandlers {
  /** The sheet scrolled, from the user or the API. At most one call a frame. */
  onBodyScroll?: (params: BodyScrollParams) => void;
  /** The rows or columns in view changed */
  onViewportChanged?: (params: ViewportChangedParams) => void;
  /** Rows were drawn for the first time. Fires once, with the number of rows. */
  onFirstDataRendered?: (params: { rowCount: number }) => void;
}

interface Options<T> extends ScrollEventHandlers {
  virtualizer: GridVirtualizer<T>;
  layout: ColumnLayout<T>;
  /** The scroll position in sheet pixels, as the grid has drawn it */
  top: number;
  left: number;
  bodyHeight: number;
  viewportWidth: number;
  rowCount: number;
  /** Server-side rows that are still loading do not count as data */
  loading: boolean;
}

/** The columns in view, by index into the visible columns */
export function visibleColumnRange<T>(layout: ColumnLayout<T>, left: number, viewportWidth: number): [number, number] {
  const total = layout.columns.length;
  if (total === 0) return [-1, -1];
  const first = layout.leftCount;
  const end = layout.centerEnd;
  const visible = Math.max(0, viewportWidth - layout.leading - layout.leftWidth - layout.rightWidth - layout.trailing);
  let lo = first;
  let hi = Math.max(first, end - 1);
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (layout.centerOffsets[mid] + layout.widths[mid] <= left) lo = mid + 1;
    else hi = mid;
  }
  let last = lo;
  while (last + 1 < end && layout.centerOffsets[last + 1] < left + visible) last++;
  const centerFirst = end > first ? lo : -1;
  const centerLast = end > first ? last : -1;
  return [
    layout.leftCount > 0 || centerFirst < 0 ? 0 : centerFirst,
    layout.centerEnd < total || centerLast < 0 ? total - 1 : centerLast,
  ];
}

/**
 * Tells the app about scrolling, the rows in view and the first draw. It works from the position the
 * grid has already drawn, so it adds no listener and no work per frame beyond one comparison.
 */
export function useScrollEvents<T>(o: Options<T>) {
  const ref = useRef(o);
  ref.current = o;
  const active = Boolean(o.onBodyScroll || o.onViewportChanged);

  const lastPos = useRef<ScrollPosition | null>(null);
  useEffect(() => {
    const cur = ref.current;
    const prev = lastPos.current;
    lastPos.current = { top: cur.top, left: cur.left };
    if (!prev || !cur.onBodyScroll) return;
    if (prev.top === cur.top && prev.left === cur.left) return;
    cur.onBodyScroll({
      top: cur.top,
      left: cur.left,
      direction: {
        vertical: cur.top === prev.top ? null : cur.top > prev.top ? 'down' : 'up',
        horizontal: cur.left === prev.left ? null : cur.left > prev.left ? 'end' : 'start',
      },
    });
  }, [o.top, o.left]);

  const lastView = useRef('');
  useEffect(() => {
    if (!active) return;
    const cur = ref.current;
    if (!cur.onViewportChanged || cur.rowCount === 0) return;
    const body = Math.max(1, cur.bodyHeight);
    const firstRow = cur.virtualizer.getRowIndexAtOffset(cur.top);
    const lastRow = Math.max(firstRow, cur.virtualizer.getRowIndexAtOffset(cur.top + body - 1));
    const [firstColumn, lastColumn] = visibleColumnRange(cur.layout, cur.left, cur.viewportWidth);
    const key = `${firstRow}:${lastRow}:${firstColumn}:${lastColumn}`;
    if (key === lastView.current) return;
    lastView.current = key;
    cur.onViewportChanged({ firstRow, lastRow, firstColumn, lastColumn });
  });

  const drawn = useRef(false);
  useEffect(() => {
    if (drawn.current || o.rowCount === 0 || o.loading) return;
    drawn.current = true;
    ref.current.onFirstDataRendered?.({ rowCount: o.rowCount });
  }, [o.rowCount, o.loading]);
}

/**
 * The same three events, for the shared body, which keeps the scroll position in the view and not in state. The returned function
 * takes the view's snapshot after each frame. The first frame only sets the baseline, as `useScrollEvents` reports the first
 * viewport and the first draw itself.
 */
export function createDomScrollEvents<T>() {
  let last: ScrollPosition | null = null;
  let lastView = '';
  return (v: ViewportSnapshot, o: { virtualizer: GridVirtualizer<T>; layout: ColumnLayout<T>; rowCount: number; handlers: ScrollEventHandlers }): void => {
    const top = v.scale.virtualTop;
    const left = v.scrollLeft;
    const prev = last;
    last = { top, left };
    if (prev && (prev.top !== top || prev.left !== left)) {
      o.handlers.onBodyScroll?.({
        top,
        left,
        direction: {
          vertical: top === prev.top ? null : top > prev.top ? 'down' : 'up',
          horizontal: left === prev.left ? null : left > prev.left ? 'end' : 'start',
        },
      });
    }
    if (o.rowCount === 0) return;
    const firstRow = o.virtualizer.getRowIndexAtOffset(top);
    const lastRow = Math.max(firstRow, o.virtualizer.getRowIndexAtOffset(top + Math.max(1, v.bodyHeight) - 1));
    const [firstColumn, lastColumn] = visibleColumnRange(o.layout, left, v.width);
    const key = `${firstRow}:${lastRow}:${firstColumn}:${lastColumn}`;
    const first = lastView === '';
    if (key === lastView) return;
    lastView = key;
    if (!first) o.handlers.onViewportChanged?.({ firstRow, lastRow, firstColumn, lastColumn });
  };
}
