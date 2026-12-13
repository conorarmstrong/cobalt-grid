import React, { useCallback, useEffect, useRef, useState } from 'react';
import { drawnScale } from '@cobalt-grid/core/internal';
import type { ColumnDef, GridRow } from '@cobalt-grid/core';
import { useIsomorphicLayoutEffect } from '../../hooks/useIsomorphicLayoutEffect.js';
import type { GridOverlay } from './overlayTypes.js';

// What `overlaysPart` in `lazyParts.ts` loads, the first time a grid is given `overlays`.

interface Place {
  left: number;
  top: number;
  width: number;
  height: number;
  header: boolean;
}

const same = (a: Place | undefined, b: Place | undefined): boolean =>
  a === b || (!!a && !!b && a.left === b.left && a.top === b.top && a.width === b.width && a.height === b.height && a.header === b.header);

/**
 * Draws each overlay against the cells it names. It reads where the cells are on screen, so it needs no
 * help from sorting, filtering or resizing: it measures again after every draw and on scroll.
 */
export function AnchoredOverlays<T>({ overlays, rows, columns }: { overlays: GridOverlay[]; rows: GridRow<T>[]; columns: ColumnDef<T>[] }) {
  const host = useRef<HTMLDivElement>(null);
  const [places, setPlaces] = useState<Map<string, Place>>(new Map());
  const latest = useRef({ overlays, rows, columns });
  latest.current = { overlays, rows, columns };

  const measure = useCallback(() => {
    const el = host.current;
    const viewport = el?.parentElement;
    if (!el || !viewport) return;
    const { overlays: list, rows: rs, columns: cs } = latest.current;
    const scale = drawnScale(el);
    const frame = el.getBoundingClientRect();
    const rowAt = new Map<string, number>();
    rs.forEach((r, i) => rowAt.set(String(r.id), i));
    const colAt = new Map<string, number>();
    cs.forEach((c, i) => colAt.set(c.key, i));
    const rowEls = new Map<number, HTMLElement>();
    for (const r of viewport.querySelectorAll<HTMLElement>('.cg-body .cg-row[data-ri]')) rowEls.set(Number(r.dataset.ri), r);
    const next = new Map<string, Place>();
    const put = (id: string, left: number, top: number, right: number, bottom: number, header: boolean) =>
      next.set(id, { left: (left - frame.left) / scale, top: (top - frame.top) / scale, width: (right - left) / scale, height: (bottom - top) / scale, header });
    for (const o of list) {
      const a = o.anchor;
      if (a.type === 'header') {
        const cell = [...viewport.querySelectorAll<HTMLElement>('.cg-header-cell[data-col-key]')].find((h) => h.dataset.colKey === a.colKey);
        if (!cell) continue;
        const r = cell.getBoundingClientRect();
        put(o.id, r.left, r.top, r.right, r.bottom, true);
        continue;
      }
      const from = a.type === 'cell' ? a : a.from;
      const to = a.type === 'cell' ? a : a.to;
      const r0 = rowAt.get(String(from.rowId));
      const r1 = rowAt.get(String(to.rowId));
      const c0 = colAt.get(from.colKey);
      const c1 = colAt.get(to.colKey);
      if (r0 === undefined || r1 === undefined || c0 === undefined || c1 === undefined) continue;
      const [ra, rb] = [Math.min(r0, r1), Math.max(r0, r1)];
      const [ca, cb] = [Math.min(c0, c1), Math.max(c0, c1)];
      // A range partly off screen is drawn over the part that is drawn
      const drawn = [...rowEls.keys()].filter((n) => n >= ra && n <= rb);
      if (drawn.length === 0) continue;
      const top = rowEls.get(Math.min(...drawn)) as HTMLElement;
      const bottom = rowEls.get(Math.max(...drawn)) as HTMLElement;
      const cells = [...top.querySelectorAll<HTMLElement>('[data-ci]')].filter((c) => Number(c.dataset.ci) >= ca && Number(c.dataset.ci) <= cb);
      if (cells.length === 0) continue;
      const first = cells[0].getBoundingClientRect();
      const last = cells[cells.length - 1].getBoundingClientRect();
      const topRect = top.getBoundingClientRect();
      put(o.id, Math.min(first.left, last.left), topRect.top, Math.max(first.right, last.right), bottom.getBoundingClientRect().bottom, false);
    }
    setPlaces((prev) => {
      if (prev.size === next.size && [...next].every(([k, v]) => same(prev.get(k), v))) return prev;
      return next;
    });
  }, []);

  // After every draw: sorting, filtering, resizing and moving columns all draw again
  useIsomorphicLayoutEffect(measure);

  // A scroll moves the pinned columns and the header against the content
  useEffect(() => {
    const viewport = host.current?.parentElement;
    if (!viewport) return;
    let frame = 0;
    const again = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    viewport.addEventListener('scroll', again, { passive: true });
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(again);
    observer?.observe(viewport);
    window.addEventListener('resize', again);
    return () => {
      cancelAnimationFrame(frame);
      viewport.removeEventListener('scroll', again);
      observer?.disconnect();
      window.removeEventListener('resize', again);
    };
  }, [measure]);

  // Keys, copy and paste in an overlay are its own, not the grid's
  const own = (e: React.SyntheticEvent) => e.stopPropagation();

  return (
    <div ref={host} className="cg-overlay-anchors" style={{ position: 'absolute', top: 0, left: 0, width: 0, height: 0, overflow: 'visible' }}>
      {overlays.map((o) => {
        const p = places.get(o.id);
        if (!p) return null;
        const placement = o.placement ?? 'cover';
        const box: React.CSSProperties =
          placement === 'cover'
            ? { left: p.left, top: p.top, width: p.width, height: p.height }
            : placement === 'below'
              ? { left: p.left, top: p.top + p.height, minWidth: p.width }
              : { left: p.left, top: p.top, minWidth: p.width, transform: 'translateY(-100%)' };
        return (
          <div
            key={o.id}
            className={o.className ? `cg-overlay-anchor ${o.className}` : 'cg-overlay-anchor'}
            data-overlay-id={o.id}
            style={{
              // Under the header for cells, so a cell scrolled beneath it is covered; over it for the header's own
              zIndex: p.header ? 21 : 19,
              ...o.style,
              position: 'absolute',
              boxSizing: 'border-box',
              ...box,
            }}
            onKeyDown={own}
            onKeyUp={own}
            onCopy={own}
            onCut={own}
            onPaste={own}
          >
            {typeof o.content === 'function' ? o.content({ width: p.width, height: p.height }) : o.content}
          </div>
        );
      })}
    </div>
  );
}
