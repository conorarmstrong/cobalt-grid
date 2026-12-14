import React, { useCallback, useEffect, useId, useRef, useSyncExternalStore } from 'react';
import type { GridEngine, GridState } from '@cobalt-grid/core';
import { nextPinnedArea, pinnedAreaCss, pinnedCap, pinnedOverflow, revealPinned, type PinnedAreaState, type PinnedSide } from '@cobalt-grid/dom/pinned-areas';
import type { ColumnLayout } from './layout.js';
import type { Translate } from './locale.js';

export { pinnedOverflow, type PinnedAreaState, type PinnedSide } from '@cobalt-grid/dom/pinned-areas';

const setters = new WeakMap<object, (side: PinnedSide, change: Partial<PinnedAreaState>) => void>();

const nextArea = nextPinnedArea;

/**
 * Sets a pinned area's width or collapses it, as its handle does. For `api.setPinnedArea`. Without the handles
 * drawn, the engine's state is set directly.
 */
export function setPinnedArea(engine: object, side: PinnedSide, change: Partial<PinnedAreaState>): void {
  const set = setters.get(engine);
  if (set) set(side, change);
  else nextArea(engine as GridEngine<unknown>, side, change);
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
  rtl = false,
  onChange,
}: {
  engine: GridEngine<T>;
  rootRef: React.RefObject<HTMLElement | null>;
  layout: ColumnLayout<T>;
  state: GridState<T>;
  /** The `pinnedMaxWidth` prop, as one number for both areas or one for each */
  max: number | { left?: number; right?: number } | undefined;
  /** The grid reads right to left */
  rtl?: boolean;
  onChange?: (event: { side: PinnedSide; width: number | null; collapsed: boolean }) => void;
}) {
  const scope = useId();
  // The engine holds the widths, so `serializeState` saves them and `restoreState` brings them back
  const subscribe = useCallback((listener: () => void) => engine.subscribe(listener), [engine]);
  const areas = useSyncExternalStore(subscribe, () => engine.getPinnedAreas(), () => engine.getPinnedAreas());
  const live = useRef({ onChange });
  live.current = { onChange };
  const change = (side: PinnedSide, c: Partial<PinnedAreaState>) => {
    const next = nextArea(engine as GridEngine<unknown>, side, c);
    live.current.onChange?.({ side, ...next });
  };
  const changeRef = useRef(change);
  changeRef.current = change;
  useEffect(() => {
    setters.set(engine, (side, c) => changeRef.current(side, c));
    return () => void setters.delete(engine);
  }, [engine]);

  const capOf = (side: PinnedSide) => pinnedCap(engine, side, max);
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
      const dx = (e.deltaX || (e.shiftKey ? e.deltaY : 0)) * (rtl ? -1 : 1);
      if (!dx) return;
      const before = at.current[side];
      set(side, before + (side === 'l' ? dx : -dx));
      if (at.current[side] !== before) e.preventDefault();
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rootRef, layout, rtl]);

  // Bring the active cell into the window of its area
  const col = state.activeCell?.colIndex ?? -1;
  useEffect(() => {
    const to = revealPinned(layout, col, at.current);
    if (to) set(to.side, to.to);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [col]);

  return { caps, css: pinnedAreaCss(scope, layout, rtl), areas, change };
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
  rtl = false,
  t,
  onChange,
}: {
  side: PinnedSide;
  /** The width the area takes now */
  size: number;
  /** The width of what comes before the area: the row number and checkbox columns on the left, the end edge columns on the right */
  offset: number;
  /** The most the area can show: all of its columns */
  total: number;
  height: number;
  collapsed: boolean;
  rtl?: boolean;
  t: Translate;
  onChange: (change: Partial<PinnedAreaState>) => void;
}) {
  // Along the screen, a start area grows toward the end edge. Right to left turns that around.
  const sign = (side === 'left' ? 1 : -1) * (rtl ? -1 : 1);
  const start = useRef<{ x: number; width: number } | null>(null);
  const clamp = (w: number) => Math.round(Math.max(0, Math.min(total, w)));
  // The handle keeps its place while the grid scrolls sideways
  const place: React.CSSProperties = side === 'left' ? { insetInlineStart: offset + size } : { insetInlineEnd: offset + size, marginInlineStart: 'auto', marginInlineEnd: 0 };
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
