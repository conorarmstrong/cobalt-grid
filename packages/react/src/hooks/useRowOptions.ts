'use client';

import { useRef } from 'react';
import { useIsomorphicLayoutEffect } from './useIsomorphicLayoutEffect.js';
import { scrollTopToVirtual, virtualToScrollTop, type GridEngine, type GridRow, type SelectAllScope } from '@cobalt-grid/core';

export interface UseRowOptionsInput<T> {
  engine: GridEngine<T>;
  viewportRef: React.RefObject<HTMLDivElement | null>;
  getRowHeight?: (row: GridRow<T>) => number | undefined;
  rowSpacing?: number;
  selectionMode?: 'single' | 'multiple';
  isRowSelectable?: (row: GridRow<T>) => boolean;
  selectAllScope?: SelectAllScope;
  groupSelectsChildren?: boolean;
  maxSelectedRows?: number;
  maxSelectedCells?: number;
  /** The tallest the scrolling canvas may be */
  maxCanvas: number;
  getBodyHeight: () => number;
  onScrollTop: (top: number) => void;
}

/**
 * Hands the row options that can change after the first render to the engine: `getRowHeight`,
 * `rowSpacing`, `selectionMode`, `isRowSelectable`, `maxSelectedRows` and `maxSelectedCells`.
 * When a change moves the rows, the scroll position is set again so the row at the top of the view stays at the top.
 */
export function useRowOptions<T>(opts: UseRowOptionsInput<T>): void {
  const {
    engine,
    viewportRef,
    getRowHeight,
    rowSpacing,
    selectionMode,
    isRowSelectable,
    selectAllScope,
    groupSelectsChildren,
    maxSelectedRows,
    maxSelectedCells,
  } = opts;
  // An engine you own may have been set up with these options, so they are left alone until a prop is used
  const selectionUsed = useRef(false);
  const sizingUsed = useRef(false);
  if (
    selectionMode !== undefined ||
    isRowSelectable !== undefined ||
    selectAllScope !== undefined ||
    groupSelectsChildren !== undefined ||
    maxSelectedRows !== undefined ||
    maxSelectedCells !== undefined
  ) {
    selectionUsed.current = true;
  }
  if (getRowHeight !== undefined || rowSpacing !== undefined) sizingUsed.current = true;

  // A key the app never gave is left out, so an engine you own keeps its own setting. One given once and then taken away goes back to the default.
  const given = useRef(new Set<string>());
  useIsomorphicLayoutEffect(() => {
    if (!selectionUsed.current) return;
    const next = { selectionMode, isRowSelectable, selectAllScope, groupSelectsChildren, maxSelectedRows, maxSelectedCells };
    const out: Parameters<typeof engine.setSelectionOptions>[0] = {};
    for (const key of Object.keys(next) as Array<keyof typeof next>) {
      if (next[key] !== undefined) given.current.add(key);
      if (!given.current.has(key)) continue;
      (out as Record<string, unknown>)[key] =
        key === 'isRowSelectable' || key === 'maxSelectedRows' || key === 'maxSelectedCells'
          ? (next[key] ?? null)
          : next[key];
    }
    engine.setSelectionOptions(out);
  }, [engine, selectionMode, isRowSelectable, selectAllScope, groupSelectsChildren, maxSelectedRows, maxSelectedCells]);

  useIsomorphicLayoutEffect(() => {
    if (!sizingUsed.current) return;
    const spacing = Math.max(0, Math.round(rowSpacing ?? 0));
    const fn = getRowHeight ?? null;
    if (spacing === engine.getRowSpacing() && fn === engine.getRowHeightFn()) return;
    const el = viewportRef.current;
    const virt = engine.getVirtualizer();
    const count = engine.getState().visibleRows.length;
    const total = () => (count === 0 ? 0 : virt.getRowOffset(count - 1) + virt.getRowHeight(count - 1));
    const body = opts.getBodyHeight();
    let anchor = 0;
    let within = 0;
    const track = Boolean(el) && count > 0 && el!.scrollTop > 0;
    if (track) {
      const vTop = scrollTopToVirtual(el!.scrollTop, total(), body, opts.maxCanvas);
      anchor = virt.getRowIndexAtOffset(vTop);
      within = vTop - virt.getRowOffset(anchor);
    }
    engine.batch(() => {
      engine.setRowSpacing(spacing);
      engine.setRowHeightFn(fn);
    });
    if (track && el) {
      const target = virtualToScrollTop(virt.getRowOffset(anchor) + within, total(), body, opts.maxCanvas);
      if (Math.abs(target - el.scrollTop) >= 1) {
        el.scrollTop = target;
        opts.onScrollTop(el.scrollTop);
      }
    }
    // The input object is new on every render, and only the values above decide what to do
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [engine, getRowHeight, rowSpacing]);
}
