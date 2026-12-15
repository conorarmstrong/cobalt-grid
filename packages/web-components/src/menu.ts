import type { ColumnDef } from '@cobalt-grid/core';
import type { ColumnLayout } from '@cobalt-grid/dom/layout';
import { PINNED_CLICK_STEP, pinnedAreaOf } from '@cobalt-grid/dom/pinned-areas';
import { canGroupColumn, canHideColumn, canPinColumn } from './column-rules.js';
import type { GridContext } from './context.js';
import { el } from './dom.js';
import { buildFilterPanel } from './filters.js';

export interface MenuActions {
  autosize(colKeys?: string[]): void;
  /** True when the grid has a group panel, so the menu offers to group by a column */
  canGroup?(): boolean;
  /** With `resizable-pinned-areas`: the layout, and what sets a pinned area. Null without the attribute. */
  pinnedAreas?(): { layout: ColumnLayout<Record<string, unknown>>; set(side: 'left' | 'right', change: { width?: number | null; collapsed?: boolean }): void } | null;
  /** Runs a function with the column extras, which load on first use. Renaming, and adding or removing columns, are theirs. */
  withExtras?(fn: (x: { startRename(key: string): void; userColumn(kind: 'add' | 'duplicate' | 'remove', key: string): void }) => void): void;
}

/**
 * The column menu (sort, pin, hide, autosize, filter) and the columns panel. Both are
 * popovers inside the shadow root, positioned against the host, so the grid's theme
 * variables reach them.
 */
export class MenuController<T extends Record<string, unknown>> {
  #pop: HTMLElement | null = null;
  /** The column whose filter box is open */
  #filterOpen: string | null = null;
  #teardown: (() => void) | null = null;

  #ctx: GridContext<T>;
  #root: ShadowRoot;
  #host: HTMLElement;
  #actions: MenuActions;

  constructor(ctx: GridContext<T>, root: ShadowRoot, host: HTMLElement, actions: MenuActions) {
    this.#ctx = ctx;
    this.#root = root;
    this.#host = host;
    this.#actions = actions;
  }

  public get isOpen(): boolean {
    return this.#pop !== null;
  }

