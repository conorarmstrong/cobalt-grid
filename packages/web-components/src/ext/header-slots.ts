import type { ColumnDef } from '@cobalt-grid/core';
import type { HeaderDecorator, HeaderSlotHost } from '@cobalt-grid/dom/header';
import type { ElementColumn, ElementFloatingFilterParams, ElementHeaderButton } from '../renderers.js';
import type { ElementPart } from './host.js';
import { SlotRun } from './slot-fn.js';
import type { ElementFloatingFilterRenderParams, PartApi, SlotFn } from './types.js';

// The header slot host of the element: content of your own in header cells. `headerIcon`, `headerButtons`, `headerRenderer` and
// `floatingFilterComponent` of a column, and `renderFloatingFilter` of the grid. The React grid draws these through portals. Here the
// shared header draws every cell as it always does, and this adds the nodes: an icon before the title, buttons after it, content in
// place of the title, and the content of a floating filter cell.

type Data = Record<string, unknown>;
type Col = ElementColumn<Data>;

interface NameState {
  icon?: { from: unknown; node: HTMLElement };
  buttons?: { from: unknown; items: Map<string, { btn: ElementHeaderButton<Data>; el: HTMLButtonElement }> };
  label?: { key: unknown[]; run: SlotRun };
  /** The column of the last draw, which the buttons read when they are clicked */
  col?: ColumnDef<Data>;
}

interface FilterState {
  key: unknown[];
  run: SlotRun;
}

const same = (a: unknown[], b: unknown[]) => a.length === b.length && a.every((v, i) => v === b[i]);
const asNode = (v: string | Node | null | undefined): Node | null => (v === null || v === undefined || v === '' ? null : typeof v === 'string' ? document.createTextNode(v) : v);

const part: ElementPart<Data> = {
  install(cx) {
    const api = cx.el as unknown as PartApi<Data>;
    const names = new WeakMap<HTMLElement, NameState>();
    const filters = new WeakMap<HTMLElement, FilterState>();
    // The cells in view, to let go of what they hold when the part goes
    const live = new Set<HTMLElement>();

    const iconOf = (st: NameState, col: Col): HTMLElement | null => {
      const from = col.headerIcon;
      if (from === undefined || from === null) return null;
      if (st.icon?.from !== from) {
        const span = document.createElement('span');
        span.className = 'cg-header-icon';
        span.setAttribute('aria-hidden', 'true');
        const made = typeof from === 'function' ? from(col) : from;
        const node = asNode(made);
        if (node) span.append(node);
        st.icon = { from, node: span };
      }
      return st.icon.node;
    };

    const buttonsOf = (st: NameState, col: Col): HTMLButtonElement[] | null => {
      const list = col.headerButtons;
      if (!list?.length) return null;
      if (st.buttons?.from !== list) st.buttons = { from: list, items: new Map() };
      const out: HTMLButtonElement[] = [];
      for (const btn of list) {
        if (btn.hidden?.(col)) continue;
        let have = st.buttons.items.get(btn.key);
        if (have?.btn !== btn) {
          const el = document.createElement('button');
          el.type = 'button';
          el.className = 'cg-header-btn cg-header-tool';
          el.tabIndex = -1;
          el.title = btn.label;
          const icon = typeof btn.icon === 'function' ? btn.icon() : btn.icon;
          const node = asNode(icon);
          if (node) el.append(node);
          el.addEventListener('mousedown', (e) => e.stopPropagation());
          el.addEventListener('click', (e) => {
            e.stopPropagation();
            btn.onClick({ column: st.col ?? col, event: e });
          });
          have = { btn, el };
          st.buttons.items.set(btn.key, have);
        }
        have.el.setAttribute('aria-label', `${btn.label}: ${col.title}`);
        out.push(have.el);
      }
      return out;
    };

    const decorate: HeaderDecorator<Data> = {
      name(m, el) {
        const col = m.col as Col;
        let st = names.get(el);
        if (!st && !m.slotIcon && !m.slotButtons && m.label !== 'slot') return null;
        if (!st) {
          names.set(el, (st = {}));
          live.add(el);
        }
        st.col = col;
        let label: Node | null = null;
        if (m.label === 'slot' && col.headerRenderer) {
          const key = [col, m.sort?.direction, m.sort?.order, m.filtered];
          if (!st.label) st.label = { key: [], run: new SlotRun() };
          if (!same(st.label.key, key)) {
            st.label.key = key;
            st.label.run.run(col.headerRenderer as SlotFn<ColumnDef<Data>>, col);
          }
          label = st.label.run.box;
        } else if (st.label) {
          st.label.run.dispose();
          st.label = undefined;
        }
        return { icon: m.slotIcon ? iconOf(st, col) : null, label, buttons: m.slotButtons ? (buttonsOf(st, col) ?? []) : [] };
      },
      filter(m, el, drawn) {
        const col = m.col as Col;
        const own = col.floatingFilterComponent;
        const all = cx.prop<SlotFn<ElementFloatingFilterRenderParams<Data>>>('renderFloatingFilter');
        if (!m.filterable || (!own && !all)) {
          const gone = filters.get(el);
          if (gone) {
            gone.run.dispose();
            filters.delete(el);
          }
          return null;
        }
        let st = filters.get(el);
        if (!st) {
          filters.set(el, (st = { key: [], run: new SlotRun() }));
          live.add(el);
        }
        const key = [col, own, all, drawn[0], ...m.filters];
        if (!same(st.key, key)) {
          st.key = key;
          if (own) {
            const params: ElementFloatingFilterParams<Data> = {
              column: col,
              filter: m.filters[0],
              filters: m.filters,
              setFilter: (f) => cx.engine.setColumnFilter(f && { ...f, colKey: col.key }, col.key),
            };
            st.run.run(own as SlotFn<ElementFloatingFilterParams<Data>>, params);
          } else {
            st.run.run(all!, {
              column: col,
              colIndex: m.ci,
              filter: m.filters.length === 1 ? m.filters[0] : undefined,
              filters: m.filters,
              setFilter: (f) => cx.engine.setColumnFilter(f, col.key),
              api,
              defaultNode: drawn[0] ?? null,
            });
          }
        }
        return [st.run.box];
      },
      release(el) {
        const n = names.get(el);
        n?.label?.run.dispose();
        filters.get(el)?.run.dispose();
        names.delete(el);
        filters.delete(el);
        live.delete(el);
      },
    };

    const host = (): HeaderSlotHost<Data> => ({
      // A floating filter cell the app draws whole is slotted, so the renderer leaves its events to the app
      wants: (kind, col) => (kind === 'floatingFilter' ? Boolean((col as Col | undefined)?.floatingFilterComponent) : kind === 'headerIcon' || kind === 'headerButtons' || kind === 'header'),
      attach: () => undefined,
      update: () => undefined,
      detach: () => undefined,
      flush: () => undefined,
      decorate,
    });
    cx.header({ slots: host() });
    return {
      // A new host makes the header draw again, which runs the functions with the new one
      update(name) {
        if (name === 'renderFloatingFilter') {
          for (const el of live) {
            const f = filters.get(el);
            if (f) f.key = [];
          }
          cx.header({ slots: host() });
        }
      },
      dispose() {
        for (const el of live) decorate.release?.(el);
        live.clear();
      },
    };
  },
};
export default part;
