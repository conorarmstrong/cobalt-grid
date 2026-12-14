import React, { useRef } from 'react';
import type { CellRange } from '@cobalt-grid/core';
import { useIsomorphicLayoutEffect } from '../../hooks/useIsomorphicLayoutEffect.js';
import { placeTouchHandles } from '@cobalt-grid/dom/touch';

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
    if (box.current && range) placeTouchHandles(box.current, startRef.current, endRef.current, range, rtl);
  });

  if (!range) return null;
  return (
    <div ref={box} className="cg-touch-handles" aria-hidden="true">
      <span ref={startRef} className="cg-touch-handle" data-touch-handle="start" />
      <span ref={endRef} className="cg-touch-handle" data-touch-handle="end" />
    </div>
  );
}
