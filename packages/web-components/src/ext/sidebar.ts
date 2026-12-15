import type { GridState } from '@cobalt-grid/core';
import { listPanels } from '@cobalt-grid/core/internal/side-bar';
import '../locale-late.js';
import { h } from './h.js';
import type { ElementPart, PartCx } from './host.js';
import { pivotSide, sideOpen } from './side-hosts.js';
import type { Panel } from './sidebar-columns.js';
import { ICONS, svg, type Tr } from './sidebar-ui.js';
import type { ElementSideBar, ElementSideBarPanel } from './types.js';

// The side bar: a strip of buttons at one edge of the rows, each opening a panel beside them, as in the React grid. The panels the grid
// provides (`columns`, `filters`, `pivot` and `groups`) are their own downloads, which load when the panel first opens. `sideBar` is the
// property and `side-bar` the attribute that switches it on.

type Data = Record<string, unknown>;
type Options = ElementSideBar<Data>;

const CSS = `
.cg-sb{display:flex;flex:none;min-height:0;color:var(--cg-text);background:var(--cg-surface);font-size:12.5px}
.cg-sb[hidden],.cg-sb [hidden]{display:none}
.cg-sb-end{border-inline-start:1px solid var(--cg-border)}
.cg-sb-start{order:-1;border-inline-end:1px solid var(--cg-border)}
.cg-sb-end .cg-sb-panel{order:-1;border-inline-end:1px solid var(--cg-border)}
.cg-sb-start .cg-sb-panel{border-inline-start:1px solid var(--cg-border)}
.cg-side-row{position:relative}
.cg-side-row>.gridbox{min-width:0}
.cg-sb-over .cg-sb-panel{position:absolute;inset-block:0;z-index:30;max-width:calc(100% - 85px);background:var(--cg-surface);box-shadow:0 0 12px var(--cg-pin-shadow)}
.cg-sb-over.cg-sb-end .cg-sb-panel{inset-inline-end:37px}
.cg-sb-over.cg-sb-start .cg-sb-panel{inset-inline-start:37px}
.cg-sb-strip{display:flex;flex-direction:column;gap:4px;width:36px;padding:4px}
.cg-sb-tab,.cg-sb-btn,.cg-sb-x{display:inline-flex;align-items:center;justify-content:center;color:inherit;background:none;border:1px solid transparent;border-radius:var(--cg-radius-sm);cursor:pointer}
.cg-sb-tab{width:28px;height:28px;padding:0}
.cg-sb-tab:hover,.cg-sb-btn:hover:not(:disabled){background:var(--cg-accent-soft)}
.cg-sb-tab[aria-expanded=true],.cg-sb-btn[aria-pressed=true]{background:var(--cg-accent-soft);border-color:var(--cg-accent)}
.cg-sb-tab:focus-visible,.cg-sb-btn:focus-visible,.cg-sb-x:focus-visible,.cg-sb-text:focus-visible,.cg-sb-ftoggle:focus-visible,.cg-sb-input:focus-visible,.cg-sb-check input:focus-visible,.cg-sb-item input:focus-visible{outline:2px solid var(--cg-accent);outline-offset:-2px}
.cg-sb-panel{display:flex;flex-direction:column;min-height:0;box-sizing:border-box}
.cg-sb-head{display:flex;align-items:center;justify-content:space-between;padding:6px 8px 6px 12px;border-bottom:1px solid var(--cg-border)}
.cg-sb-body{flex:1;min-height:0;overflow:auto}
.cg-sb-tool,.cg-sb-stack{display:flex;flex-direction:column;gap:8px;padding:10px}
.cg-sb-stack{padding:0}
.cg-sb-input{min-width:0;font:inherit;color:var(--cg-text);background:var(--cg-bg);border:1px solid var(--cg-border);border-radius:var(--cg-radius-sm);padding:4px 8px}
.cg-sb-muted{color:var(--cg-text-muted)}
.cg-sb-row{display:flex;align-items:center;justify-content:space-between;gap:6px}
.cg-sb-text{font:inherit;color:inherit;background:none;border:1px solid var(--cg-border);border-radius:var(--cg-radius-sm);padding:3px 8px;cursor:pointer}
.cg-sb-text:hover:not(:disabled){border-color:var(--cg-accent)}
.cg-sb-text:disabled{opacity:.45;cursor:default}
.cg-sb-check,.cg-sb-item{display:flex;align-items:center;gap:6px}
.cg-sb-list,.cg-sb-chips{display:flex;flex-direction:column;gap:2px;margin:0;padding:0;list-style:none}
.cg-sb-item{padding:2px 4px;border-radius:var(--cg-radius-sm);border:1px solid transparent}
.cg-sb-before{box-shadow:inset 0 2px 0 var(--cg-accent)}
.cg-sb-after{box-shadow:inset 0 -2px 0 var(--cg-accent)}
.cg-sb-grip{display:inline-flex;color:var(--cg-text-muted);cursor:grab}
.cg-sb-label{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.cg-sb-actions{display:inline-flex;gap:2px}
.cg-sb-btn{width:22px;height:22px;padding:0}
.cg-sb-btn:disabled{opacity:.35;cursor:default}
.cg-sb-area{display:flex;flex-direction:column;gap:4px;padding:6px 8px;border:1px dashed var(--cg-border-strong);border-radius:var(--cg-radius-sm)}
.cg-sb-over{border-color:var(--cg-accent);background:var(--cg-accent-soft)}
.cg-sb-area-title{font-weight:600}
.cg-sb-chips{flex-direction:row;flex-wrap:wrap;gap:4px}
.cg-sb-chip{display:inline-flex;align-items:center;gap:4px;padding:2px 4px 2px 8px;background:var(--cg-surface-elevated);border:1px solid var(--cg-border-strong);border-radius:999px}
.cg-sb-x{min-width:18px;height:18px;padding:0 4px}
.cg-sb-x:hover{background:var(--cg-accent-soft)}
.cg-sb-agg{padding:1px 4px}
.cg-sb-filters{display:flex;flex-direction:column}
.cg-sb-frow{display:flex;align-items:center;justify-content:space-between;gap:4px;border-bottom:1px solid var(--cg-border)}
.cg-sb-ftoggle{flex:1;min-width:0;display:flex;align-items:center;gap:6px;padding:6px 4px;font:inherit;color:inherit;text-align:start;background:none;border:0;cursor:pointer}
.cg-sb-caret{display:inline-block}
[dir=rtl] .cg-sb-caret{transform:scaleX(-1)}
.cg-sb-ftitle{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.cg-sb-summary{margin-inline-start:auto;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11px}
.cg-sb-fbody{border-bottom:1px solid var(--cg-border)}
.cg-sb .fbar{margin:-10px -10px 0;border-bottom:1px solid var(--cg-border)}
.cg-sb .fbar .xin{min-width:0}
.cg-pivot-side{padding:0}
@media (forced-colors:active){.cg-sb{border:1px solid CanvasText}.cg-sb-tab[aria-expanded=true],.cg-sb-btn[aria-pressed=true]{outline:2px solid Highlight}}
`;

