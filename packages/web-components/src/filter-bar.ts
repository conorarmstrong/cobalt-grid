// The bar above the grid for the filter tools: pills for the filters, groups and columns, the box for a filter typed as an expression, and
// the saved filters. It loads the first time a grid sets one of `filterPills`, `filterExpression` or `savedFilters`.
import './locale-late.js';
import type { ColumnDef, ColumnFilter, CompoundFilter, GridEngine, GridState } from '@cobalt-grid/core';
import { canGroupColumn } from './column-rules.js';
import { filterToText } from '@cobalt-grid/core/internal';
import { filterExpressionText, parseFilterExpression } from '@cobalt-grid/core/internal/filter-expression';
import type { GridContext } from './context.js';
import { el } from './dom.js';
import type { FilterBarOptions, SavedFilter } from './row-options.js';

export const FILTER_BAR_CSS = `
.fbar{display:flex;flex-direction:column;gap:6px;padding:6px 10px;font-size:12px;color:var(--cg-text-muted);background:var(--cg-surface);border-bottom:1px solid var(--cg-border)}
.fbar[hidden]{display:none}
.fbar .prow,.fbar .xrow,.fbar .srow{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.fbar .ptitle{min-width:56px}
.fbar .pill{display:inline-flex;align-items:center;gap:2px;height:24px;padding-inline:4px;font-size:12px;color:var(--cg-text);background:var(--cg-surface-elevated);border:1px solid var(--cg-border-strong);border-radius:999px}
.fbar .pill.over{box-shadow:inset 0 0 0 1px var(--cg-accent)}
.fbar .plabel,.fbar .px,.fbar .sname,.fbar .sx{background:none;border:0;padding:0 6px;font:inherit;color:inherit;cursor:pointer;border-radius:999px}
.fbar .plabel:hover,.fbar .px:hover,.fbar .sname:hover,.fbar .sx:hover,.fbar .plabel:focus-visible,.fbar .px:focus-visible,.fbar .sname:focus-visible,.fbar .sx:focus-visible{background:var(--cg-accent-soft)}
.fbar input,.fbar select{background:var(--cg-bg);color:var(--cg-text);border:1px solid var(--cg-border);border-radius:var(--cg-radius-sm);padding:3px 8px;font:inherit}
.fbar .xin{flex:1;min-width:200px}
.fbar .xin[aria-invalid=true]{border-color:var(--cg-danger,#e5484d)}
.fbar .xnote{color:var(--cg-text-muted);font-size:11px}
.fbar .xerr{color:var(--cg-danger,#e5484d)}
.fbar .sname[aria-pressed=true]{background:var(--cg-accent-soft)}
`;

const ALL = ['filters', 'groups', 'columns'] as const;
type Section = (typeof ALL)[number];

/** The filters a saved filter holds, from the engine */
const capture = <T>(engine: GridEngine<T>, name: string): SavedFilter => {
  const s = engine.serializeState();
  return { name, filters: s.filters ?? [], compoundFilter: s.compoundFilter ?? null, quickSearch: s.quickSearch ?? '' };
};
const same = (a: SavedFilter, b: SavedFilter) => JSON.stringify([a.filters, a.compoundFilter, a.quickSearch]) === JSON.stringify([b.filters, b.compoundFilter, b.quickSearch]);
const isEmpty = (f: SavedFilter) => f.filters.length === 0 && !f.compoundFilter && f.quickSearch === '';
const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

function stored(options: FilterBarOptions['savedFilters']): SavedFilter[] {
  const o = typeof options === 'object' ? options : undefined;
  if (!o?.storageKey) return [];
  try {
    const store = o.storage ?? window.localStorage;
    const list: unknown = JSON.parse(store.getItem(o.storageKey) ?? '[]');
    return Array.isArray(list) ? list.filter((f): f is SavedFilter => typeof f?.name === 'string' && Array.isArray(f.filters)).map((f) => ({ ...f, compoundFilter: f.compoundFilter ?? null, quickSearch: f.quickSearch ?? '' })) : [];
  } catch {
    return [];
  }
}

