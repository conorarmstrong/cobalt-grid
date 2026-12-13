import React, { useEffect, useId, useRef, useState } from 'react';
import type { GridState } from '@cobalt-grid/core';
import type { ColumnLayout } from './layout.js';
import type { Translate } from './locale.js';

/** The width the user gave a pinned area, and whether they collapsed it. */
export interface PinnedAreaState {
  /** Pixels. `null` leaves the width to `pinnedMaxWidth`. */
  width: number | null;
  collapsed: boolean;
}

export type PinnedSide = 'left' | 'right';

/** How far each pinned area's columns reach past the width the area takes. They scroll inside it. 0 without a cap. */
export function pinnedOverflow<T>(layout: ColumnLayout<T>): { left: number; right: number } {
  const sum = (from: number, to: number) => layout.widths.slice(from, to).reduce((a, b) => a + b, 0);
  return { left: sum(0, layout.leftCount) - layout.leftWidth, right: sum(layout.centerEnd, layout.columns.length) - layout.rightWidth };
}

const quote = (v: string) => `"${v.replace(/["\\]/g, '\\$&')}"`;

/**
 * The rules that make a pinned area scroll on its own. Each pinned cell is shifted by `--cg-pin-l` or `--cg-pin-r`
 * and cut to the area's window, and the centre is pulled over the part of the area that is out of sight. All of it is
 * CSS, so scrolling the area changes one variable on the grid and nothing is drawn again.
 */
function pinnedAreaCss<T>(scope: string, layout: ColumnLayout<T>): string {
  const { leading, leftWidth, rightWidth, columns } = layout;
  const { left: leftOverflow, right: rightOverflow } = pinnedOverflow(layout);
  const root = `[data-cg-pin=${quote(scope)}]`;
  let css = '';
  const cell = (ci: number, rule: string) => {
    css += `${root} .cg-pinned-${ci < layout.leftCount ? 'left' : 'right'}[data-ci="${ci}"],${root} .cg-header-cell[data-col-key=${quote(columns[ci].key)}]{${rule}}`;
  };
  if (leftOverflow > 0) {
    for (let ci = 0; ci < layout.leftCount; ci++) {
      const from = layout.stickyLeft[ci] - leading;
      const to = from + layout.widths[ci] - leftWidth;
      cell(ci, `transform:translateX(calc(var(--cg-pin-l,0)*-1px));clip-path:inset(0 max(0px,calc(${to}px - var(--cg-pin-l,0)*1px)) 0 max(0px,calc(var(--cg-pin-l,0)*1px - ${from}px)))`);
    }
  }
  if (rightOverflow > 0) {
    for (let ci = layout.centerEnd; ci < columns.length; ci++) {
      const near = layout.stickyRight[ci];
      cell(ci, `transform:translateX(calc(var(--cg-pin-r,0)*1px));clip-path:inset(0 max(0px,calc(var(--cg-pin-r,0)*1px - ${near}px)) 0 max(0px,calc(${near + layout.widths[ci] - rightWidth}px - var(--cg-pin-r,0)*1px)))`);
    }
  }
  if (leftOverflow > 0 || rightOverflow > 0) css += `${root} .cg-center{margin-inline-start:-${leftOverflow}px;margin-inline-end:-${rightOverflow}px}`;
  return css;
}

const setters = new WeakMap<object, (side: PinnedSide, change: Partial<PinnedAreaState>) => void>();

/** Sets a pinned area's width or collapses it, as its handle does. For `api.setPinnedArea`. */
export function setPinnedArea(engine: object, side: PinnedSide, change: Partial<PinnedAreaState>): void {
  setters.get(engine)?.(side, change);
}

/**
 * Holds the width the user gave each pinned area, and works out the cap each one is held to. Marks the grid, adds
 * the rules of `pinnedAreaCss`, and scrolls a pinned area that is wider than its window: by the wheel over it (sideways,
 * or with Shift) and when the active cell is one of its columns.
 */
