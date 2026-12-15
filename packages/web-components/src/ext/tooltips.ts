import { attachTooltips, type TooltipController } from '@cobalt-grid/dom/tooltips';
import type { ColumnDef } from '@cobalt-grid/core';
import type { ElementPart } from './host.js';
import type { ElementTooltipOptions } from './types.js';

// `tooltips`: tooltips the grid draws, in place of the browser's `title`. They show on hover and for the active cell or header, hide on Escape
// with the focus where it was, and stay while the pointer is on them. The behaviour is the React grid's, which lives in `@cobalt-grid/dom`.

const CSS = `
.cg-el-tip{position:absolute;z-index:10000;max-width:320px;padding:6px 8px;color:var(--cg-text);background:var(--cg-surface-elevated);border:1px solid var(--cg-border-strong);border-radius:6px;box-shadow:var(--cg-shadow);font-size:12px;overflow-wrap:anywhere}`;

type Renderer = (p: { column: ColumnDef<Record<string, unknown>>; text: string; context?: unknown }) => string | Node | null | undefined;

let serial = 0;

const part: ElementPart = {
  install(cx) {
    cx.css(CSS);
    const wrap = cx.root.querySelector<HTMLElement>('.wrap')!;
    const id = `cg-tip-${++serial}`;
    const options = (): ElementTooltipOptions | null => {
      const v = cx.prop<boolean | ElementTooltipOptions>('tooltips');
      if (v && typeof v === 'object') return v;
      return v || cx.el.hasAttribute('enable-tooltips') ? {} : null;
    };
    let tip: HTMLElement | null = null;
    let control: TooltipController | null = null;
    const columnOf = (el: HTMLElement) => {
      const key = el.getAttribute('data-col-key');
      return key === null ? undefined : (cx.engine.getState().visibleColumns.find((c) => c.key === key) as (ColumnDef<Record<string, unknown>> & { headerTooltipRenderer?: Renderer }) | undefined);
    };
    const remove = () => {
      tip?.remove();
      tip = null;
    };

    const attach = () => {
      control = attachTooltips(wrap, {
        id,
        options,
        inTip: (node) => tip?.contains(node) ?? false,
        // A column with `headerTooltipRenderer` has a tooltip even where its header says nothing of its own
        fallback: (el, kind) => (kind === 'header' && columnOf(el)?.headerTooltipRenderer ? columnOf(el)!.title : undefined),
        hide: remove,
        show({ text, kind, element, rect }) {
          remove();
          const col = kind === 'header' ? columnOf(element) : undefined;
          const content = col?.headerTooltipRenderer
            ? col.headerTooltipRenderer({ column: col, text, context: cx.engine.getContext() })
            : options()?.render
              ? options()!.render!({ text, kind, element })
              : text;
          if (content === null || content === undefined || content === '') return false;
          const box = document.createElement('div');
          box.id = id;
          box.className = 'cg-el-tip';
          box.setAttribute('role', 'tooltip');
          if (typeof content === 'string') box.textContent = content;
          else box.append(content);
          box.style.visibility = 'hidden';
          wrap.append(box);
          // Under the cell and touching it, so the pointer can move onto the tooltip. Over it where there is no room below.
          const w = wrap.getBoundingClientRect();
          const r = box.getBoundingClientRect();
          const rtl = cx.ctx.isRtl();
          let left = (rtl ? rect.right - r.width : rect.left) - w.left - wrap.clientLeft;
          let top = rect.bottom - w.top - wrap.clientTop;
          if (top + r.height > wrap.clientHeight && rect.top - w.top - wrap.clientTop - r.height >= 0) top = rect.top - w.top - wrap.clientTop - r.height;
          left = Math.max(0, Math.min(left, wrap.clientWidth - r.width));
          box.style.left = `${left}px`;
          box.style.top = `${top}px`;
          box.style.visibility = '';
          box.addEventListener('mouseenter', () => control?.keep());
          box.addEventListener('mouseleave', () => control?.hide());
          tip = box;
          return true;
        },
      });
    };
    attach();

    return {
      update() {
        // The options are read at each use. Only turning it off needs work.
        if (options() === null) {
          control?.stop();
          control = null;
        } else if (!control) attach();
      },
      dispose() {
        control?.stop();
        control = null;
        remove();
      },
    };
  },
};
export default part;