  public openColumnMenu(col: ColumnDef<T>, anchor: { x: number; y: number }): void {
    const { engine, t } = this.#ctx;
    const state = engine.getState();
    const close = () => this.close();
    const menu = el('div', 'menu', { role: 'menu' });
    const item = (label: string, onSelect: () => void, checked = false) => {
      const b = el('button', 'mi', { type: 'button', role: 'menuitem' });
      const mark = el('span', 'chk');
      mark.textContent = checked ? '✓' : '';
      const text = el('span');
      text.textContent = label;
      b.append(mark, text);
      b.addEventListener('click', () => {
        close();
        onSelect();
      });
      menu.appendChild(b);
    };
    const sep = () => menu.appendChild(el('div', 'sep', { role: 'separator' }));

    const sortItem = state.sortModel.find((s) => s.colKey === col.key);
    if (col.sortable !== false) {
      item(t('sortAsc'), () => engine.setSortModel([{ colKey: col.key, direction: 'asc' }]), sortItem?.direction === 'asc');
      item(t('sortDesc'), () => engine.setSortModel([{ colKey: col.key, direction: 'desc' }]), sortItem?.direction === 'desc');
      if (sortItem) item(t('clearSort'), () => engine.setSortModel(state.sortModel.filter((s) => s.colKey !== col.key)));
      sep();
    }
    const pin = state.pinnedColumns[col.key] !== undefined ? state.pinnedColumns[col.key] : col.pinned ?? null;
    if (canPinColumn(col)) {
      item(t('pinLeft'), () => engine.setColumnPinned(col.key, 'left'), pin === 'left');
      item(t('pinRight'), () => engine.setColumnPinned(col.key, 'right'), pin === 'right');
      if (pin) item(t('unpin'), () => engine.setColumnPinned(col.key, null));
      sep();
    }
    // Clicks for what the handle on a pinned area drags
    const areas = this.#actions.pinnedAreas?.();
    const area = areas && pinnedAreaOf(areas.layout, col.key);
    if (areas && area) {
      const to = (by: number) => () => areas.set(area.side, { width: Math.round(Math.max(0, Math.min(area.total, area.size + by))), collapsed: false });
      if (area.size < area.total) item(t('pinnedAreaWider'), to(PINNED_CLICK_STEP));
      if (area.size > 0) item(t('pinnedAreaNarrower'), to(-PINNED_CLICK_STEP));
      sep();
    }
    // Clicks for what a header drag moves and a handle drag resizes
    if (col.reorderable !== false) {
      const cols = state.visibleColumns;
      const at = cols.findIndex((c) => c.key === col.key);
      let moved = false;
      for (const side of [-1, 1] as const) {
        // Left and right are on the screen, so they swap in a right-to-left grid
        const dir = this.#ctx.isRtl() ? -side : side;
        const other = cols[at + dir];
        const position = dir > 0 ? 'after' : 'before';
        if (!other || !engine.canMoveColumn(col.key, other.key, position)) continue;
        item(t(side < 0 ? 'moveColumnLeft' : 'moveColumnRight'), () => engine.moveColumn(col.key, other.key, position));
        moved = true;
      }
      if (moved) sep();
    }
    if (col.resizable !== false) {
      const b = el('button', 'mi', { type: 'button', role: 'menuitem' });
      b.append(el('span', 'chk'), Object.assign(el('span'), { textContent: t('setColumnWidth') }));
      b.addEventListener('click', () => {
        // The menu gives way to a small form, in the same popover
        const form = el('form', 'fp');
        const label = el('label', 'ck');
        const input = el('input', undefined, { type: 'number', step: '1', min: String(col.minWidth ?? 48), max: String(col.maxWidth ?? 1200) });
        input.value = String(Math.round(engine.getColumnWidth(col.key)));
        label.append(Object.assign(el('span'), { textContent: t('columnWidthLabel') }), input);
        const row = el('div', 'seg');
        row.append(Object.assign(el('button', undefined, { type: 'submit' }), { textContent: t('columnWidthApply') }));
        form.append(label, row);
        form.addEventListener('submit', (e) => {
          e.preventDefault();
          const n = Number(input.value);
          close();
          if (input.value.trim() !== '' && Number.isFinite(n)) engine.setColumnWidth(col.key, n);
        });
        body.replaceChildren(form);
        input.focus();
        input.select();
      });
      menu.appendChild(b);
    }
    item(t('autosizeColumn'), () => this.#actions.autosize([col.key]));
    item(t('autosizeAll'), () => this.#actions.autosize());
    const extras = this.#actions.withExtras;
    if (col.renameable && extras) item(t('renameColumn'), () => extras((x) => x.startRename(col.key)));
    if (extras && this.#host.hasAttribute('user-columns')) {
      sep();
      for (const [kind, key] of [['add', 'addColumn'], ['duplicate', 'duplicateColumn'], ['remove', 'removeColumn']] as const) item(t(key), () => extras((x) => x.userColumn(kind, col.key)));
    }
    if (this.#actions.canGroup?.() && canGroupColumn(col)) {
      sep();
      const grouped = state.grouping.columns.includes(col.key);
      item(grouped ? t('ungroup') : `${t('groupBy')} ${col.title}`, () =>
        engine.setGrouping({ columns: grouped ? state.grouping.columns.filter((k) => k !== col.key) : [...state.grouping.columns, col.key] })
      );
    }
    sep();
    if (canHideColumn(col)) item(t('hideColumn'), () => engine.setColumnHidden(col.key, true));
    if (state.hiddenColumns.size > 0) {
      item(t('showAll'), () => engine.setColumnsHidden(Array.from(engine.getState().hiddenColumns), false));
    }

    const body = el('div');
    body.appendChild(menu);
    if (col.filterable !== false && col.dataType !== 'sparkline') {
      body.appendChild(el('div', 'sep', { role: 'separator' }));
      body.appendChild(buildFilterPanel(this.#ctx, col));
    }
    this.show(body, `${t('columnMenu')}: ${col.title}`, anchor);
    this.#ctx.emit('cobalt-menu-open', { menu: 'column', colKey: col.key });
    // The filter box is part of this menu, so it opens and closes with it
    if (body.querySelector('.fp')) {
      this.#filterOpen = col.key;
      this.#ctx.emit('cobalt-filter-opened', { colKey: col.key });
    }
  }

  /** Opens a list of actions, such as the `inMenu` actions of a row. Picking one closes the menu and runs it. */
  public openActionMenu(items: ReadonlyArray<{ label: string; disabled?: boolean; onSelect(): void }>, anchor: { x: number; y: number }): void {
    const menu = el('div', 'menu', { role: 'menu' });
    for (const it of items) {
      const b = el('button', 'mi', { type: 'button', role: 'menuitem' });
      b.disabled = it.disabled === true;
      const text = el('span');
      text.textContent = it.label;
      b.append(el('span', 'chk'), text);
      b.addEventListener('click', () => {
        this.close();
        it.onSelect();
      });
      menu.appendChild(b);
    }
    this.show(menu, this.#ctx.t('rowActionsMore'), anchor);
  }

  public openColumnsPanel(anchor: { x: number; y: number }): void {
    const { engine, t } = this.#ctx;
    const list = el('div', 'fp');
    const render = () => {
      const state = engine.getState();
      const rows = state.columns.map((col) => {
        const label = el('label', 'ck');
        const box = el('input', undefined, { type: 'checkbox' });
        box.checked = !state.hiddenColumns.has(col.key);
        box.disabled = !canHideColumn(col);
        box.addEventListener('change', () => {
          engine.setColumnHidden(col.key, !box.checked);
          render();
        });
        const text = el('span');
        text.textContent = col.title;
        label.append(box, text);
        return label;
      });
      list.replaceChildren(...rows);
    };
    render();
    this.show(list, t('columns'), anchor);
    this.#ctx.emit('cobalt-menu-open', { menu: 'columns' });
  }

  public close(restoreFocus = true): void {
    if (!this.#pop) return;
    this.#teardown?.();
    this.#teardown = null;
    this.#pop.remove();
    this.#pop = null;
    this.#ctx.emit('cobalt-menu-close', {});
    if (this.#filterOpen !== null) this.#ctx.emit('cobalt-filter-closed', { colKey: this.#filterOpen });
    this.#filterOpen = null;
    if (restoreFocus) this.#ctx.focusGrid();
  }

  /** Shows content in a popover at a point in client coordinates. Escape and a click outside close it. */
  public show(content: HTMLElement, label: string, anchor: { x: number; y: number }): void {
    this.close(false);
    const pop = el('div', 'popover', { role: 'dialog', 'aria-label': label, tabindex: '-1' });
    pop.appendChild(content);
    pop.style.visibility = 'hidden';
    this.#root.appendChild(pop);
    this.#pop = pop;

    const hostRect = this.#host.getBoundingClientRect();
    const rect = pop.getBoundingClientRect();
    const margin = 8;
    const vw = window.innerWidth || 1024;
    const vh = window.innerHeight || 768;
    const rtl = this.#ctx.isRtl();
    pop.dir = rtl ? 'rtl' : 'ltr';
    // In right to left the popover hangs to the left of the anchor, so its end edge meets it
    const wanted = rtl ? anchor.x - rect.width : anchor.x;
    const x = Math.max(margin, Math.min(wanted, vw - rect.width - margin));
    const y = Math.max(margin, Math.min(anchor.y, vh - rect.height - margin));
    pop.style.left = `${x - hostRect.left}px`;
    pop.style.top = `${y - hostRect.top}px`;
    pop.style.visibility = 'visible';

    const onDown = (e: Event) => {
      if (!e.composedPath().includes(pop)) this.close(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        this.close();
        return;
      }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      const items = Array.from(pop.querySelectorAll<HTMLElement>('.mi'));
      if (items.length === 0) return;
      const at = items.indexOf(this.#root.activeElement as HTMLElement);
      if (at < 0 && (this.#root.activeElement as HTMLElement | null)?.tagName === 'INPUT') return;
      e.preventDefault();
      const next = e.key === 'ArrowDown' ? (at + 1) % items.length : (at - 1 + items.length) % items.length;
      items[next].focus();
    };
    document.addEventListener('pointerdown', onDown, true);
    pop.addEventListener('keydown', onKey);
    this.#teardown = () => {
      document.removeEventListener('pointerdown', onDown, true);
      pop.removeEventListener('keydown', onKey);
    };
    (pop.querySelector<HTMLElement>('.mi, input, select') ?? pop).focus();
  }
}
