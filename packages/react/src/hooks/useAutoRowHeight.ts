'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useIsomorphicLayoutEffect } from './useIsomorphicLayoutEffect.js';
import {
  RowHeightCache,
  isAutoHeightColumn,
  rowValueSignature,
  scrollTopToVirtual,
  virtualToScrollTop,
  type ColumnDef,
  type ColumnKey,
  type GridEngine,
  type GridRow,
} from '@cobalt-grid/core';
import { drawnScale } from '@cobalt-grid/core/internal';

export interface RowMeasureContext<T> {
  row: GridRow<T>;
  rowIndex: number;
  /** The columns that take part in automatic height */
  columns: ColumnDef<T>[];
}

/**
 * Measures one rendered row. Returns the height each auto-height column needs, in pixels,
 * or null when nothing could be measured. Tests inject their own, because jsdom has no layout.
 */
export type RowMeasurer<T> = (rowEl: HTMLElement, ctx: RowMeasureContext<T>) => Map<ColumnKey, number> | null;

/** The default measurer: reads the wrapped content of each auto-height cell in the row. */
export function measureRowFromDom<T>(rowEl: HTMLElement, ctx: RowMeasureContext<T>): Map<ColumnKey, number> | null {
  const keys = new Set<string>(ctx.columns.map((c) => c.key));
  const out = new Map<ColumnKey, number>();
  const view = rowEl.ownerDocument.defaultView;
  const scale = drawnScale(rowEl);
  const border = view ? parseFloat(view.getComputedStyle(rowEl).borderBottomWidth) || 0 : 0;
  rowEl.querySelectorAll<HTMLElement>('[data-ck]').forEach((cell) => {
    const key = cell.getAttribute('data-ck');
    if (!key || !keys.has(key) || cell.classList.contains('cg-cell-spanned')) return;
    const content = cell.querySelector<HTMLElement>('.cg-cell-text') ?? cell.firstElementChild;
    if (!content) return;
    const cs = view?.getComputedStyle(cell);
    const pad = cs ? (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0) : 0;
    out.set(key, content.getBoundingClientRect().height / scale + pad + border);
  });
  return out.size > 0 ? out : null;
}

export interface UseAutoRowHeightOptions<T> {
  engine: GridEngine<T>;
  rows: GridRow<T>[];
  /** Visible columns and their pixel widths, in the same order */
  columns: ColumnDef<T>[];
  widths: number[];
  /** The grid option `autoHeight` */
  gridAutoHeight: boolean;
  defaultRowHeight: number;
  viewportRef: React.RefObject<HTMLDivElement | null>;
  /** Changes when the live view replaces the static markup, which is a new scrolling element */
  live?: unknown;
  measure?: RowMeasurer<T>;
  /** The tallest the scrolling canvas may be */
  maxCanvas: number;
  /** Height of the body area, read at measuring time */
  getBodyHeight: () => number;
  /** Called after the hook moves the scroll position to keep the visible rows still */
  onScrollTop: (top: number) => void;
  /** The cache of measured heights. Pass one that outlives the hook to keep the heights when the hook is mounted again. By default the hook makes its own. */
  cache?: RowHeightCache;
}

export interface AutoRowHeight {
  enabled: boolean;
  /** Changes whenever measured heights change. Use it as a memo dependency. */
  version: number;
  /** Set during render to a string that changes when the rendered row window changes */
  windowKeyRef: React.MutableRefObject<string>;
}

/**
 * Automatic row height. Rows with a wrapping auto-height column are measured after render,
 * the heights go to the engine's virtualiser, and the scroll position is anchored so rows
 * measured above the viewport do not move what the user is looking at. When no column opts
 * in, nothing is installed and the uniform-height fast path is untouched.
 */
