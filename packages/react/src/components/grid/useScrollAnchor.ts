import { useRef, type RefObject } from 'react';
import { useIsomorphicLayoutEffect } from '../../hooks/useIsomorphicLayoutEffect.js';
import type { GridState, GridVirtualizer } from '@cobalt-grid/core';

interface Anchor {
  id: string | number;
  /** How far the viewport top sits below the top edge of the anchor row. */
  delta: number;
  sortModel: unknown;
  filters: unknown;
  compound: unknown;
  search: unknown;
  pagination: unknown;
}

/** Index of the row that holds the pixel offset, by binary search on row offsets. */
function rowAt(virt: { getRowOffset(i: number): number }, count: number, offset: number): number {
  let lo = 0;
  let hi = count - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >>> 1;
    if (virt.getRowOffset(mid) <= offset) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/**
 * Hold the viewport on the same row when rows are inserted or removed above it. The
 * row at the top of the viewport is remembered by id. When the row list changes, the
 * scroll position moves by however far that row moved, so it stays where it is on
 * screen.
 *
 * It does nothing at the very top of the grid, when the sort, filters, search or page
 * changed, when the anchor row is gone, or when the canvas is scaled for a very tall
 * grid. In those cases the scroll position is left alone.
 */
export function useScrollAnchor<T>(
  viewportRef: RefObject<HTMLElement | null>,
  virt: GridVirtualizer<T>,
  state: GridState<T>,
  scaled: boolean,
  /** Changes when the live view replaces the static markup, which is a new scrolling element */
  live?: unknown
): void {
  const anchorRef = useRef<Anchor | null>(null);
  const { visibleRows: rows, sortModel, filters, compoundFilter, quickSearch, pagination } = state;

  useIsomorphicLayoutEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const record = () => {
      const count = rows.length;
      if (count === 0 || scaled) {
        anchorRef.current = null;
        return;
      }
      const top = el.scrollTop;
      const idx = rowAt(virt, count, top);
      // A server-side row that has not arrived is a hole: there is nothing to hold on to
      if (!rows[idx]) {
        anchorRef.current = null;
        return;
      }
      anchorRef.current = {
        id: rows[idx].id,
        delta: top - virt.getRowOffset(idx),
        sortModel,
        filters,
        compound: compoundFilter,
        search: quickSearch,
        pagination,
      };
    };

    const prev = anchorRef.current;
    if (
      prev &&
      !scaled &&
      el.scrollTop > 0 &&
      prev.sortModel === sortModel &&
      prev.filters === filters &&
      prev.compound === compoundFilter &&
      prev.search === quickSearch &&
      prev.pagination === pagination
    ) {
      const idx = rows.findIndex((r) => r?.id === prev.id);
      if (idx >= 0) {
        const want = virt.getRowOffset(idx) + prev.delta;
        if (Math.abs(want - el.scrollTop) >= 1) el.scrollTop = want;
      }
    }
    record();

    el.addEventListener('scroll', record, { passive: true });
    return () => el.removeEventListener('scroll', record);
  }, [viewportRef, virt, rows, sortModel, filters, compoundFilter, quickSearch, pagination, scaled, live]);
}
