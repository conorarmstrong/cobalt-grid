import type { GridEngine, GridState } from '@cobalt-grid/core';
import { createIcon, type HeaderIconName } from '../icons.js';
import type {
  BandCellModel,
  FilterCellModel,
  HeaderCell,
  HeaderCellModel,
  HeaderModel,
  HeaderRowModel,
  HeaderTranslate,
  UtilModel,
} from '../model/header-model.js';
import { selectionSummary } from '../select-summary.js';
import type { FilterText, HeaderFeatures } from '../features.js';
import type { HeaderRowSlot, HeaderSlotHost } from '../slots.js';
import { make, setText, syncAttrs, syncChildren, syncStyle } from './dom-util.js';

export interface PatchEnv<T> {
  doc: Document;
  t: HeaderTranslate;
  engine: GridEngine<T>;
  state: GridState<T>;
  slots?: HeaderSlotHost<T>;
  /** Null until the features have loaded */
  features: HeaderFeatures<T> | null;
  text?: FilterText;
}

export interface CellRec<T> {
  el: HTMLElement;
  model: HeaderCell<T>;
  attrs: Record<string, string | null>;
  style: Record<string, string>;
  cls: string;
  /** Parts a cell draws, by name */
  parts: Record<string, HTMLElement | undefined>;
  /** What a floating filter cell holds now */
  mode?: string;
  text?: string;
  applied?: string;
  optionsOf?: unknown;
  /** A decorator holds the cell's children, so the filter box writes what it drew here and not into the element */
  held?: Node[];
}

interface RowRec<T> {
  el: HTMLElement;
  center: HTMLElement;
  cells: Map<string, CellRec<T>>;
  /** The portal targets of the row, made when a cell of the row needs the framework */
  pinned?: HeaderRowSlot<T>;
  inCenter?: HeaderRowSlot<T>;
}

let slotCounter = 0;
/** The name and size an icon element was made for */
const ICON_KEY = new WeakMap<Element, string>();

/** Writes a header model into a host element, keeping the nodes it made and changing only what differs. */
export class HeaderPatch<T> {
  readonly #host: HTMLElement;
  readonly #rows = new Map<string, RowRec<T>>();
  readonly #byEl = new WeakMap<Element, CellRec<T>>();
  /** The cells the framework draws, by their mark */
  #slotted = new Map<string, HeaderCell<T>>();
  #env!: PatchEnv<T>;

  constructor(host: HTMLElement) {
    this.#host = host;
  }

  /** The model of the header cell an element belongs to, and the cell's element. A cell the framework draws is found by its mark. */
  public cellOf(target: EventTarget | null): { model: HeaderCell<T>; el: HTMLElement } | null {
    for (let n = target instanceof Node ? target : null; n && n !== this.#host; n = n.parentNode) {
      if (!(n instanceof Element)) continue;
      const rec = this.#byEl.get(n);
      if (rec) return { model: rec.model, el: rec.el };
      const mark = n.getAttribute('data-cg-cell');
      const slotted = mark ? this.#slotted.get(mark) : undefined;
      if (slotted) return { model: slotted, el: n as HTMLElement };
    }
    return null;
  }

  /** The record of a cell, for the header features that draw into it */
  public recOf(model: HeaderCell<T>): CellRec<T> | undefined {
    return this.#rows.get(model.type === 'filter' ? 'filter' : 'header')?.cells.get(`${model.type[0]}:${model.key}`);
  }

