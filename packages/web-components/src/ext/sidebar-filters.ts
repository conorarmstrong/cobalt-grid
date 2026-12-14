import type { ColumnDef, ColumnFilter, GridState } from '@cobalt-grid/core';
import { filterSummary } from '@cobalt-grid/core/internal/side-bar';
import { buildFilterPanel } from '../filters.js';
import { MENU_CSS } from '../menu-part.js';
import { FILTER_BAR_CSS } from '../filter-bar.js';
import type { FilterBarOptions } from '../row-options.js';
import '../locale-late.js';
import { h } from './h.js';
import type { PartCx } from './host.js';
import type { Panel } from './sidebar-columns.js';
import { keepFocus } from './sidebar-columns.js';
import type { Tr } from './sidebar-ui.js';

// The filters panel of the side bar: the saved filters and the expression box above, a quick search, and every filterable column with its
// filter editor under its name. The editor is the one of the column menu, and the saved filters and the expression box are the filter bar's.

type Data = Record<string, unknown>;
const offered = (c: ColumnDef<Data>): boolean => c.filterable !== false && c.dataType !== 'sparkline' && c.dataType !== 'actions';
let nextId = 0;

export function mountFilters(cx: PartCx, body: HTMLElement, options: FilterBarOptions): Panel {
  const t = cx.ctx.t as Tr;
  cx.css(MENU_CSS);
  const uid = `cg-sbf${nextId++}`;
  let search = '';
  let open: string | null = null;
  let editor: { key: string; node: HTMLElement; sig: string } | null = null;
  let listKey = '';
  let bar: { update(state: GridState<Data>): void; destroy(): void } | null = null;

  const quick = h('input', { type: 'search', class: 'cg-sb-input', placeholder: t('searchPlaceholder'), 'aria-label': t('searchPlaceholder') });
  quick.addEventListener('input', () => cx.engine.setQuickSearch(quick.value));
  const find = h('input', { type: 'search', class: 'cg-sb-input', placeholder: t('searchColumns'), 'aria-label': t('searchColumns') });
  find.addEventListener('input', () => {
    search = find.value;
    draw(cx.engine.getState() as GridState<Data>);
  });
  const list = h('div', { class: 'cg-sb-filters' });
  const note = h('span', { class: 'cg-sb-muted' }, t('filtersPanelNone'));
  const clear = h('button', { type: 'button', class: 'cg-sb-text' }, t('clearFilters'));
  clear.addEventListener('click', () => {
    reset();
    cx.engine.clearFilters();
  });
  const foot = h('div', { class: 'cg-sb-row', 'aria-live': 'polite' }, note, clear);
  const root = h('div', { class: 'cg-sb-tool', role: 'region', 'aria-label': t('filter') });
  root.append(quick, find, list, foot);
  body.append(root);

  if (options.savedFilters || options.filterExpression) {
    cx.css(FILTER_BAR_CSS);
    void import('../filter-bar.js').then((m) => {
      if (!root.isConnected) return;
      const made = new m.FilterBar<Data>(cx.ctx, () => options, (key) => toggle(key, true), () => undefined);
      bar = made;
      root.prepend(made.el);
      made.update(cx.engine.getState() as GridState<Data>);
    });
  }

  /** The editor is built again at the next draw, as a filter set from outside it needs */
  const reset = (): void => {
    editor = null;
    listKey = '';
  };

  const toggle = (key: string, on: boolean): void => {
    open = on ? key : open === key ? null : open;
    listKey = '';
    draw(cx.engine.getState() as GridState<Data>);
  };

  const draw = (state: GridState<Data>): void => {
    if (document.activeElement !== quick && cx.root.activeElement !== quick && quick.value !== state.quickSearch) quick.value = state.quickSearch;
    const needle = search.trim().toLowerCase();
    const columns = state.columns.filter((c) => offered(c) && (!needle || c.title.toLowerCase().includes(needle)));
    const byCol = (key: string): ColumnFilter[] => state.filters.filter((f) => f.colKey === key);
    const active = state.filters.length > 0 || (state.compoundFilter?.conditions.length ?? 0) > 0 || state.quickSearch !== '';
    note.hidden = active;
    clear.disabled = !active;
    bar?.update(state);
    // A filter set from outside the editor, by a button or a saved filter, draws the editor again. One it wrote itself leaves it as it is.
    if (editor) {
      const sig = JSON.stringify(byCol(editor.key));
      if (editor.sig !== sig && !editor.node.contains(cx.root.activeElement)) {
        reset();
      } else editor.sig = sig;
    }
    // The list is drawn again only when its columns or the open one change, so a box the user is typing in stays. The summaries follow the state.
    const key = `${open}|${columns.map((c) => `${c.key}\u0000${c.title}`).join('\u0001')}`;
    if (key !== listKey) {
      listKey = key;
      keepFocus(cx.root, body, () => {
        if (editor && editor.key !== open) editor = null;
        list.replaceChildren(
          ...columns.map((col) => {
            const isOpen = open === col.key;
            const id = `${uid}-${columns.indexOf(col)}`;
            const caret = h('span', { class: 'cg-sb-caret', 'aria-hidden': 'true' }, isOpen ? '▾' : '▸');
            const summary = h('span', { class: 'cg-sb-summary cg-sb-muted', 'data-sum': col.key });
            const head = h('button', { type: 'button', class: 'cg-sb-ftoggle', 'aria-expanded': String(isOpen), 'aria-controls': id, 'data-k': `toggle:${col.key}` }, caret, h('span', { class: 'cg-sb-ftitle' }, col.title), summary);
            head.addEventListener('click', () => toggle(col.key, !isOpen));
            const remove = h('button', { type: 'button', class: 'cg-sb-x', 'aria-label': t('filterRemove', { column: col.title }), title: t('filterRemove', { column: col.title }), 'data-k': `rm:${col.key}`, 'data-rm': col.key }, '×');
            remove.addEventListener('click', () => {
              reset();
              cx.engine.setColumnFilter(null, col.key);
            });
            const item = h('div', { class: 'cg-sb-fitem' }, h('div', { class: 'cg-sb-frow' }, head, remove));
            if (isOpen) {
              editor = editor?.key === col.key ? editor : { key: col.key, node: buildFilterPanel(cx.ctx, col), sig: JSON.stringify(byCol(col.key)) };
              const panel = h('div', { id, class: 'cg-sb-fbody' }, editor.node);
              item.append(panel);
            }
            return item;
          })
        );
      });
    }
    for (const s of list.querySelectorAll<HTMLElement>('[data-sum]')) {
      const col = columns.find((c) => c.key === s.dataset.sum)!;
      const mine = byCol(col.key);
      s.textContent = mine.length ? filterSummary(mine, col) : '';
    }
    for (const r of list.querySelectorAll<HTMLElement>('[data-rm]')) r.hidden = byCol(r.dataset.rm!).length === 0;
  };

  draw(cx.engine.getState() as GridState<Data>);
  return { render: draw, dispose: () => bar?.destroy() };
}