interface Resolved {
  key: string;
  title: string;
  /** The path of a built-in icon */
  path?: string;
  /** The icon of a panel of your own: text, or an element */
  icon?: string | Node;
  mount(cx: PartCx, body: HTMLElement, o: () => Options, close: () => void): Panel | Promise<Panel>;
}

/** The panels the grid provides. Each loads when it first opens. */
const BUILT_IN: Record<string, { title: string; icon: string; mount: Resolved['mount'] }> = {
  columns: { title: 'columns', icon: ICONS.columns, mount: (cx, body) => import('./sidebar-columns.js').then((m) => m.mountColumns(cx, body)) },
  filters: { title: 'filter', icon: ICONS.filter, mount: (cx, body, o) => import('./sidebar-filters.js').then((m) => m.mountFilters(cx, body, o)) },
  pivot: {
    title: 'pivot',
    icon: ICONS.pivot,
    mount(cx, body) {
      // The pivot part draws its panel here, in place of under the grid, until this one closes
      body.classList.add('cg-pivot-side');
      pivotSide.set(cx.el, body);
      void cx.ask('@pivot').then(() => cx.ask('pivot-panel'));
      return {
        render() {},
        dispose() {
          pivotSide.delete(cx.el);
          void cx.ask('pivot-panel');
        },
      };
    },
  },
  groups: { title: 'groupsPanelTitle', icon: ICONS.group, mount: (cx, body) => import('./sidebar-columns.js').then((m) => m.mountGroups(cx, body)) },
};
const DEFAULTS = ['columns', 'filters', 'pivot'];

let nextId = 0;