export function usePinnedAreas<T>({
  engine,
  rootRef,
  layout,
  state,
  max,
  onChange,
}: {
  engine: object;
  rootRef: React.RefObject<HTMLElement | null>;
  layout: ColumnLayout<T>;
  state: GridState<T>;
  /** The `pinnedMaxWidth` prop, as one number for both areas or one for each */
  max: number | { left?: number; right?: number } | undefined;
  onChange?: (event: { side: PinnedSide; width: number | null; collapsed: boolean }) => void;
}) {
  const scope = useId();
  const [areas, setAreas] = useState<{ left?: PinnedAreaState; right?: PinnedAreaState }>({});
  const live = useRef({ areas, onChange });
  live.current = { areas, onChange };
  const change = (side: PinnedSide, c: Partial<PinnedAreaState>) => {
    const now = live.current.areas[side];
    const next = { width: c.width !== undefined ? c.width : (now?.width ?? null), collapsed: c.collapsed ?? now?.collapsed ?? false };
    live.current.areas = { ...live.current.areas, [side]: next };
    setAreas(live.current.areas);
    live.current.onChange?.({ side, ...next });
  };
  const changeRef = useRef(change);
  changeRef.current = change;
  useEffect(() => {
    setters.set(engine, (side, c) => changeRef.current(side, c));
    return () => void setters.delete(engine);
  }, [engine]);

  const capOf = (side: PinnedSide) => areas[side]?.collapsed ? 0 : (areas[side]?.width ?? (typeof max === 'number' ? max : max?.[side]));
  const caps = { left: capOf('left'), right: capOf('right') };

  const over = pinnedOverflow(layout);
  const at = useRef({ l: 0, r: 0 });
  const set = (side: 'l' | 'r', value: number) => {
    const most = side === 'l' ? over.left : over.right;
    at.current[side] = Math.max(0, Math.min(most, value));
    rootRef.current?.style.setProperty(`--cg-pin-${side}`, String(at.current[side]));
  };

  useEffect(() => {
    const root = rootRef.current;
    root?.setAttribute('data-cg-pin', scope);
    return () => root?.removeAttribute('data-cg-pin');
  }, [rootRef, scope]);

  // Keep the position inside what the area can scroll
  useEffect(() => {
    set('l', at.current.l);
    set('r', at.current.r);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [over.left, over.right]);

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      const target = e.target as Element | null;
      const side = target?.closest('.cg-pinned-left') ? 'l' : target?.closest('.cg-pinned-right') ? 'r' : null;
      if (!side || !(side === 'l' ? over.left : over.right)) return;
      const dx = e.deltaX || (e.shiftKey ? e.deltaY : 0);
      if (!dx) return;
      const before = at.current[side];
      set(side, before + (side === 'l' ? dx : -dx));
      if (at.current[side] !== before) e.preventDefault();
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rootRef, layout]);

  // Bring the active cell into the window of its area
  const col = state.activeCell?.colIndex ?? -1;
  useEffect(() => {
    if (col >= 0 && col < layout.leftCount && over.left > 0) {
      const from = layout.stickyLeft[col] - layout.leading;
      if (from < at.current.l) set('l', from);
      else if (from + layout.widths[col] > at.current.l + layout.leftWidth) set('l', from + layout.widths[col] - layout.leftWidth);
    } else if (col >= layout.centerEnd && over.right > 0) {
      const near = layout.stickyRight[col];
      if (near < at.current.r) set('r', near);
      else if (near + layout.widths[col] > at.current.r + layout.rightWidth) set('r', near + layout.widths[col] - layout.rightWidth);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [col]);

  return { caps, css: pinnedAreaCss(scope, layout), areas, change };
}

/**
 * The handle on the inner edge of a pinned area, drawn in the header. A drag sets the width of the area. A double click
 * collapses it, or opens it again. Arrow keys change the width by 16 pixels.
 */
export function PinnedSplitter({
  side,
  size,
  offset,
  total,
  height,
  collapsed,
  t,
  onChange,
}: {
  side: PinnedSide;
  /** The width the area takes now */
  size: number;
  /** The width of what comes before the area: the row number and checkbox columns on the left, nothing on the right */
  offset: number;
  /** The most the area can show: all of its columns */
  total: number;
  height: number;
  collapsed: boolean;
  t: Translate;
  onChange: (change: Partial<PinnedAreaState>) => void;
}) {
  const sign = side === 'left' ? 1 : -1;
  const start = useRef<{ x: number; width: number } | null>(null);
  const clamp = (w: number) => Math.round(Math.max(0, Math.min(total, w)));
  // The handle keeps its place while the grid scrolls sideways
  const place: React.CSSProperties = side === 'left' ? { insetInlineStart: offset + size } : { insetInlineEnd: size, marginInlineStart: 'auto', marginInlineEnd: 0 };
  return (
    <div className="cg-pin-splitter-anchor" style={place}>
      <div
        className="cg-pin-splitter"
        role="separator"
        aria-orientation="vertical"
        aria-label={t('pinnedAreaSplitter')}
        aria-valuemin={0}
        aria-valuemax={Math.round(total)}
        aria-valuenow={Math.round(size)}
        tabIndex={0}
        style={{ height }}
        onPointerDown={(e) => {
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          start.current = { x: e.clientX, width: size };
        }}
        onPointerMove={(e) => {
          if (start.current) onChange({ width: clamp(start.current.width + sign * (e.clientX - start.current.x)), collapsed: false });
        }}
        onPointerUp={() => (start.current = null)}
        onPointerCancel={() => (start.current = null)}
        onDoubleClick={() => onChange({ collapsed: !collapsed })}
        onKeyDown={(e) => {
          const step = e.key === 'ArrowRight' ? 16 : e.key === 'ArrowLeft' ? -16 : 0;
          if (step) {
            e.preventDefault();
            onChange({ width: clamp(size + sign * step), collapsed: false });
          } else if (e.key === 'Enter') onChange({ collapsed: !collapsed });
        }}
      />
    </div>
  );
}
