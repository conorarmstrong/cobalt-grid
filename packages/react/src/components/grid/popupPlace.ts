import { useLayoutEffect } from 'react';

export interface Place {
  start: number;
  top?: number;
  bottom?: number;
  minWidth: number;
  maxHeight: number;
  /** The grid's theme classes, variable overrides and direction, which the portal needs */
  theme: string;
  vars: string | null;
  dir: string | undefined;
}

/** Where a pop-up goes: under the cell, or over it when there is no room for `wanted` pixels. */
export function placeBelowCell(el: HTMLElement, wanted: number): Place {
  const cell = el.closest('.cg-cell') ?? el;
  const rect = cell.getBoundingClientRect();
  const doc = document.documentElement;
  const below = window.innerHeight - rect.bottom;
  const flip = below < wanted && rect.top > below;
  const root = el.closest('.cg-root');
  const rtl = root?.getAttribute('dir') === 'rtl';
  return {
    theme: (root?.className.split(' ') ?? []).filter((c) => c.startsWith('cg-theme-') || c.startsWith('cg-auto')).join(' '),
    vars: (root?.getAttribute('style') ?? '').replace(/(^|;)\s*(height|width)\s*:[^;]*/g, '$1') || null,
    dir: root?.getAttribute('dir') ?? undefined,
    start: rtl ? doc.clientWidth - rect.right : rect.left,
    top: flip ? undefined : rect.bottom + 2,
    bottom: flip ? window.innerHeight - rect.top + 2 : undefined,
    minWidth: rect.width,
    maxHeight: Math.max(120, (flip ? rect.top : below) - 12),
  };
}

/** Runs `reposition` now and again as the page scrolls or resizes, for as long as `active`. */
export function useRepositionWhile(active: boolean, reposition: () => void): void {
  useLayoutEffect(() => {
    if (!active) return;
    reposition();
    window.addEventListener('scroll', reposition, true);
    window.addEventListener('resize', reposition);
    return () => {
      window.removeEventListener('scroll', reposition, true);
      window.removeEventListener('resize', reposition);
    };
  }, [active, reposition]);
}
