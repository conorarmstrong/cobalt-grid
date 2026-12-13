import { headerClassOf, headerTooltipOf, type ColumnDef, type GridState } from '@cobalt-grid/core';
import type { GridContext } from './context.js';
import { el, setAttr, setClass, setStyle, syncChildren } from './dom.js';
import { filterToText, isLockedFilter, isOpaqueFilter, parseFloatingFilter } from './filters.js';
import { isNumericColumn, type ColInfo, type GridLayout } from './layout.js';

export interface Zones {
  row: HTMLElement;
  l: HTMLElement;
  c: HTMLElement;
  r: HTMLElement;
}

export function makeRow(cls: string, role: string): Zones {
  const row = el('div', cls, { role });
  const l = el('div', 'pl', { role: 'presentation' });
  const c = el('div', 'pc', { role: 'presentation' });
  const r = el('div', 'pr', { role: 'presentation' });
  row.append(l, c, r);
  return { row, l, c, r };
}

interface HeaderCell {
  el: HTMLElement;
  label: HTMLElement;
  sort: HTMLElement;
  filterBtn: HTMLButtonElement;
  menuBtn: HTMLButtonElement;
}

interface FilterCell {
  el: HTMLElement;
  /** Null for a column that cannot be filtered */
  input: HTMLInputElement | HTMLSelectElement | null;
  /** Text this cell last wrote to the engine, so typing is not overwritten by the echo */
  applied: string;
}

/** Name of a column's group band. A path of names gives its outermost level. */
export function bandName<T>(col: ColumnDef<T>): string {
  const g = (col as { groupHeader?: string | string[] }).groupHeader;
  return (Array.isArray(g) ? g[0] : g) ?? '';
}

export interface Band {
  name: string;
  /** Index of the first column in `visibleColumns` */
  start: number;
  /** Index of the last column */
  end: number;
  zone: 'left' | 'center' | 'right';
}

/** Runs of neighbouring columns with the same band name. A band never crosses a pinned edge. */
export function bandsOf<T>(layout: GridLayout<T>): Band[] {
  const out: Band[] = [];
  for (const [zone, infos] of [['left', layout.left], ['center', layout.center], ['right', layout.right]] as const) {
    for (const info of infos) {
      const name = bandName(info.col);
      const last = out[out.length - 1];
      if (last && last.zone === zone && last.name === name) last.end = info.ci;
      else out.push({ name, start: info.ci, end: info.ci, zone });
    }
  }
  return out;
}

/** Where keyboard focus sits in the rows above the body. */
export interface HeaderFocus {
  level: 'band' | 'header' | 'filter';
  /** Column index. A band uses its first column. */
  ci: number;
}

export interface DragState {
  /** Key of the column being dragged */
  key: string | null;
}

export interface HeaderInput<T> {
  state: GridState<T>;
  layout: GridLayout<T>;
  /** Center columns to draw */
  centerVisible: ColInfo<T>[];
  rowWidth: number;
  floatingFilters: boolean;
  menuEnabled: boolean;
  focus?: HeaderFocus | null;
  /** Bands the user collapsed, by name */
  collapsed?: Record<string, boolean>;
}

export interface HeaderHooks<T> {
  openMenu(col: ColumnDef<T>, anchor: { x: number; y: number }): void;
  startResize(e: MouseEvent, col: ColumnDef<T>, width: number): void;
  autosize(colKeys: string[]): void;
  drag?: DragState;
  toggleBand?(name: string, keys: string[]): void;
}

/** The sticky header: column headers and the optional floating filter row. */
export class HeaderRenderer<T extends Record<string, unknown>> {
  public readonly el = el('div', 'header', { role: 'rowgroup' });
  /** Draws the group bands. Set once the module that does so has loaded. */
  public bandRow: { update(input: HeaderInput<T>, parent: HTMLElement, before: HTMLElement): void } | null = null;
  #head = makeRow('hrow', 'row');
  #filterRow = makeRow('hrow frow', 'row');
  #cells = new Map<string, HeaderCell>();
  #filterCells = new Map<string, FilterCell>();
  #columnDefs: unknown = null;