/** The filter tools above the grid. `update` draws them again when what they show has changed. */
export class FilterBar<T extends Record<string, unknown>> {
  readonly el = el('div', 'fbar', { role: 'group' });
  readonly #ctx: GridContext<T>;
  readonly #options: () => FilterBarOptions;
  readonly #openMenu: (colKey: string) => void;
  readonly #announce: (text: string) => void;
  #key = '';
  #input: HTMLInputElement | null = null;
  #note: HTMLElement | null = null;
  #timer: ReturnType<typeof setTimeout> | null = null;
  #applied: CompoundFilter | null = null;
  #dirty = false;
  #saved: SavedFilter[] | null = null;
  #dragFrom: number | null = null;

  constructor(ctx: GridContext<T>, options: () => FilterBarOptions, openMenu: (colKey: string) => void, announce: (text: string) => void) {
    this.#ctx = ctx;
    this.#announce = announce;
    this.#options = options;
    this.#openMenu = openMenu;
    this.el.setAttribute('aria-label', ctx.t('pillBarLabel'));
  }

  destroy(): void {
    if (this.#timer) clearTimeout(this.#timer);
    this.el.remove();
  }

  #sections(): Section[] {
    const p = this.#options().filterPills;
    return p === true ? [...ALL] : Array.isArray(p) ? ALL.filter((s) => p.includes(s)) : [];
  }

