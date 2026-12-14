import { PINNED_CSS } from '@cobalt-grid/dom/feature-css';
import { nextPinnedArea, pinnedAreaCss, pinnedCap, pinnedOverflow, revealPinned, type PinnedAreaState, type PinnedSide } from '@cobalt-grid/dom/pinned-areas';
import '../locale-late.js';
import type { ElementPart, PartCx } from './host.js';
import { liveCss } from './live-css.js';

// Pinned areas that scroll, resize and collapse: `pinnedMaxWidth`, `resizable-pinned-areas`, `cobalt-pinned-area-change` and `setPinnedArea`.
// The cap goes to the layout the view draws, which holds the area to that width. This adds the rules that let its columns scroll inside the
// area, the wheel and the active cell that scroll it, and the handles. The engine keeps the widths, so `serializeState` saves them.

type Data = Record<string, unknown>;
type Max = number | { left?: number; right?: number } | undefined;

const STEP = 16;
let scopes = 0;

const part: ElementPart<Data> = {
  install(cx: PartCx<Data>) {
    cx.css(PINNED_CSS);
    const scope = `p${++scopes}`;
    const viewport = cx.root.querySelector<HTMLElement>('.cg-viewport')!;
    const sheet = liveCss(cx as PartCx);
    const at = { l: 0, r: 0 };
    let layer: HTMLElement | null = null;
    let drawn = '';
    let lastCol = -2;
    viewport.setAttribute('data-cg-pin', scope);

    const max = () => cx.prop<Max>('pinnedMaxWidth');
    const handlesOn = () => cx.el.hasAttribute('resizable-pinned-areas');
    const t = (key: string) => (cx.ctx.t as (key: string) => string)(key);

    const change = (side: PinnedSide, c: Partial<PinnedAreaState>) => {
      const next = nextPinnedArea(cx.engine, side, c);
      cx.emit('cobalt-pinned-area-change', { side, ...next });
    };

    const caps = () => cx.caps({ left: pinnedCap(cx.engine, 'left', max()), right: pinnedCap(cx.engine, 'right', max()) });

    const setAt = (side: 'l' | 'r', value: number) => {
      const layout = cx.layout();
      const over = layout ? pinnedOverflow(layout) : { left: 0, right: 0 };
      at[side] = Math.max(0, Math.min(side === 'l' ? over.left : over.right, value));
      viewport.style.setProperty(`--cg-pin-${side}`, String(at[side]));
    };

    // A handle keeps its element while its area is resized, or a drag in progress would lose the pointer it captured
    interface Handle { anchor: HTMLElement; bar: HTMLElement; size: number; total: number; collapsed: boolean }
    const handleOf: Partial<Record<PinnedSide, Handle>> = {};
    const handle = (side: PinnedSide): Handle => {
      const have = handleOf[side];
      if (have) return have;
      const anchor = document.createElement('div');
      anchor.className = 'cg-pin-splitter-anchor';
      if (side === 'right') {
        anchor.style.marginInlineStart = 'auto';
        anchor.style.marginInlineEnd = '0';
      }
      const bar = document.createElement('div');
      bar.className = 'cg-pin-splitter';
      bar.setAttribute('role', 'separator');
      bar.setAttribute('aria-orientation', 'vertical');
      bar.setAttribute('aria-valuemin', '0');
      bar.tabIndex = 0;
      const h: Handle = { anchor, bar, size: 0, total: 0, collapsed: false };
      // Along the screen, a start area grows toward the end edge. Right to left turns that around.
      const sign = () => (side === 'left' ? 1 : -1) * (cx.ctx.isRtl() ? -1 : 1);
      const clamp = (w: number) => Math.round(Math.max(0, Math.min(h.total, w)));
      let start: { x: number; width: number } | null = null;
      bar.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        bar.setPointerCapture?.(e.pointerId);
        start = { x: e.clientX, width: h.size };
      });
      bar.addEventListener('pointermove', (e) => {
        if (start) change(side, { width: clamp(start.width + sign() * (e.clientX - start.x)), collapsed: false });
      });
      const stop = () => void (start = null);
      bar.addEventListener('pointerup', stop);
      bar.addEventListener('pointercancel', stop);
      bar.addEventListener('dblclick', () => change(side, { collapsed: !h.collapsed }));
      bar.addEventListener('keydown', (e) => {
        const step = e.key === 'ArrowRight' ? STEP : e.key === 'ArrowLeft' ? -STEP : 0;
        if (step) {
          e.preventDefault();
          change(side, { width: clamp(h.size + sign() * step), collapsed: false });
        } else if (e.key === 'Enter') change(side, { collapsed: !h.collapsed });
      });
      anchor.append(bar);
      return (handleOf[side] = h);
    };

    const place = (side: PinnedSide, size: number, offset: number, total: number, height: number, collapsed: boolean): HTMLElement => {
      const h = handle(side);
      h.size = size;
      h.total = total;
      h.collapsed = collapsed;
      if (side === 'left') h.anchor.style.insetInlineStart = `${offset + size}px`;
      else h.anchor.style.insetInlineEnd = `${offset + size}px`;
      h.bar.setAttribute('aria-label', t('pinnedAreaSplitter'));
      h.bar.setAttribute('aria-valuemax', String(Math.round(total)));
      h.bar.setAttribute('aria-valuenow', String(Math.round(size)));
      h.bar.style.height = `${height}px`;
      return h.anchor;
    };

    /** The rules, the scroll position and the handles, for the layout of the last draw */
    const sync = () => {
      const layout = cx.layout();
      if (!layout) return;
      // The rules say nothing for an area that is not wider than its window
      sheet.set(pinnedAreaCss(scope, layout, cx.ctx.isRtl()));
      setAt('l', at.l);
      setAt('r', at.r);
      if (!handlesOn()) {
        layer?.remove();
        layer = null;
        drawn = '';
        return;
      }
      const over = pinnedOverflow(layout);
      const areas = cx.engine.getPinnedAreas();
      const height = viewport.querySelector<HTMLElement>('.cg-header')?.offsetHeight ?? 0;
      const key = [layout.leftCount, layout.centerEnd, layout.columns.length, layout.leading, layout.trailing, layout.leftWidth, layout.rightWidth, layout.totalWidth, over.left, over.right, height, areas.left?.collapsed, areas.right?.collapsed, cx.ctx.isRtl()].join('|');
      if (!layer) {
        layer = document.createElement('div');
        layer.className = 'cg-pin-layer';
        layer.style.cssText = 'position:sticky;top:0;height:0;z-index:30';
      }
      // The view may have emptied the viewport since the handles were put there
      if (layer.parentNode !== viewport) viewport.prepend(layer);
      if (key === drawn) return;
      drawn = key;
      layer.style.width = `${layout.totalWidth}px`;
      const kids: HTMLElement[] = [];
      if (layout.leftCount > 0) kids.push(place('left', layout.leftWidth, layout.leading, layout.leftWidth + over.left, height, Boolean(areas.left?.collapsed)));
      if (layout.centerEnd < layout.columns.length) kids.push(place('right', layout.rightWidth, layout.trailing, layout.rightWidth + over.right, height, Boolean(areas.right?.collapsed)));
      // Only what changed is moved, so a handle that is being dragged stays where the pointer is
      kids.forEach((k, i) => layer!.childNodes[i] !== k && layer!.insertBefore(k, layer!.childNodes[i] ?? null));
      while (layer.childNodes.length > kids.length) layer.lastChild!.remove();
    };

    // A wheel sideways, or with Shift, over a pinned area that is wider than its window scrolls the area
    const onWheel = (e: WheelEvent) => {
      const layout = cx.layout();
      if (!layout) return;
      const over = pinnedOverflow(layout);
      const target = e.target as Element | null;
      const side = target?.closest('.cg-pinned-left') ? 'l' : target?.closest('.cg-pinned-right') ? 'r' : null;
      if (!side || !(side === 'l' ? over.left : over.right)) return;
      const dx = (e.deltaX || (e.shiftKey ? e.deltaY : 0)) * (cx.ctx.isRtl() ? -1 : 1);
      if (!dx) return;
      const before = at[side];
      setAt(side, before + (side === 'l' ? dx : -dx));
      if (at[side] !== before) e.preventDefault();
    };
    viewport.addEventListener('wheel', onWheel, { passive: false });

    caps();
    return {
      update(name) {
        if (name === 'pinnedMaxWidth') caps();
        sync();
      },
      render(state) {
        caps();
        sync();
        // Bring the active cell into the window of its area
        const col = state.activeCell?.colIndex ?? -1;
        if (col === lastCol) return;
        lastCol = col;
        const layout = cx.layout();
        const to = layout && revealPinned(layout, col, at);
        if (to) setAt(to.side, to.to);
      },
      methods: {
        setPinnedArea: ((side: PinnedSide, c: Partial<PinnedAreaState>) => change(side, c)) as never,
      },
      dispose() {
        viewport.removeEventListener('wheel', onWheel);
        viewport.removeAttribute('data-cg-pin');
        viewport.style.removeProperty('--cg-pin-l');
        viewport.style.removeProperty('--cg-pin-r');
        layer?.remove();
        sheet.remove();
      },
    };
  },
};
export default part;
