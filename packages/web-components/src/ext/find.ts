import { createFindController, type FindController, type FindHighlight, type FindSnapshot } from '@cobalt-grid/dom/find-controller';
import { FIND_CSS } from '@cobalt-grid/dom/feature-css';
import { createIcon } from '@cobalt-grid/dom/header';
import { findHighlight } from '@cobalt-grid/dom/models';
import '../locale-late.js';
import type { ElementPart, PartCx } from './host.js';
import { SlotRun } from './slot-fn.js';
import type { ElementFindBarParams, PartApi, SlotFn } from './types.js';
import { POP_CSS } from './ui.js';

// Find over the grid: Ctrl or Cmd+F opens a bar, the matches are marked in the cells, and `find`, `findNext`, `findPrevious` and `closeFind`
// drive it from code. The search is the React grid's, which runs in slices so a large grid is not held up. `renderFindBar` replaces the bar.

type Data = Record<string, unknown>;

const CSS = `${FIND_CSS}
.cg-find-bar{pointer-events:auto}
.cg-find-bar .cg-find-input{box-sizing:border-box;height:28px;padding:0 8px;font:inherit;color:var(--cg-text);background:var(--cg-bg);border:1px solid var(--cg-border-strong);border-radius:var(--cg-radius-sm)}
.cg-find-bar .cg-find-btn{display:inline-flex;align-items:center;justify-content:center;width:26px;height:26px;padding:0;color:var(--cg-text);background:none;border:0;border-radius:var(--cg-radius-sm);cursor:pointer}
.cg-find-bar .cg-find-btn:hover:not(:disabled){background:var(--cg-surface-hover,rgba(127,127,127,.18))}
.cg-find-bar .cg-find-btn:disabled{opacity:.4;cursor:default}
.cg-find-bar .cg-find-input:focus-visible,.cg-find-bar .cg-find-btn:focus-visible{outline:2px solid var(--cg-accent);outline-offset:1px}
.cg-find-bar .cg-sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.cg-find-custom{position:absolute;inset-block-start:8px;inset-inline-end:16px;z-index:30;pointer-events:auto}
`;