const part: ElementPart = {
  install(cx) {
    cx.css(CSS);
    const t = cx.ctx.t as Tr;
    const uid = `cg-sb${nextId++}`;
    const value = (): boolean | Options | undefined => cx.prop('sideBar');
    const enabled = (): boolean => Boolean(value()) || cx.el.hasAttribute('side-bar');
    const opts = (): Options => {
      const v = value();
      return typeof v === 'object' && v ? v : {};
    };
    const state = (): GridState<Data> => cx.engine.getState() as GridState<Data>;

    const resolve = (): Resolved[] => {
      // A key given twice keeps its first panel
      const seen = new Set<string>();
      return listPanels<ElementSideBarPanel<Data>>(opts().panels, DEFAULTS, (name) => Object.prototype.hasOwnProperty.call(BUILT_IN, name))
        .filter((p) => {
          const k = typeof p === 'string' ? p : p.key;
          return !seen.has(k) && (seen.add(k), true);
        })
        .map((p): Resolved => {
        if (typeof p === 'string') return { key: p, title: t(BUILT_IN[p].title), path: BUILT_IN[p].icon, mount: BUILT_IN[p].mount };
        return {
          key: p.key,
          title: p.title,
          icon: p.icon,
          mount(c, body, _o, close) {
            const out = p.render({ engine: c.engine, state: state(), t, close });
            if (typeof out === 'string') body.textContent = out;
            else if (out && typeof out === 'object') body.append(out);
            return { render() {}, dispose: typeof out === 'function' ? out : undefined };
          },
        };
      });
    };

    const box = cx.slot('side');
    box.classList.add('cg-sb');
    const strip = h('div', { class: 'cg-sb-strip', role: 'toolbar', 'aria-orientation': 'vertical', 'aria-label': t('sideBar') });
    box.append(strip);
    // A grid narrower than 520 pixels gets the panel over its rows, so the rows keep room (WCAG 1.4.10). The row's own width decides, not the screen's.
    const row = box.parentElement;
    const watch = row && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => box.classList.toggle('cg-sb-over', row.clientWidth < 520)) : null;
    if (row) watch?.observe(row);
    let stripKey = '';
    // The one button of the strip that Tab reaches: the one the focus was last on
    let stop = '';
    let current: { key: string; el: HTMLElement; panel: Panel | null; token: number } | null = null;
    let token = 0;
    let lastProp: string | null | undefined;

    const tab = (key: string): HTMLElement | undefined => [...strip.querySelectorAll<HTMLElement>('[data-panel]')].find((b) => b.dataset.panel === key);

    const tabs = (): HTMLElement[] => [...strip.querySelectorAll<HTMLElement>('[data-panel]')];
    const roving = (): void => {
      const all = tabs();
      const at = all.find((b) => b.dataset.panel === stop) ?? all[0];
      for (const b of all) b.tabIndex = b === at ? 0 : -1;
    };
    strip.addEventListener('focusin', (e) => {
      const key = (e.target as HTMLElement).dataset?.panel;
      if (key === undefined) return;
      stop = key;
      roving();
    });
    strip.addEventListener('keydown', (e) => {
      const all = tabs();
      const i = all.indexOf(e.target as HTMLElement);
      if (i < 0 || e.defaultPrevented) return;
      const to = e.key === 'ArrowDown' ? (i + 1) % all.length : e.key === 'ArrowUp' ? (i - 1 + all.length) % all.length : e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1 : -1;
      if (to < 0) return;
      e.preventDefault();
      all[to].focus();
    });

    const drawStrip = (list: Resolved[]): void => {
      const sig = list.map((p) => `${p.key}\u0000${p.title}`).join('\u0001');
      if (sig === stripKey) return;
      stripKey = sig;
      strip.replaceChildren(
        ...list.map((p) => {
          const b = h('button', { type: 'button', class: 'cg-sb-tab', 'data-panel': p.key, title: p.title, 'aria-label': p.title, 'aria-expanded': String(current?.key === p.key), 'aria-controls': current?.key === p.key ? `${uid}-panel` : undefined });
          if (p.path) b.append(svg(p.path));
          else if (typeof p.icon === 'string') b.append(p.icon);
          else b.append(p.icon ? p.icon.cloneNode(true) : svg(ICONS.sideBar));
          b.addEventListener('click', () => set(current?.key === p.key ? null : p.key, 'user'));
          return b;
        })
      );
      roving();
    };

    /** Shows the panel, or none. Nothing is told by the app's callbacks. `quiet` keeps the grid's events back too, as when the part goes with its element. */
    const show = (key: string | null, quiet = false): void => {
      if (current?.key === key) return;
      const was = current;
      if (was) {
        token++;
        was.panel?.dispose?.();
        was.el.remove();
        current = null;
        tab(was.key)?.setAttribute('aria-expanded', 'false');
        tab(was.key)?.removeAttribute('aria-controls');
        if (was.key === 'filters' && !quiet) cx.emit('cobalt-filter-closed', { ui: 'sideBar' });
      }
      if (!quiet) {
        if (key === null) sideOpen.delete(cx.el);
        else sideOpen.set(cx.el, key);
      }
      const p = key === null ? undefined : resolve().find((r) => r.key === key);
      if (!p) return;
      const mine = ++token;
      const body = h('div', { class: 'cg-sb-body' });
      const el = h('div', { id: `${uid}-panel`, class: 'cg-sb-panel', role: 'region', 'aria-labelledby': `${uid}-title` });
      el.style.width = `${opts().width ?? 280}px`;
      const shut = h('button', { type: 'button', class: 'cg-sb-tab', title: t('sideBarClose'), 'aria-label': t('sideBarClose') }, svg(ICONS.close));
      shut.addEventListener('click', () => close());
      el.append(h('div', { class: 'cg-sb-head' }, h('strong', { id: `${uid}-title` }, p.title), shut), body);
      el.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape' || e.defaultPrevented) return;
        // A search box with text clears itself on Escape, and the panel stays
        const target = e.target as HTMLInputElement;
        if (target.type === 'search' && target.value !== '') return;
        e.stopPropagation();
        close();
      });
      box.append(el);
      current = { key: p.key, el, panel: null, token: mine };
      const button = tab(p.key);
      button?.setAttribute('aria-expanded', 'true');
      button?.setAttribute('aria-controls', `${uid}-panel`);
      if (p.key === 'filters' && !quiet) cx.emit('cobalt-filter-opened', { ui: 'sideBar' });
      // A panel that cannot be made leaves no half-open box behind
      const fail = (): void => {
        if (current?.token === mine) show(null);
        cx.notify(t('loadFailed'));
      };
      const adopt = (panel: Panel): void => {
        if (current?.token !== mine) return panel.dispose?.();
        current.panel = panel;
        panel.render(state());
      };
      try {
        const made = p.mount(cx, body, opts, () => close());
        if (made instanceof Promise) void made.then(adopt).catch(fail);
        else adopt(made);
      } catch {
        fail();
      }
    };

    /** The person, a method or the property changes the open panel */
    function set(key: string | null, source: 'user' | 'api' | 'prop'): void {
      const o = opts();
      if (source !== 'prop' && (current?.key ?? null) !== key) {
        o.onOpenChange?.(key);
        cx.emit('cobalt-side-bar-change', { open: key });
        // With `open` and `onOpenChange` both given the app holds the panel: it opens when the app sets `open`
        if (o.open !== undefined && o.onOpenChange) return;
      }
      show(key);
    }

    const close = (): void => {
      const key = current?.key;
      set(null, 'user');
      // The focus follows only a close that happened: an app that holds the panel open keeps it
      if (key && !current) tab(key)?.focus({ preventScroll: true });
    };

    const sync = (): void => {
      const on = enabled();
      box.hidden = !on;
      if (!on) {
        lastProp = undefined;
        return show(null);
      }
      const o = opts();
      box.classList.toggle('cg-sb-start', o.position === 'start');
      box.classList.toggle('cg-sb-end', o.position !== 'start');
      const list = resolve();
      drawStrip(list);
      if (current && !list.some((p) => p.key === current!.key)) show(null);
      if (current) current.el.style.width = `${o.width ?? 280}px`;
      // A panel reads the options it was given as they are now
      current?.panel?.render(state());
      if (o.open !== undefined && o.open !== lastProp) {
        lastProp = o.open;
        show(o.open);
      }
    };
    sync();
    // The panel that was open when this part went with its element opens again, unless `open` says which
    const was = sideOpen.get(cx.el);
    if (was !== undefined && !current && opts().open === undefined && enabled()) show(was, true);

    return {
      update: sync,
      render(s) {
        if (enabled()) current?.panel?.render(s as GridState<Data>);
      },
      methods: {
        openSideBar: (key?: string) => {
          if (!enabled()) return;
          const list = resolve();
          const to = key ?? list[0]?.key;
          if (to !== undefined && list.some((p) => p.key === to)) set(to, 'api');
        },
        closeSideBar: () => enabled() && set(null, 'api'),
        getSideBarPanel: () => current?.key ?? null,
      } as never,
      dispose: () => {
        watch?.disconnect();
        show(null, true);
      },
    };
  },
};
export default part;