  #ctx: GridContext<T>;

  constructor(ctx: GridContext<T>, public readonly hooks: HeaderHooks<T>) {
    this.#ctx = ctx;
    this.#head.row.setAttribute('aria-rowindex', '1');
    this.el.append(this.#head.row);
  }

  /** Drops cached cells so they are rebuilt, for example after the locale changes. */
  public reset(): void {
    this.#cells.clear();
    this.#filterCells.clear();
  }

  public update(input: HeaderInput<T>): void {
    const { layout, rowWidth } = input;
    if (input.state.columns !== this.#columnDefs) {
      // New column definitions: cached cells hold the old ones
      this.#columnDefs = input.state.columns;
      this.#cells.clear();
      this.#filterCells.clear();
    }
    for (const z of [this.#head, this.#filterRow]) {
      setStyle(z.row, 'width', `${rowWidth}px`);
      setStyle(z.l, 'width', `${layout.leftWidth}px`);
      setStyle(z.c, 'width', `${layout.centerWidth}px`);
      setStyle(z.r, 'width', `${layout.rightWidth}px`);
      setClass(z.l, layout.left.length ? 'pl edge' : 'pl');
      setClass(z.r, layout.right.length ? 'pr edge' : 'pr');
    }

    this.bandRow?.update(input, this.el, this.#head.row);
    const wanted = new Set<string>();
    const build = (infos: ColInfo<T>[], zone: HTMLElement, center: boolean) => {
      const nodes = infos.map((info) => {
        wanted.add(info.col.key);
        return this.#updateCell(info, input, center);
      });
      syncChildren(zone, nodes);
    };
    build(layout.left, this.#head.l, false);
    build(input.centerVisible, this.#head.c, true);
    build(layout.right, this.#head.r, false);
    for (const [key, cell] of this.#cells) {
      if (!wanted.has(key)) {
        cell.el.remove();
        this.#cells.delete(key);
      }
    }

    if (input.floatingFilters) {
      if (!this.#filterRow.row.isConnected) this.el.append(this.#filterRow.row);
      const live = new Set<string>();
      const buildF = (infos: ColInfo<T>[], zone: HTMLElement, center: boolean) => {
        const nodes = infos.map((info) => {
          live.add(info.col.key);
          return this.#updateFilterCell(info, input, center);
        });
        syncChildren(zone, nodes);
      };
      buildF(layout.left, this.#filterRow.l, false);
      buildF(input.centerVisible, this.#filterRow.c, true);
      buildF(layout.right, this.#filterRow.r, false);
      for (const key of Array.from(this.#filterCells.keys())) {
        if (!live.has(key)) this.#filterCells.delete(key);
      }
    } else if (this.#filterRow.row.isConnected) {
      this.#filterRow.row.remove();
      this.#filterCells.clear();
    }
  }

  #position(node: HTMLElement, info: ColInfo<T>, center: boolean): void {
    setStyle(node, 'width', `${info.width}px`);
    if (center) setStyle(node, 'inset-inline-start', `${info.offset}px`);
  }

  #updateCell(info: ColInfo<T>, input: HeaderInput<T>, center: boolean): HTMLElement {
    const { col } = info;
    const { state } = input;
    let cell = this.#cells.get(col.key);
    if (!cell) {
      cell = this.#createCell(col);
      this.#cells.set(col.key, cell);
    }
    const sortIdx = state.sortModel.findIndex((s) => s.colKey === col.key);
    const sortItem = sortIdx >= 0 ? state.sortModel[sortIdx] : undefined;
    const sortable = col.sortable !== false;
    const hasFilter = state.filters.some((f) => f.colKey === col.key);
    const node = cell.el;

    const extra = headerClassOf(col, this.#ctx.engine.getContext());
    setClass(node, `hc${isNumericColumn(col) || col.align === 'right' ? ' right' : ''}${sortItem ? ' sorted' : ''}${extra ? ` ${extra}` : ''}${input.focus?.level === 'header' && input.focus.ci === info.ci ? ' focused' : ''}`);
    setAttr(node, 'aria-colindex', info.ci + 1);
    setAttr(node, 'aria-sort', sortItem ? (sortItem.direction === 'asc' ? 'ascending' : 'descending') : sortable ? 'none' : null);
    setAttr(node, 'title', headerTooltipOf(col, this.#ctx.engine.getContext()) ?? col.title);
    setAttr(node, 'data-col-key', col.key);
    node.id = `${this.#ctx.uid}-h-${info.ci}`;
    if (cell.label.textContent !== col.title) cell.label.textContent = col.title;
    const sortText = sortItem ? `${sortItem.direction === 'asc' ? '▲' : '▼'}${state.sortModel.length > 1 ? sortIdx + 1 : ''}` : '';
    if (cell.sort.textContent !== sortText) cell.sort.textContent = sortText;
    cell.sort.hidden = !sortItem;
    cell.filterBtn.hidden = !hasFilter;
    cell.menuBtn.hidden = !input.menuEnabled || col.suppressMenu === true;
    this.#position(node, info, center);
    return node;
  }

  #createCell(col: ColumnDef<T>): HeaderCell {
    const ctx = this.#ctx;
    const node = el('div', 'hc', { role: 'columnheader', tabindex: '-1' });
    const label = el('span', 'lbl');
    const sort = el('span', 'sort', { 'aria-hidden': 'true' });
    const filterBtn = el('button', 'hbtn on', { type: 'button', tabindex: '-1', 'aria-label': ctx.t('filter') });
    filterBtn.textContent = '⧩';
    const menuBtn = el('button', 'hbtn', {
      type: 'button',
      tabindex: '-1',
      'aria-haspopup': 'dialog',
      'aria-label': `${ctx.t('columnMenu')}: ${col.title}`,
    });
    menuBtn.textContent = '⋮';
    const rz = el('span', 'rz', { 'aria-hidden': 'true' });
    node.append(label, sort, filterBtn, menuBtn);
    if (col.resizable !== false) node.appendChild(rz);

    const anchorOf = (b: HTMLElement) => {
      const r = b.getBoundingClientRect();
      return { x: ctx.isRtl() ? r.right : r.left, y: r.bottom + 2 };
    };
    const current = () => ctx.engine.getState().visibleColumns.find((c) => c.key === col.key) ?? col;
    const drag = this.hooks.drag;
    if (drag) {
      node.draggable = col.reorderable !== false && !col.lockPosition;
      node.addEventListener('dragstart', (e) => {
        drag.key = col.key;
        if (e.dataTransfer) {
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', col.title);
        }
      });
      node.addEventListener('dragend', () => {
        drag.key = null;
        delete node.dataset.drop;
      });
      const sideOf = (e: DragEvent): 'before' | 'after' => {
        const r = node.getBoundingClientRect();
        const first = e.clientX < r.left + r.width / 2;
        return first !== ctx.isRtl() ? 'before' : 'after';
      };
      node.addEventListener('dragover', (e) => {
        if (!drag.key || drag.key === col.key) return;
        e.preventDefault();
        node.dataset.drop = sideOf(e);
      });
      node.addEventListener('dragleave', () => delete node.dataset.drop);
      node.addEventListener('drop', (e) => {
        const from = drag.key;
        delete node.dataset.drop;
        if (!from || from === col.key) return;
        e.preventDefault();
        drag.key = null;
        const side = sideOf(e);
        if (ctx.engine.canMoveColumn(from, col.key, side)) ctx.engine.moveColumn(from, col.key, side);
      });
    }
    node.addEventListener('click', (e) => {
      const c = current();
      if (c.sortable !== false) ctx.engine.toggleSort(c.key, ctx.engine.isMultiSortGesture(e));
    });
    node.addEventListener('contextmenu', (e) => {
      const c = current();
      if (!this.#menuAllowed(c)) return;
      e.preventDefault();
      this.hooks.openMenu(c, { x: e.clientX, y: e.clientY });
    });
    menuBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.hooks.openMenu(current(), anchorOf(menuBtn));
    });
    filterBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.hooks.openMenu(current(), anchorOf(filterBtn));
    });
    rz.addEventListener('click', (e) => e.stopPropagation());
    rz.addEventListener('dblclick', (e) => {
      e.stopPropagation();
      this.hooks.autosize([col.key]);
    });
    rz.addEventListener('mousedown', (e) => {
      e.stopPropagation();
      e.preventDefault();
      const c = current();
      this.hooks.startResize(e, c, ctx.engine.getColumnWidth(c.key));
    });
    return { el: node, label, sort, filterBtn, menuBtn };
  }

  #menuAllowed(col: ColumnDef<T>): boolean {
    return !this.#cells.get(col.key)?.menuBtn.hidden && col.suppressMenu !== true;
  }

  #updateFilterCell(info: ColInfo<T>, input: HeaderInput<T>, center: boolean): HTMLElement {
    const { col } = info;
    const filter = input.state.filters.find((f) => f.colKey === col.key);
    const locked = isLockedFilter(input.state.filters.filter((f) => f.colKey === col.key));
    let cell = this.#filterCells.get(col.key);
    if (!cell) {
      cell = this.#createFilterCell(col);
      this.#filterCells.set(col.key, cell);
    }
    setAttr(cell.el, 'aria-colindex', info.ci + 1);
    cell.el.id = `${this.#ctx.uid}-hf-${info.ci}`;
    setClass(cell.el, input.focus?.level === 'filter' && input.focus.ci === info.ci ? 'hc fc focused' : 'hc fc');
    this.#position(cell.el, info, center);
    const inner = cell.input;
    if (!inner) return cell.el;
    if (inner instanceof HTMLSelectElement) {
      inner.disabled = locked;
      const single = filter?.operator === 'in' && Array.isArray(filter.value) && filter.value.length === 1 ? String(filter.value[0]) : '';
      const want = (locked || isOpaqueFilter(filter)) && !single ? '__multi' : single;
      if (inner.value !== want && Array.from(inner.options).some((o) => o.value === want)) inner.value = want;
    } else {
      inner.readOnly = locked;
      const external = locked || isOpaqueFilter(filter) ? '' : filterToText(filter, col);
      const mine = parseFloatingFilter(cell.applied, col);
      const same = (!filter && !mine) || (filter && mine && filter.operator === mine.operator && String(filter.value) === String(mine.value));
      if (!same) {
        cell.applied = external;
        inner.value = external;
      }
      inner.placeholder = locked || isOpaqueFilter(filter) ? '…' : '';
    }
    return cell.el;
  }

  #createFilterCell(col: ColumnDef<T>): FilterCell {
    const ctx = this.#ctx;
    const node = el('div', 'hc fc', { role: 'gridcell' });
    if (col.filterable === false || col.dataType === 'sparkline') return { el: node, input: null, applied: '' };
    const label = `${ctx.t('filter')} ${col.title}`;
    if (col.options && (col.dataType === 'badge' || col.dataType === 'select')) {
      const select = el('select', undefined, { 'aria-label': label });
      const blank = el('option');
      blank.value = '';
      select.appendChild(blank);
      const multi = el('option');
      multi.value = '__multi';
      multi.textContent = '…';
      multi.hidden = true;
      select.appendChild(multi);
      for (const o of col.options) {
        const opt = el('option');
        opt.value = String(o.value);
        opt.textContent = o.label;
        select.appendChild(opt);
      }
      select.addEventListener('change', () => {
        const opt = col.options?.find((o) => String(o.value) === select.value);
        ctx.engine.setColumnFilter(opt ? { colKey: col.key, operator: 'in', value: [opt.value] } : null, col.key);
      });
      node.appendChild(select);
      return { el: node, input: select, applied: '' };
    }
    const inputEl = el('input', undefined, { 'aria-label': label, spellcheck: 'false' });
    const cell: FilterCell = { el: node, input: inputEl, applied: '' };
    inputEl.addEventListener('input', () => {
      cell.applied = inputEl.value;
      ctx.engine.setColumnFilter(parseFloatingFilter(inputEl.value, col), col.key);
    });
    node.appendChild(inputEl);
    return cell;
  }
}
