import React, { useRef } from 'react';
import type { CellRange } from '@cobalt-grid/core';
import { useIsomorphicLayoutEffect } from '../../hooks/useIsomorphicLayoutEffect.js';
import { normalizeRect } from './layout.js';
import { drawnScale } from '@cobalt-grid/core/internal';

/** How far the middle of a handle sits outside the corner of the selection, in screen pixels */
const OUT = 6;

interface TouchHandlesProps {
  /** The ranges selected. The last one gets the handles. */
  ranges: CellRange[];
  rtl: boolean;
}

/**
 * Round handles at two corners of the selection, to drag with a finger or a pen. They are drawn over the
 * body, outside any one cell, so a cell never clips them. `touchInput` reads `data-touch-handle` to drag them.
 * Each keeps the same size on screen at every zoom.
 */
export function TouchHandles({ ranges, rtl }: TouchHandlesProps) {
  const box = useRef<HTMLDivElement>(null);
  const startRef = useRef<HTMLSpanElement>(null);
  const endRef = useRef<HTMLSpanElement>(null);
  const range = ranges[ranges.length - 1];

  // The cells move whenever the grid draws, so the handles are put by their cells each time
  useIsomorphicLayoutEffect(() => {
    const host = box.current;
    const body = host?.parentElement;
    if (!host || !body) return;
    const scale = drawnScale(host);
    const frame = host.getBoundingClientRect();
    const dir = rtl ? -1 : 1;
    const place = (el: HTMLSpanElement | null, ri: number, ci: number, edge: 'start' | 'end') => {
      if (!el) return;
      const cell = body.querySelector<HTMLElement>(`[data-ri="${ri}"] [data-ci="${ci}"]`);
      if (!cell) {
        el.style.display = 'none';
        return;
      }
      const r = cell.getBoundingClientRect();
      const left = edge === 'start' ? (rtl ? r.right : r.left) : rtl ? r.left : r.right;
      const top = edge === 'start' ? r.top : r.bottom;
      const outward = (edge === 'start' ? -1 : 1) * dir;
      el.style.display = '';
      el.style.left = `${(left - frame.left + outward * OUT) / scale}px`;
      el.style.top = `${(top - frame.top + (edge === 'start' ? -OUT : OUT)) / scale}px`;
      el.style.transform = `translate(-50%, -50%) scale(${1 / scale})`;
    };
    if (!range) return;
    const n = normalizeRect(range);
    place(startRef.current, n.r0, n.c0, 'start');
    place(endRef.current, n.r1, n.c1, 'end');
  });

  if (!range) return null;
  return (
    <div ref={box} className="cg-touch-handles" aria-hidden="true">
      <span ref={startRef} className="cg-touch-handle" data-touch-handle="start" />
      <span ref={endRef} className="cg-touch-handle" data-touch-handle="end" />
    </div>
  );
}
