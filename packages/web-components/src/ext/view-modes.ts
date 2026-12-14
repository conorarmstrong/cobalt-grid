import { CARD_BREAKPOINT, CARD_GAP, CARD_HEIGHT, attachViewModes, cardModel, cardRange, cardScrollTop, type AlignedGridLike } from '@cobalt-grid/dom/view-modes';
import type { GridRow, GridState } from '@cobalt-grid/core';
import '../locale-late.js';
import type { ElementPart } from './host.js';
import type { ElementAlignedGrid, ElementCardView } from './types.js';

// The three view modes, as one part: the page scrolls the grid under a sticky header, a narrow grid shows its rows as cards, and grids keep
// their column widths and their horizontal scroll in step. The logic is the React grid's, from `@cobalt-grid/dom/view-modes`. The cards are
// drawn here.

const CSS = `
.wrap:has(.cg-paged){height:auto!important}
.gridbox:has(.cg-paged),.grid:has(.cg-paged){flex:none}
.viewport.cg-paged{flex:none;overflow-y:hidden}
.cg-cards{flex:1 1 auto;min-height:0;display:flex;flex-direction:column;background:var(--cg-bg)}
.cg-cards-bar{display:flex;gap:8px;padding:8px;border-bottom:1px solid var(--cg-border)}
.cg-cards-sort{flex:1;min-width:0;background:var(--cg-bg);border:1px solid var(--cg-border);border-radius:var(--cg-radius-sm);padding:5px 8px}
.cg-cards-list{flex:1;min-height:0;overflow:auto;display:flex;flex-direction:column;gap:8px;padding:8px;overscroll-behavior:contain}
.cg-card{flex:none;padding:10px 12px;border:1px solid var(--cg-border);border-radius:var(--cg-radius);background:var(--cg-root-bg);outline:none;cursor:default}
.cg-card:focus-visible{box-shadow:0 0 0 2px var(--cg-accent-soft);border-color:var(--cg-accent)}
.cg-card-selected{border-color:var(--cg-accent);background:var(--cg-accent-soft)}
.cg-card-title{font-weight:600;margin-bottom:4px}
.cg-card-fields{display:grid;grid-template-columns:max-content 1fr;gap:2px 12px;margin:0}
.cg-card-fields dt{color:var(--cg-text-muted)}
.cg-card-fields dd{margin:0;min-width:0;overflow-wrap:anywhere}
.cg-cards-empty{padding:24px;text-align:center;opacity:.7}
.cg-cards-spacer{flex:none}
`;

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  return e;
};

/** The element, or the object, as something that has an engine and a horizontal scroll */
const adapters = new WeakMap<object, AlignedGridLike>();
function adapt(g: ElementAlignedGrid): AlignedGridLike {
  if (!('gridEngine' in g)) return g;
  let a = adapters.get(g);
  if (!a) {
    const port = () => g.shadowRoot?.querySelector<HTMLElement>('.cg-viewport');
    adapters.set(g, (a = { engine: g.gridEngine as never, getScrollPosition: () => ({ left: port()?.scrollLeft ?? 0 }), scrollTo: ({ left }) => void (port() && (port()!.scrollLeft = left)) }));
  }
  return a;
}