const part: ElementPart<Data> = {
  install(cx: PartCx<Data>) {
    cx.css(CSS + POP_CSS);
    const api = cx.el as unknown as PartApi<Data>;
    const t = (key: string, vars?: Record<string, string>) => (cx.ctx.t as (key: string, vars?: Record<string, string>) => string)(key, vars);
    const n = (v: number) => cx.ctx.num(v);
    const layer = cx.slot('popups');

    const control: FindController = createFindController<Data>(() => ({
      enabled: cx.el.hasAttribute('enable-find'),
      engine: cx.engine,
      stateRef: { get current() { return cx.engine.getState(); } },
      getValue: (ri, ci) => cx.ctx.evaluateCell(ri, ci),
      scrollToCell: (ri, ci) => (cx.el as unknown as { scrollToCell(r: number, c: number): void }).scrollToCell(ri, ci),
      focus: () => (cx.el as HTMLElement).focus(),
    }));

    // ---- the bar the grid draws
    const bar = document.createElement('div');
    bar.className = 'cg-find-bar';
    bar.setAttribute('role', 'search');
    const input = document.createElement('input');
    input.className = 'cg-find-input';
    input.type = 'search';
    input.spellcheck = false;
    input.autocomplete = 'off';
    const count = document.createElement('span');
    count.className = 'cg-find-count';
    count.setAttribute('role', 'status');
    count.setAttribute('aria-live', 'polite');
    const status = document.createElement('span');
    const note = document.createElement('span');
    note.className = 'cg-sr-only';
    count.append(status, note);
    const button = (name: 'chevronDown' | 'close', key: string, rotate = false) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'cg-find-btn';
      const icon = createIcon(name, 12);
      if (rotate) icon.style.transform = 'rotate(180deg)';
      b.append(icon);
      return Object.assign(b, { key });
    };
    const prev = button('chevronDown', 'findPrev', true);
    const next = button('chevronDown', 'findNext');
    const close = button('close', 'findClose');
    bar.append(input, count, prev, next, close);

    let snap: FindSnapshot = control.snapshot();
    input.addEventListener('input', () => snap.bar.onQuery(input.value));
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        if (e.shiftKey) snap.bar.onPrev();
        else snap.bar.onNext();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        snap.bar.onClose();
      }
    });
    prev.addEventListener('click', () => snap.bar.onPrev());
    next.addEventListener('click', () => snap.bar.onNext());
    close.addEventListener('click', () => snap.bar.onClose());

    // The bar sits over the top of the grid. Start it below the toolbar, so it never covers a toolbar button
    const place = (): void => {
      const toolbar = cx.el.shadowRoot?.querySelector('.toolbar');
      const host = bar.offsetParent;
      bar.style.insetBlockStart = toolbar && host ? `${Math.round(toolbar.getBoundingClientRect().bottom - host.getBoundingClientRect().top) + 8}px` : '';
    };

    const draw = (b: FindSnapshot['bar']) => {
      const label = t('findLabel');
      bar.setAttribute('aria-label', label);
      input.placeholder = t('findPlaceholder');
      input.setAttribute('aria-label', label);
      if (input.value !== b.query) input.value = b.query;
      let text = '';
      if (b.query !== '') {
        if (b.count === 0) text = b.done ? t('findNone') : t('findSearching');
        else text = t('findCount', { current: n(Math.max(0, b.index) + 1), total: b.capped ? t('findCapped', { n: n(b.cap) }) : n(b.count) + (b.done ? '' : '+') });
      }
      status.textContent = text;
      note.textContent = b.capped ? ` ${t('findCappedNote', { n: n(b.cap) })}` : '';
      for (const el of [prev, next]) el.disabled = b.count === 0;
      for (const el of [prev, next, close]) {
        const s = t((el as unknown as { key: string }).key);
        el.setAttribute('aria-label', s);
        el.title = s;
      }
    };

    // ---- the app's bar, when it gave one
    let custom: SlotRun | null = null;
    const show = () => {
      const render = cx.prop<SlotFn<ElementFindBarParams<Data>>>('renderFindBar');
      const open = snap.open;
      if (!open) {
        bar.remove();
        custom?.dispose();
        custom = null;
        return;
      }
      draw(snap.bar);
      if (!render) {
        custom?.dispose();
        custom = null;
        if (bar.parentNode !== layer) layer.append(bar);
        place();
        if (focusSeen !== snap.bar.focusTick) {
          focusSeen = snap.bar.focusTick;
          input.focus();
          input.select();
        }
        return;
      }
      if (!custom) {
        custom = new SlotRun();
        custom.box.className = 'cg-find-custom';
        custom.box.style.display = '';
      }
      if (custom.box.parentNode !== layer) layer.append(custom.box);
      custom.run(render, { ...snap.bar, api, defaultNode: bar });
    };
    let focusSeen = 0;
    let highlight: FindHighlight | null = null;
    const unsubscribe = control.subscribe(() => {
      snap = control.snapshot();
      show();
      if (snap.highlight !== highlight) {
        highlight = snap.highlight;
        cx.redraw();
      }
    });

    // The marks in the cells. The same object while the find has not changed, so the view does not draw every cell again.
    let memo: { from: FindHighlight; value: { re: RegExp; current: FindHighlight['current'] } } | null = null;
    const find = () => {
      const h = snap.highlight;
      if (!h) return undefined;
      if (memo?.from !== h) memo = { from: h, value: { re: h.re, current: h.current } };
      return memo.value;
    };
    cx.features(findHighlight as never);
    cx.options(() => ({ find: find() }));

    cx.key((e) => (cx.el.hasAttribute('enable-find') ? snap.onKeyDown(e) : false));

    // A change to the rows, the columns or the page runs the search again, keeping the match
    let seen: unknown[] = [];
    let cancel: (() => void) | undefined;
    const sync = (state: ReturnType<typeof cx.engine.getState>) => {
      // Opening or closing the bar is not a change to the grid: it would search again 120 ms after the first keys, and lose the match they moved to
      const key = [state.processedRows, state.visibleColumns, state.dataVersion, state.pagination.pageIndex];
      if (key.length === seen.length && key.every((v, i) => v === seen[i])) return;
      seen = key;
      cancel?.();
      cancel = control.versionChanged();
    };

    return {
      update(name) {
        if (name === 'enable-find' && !cx.el.hasAttribute('enable-find')) control.turnedOff();
        if (name === 'renderFindBar') {
          custom?.dispose();
          custom = null;
          show();
        }
      },
      render: sync,
      methods: {
        find: ((text: string) => snap.find(text)) as never,
        findNext: (() => snap.findNext()) as never,
        findPrevious: (() => snap.findPrevious()) as never,
        closeFind: (() => snap.closeFind()) as never,
      },
      dispose() {
        cancel?.();
        unsubscribe();
        control.dispose();
        custom?.dispose();
      },
    };
  },
};
export default part;
