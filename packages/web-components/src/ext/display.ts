import { STATE_MARKS_CSS } from '@cobalt-grid/dom/feature-css';
import type { ElementPart } from './host.js';

// How the grid looks and takes the keys, for the options of accessibility and comfort: scroll bars that stay, one scroll direction at a time,
// no built-in focus outline or one the app draws, marks that do not depend on colour, and Tab that leaves the grid.

const CSS = `
.cg-viewport[data-cg-scrollbars=always]{overflow:scroll;scrollbar-color:auto;scrollbar-width:auto}
.cg-viewport[data-cg-scrollbars=always]::-webkit-scrollbar{width:12px;height:12px}
.cg-viewport[data-cg-scrollbars=always]::-webkit-scrollbar-track{background:var(--cg-surface)}
.cg-viewport[data-cg-scrollbars=always]::-webkit-scrollbar-thumb{background:var(--cg-border-strong);background-clip:content-box;border:2px solid transparent;border-radius:6px}
.cg-no-focus-outline .cg-cell-active,.cg-no-focus-outline .cg-header-focused{outline:none}
.cg-no-focus-outline .cg-viewport:focus-visible,.cg-no-focus-outline .grid:focus-visible{outline:none;box-shadow:none}
.cg-focus-draw{position:absolute;inset:0;pointer-events:none}
${STATE_MARKS_CSS}`;

const LINE = 16;

/** Keeps a wheel or trackpad gesture on the axis it started on. The axis frees itself 160 ms after the last event. */
function lockWheelAxis(el: HTMLElement): () => void {
  let axis: 'x' | 'y' | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const onWheel = (e: WheelEvent) => {
    if (e.ctrlKey || e.defaultPrevented) return;
    const unit = e.deltaMode === 1 ? LINE : e.deltaMode === 2 ? el.clientHeight : 1;
    const dx = e.deltaX * unit;
    const dy = e.deltaY * unit;
    axis ??= Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
    clearTimeout(timer);
    timer = setTimeout(() => (axis = null), 160);
    // The locked axis scrolls as it would. The other one is dropped.
    if ((axis === 'x' ? dy : dx) === 0) return;
    e.preventDefault();
    if (axis === 'x') el.scrollLeft += dx;
    else el.scrollTop += dy;
  };
  el.addEventListener('wheel', onWheel, { passive: false });
  return () => {
    clearTimeout(timer);
    el.removeEventListener('wheel', onWheel);
  };
}

const isField = (t: EventTarget | null): boolean => t instanceof Element && /^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName);

const part: ElementPart = {
  install(cx) {
    cx.css(CSS);
    const wrap = cx.root.querySelector<HTMLElement>('.wrap')!;
    const viewport = cx.root.querySelector<HTMLElement>('.cg-viewport')!;
    const on = (name: string) => cx.el.hasAttribute(name);
    const more = typeof matchMedia === 'function' ? matchMedia('(prefers-contrast: more)') : null;
    let stopLock: (() => void) | null = null;
    let watch: MutationObserver | null = null;
    let frame = 0;

    // The outline the app draws goes in the active cell, and is put back when the cell is drawn again or a different cell is active
    const drawFocus = () => {
      const make = cx.prop<(p: Record<string, unknown>) => Node | string | null | undefined>('renderFocusOutline');
      for (const old of cx.root.querySelectorAll('.cg-focus-draw')) if (!make || old.parentElement?.classList.contains('cg-cell-active') !== true) old.remove();
      const cell = make ? cx.root.querySelector<HTMLElement>('.cg-cell-active') : null;
      if (!make || !cell || cell.querySelector(':scope > .cg-focus-draw')) return;
      const s = cx.engine.getState();
      const at = s.activeCell;
      if (!at) return;
      const content = make({ rowIndex: at.rowIndex, colIndex: at.colIndex, column: s.visibleColumns[at.colIndex], row: s.visibleRows[at.rowIndex], editing: s.editingCell !== null });
      if (content === null || content === undefined) return;
      const box = document.createElement('div');
      box.className = 'cg-focus-draw';
      box.setAttribute('aria-hidden', 'true');
      box.append(content);
      cell.append(box);
    };
    const soon = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(drawFocus);
    };

    const sync = () => {
      if (on('always-show-scrollbars')) viewport.dataset.cgScrollbars = 'always';
      else delete viewport.dataset.cgScrollbars;
      stopLock?.();
      stopLock = on('scroll-axis-lock') ? lockWheelAxis(viewport) : null;
      // `state-marks` alone or with any value but "false" is the stronger set, "false" draws no cue, and with no attribute the
      // default cues show and the stronger set follows the high-contrast theme and a request for more contrast
      const marks = cx.el.getAttribute('state-marks');
      wrap.classList.toggle('cg-state-marks', marks === null ? cx.el.getAttribute('theme') === 'high-contrast' || Boolean(more?.matches) : marks !== 'false');
      wrap.classList.toggle('cg-no-cues', marks === 'false');
      const draw = Boolean(cx.prop('renderFocusOutline'));
      wrap.classList.toggle('cg-no-focus-outline', on('hide-focus-outline') || draw);
      if (draw && !watch && typeof MutationObserver !== 'undefined') {
        watch = new MutationObserver(soon);
        watch.observe(viewport, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
      } else if (!draw) {
        watch?.disconnect();
        watch = null;
      }
      drawFocus();
    };
    sync();
    more?.addEventListener?.('change', sync);

    // With `tab-behavior="leave"` Tab is not the grid's: focus moves on, and the arrow keys are the way between cells. A field keeps its Tab.
    cx.key((e) => (e.key === 'Tab' && cx.el.getAttribute('tab-behavior') === 'leave' && !isField(e.composedPath()[0]) ? 'skip' : false));

    return {
      update: sync,
      render: soon,
      dispose() {
        stopLock?.();
        more?.removeEventListener?.('change', sync);
        watch?.disconnect();
        cancelAnimationFrame(frame);
        delete viewport.dataset.cgScrollbars;
        wrap.classList.remove('cg-state-marks', 'cg-no-cues', 'cg-no-focus-outline');
        for (const old of cx.root.querySelectorAll('.cg-focus-draw')) old.remove();
      },
    };
  },
};
export default part;