const part: ElementPart = {
  install(cx) {
    cx.css(CSS);
    const root = cx.root;
    const wrap = root.querySelector<HTMLElement>('.wrap')!;
    const box = root.querySelector<HTMLElement>('.gridbox')!;
    const grid = root.querySelector<HTMLElement>('.grid')!;
    const viewport = root.querySelector<HTMLElement>('.cg-viewport')!;
    const t = cx.ctx.t;
    const live = () => cx.engine.getState() as GridState<Record<string, unknown>>;

    // ---- the cards ----
    let list: HTMLDivElement | null = null;
    let cards: HTMLElement | null = null;
    let select: HTMLSelectElement | null = null;
    let dir: HTMLButtonElement | null = null;
    let watch: ResizeObserver | null = null;
    let view = { top: 0, height: 0 };
    let unit = CARD_HEIGHT + CARD_GAP;
    let current = 0;
    const made = new Map<string, { node: HTMLElement; sig: string; done: (() => void) | null }>();

    const options = (): ElementCardView => {
      const v = cx.prop<boolean | ElementCardView>('cardView');
      return typeof v === 'object' && v !== null ? v : {};
    };
    const breakpoint = (): number | undefined => {
      const v = cx.prop<boolean | ElementCardView>('cardView');
      const attr = cx.el.getAttribute('card-view');
      if (!v && attr === null) return undefined;
      const own = typeof v === 'object' && v !== null ? v.breakpoint : undefined;
      return own ?? (Number(attr) || CARD_BREAKPOINT);
    };
    const selectable = () => cx.el.hasAttribute('row-selection');
    const toggle = (id: GridRow['id']) => {
      if (selectable()) cx.engine.toggleRowSelection(id);
    };

    const release = (key: string) => {
      const m = made.get(key);
      made.delete(key);
      m?.done?.();
      m?.node.remove();
    };

    const draw = (again = true): void => {
      if (!list || !cards) return;
      const state = live();
      const o = options();
      const { rows, titleCol, fieldCols, sortable } = cardModel(state, o);
      const { first, last } = cardRange(rows.length, view.top, view.height, unit);
      const active = Math.min(current, Math.max(0, rows.length - 1));
      const sort = state.sortModel[0];
      // The sort box and its direction button
      const sig = sortable.map((c) => `${c.key}:${c.title}`).join('|');
      if (select!.dataset.sig !== sig) {
        select!.dataset.sig = sig;
        select!.replaceChildren(new Option(t('sortBy'), ''), ...sortable.map((c) => new Option(c.title, c.key)));
      }
      select!.value = sort?.colKey ?? '';
      dir!.hidden = !sort;
      if (sort) {
        dir!.textContent = sort.direction === 'asc' ? '↑' : '↓';
        dir!.setAttribute('aria-label', sort.direction === 'asc' ? t('ascending') : t('descending'));
      }
      list.setAttribute('aria-rowcount', String(rows.length));
      if (selectable()) list.setAttribute('aria-multiselectable', 'true');
      else list.removeAttribute('aria-multiselectable');

      // The nodes, in order: a spacer for the cards above, the cards in view, a spacer for the cards below
      const want: HTMLElement[] = [];
      const spacer = (n: number, cls = 'cg-cards-spacer') => {
        const s = el('div', cls);
        s.setAttribute('aria-hidden', 'true');
        s.style.height = `${n}px`;
        return s;
      };
      if (rows.length === 0) {
        const empty = el('div', 'cg-cards-empty');
        empty.textContent = t('noRows');
        want.push(empty);
      }
      if (first > 0) want.push(spacer(first * unit - CARD_GAP));
      const keep = new Set<string>();
      for (let i = first; i < last; i++) {
        const row = rows[i];
        const key = String(row.id);
        keep.add(key);
        const selected = state.selectedRowIds.has(row.id);
        const title = titleCol ? cx.engine.formatCellValue(row, titleCol.key) : '';
        const fields = fieldCols.map((column) => ({ column, text: cx.engine.formatCellValue(row, column.key) }));
        // A card is drawn again only when its text or its place in the list changed
        const stamp = `${i}|${selected}|${title}|${fields.map((f) => `${f.column.key}=${f.text}`).join('\n')}|${o.renderCard ? 'r' : ''}`;
        let m = made.get(key);
        if (!m) {
          const node = el('div', 'cg-card');
          node.setAttribute('role', 'option');
          node.dataset.rid = key;
          node.addEventListener('focus', () => (current = Number(node.dataset.card)));
          node.addEventListener('click', () => toggle(row.id));
          node.addEventListener('keydown', (e) => onKey(e, Number(node.dataset.card), node));
          made.set(key, (m = { node, sig: '', done: null }));
        }
        m.node.dataset.card = String(i);
        m.node.className = `cg-card${selected ? ' cg-card-selected' : ''}`;
        if (selectable()) m.node.setAttribute('aria-selected', String(selected));
        else m.node.removeAttribute('aria-selected');
        m.node.setAttribute('aria-posinset', String(i + 1));
        m.node.setAttribute('aria-setsize', String(rows.length));
        m.node.tabIndex = i === (active >= first && active < last ? active : first) ? 0 : -1;
        if (m.sig !== stamp) {
          m.sig = stamp;
          m.done?.();
          m.done = null;
          m.node.replaceChildren();
          if (o.renderCard) {
            const out = o.renderCard({ row, rowIndex: i, title, fields, selected }, m.node);
            if (typeof out === 'function') m.done = out;
            else if (typeof out === 'string') m.node.textContent = out;
            else if (out) m.node.append(out);
          } else {
            const head = el('div', 'cg-card-title');
            head.textContent = title;
            const dl = el('dl', 'cg-card-fields');
            for (const f of fields) {
              const dt = el('dt');
              dt.textContent = f.column.title;
              const dd = el('dd');
              dd.textContent = f.text;
              dl.append(dt, dd);
            }
            m.node.append(head, dl);
          }
        }
        want.push(m.node);
      }
      for (const key of [...made.keys()]) if (!keep.has(key)) release(key);
      if (last < rows.length) want.push(spacer((rows.length - last) * unit - CARD_GAP));
      // Put the nodes in order without moving the ones that are in place, so the card with the focus keeps it
      want.forEach((n, i) => {
        if (list!.children[i] !== n) list!.insertBefore(n, list!.children[i] ?? null);
      });
      while (list.children.length > want.length) list.lastElementChild!.remove();

      // The height of a card is measured from the ones drawn, and the list is drawn again at once if that moved the window
      const heights = [...made.values()].map((m) => m.node.offsetHeight).filter((h) => h > 0);
      if (heights.length > 0) {
        const next = Math.round(heights.reduce((a, b) => a + b, 0) / heights.length) + CARD_GAP;
        if (again && Math.abs(next - unit) > 1) {
          unit = next;
          return draw(false);
        }
      }
      if (again && list.clientHeight !== view.height) {
        view = { ...view, height: list.clientHeight };
        draw(false);
      }
    };

    const move = (to: number, rows: number): void => {
      const next = Math.max(0, Math.min(rows - 1, to));
      if (list) {
        const top = cardScrollTop(next, unit, view.top, list.clientHeight);
        list.scrollTop = top;
        view = { top, height: list.clientHeight };
      }
      current = next;
      draw();
      list?.querySelector<HTMLElement>(`[data-card="${next}"]`)?.focus();
    };
    const onKey = (e: KeyboardEvent, index: number, node: HTMLElement): void => {
      if (e.target !== node) return;
      const rows = cardModel(live(), options()).rows;
      const id = rows[index]?.id;
      const keys: Record<string, () => void> = {
        ArrowDown: () => move(index + 1, rows.length),
        ArrowUp: () => move(index - 1, rows.length),
        Home: () => move(0, rows.length),
        End: () => move(rows.length - 1, rows.length),
        Enter: () => id !== undefined && toggle(id),
        ' ': () => id !== undefined && toggle(id),
      };
      const act = keys[e.key];
      if (!act) return;
      e.preventDefault();
      act();
    };

    const openCards = (): void => {
      cards = el('div', 'cg-cards');
      const bar = el('div', 'cg-cards-bar');
      select = el('select', 'cg-cards-sort');
      select.setAttribute('aria-label', t('sortBy'));
      select.addEventListener('change', () => cx.engine.setSortModel(select!.value ? [{ colKey: select!.value, direction: live().sortModel[0]?.direction ?? 'asc' }] : []));
      dir = el('button', 'btn cg-cards-dir');
      dir.type = 'button';
      dir.addEventListener('click', () => {
        const s = live().sortModel[0];
        if (s) cx.engine.setSortModel([{ colKey: s.colKey, direction: s.direction === 'asc' ? 'desc' : 'asc' }]);
      });
      bar.append(select, dir);
      list = el('div', 'cg-cards-list');
      list.setAttribute('role', 'listbox');
      list.setAttribute('aria-label', t('rows'));
      list.addEventListener('scroll', () => {
        view = { top: list!.scrollTop, height: list!.clientHeight };
        draw();
      });
      cards.append(bar, list);
      // The table is hidden, not removed, so the grid keeps its place and its state
      grid.style.display = 'none';
      box.append(cards);
      view = { top: 0, height: list.clientHeight };
      draw();
      // WebKit measures the list before the styles and the grid's height apply, so the window is worked out again when the list is sized
      if (typeof ResizeObserver !== 'undefined') {
        watch = new ResizeObserver(() => {
          if (!list || list.clientHeight === view.height) return;
          view = { top: list.scrollTop, height: list.clientHeight };
          draw();
        });
        watch.observe(list);
      }
    };
    const closeCards = (): void => {
      watch?.disconnect();
      watch = null;
      for (const key of [...made.keys()]) release(key);
      cards?.remove();
      cards = list = select = dir = null;
      grid.style.display = '';
      view = { top: 0, height: 0 };
      current = 0;
    };
    const setCards = (on: boolean): void => {
      if (on && !cards) openCards();
      else if (!on && cards) closeCards();
    };

    // ---- the three modes ----
    const header = () => root.querySelector<HTMLElement>('.cg-header');
    const modes = attachViewModes({ root: wrap, viewport, header, bottom: () => null, engine: cx.engine, setCards }, {});
    const aligned = () => (cx.prop<ReadonlyArray<ElementAlignedGrid | null | undefined>>('alignedGrids') ?? []).map((g) => (g ? adapt(g) : g));
    const sync = (): void => {
      modes.update({ pageScroll: cx.el.hasAttribute('page-scroll'), cardBreakpoint: breakpoint(), alignedGrids: aligned() });
      // A grid the page scrolls is measured against the window now
      cx.redraw();
    };
    sync();

    return {
      update: sync,
      render: () => draw(),
      dispose() {
        modes.dispose();
        closeCards();
      },
    };
  },
};
export default part;
