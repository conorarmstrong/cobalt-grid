import { useState } from 'react';
import { useIsomorphicLayoutEffect } from '../../hooks/useIsomorphicLayoutEffect.js';

/**
 * With `height="auto"` and no numeric `maxHeight`, the grid stops growing once it is as tall as
 * this many rows. Past that it scrolls and draws only the rows in view, as a fixed height does.
 */
export const AUTO_HEIGHT_MAX_ROWS = 100;

/** Rows of space an empty grid keeps, so its message has room */
const EMPTY_ROWS = 3;

export interface AutoGridHeightInput {
  /** `height` is `'auto'` */
  auto: boolean;
  maxHeight?: number | string;
  rowCount: number;
  rowHeight: number;
  /** Height of all the rows in the view */
  totalRowsHeight: number;
  /** Height of the first `AUTO_HEIGHT_MAX_ROWS` rows */
  capRowsHeight: number;
  /** Height of the sticky header and the pinned top rows, and of the pinned bottom rows */
  header: number;
  bottom: number;
  zoom: number;
  viewportRef: React.RefObject<HTMLDivElement | null>;
}

/**
 * Sizes the scrolling area of a grid with `height="auto"`. The grid is left to the browser: it is as
 * tall as this area plus the toolbar and status bar, and the grid's `minHeight` and `maxHeight` hold
 * it in range. The area itself is as tall as its rows, but never taller than the cap, so a huge set
 * of rows is never drawn all at once. Returns a style for the area, or undefined for a fixed height.
 */
export function useAutoGridHeight(input: AutoGridHeightInput): React.CSSProperties | undefined {
  const { auto, viewportRef } = input;
  // The room a horizontal scroll bar takes, which the rows do not
  const [scrollbar, setScrollbar] = useState(0);
  // Read after every render, because a scroll bar can appear when columns or the width change.
  // The state only changes when the value does, so this cannot loop.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useIsomorphicLayoutEffect(() => {
    const el = viewportRef.current;
    if (!auto || !el) return;
    const bar = Math.max(0, el.offsetHeight - el.clientHeight);
    setScrollbar((prev) => (prev === bar ? prev : bar));
  });
  if (!auto) return undefined;

  const cap = typeof input.maxHeight === 'number' ? input.maxHeight : input.capRowsHeight;
  const rows = input.rowCount === 0 ? EMPTY_ROWS * input.rowHeight : Math.min(input.totalRowsHeight, Math.max(cap, 1));
  const height = Math.ceil(input.zoom * (input.header + rows + input.bottom + scrollbar));
  return { flex: '1 1 auto', height };
}
