import React, { useCallback, useEffect, useId, useRef, useSyncExternalStore } from 'react';
import { groupBands, type ColumnDef, type GridEngine, type GridState } from '@cobalt-grid/core';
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
function pinnedAreaCss<T>(scope: string, layout: ColumnLayout<T>, rtl: boolean): string {
  const { leading, leftWidth, rightWidth, columns } = layout;
  const { left: leftOverflow, right: rightOverflow } = pinnedOverflow(layout);
  const root = `[data-cg-pin=${quote(scope)}]`;
  // The clip is in physical sides and the shift is physical, so a right-to-left grid mirrors both
  const mirror = rtl ? -1 : 1;
  const clip = (end: string, start: string) => (rtl ? `clip-path:inset(0 ${start} 0 ${end})` : `clip-path:inset(0 ${end} 0 ${start})`);
  let css = '';
  const rule = (selector: string, side: 'l' | 'r', from: number, width: number) => {
    // `from` is how far the cell starts from its area's outer edge, and `width` how wide it is
    if (side === 'l') {
      const to = from + width - leftWidth;
      css += `${selector}{transform:translateX(calc(var(--cg-pin-l,0)*${-mirror}px));${clip(`max(0px,calc(${to}px - var(--cg-pin-l,0)*1px))`, `max(0px,calc(var(--cg-pin-l,0)*1px - ${from}px))`)}}`;
    } else {
      css += `${selector}{transform:translateX(calc(var(--cg-pin-r,0)*${mirror}px));${clip(`max(0px,calc(var(--cg-pin-r,0)*1px - ${from}px))`, `max(0px,calc(${from + width - rightWidth}px - var(--cg-pin-r,0)*1px))`)}}`;
    }
  };
  const cell = (ci: number, side: 'l' | 'r', from: number) => {
    const zone = side === 'l' ? 'left' : 'right';
    rule(`${root} .cg-pinned-${zone}[data-ci="${ci}"],${root} .cg-header-cell[data-col-key=${quote(columns[ci].key)}]`, side, from, layout.widths[ci]);
  };
  // A group header over pinned columns moves and is cut with them
  const zoneOf = (ci: number) => (ci < layout.leftCount ? 0 : ci >= layout.centerEnd ? 2 : 1);
  const bandRules = (side: 'l' | 'r') => {
    for (let level = 0; level < layout.bandRows; level++) {
      for (const b of groupBands(columns as ColumnDef<T>[], level, zoneOf)) {
        const last = b.start + b.span - 1;
        if (side === 'l' ? last >= layout.leftCount : b.start < layout.centerEnd) continue;
        const width = layout.widths.slice(b.start, last + 1).reduce((x, y) => x + y, 0);
        rule(`${root} .cg-header-band[data-band="${level}:${b.start}"]`, side, side === 'l' ? layout.stickyLeft[b.start] - leading : layout.stickyRight[last] - layout.trailing, width);
      }
    }
  };
  if (leftOverflow > 0) {
    for (let ci = 0; ci < layout.leftCount; ci++) cell(ci, 'l', layout.stickyLeft[ci] - leading);
    bandRules('l');
  }
  if (rightOverflow > 0) {
    for (let ci = layout.centerEnd; ci < columns.length; ci++) cell(ci, 'r', layout.stickyRight[ci] - layout.trailing);
    bandRules('r');
  }
  if (leftOverflow > 0 || rightOverflow > 0) css += `${root} .cg-center{margin-inline-start:-${leftOverflow}px;margin-inline-end:-${rightOverflow}px}`;
  return css;
}

const setters = new WeakMap<object, (side: PinnedSide, change: Partial<PinnedAreaState>) => void>();

/** The areas of an engine with one side changed. Leaves out what the change leaves out. */
function nextArea(engine: GridEngine<unknown>, side: PinnedSide, c: Partial<PinnedAreaState>): PinnedAreaState {
  const now = engine.getPinnedAreas()[side];
  const next = { width: c.width !== undefined ? c.width : (now?.width ?? null), collapsed: c.collapsed ?? now?.collapsed ?? false };
  engine.setPinnedAreas({ ...engine.getPinnedAreas(), [side]: next });
  return next;
}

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
    if (col >= 0 && col < layout.leftCount && over.left > 0) {
      const from = layout.stickyLeft[col] - layout.leading;
      if (from < at.current.l) set('l', from);
      else if (from + layout.widths[col] > at.current.l + layout.leftWidth) set('l', from + layout.widths[col] - layout.leftWidth);
    } else if (col >= layout.centerEnd && over.right > 0) {
      const near = layout.stickyRight[col] - layout.trailing;
      if (near < at.current.r) set('r', near);
      else if (near + layout.widths[col] > at.current.r + layout.rightWidth) set('r', near + layout.widths[col] - layout.rightWidth);
    }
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