  public update(model: HeaderModel<T>, env: PatchEnv<T>): void {
    this.#env = env;
    this.#slotted = new Map();
    const live = new Set<string>();
    const order: HTMLElement[] = [];
    for (const row of model.rows) {
      live.add(row.key);
      let rec = this.#rows.get(row.key);
      if (!rec) {
        rec = { el: make(env.doc, 'div'), center: make(env.doc, 'div', 'cg-center'), cells: new Map() };
        rec.el.setAttribute('role', 'row');
        this.#rows.set(row.key, rec);
      }
      this.#patchRow(rec, row);
      order.push(rec.el);
    }
    for (const [key, rec] of this.#rows) {
      if (live.has(key)) continue;
      for (const cell of rec.cells.values()) this.#release(cell);
      this.#detachTargets(rec);
      rec.el.remove();
      this.#rows.delete(key);
    }
    // A box the grid put in the header, such as the one that renames a column, stays where it is: moving or removing it would drop its focus
    const box = this.#host.querySelector(':scope > .cg-header-rename');
    syncChildren(this.#host, box ? [...order, box] : order);
    env.slots?.flush();
  }

  /** Detaches every slot and removes what was drawn */
  public destroy(): void {
    for (const rec of this.#rows.values()) {
      for (const cell of rec.cells.values()) this.#release(cell);
      this.#detachTargets(rec);
    }
    this.#rows.clear();
    this.#host.replaceChildren();
  }

  // ---------- rows ----------

  #patchRow(rec: RowRec<T>, row: HeaderRowModel<T>): void {
    if (rec.el.className !== row.cls) rec.el.className = row.cls;
    if (row.ariaRowIndex > 0) {
      if (rec.el.getAttribute('aria-rowindex') !== String(row.ariaRowIndex)) rec.el.setAttribute('aria-rowindex', String(row.ariaRowIndex));
    } else if (rec.el.hasAttribute('aria-rowindex')) rec.el.removeAttribute('aria-rowindex');
    const w = `${row.centerWidth}px`;
    if (rec.center.style.width !== w) rec.center.style.width = w;
    const order = row.ordered ? String(row.centerOrder) : '';
    if (rec.center.style.order !== order) rec.center.style.order = order;

    const live = new Set<string>();
    const pinnedCells: Array<HeaderCell<T>> = [];
    const centerCells: Array<HeaderCell<T>> = [];
    const cellEl = (into: Array<HeaderCell<T>>) => (m: HeaderCell<T>): HTMLElement | null => {
      if (m.slotted && !this.#env.slots?.decorate) {
        into.push(m);
        this.#slotted.set(m.attrs['data-cg-cell'] as string, m);
        return null;
      }
      const key = `${m.type[0]}:${m.key}`;
      live.add(key);
      let c = rec.cells.get(key);
      if (!c) {
        c = this.#create(m);
        rec.cells.set(key, c);
      }
      c.model = m;
      this.#patchCell(c, m);
      return c.el;
    };
    const flow = cellEl(pinnedCells);
    const nodes = (list: Array<HeaderCell<T>>, f: (m: HeaderCell<T>) => HTMLElement | null) => list.map(f).filter((n): n is HTMLElement => n !== null);
    const leading = nodes(row.leading, flow);
    const left = nodes(row.left, flow);
    const center = nodes(row.center, cellEl(centerCells));
    const right = nodes(row.right, flow);
    const trailing = nodes(row.trailing, flow);
    for (const [key, cell] of rec.cells) {
      if (live.has(key)) continue;
      this.#release(cell);
      cell.el.remove();
      rec.cells.delete(key);
    }
    const doc = this.#env.doc;
    const target = (zone: 'pinned' | 'center', cells: Array<HeaderCell<T>>): HTMLElement | null => {
      let slot = zone === 'pinned' ? rec.pinned : rec.inCenter;
      if (cells.length === 0) {
        if (slot) {
          this.#env.slots?.detach(slot);
          if (zone === 'pinned') rec.pinned = undefined;
          else rec.inCenter = undefined;
        }
        return null;
      }
      if (!slot) {
        const host = make(doc, 'span', 'cg-slot-row');
        host.style.display = 'contents';
        slot = { id: `s${++slotCounter}`, row: row.key, zone, host, cells, version: 0 };
        if (zone === 'pinned') rec.pinned = slot;
        else rec.inCenter = slot;
        this.#env.slots?.attach(slot);
      } else {
        slot.cells = cells;
        slot.version++;
        this.#env.slots?.update(slot);
      }
      return slot.host;
    };
    const pinHost = target('pinned', pinnedCells);
    const centerHost = target('center', centerCells);
    syncChildren(rec.center, centerHost ? [...center, centerHost] : center);
    syncChildren(rec.el, [...leading, ...left, rec.center, ...right, ...trailing, ...(pinHost ? [pinHost] : [])]);
  }