export function useAutoRowHeight<T>(opts: UseAutoRowHeightOptions<T>): AutoRowHeight {
  const { engine, rows, columns, widths, gridAutoHeight, defaultRowHeight, viewportRef } = opts;

  const autoColumns = useMemo(
    () => columns.filter((c) => isAutoHeightColumn(c, gridAutoHeight)),
    [columns, gridAutoHeight]
  );
  const enabled = autoColumns.length > 0;

  const cacheRef = useRef<RowHeightCache | null>(opts.cache ?? null);
  if (!cacheRef.current) cacheRef.current = new RowHeightCache();
  const cache = cacheRef.current;

  const [version, setVersion] = useState(0);
  const [fontTick, setFontTick] = useState(0);
  const [font, setFont] = useState('');
  const windowKeyRef = useRef('');
  const latest = useRef(opts);
  latest.current = opts;
  const autoColumnsRef = useRef(autoColumns);
  autoColumnsRef.current = autoColumns;
  const lastPass = useRef({ key: '', rows: null as GridRow<T>[] | null });
  const observer = useRef<ResizeObserver | null>(null);
  const frame = useRef(0);
  const passRef = useRef<() => void>(() => undefined);

  const layoutSignature = useMemo(() => {
    let sig = `${defaultRowHeight}|${font}|${fontTick}`;
    columns.forEach((c, i) => {
      if (autoColumns.includes(c)) sig += `|${c.key}:${widths[i]}`;
    });
    return sig;
  }, [columns, autoColumns, widths, defaultRowHeight, font, fontTick]);

  // Install the resolver, or remove it so the uniform fast path is back
  useIsomorphicLayoutEffect(() => {
    if (!enabled) {
      engine.setRowHeightResolver(null);
      return;
    }
    // The hook anchors the scroll position itself; the browser must not do it a second time
    const scroller = viewportRef.current;
    if (scroller) scroller.style.overflowAnchor = 'none';
    engine.setRowHeightResolver((row) => (row.kind === 'group' || row.kind === 'detail' ? undefined : cache.get(row.id)));
    return () => {
      engine.setRowHeightResolver(null);
      if (scroller) scroller.style.overflowAnchor = '';
    };
  }, [engine, enabled, cache, viewportRef, opts.live]);

  // Font changes make every measurement stale
  useEffect(() => {
    if (!enabled) return;
    const el = viewportRef.current;
    if (el && typeof getComputedStyle === 'function') setFont(getComputedStyle(el).font);
    const fonts = typeof document !== 'undefined' ? document.fonts : undefined;
    if (!fonts || typeof fonts.addEventListener !== 'function') return;
    const bump = () => setFontTick((n) => n + 1);
    fonts.addEventListener('loadingdone', bump);
    return () => fonts.removeEventListener('loadingdone', bump);
  }, [enabled, viewportRef, opts.live]);

  passRef.current = () => {
    const o = latest.current;
    const el = o.viewportRef.current;
    if (!el || !enabled) return;
    const measure = o.measure ?? measureRowFromDom;
    const cols = autoColumnsRef.current;
    const pending: Array<{ row: GridRow<T>; heights: Map<ColumnKey, number>; sig: string }> = [];
    el.querySelectorAll<HTMLElement>('.cg-body .cg-row[data-ri]').forEach((rowEl) => {
      const rowIndex = Number(rowEl.getAttribute('data-ri'));
      const row = o.rows[rowIndex];
      if (!row || row.kind === 'group' || row.kind === 'detail' || engine.getFixedRowHeight(row) !== undefined) return;
      const heights = measure(rowEl, { row, rowIndex, columns: cols });
      if (heights && heights.size > 0) pending.push({ row, heights, sig: rowValueSignature(row, cols) });
    });
    if (pending.length === 0) return;

    const virt = engine.getVirtualizer();
    const count = o.rows.length;
    const totalNow = () => (count === 0 ? 0 : virt.getRowOffset(count - 1) + virt.getRowHeight(count - 1));
    const body = o.getBodyHeight();
    const before = totalNow();
    const vTop = scrollTopToVirtual(el.scrollTop, before, body, o.maxCanvas);
    const anchor = virt.getRowIndexAtOffset(vTop);
    const within = vTop - virt.getRowOffset(anchor);

    let changed = false;
    for (const p of pending) {
      if (cache.record(p.row.id, p.heights, p.sig, o.defaultRowHeight)) changed = true;
    }
    if (!changed) return;
    engine.refreshRowHeights();

    const target = virtualToScrollTop(virt.getRowOffset(anchor) + within, totalNow(), body, o.maxCanvas);
    if (Math.abs(target - el.scrollTop) >= 1) {
      el.scrollTop = target;
      o.onScrollTop(el.scrollTop);
    }
    setVersion((v) => v + 1);
  };

  useIsomorphicLayoutEffect(() => {
    cache.setLayoutSignature(layoutSignature);
  }, [cache, layoutSignature]);

  // After each commit that changes the rows on screen, measure them and watch them for resizes
  useIsomorphicLayoutEffect(() => {
    if (!enabled) return;
    const key = `${windowKeyRef.current}|${layoutSignature}|${engine.getState().dataVersion}`;
    const last = lastPass.current;
    if (last.key === key && last.rows === rows) return;
    lastPass.current = { key, rows };
    passRef.current();

    if (typeof ResizeObserver === 'undefined') return;
    const el = viewportRef.current;
    if (!el) return;
    if (!observer.current) {
      observer.current = new ResizeObserver(() => {
        if (frame.current) return;
        frame.current = requestAnimationFrame(() => {
          frame.current = 0;
          passRef.current();
        });
      });
    }
    observer.current.disconnect();
    el.querySelectorAll('.cg-body .cg-row[data-ri] [data-ck]').forEach((cell) => {
      const target = cell.querySelector('.cg-cell-text') ?? cell.firstElementChild;
      if (target) observer.current?.observe(target);
    });
  });

  useEffect(
    () => () => {
      observer.current?.disconnect();
      observer.current = null;
      cancelAnimationFrame(frame.current);
    },
    []
  );

  return { enabled, version, windowKeyRef };
}