  update(state: GridState<T>): void {
    const o = this.#options();
    const sections = this.#sections();
    const list = o.savedFilters ? this.#list() : [];
    const key = [
      sections.join(),
      Boolean(o.filterExpression),
      Boolean(o.savedFilters),
      JSON.stringify(state.filters),
      JSON.stringify(state.compoundFilter),
      state.quickSearch,
      state.grouping.columns.join(),
      state.visibleColumns.map((c) => c.key).join(),
      state.columns.length,
      JSON.stringify(list),
    ].join('|');
    this.el.hidden = sections.length === 0 && !o.filterExpression && !o.savedFilters;
    if (key === this.#key) return;
    this.#key = key;
    const rows: HTMLElement[] = [];
    if (sections.includes('filters')) rows.push(this.#filters(state));
    if (sections.includes('groups')) rows.push(this.#groups(state));
    if (sections.includes('columns')) rows.push(this.#columns(state));
    if (o.filterExpression) rows.push(this.#expression(state));
    if (o.savedFilters) rows.push(this.#savedRow(state, list));
    this.el.replaceChildren(...rows);
  }

  // ---------- pills ----------

  #pill(label: string, removeLabel: string, onEdit: (() => void) | null, onRemove: () => void): HTMLElement {
    const pill = el('span', 'pill');
    const text = el('button', 'plabel', { type: 'button' });
    text.textContent = label;
    if (onEdit) text.addEventListener('click', onEdit);
    else text.tabIndex = -1;
    const x = el('button', 'px', { type: 'button', 'aria-label': removeLabel, title: removeLabel });
    x.textContent = '×';
    x.addEventListener('click', onRemove);
    pill.append(text, x);
    return pill;
  }

  #row(title: string): HTMLElement {
    const row = el('div', 'prow', { role: 'group', 'aria-label': title });
    const name = el('span', 'ptitle');
    name.textContent = title;
    row.appendChild(name);
    return row;
  }

  #filters(state: GridState<T>): HTMLElement {
    const { t, engine } = this.#ctx;
    const row = this.#row(t('pillsFilters'));
    const keys: string[] = [];
    for (const f of state.filters) if (!keys.includes(f.colKey)) keys.push(f.colKey);
    for (const key of keys) {
      const col = state.columns.find((c) => c.key === key) as ColumnDef<T> | undefined;
      const mine = state.filters.filter((f) => f.colKey === key);
      const label = `${col?.title ?? key}: ${mine.map((f) => filterToText(f as ColumnFilter, col)).join(', ')}`;
      row.appendChild(this.#pill(label, t('pillRemove', { name: label }), () => this.#openMenu(key), () => engine.setColumnFilter(null, key)));
    }
    const compound = state.compoundFilter;
    if (compound && compound.conditions.length > 0) {
      const text = filterExpressionText(compound, state.columns);
      const label = text ? `${t('pillExpression')}: ${text}` : t('pillExpression');
      row.appendChild(this.#pill(label, t('pillRemove', { name: t('pillExpression') }), null, () => engine.setCompoundFilter(null)));
    }
    if (state.quickSearch !== '') {
      const label = t('pillSearch', { text: state.quickSearch });
      row.appendChild(this.#pill(label, t('pillRemove', { name: label }), null, () => engine.setQuickSearch('')));
    }
    if (keys.length === 0 && !compound && state.quickSearch === '') {
      const none = el('span', 'ptitle');
      none.textContent = t('filtersPanelNone');
      row.appendChild(none);
    }
    return row;
  }

  #groups(state: GridState<T>): HTMLElement {
    const { t, engine } = this.#ctx;
    const row = this.#row(t('pillsGroups'));
    const grouped = state.grouping.columns;
    const move = (from: number, to: number) => {
      if (to < 0 || to >= grouped.length || from === to) return;
      const next = [...grouped];
      const [one] = next.splice(from, 1);
      next.splice(to, 0, one);
      engine.setGrouping({ columns: next });
      const title = state.columns.find((c) => c.key === one)?.title ?? one;
      this.#announce(t('pillMoved', { name: title, n: to + 1 }));
    };
    grouped.forEach((key, i) => {
      const title = state.columns.find((c) => c.key === key)?.title ?? key;
      const pill = this.#pill(title, `${t('ungroup')}: ${title}`, null, () => engine.setGrouping({ columns: grouped.filter((k) => k !== key) }));
      pill.draggable = true;
      const label = pill.querySelector('.plabel') as HTMLElement;
      label.title = t('pillMoveHint');
      label.tabIndex = 0;
      label.addEventListener('keydown', (e) => {
        if (!e.altKey || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
        e.preventDefault();
        const rtl = getComputedStyle(label).direction === 'rtl';
        move(i, i + ((e.key === 'ArrowRight') !== rtl ? 1 : -1));
      });
      pill.addEventListener('dragstart', (e) => {
        this.#dragFrom = i;
        if (e.dataTransfer) {
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', key);
        }
      });
      pill.addEventListener('dragover', (e) => {
        if (this.#dragFrom === null) return;
        e.preventDefault();
        pill.classList.add('over');
      });
      pill.addEventListener('dragleave', () => pill.classList.remove('over'));
      pill.addEventListener('drop', (e) => {
        e.preventDefault();
        const from = this.#dragFrom;
        this.#dragFrom = null;
        if (from !== null) move(from, i);
      });
      pill.addEventListener('dragend', () => {
        this.#dragFrom = null;
        pill.classList.remove('over');
      });
      row.appendChild(pill);
    });
    const addable = state.columns.filter((c) => !grouped.includes(c.key) && canGroupColumn(c));
    if (addable.length > 0) {
      const select = el('select', undefined, { 'aria-label': t('groupsAddColumn') });
      const blank = el('option');
      blank.value = '';
      blank.textContent = t('groupsAddColumn');
      select.appendChild(blank);
      for (const c of addable) {
        const o = el('option');
        o.value = c.key;
        o.textContent = c.title;
        select.appendChild(o);
      }
      select.addEventListener('change', () => {
        if (select.value) engine.setGrouping({ columns: [...grouped, select.value] });
      });
      row.appendChild(select);
    }
    return row;
  }

  #columns(state: GridState<T>): HTMLElement {
    const { t, engine } = this.#ctx;
    const row = this.#row(t('pillsColumns'));
    for (const col of state.visibleColumns) {
      if (col.dataType === 'actions') continue;
      row.appendChild(this.#pill(col.title, t('pillHide', { name: col.title }), () => this.#openMenu(col.key), () => engine.setColumnHidden(col.key, true)));
    }
    return row;
  }

  // ---------- the expression box ----------

  #expression(state: GridState<T>): HTMLElement {
    const { t, engine } = this.#ctx;
    const row = el('div', 'xrow');
    const input = el('input', 'xin', { type: 'text', spellcheck: 'false', autocomplete: 'off', 'aria-label': t('expressionLabel'), placeholder: t('expressionPlaceholder') });
    const note = el('div', 'xnote', { 'aria-live': 'polite' });
    const printed = filterExpressionText(state.compoundFilter, state.columns);
    // A filter set from elsewhere shows here as text, unless the user is typing
    if (!this.#dirty) {
      this.#applied = state.compoundFilter;
      input.value = printed ?? '';
      note.textContent = printed === null ? t('expressionUnsupported') : '';
    } else input.value = this.#input?.value ?? '';
    const run = () => {
      const parsed = parseFilterExpression(input.value, engine.getState().columns);
      const error = parsed.errors[0];
      if (error) input.setAttribute('aria-invalid', 'true');
      else input.removeAttribute('aria-invalid');
      note.textContent = error?.message ?? '';
      note.classList.toggle('xerr', Boolean(error));
      if (error) return;
      this.#dirty = false;
      this.#applied = parsed.filter;
      engine.setCompoundFilter(parsed.filter);
    };
    input.addEventListener('input', () => {
      this.#dirty = true;
      if (this.#timer) clearTimeout(this.#timer);
      // A line that reads is applied after a short pause, and one that does not is explained and leaves the filter as it was
      this.#timer = setTimeout(run, 250);
    });
    input.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      if (this.#timer) clearTimeout(this.#timer);
      run();
    });
    this.#input = input;
    this.#note = note;
    const label = el('label');
    label.textContent = t('expressionLabel');
    row.append(label, input, note);
    return row;
  }

  // ---------- saved filters ----------

  #list(): SavedFilter[] {
    return (this.#saved ??= stored(this.#options().savedFilters));
  }

  #commit(next: SavedFilter[]): void {
    this.#saved = next;
    const o = this.#options().savedFilters;
    const opts = typeof o === 'object' ? o : undefined;
    if (opts?.storageKey) {
      try {
        (opts.storage ?? window.localStorage).setItem(opts.storageKey, JSON.stringify(next));
      } catch {
        // Storage is full or off. The list still works for this session.
      }
    }
    opts?.onChange?.(next);
    this.#ctx.emit('cobalt-saved-filters-change', { list: next });
    this.#key = '';
    this.update(this.#ctx.engine.getState());
  }

  #savedRow(state: GridState<T>, list: SavedFilter[]): HTMLElement {
    const { t, engine } = this.#ctx;
    const row = el('div', 'srow', { role: 'group', 'aria-label': t('savedFilters') });
    const title = el('span', 'ptitle');
    title.textContent = t('savedFilters');
    row.appendChild(title);
    const now = capture(engine, '');
    if (list.length === 0) {
      const none = el('span', 'xnote');
      none.textContent = t('savedFilterNone');
      row.appendChild(none);
    }
    for (const f of list) {
      const pill = el('span', 'pill');
      const name = el('button', 'sname', { type: 'button', 'aria-pressed': String(same(f, now)), title: t('savedFilterApply', { name: f.name }), 'aria-label': t('savedFilterApply', { name: f.name }) });
      name.textContent = f.name;
      name.addEventListener('click', () => engine.restoreState({ filters: f.filters, compoundFilter: f.compoundFilter, quickSearch: f.quickSearch }));
      const x = el('button', 'sx', { type: 'button', 'aria-label': t('savedFilterDelete', { name: f.name }), title: t('savedFilterDelete', { name: f.name }) });
      x.textContent = '×';
      x.addEventListener('click', () => this.#commit(this.#list().filter((s) => s !== f)));
      pill.append(name, x);
      row.appendChild(pill);
    }
    const input = el('input', undefined, { type: 'text', placeholder: t('savedFilterName'), 'aria-label': t('savedFilterName') });
    const save = el('button', 'plabel', { type: 'button' });
    save.textContent = t('savedFilterSave');
    save.disabled = isEmpty(now) || state.filters.length + (state.compoundFilter ? 1 : 0) + (state.quickSearch ? 1 : 0) === 0;
    const add = () => {
      const trimmed = input.value.trim();
      if (!trimmed || isEmpty(capture(engine, ''))) return;
      const entry = { ...capture(engine, ''), name: trimmed };
      const all = this.#list();
      const at = all.findIndex((f) => sameName(f.name, trimmed));
      this.#commit(at === -1 ? [...all, entry] : all.map((f, i) => (i === at ? entry : f)));
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') add();
    });
    save.addEventListener('click', add);
    row.append(input, save);
    return row;
  }
}