  #detachTargets(rec: RowRec<T>): void {
    if (rec.pinned) this.#env.slots?.detach(rec.pinned);
    if (rec.inCenter) this.#env.slots?.detach(rec.inCenter);
    rec.pinned = undefined;
    rec.inCenter = undefined;
  }

  #create(m: HeaderCell<T>): CellRec<T> {
    const { doc } = this.#env;
    const el = make(doc, 'div');
    const rec: CellRec<T> = { el, model: m, attrs: {}, style: {}, cls: '', parts: {} };
    this.#byEl.set(el, rec);
    return rec;
  }

  #release(rec: CellRec<T>): void {
    this.#env.slots?.decorate?.release?.(rec.el);
    this.#byEl.delete(rec.el);
  }

  #patchCell(rec: CellRec<T>, m: HeaderCell<T>): void {
    if (rec.cls !== m.cls) {
      rec.el.className = m.cls;
      rec.cls = m.cls;
    }
    syncAttrs(rec.el, m.attrs, rec.attrs);
    syncStyle(rec.el, m.style, rec.style);
    if (m.type === 'header') this.#patchHeader(rec, m);
    else if (m.type === 'band') this.#patchBand(rec, m);
    else if (m.type === 'filter') this.#patchFilterCell(rec, m);
    else this.#patchUtil(rec, m);
  }

  /** A floating filter cell. A decorator may put its own content around the box the renderer draws, or in its place. */
  #patchFilterCell(rec: CellRec<T>, m: FilterCellModel<T>): void {
    const dec = this.#env.slots?.decorate;
    if (!dec || !this.#env.features) return this.#env.features?.patchFilter(this.#env, rec, m);
    rec.held = [];
    this.#env.features.patchFilter(this.#env, rec, m);
    syncChildren(rec.el, dec.filter(m, rec.el, rec.held) ?? rec.held);
  }

  // ---------- icons ----------

  /** One of the grid's icons, rebuilt only when its name or size changed */
  #icon(rec: CellRec<T>, name: HeaderIconName, size: number, slotName: string): Element {
    const have = rec.parts[slotName] as unknown as SVGSVGElement | undefined;
    const key = `${name}:${size}`;
    if (have && ICON_KEY.get(have) === key) return have;
    const svg = createIcon(name, size, this.#env.doc);
    ICON_KEY.set(svg, key);
    rec.parts[slotName] = svg as unknown as HTMLElement;
    return svg;
  }

  // ---------- column names ----------

  #patchHeader(rec: CellRec<T>, m: HeaderCellModel<T>): void {
    const { doc, t } = this.#env;
    const col = m.col;
    const want: Node[] = [];
    const part = <K extends keyof HTMLElementTagNameMap>(name: string, tag: K, cls: string, attrs?: Record<string, string>): HTMLElementTagNameMap[K] => {
      let p = rec.parts[name] as HTMLElementTagNameMap[K] | undefined;
      if (!p) {
        p = make(doc, tag, cls, attrs);
        rec.parts[name] = p;
      }
      return p;
    };

    // The check-all box of a boolean column
    const features = this.#env.features;
    if (m.checkAll && features) want.push(features.checkBox(this.#env, rec, m));
    const dec = this.#env.slots?.decorate?.name(m, rec.el);
    if (dec?.icon) want.push(dec.icon);

    const label = part('label', 'span', 'cg-header-label');
    const labelCls = `cg-header-label${col.wrapHeader ? ' cg-header-wrap' : ''}`;
    if (label.className !== labelCls) label.className = labelCls;
    if (dec?.label) {
      if (label.firstChild !== dec.label || label.childNodes.length !== 1) label.replaceChildren(dec.label);
    } else if (label.firstElementChild) label.textContent = m.text;
    else setText(label, m.text);
    want.push(label);
    if (dec?.buttons) want.push(...dec.buttons);

    if (m.summary && features) {
      const s = features.summary(this.#env, rec, m);
      if (s) want.push(s);
    }

    if (!m.custom && m.sort) {
      const ind = part('sort', 'span', 'cg-sort-indicator');
      const icon = this.#icon(rec, m.sort.direction === 'asc' ? 'sortAsc' : 'sortDesc', 12, 'sortIcon');
      const order = part('order', 'span', 'cg-sort-order');
      const kids: Node[] = [icon];
      if (m.sortCount > 1) {
        setText(order, String(m.sort.order));
        kids.push(order);
      }
      syncChildren(ind, kids);
      want.push(ind);
    }
    if (!m.custom && m.filtered) {
      const b = part('filter', 'button', 'cg-header-btn cg-header-btn-active', { type: 'button', tabindex: '-1' });
      if (b.getAttribute('aria-label') !== t('filter')) b.setAttribute('aria-label', t('filter'));
      syncChildren(b, [this.#icon(rec, 'filter', 12, 'filterIcon')]);
      want.push(b);
    }
    if (!m.custom && m.menu) {
      const b = part('menu', 'button', 'cg-header-btn cg-header-menu-btn', { type: 'button', tabindex: '-1', 'aria-haspopup': 'dialog' });
      const label2 = `${t('columnMenu')}: ${col.title}`;
      if (b.getAttribute('aria-label') !== label2) b.setAttribute('aria-label', label2);
      syncChildren(b, [this.#icon(rec, 'menu', 12, 'menuIcon')]);
      want.push(b);
    }
    if (m.resizable) want.push(part('resize', 'span', 'cg-resize-handle', { draggable: 'true' }));
    syncChildren(rec.el, want);
  }

  // ---------- group headers ----------

  #patchBand(rec: CellRec<T>, m: BandCellModel): void {
    const { doc } = this.#env;
    const want: Node[] = [];
    if (m.name) {
      let label = rec.parts.label;
      if (!label) {
        label = make(doc, 'span', 'cg-header-label');
        rec.parts.label = label;
      }
      setText(label, m.name);
      want.push(label);
    }
    if (m.name && m.collapsible) want.push(this.#icon(rec, m.collapsed ? 'chevronRight' : 'chevronDown', 11, 'chevron'));
    syncChildren(rec.el, want);
  }

  // ---------- utility cells ----------

  #patchUtil(rec: CellRec<T>, m: UtilModel): void {
    const { doc, t } = this.#env;
    if (m.content === 'corner') {
      let b = rec.parts.corner;
      if (!b) {
        b = make(doc, 'button', 'cg-rn-corner', { type: 'button', tabindex: '-1' });
        rec.parts.corner = b;
      }
      const text = t('rowNumbersCorner');
      if (b.getAttribute('aria-label') !== text) {
        b.setAttribute('aria-label', text);
        b.setAttribute('title', text);
      }
      syncChildren(rec.el, [b]);
      return;
    }
    if (m.content === 'select') {
      const picked = selectionSummary(this.#env.engine, this.#env.state);
      const summary = { checked: picked.allSelected, indeterminate: picked.anySelected && !picked.allSelected, single: this.#env.engine.getSelectionMode() === 'single' };
      if (summary.single) {
        syncChildren(rec.el, []);
        return;
      }
      let box = rec.parts.select as HTMLInputElement | undefined;
      if (!box) {
        box = make(doc, 'input', 'cg-checkbox', { type: 'checkbox' });
        rec.parts.select = box;
      }
      const label = t('selectAllRows');
      if (box.getAttribute('aria-label') !== label) box.setAttribute('aria-label', label);
      if (box.checked !== summary.checked) box.checked = summary.checked;
      if (box.indeterminate !== summary.indeterminate) box.indeterminate = summary.indeterminate;
      syncChildren(rec.el, [box]);
      return;
    }
    syncChildren(rec.el, []);
  }
}
