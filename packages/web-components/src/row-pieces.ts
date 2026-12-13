import { coercePastedValue, getCellValue, isCellEditable, isUnreadableEntry, validateCellValue, type ColumnDef, type GridEngine, type GridRow, type SortModelItem } from '@cobalt-grid/core';
import { setFieldValue } from '@cobalt-grid/core/internal';
import type { ColumnLayout } from '@cobalt-grid/dom/layout';
import { indexLetter, indexTarget } from '@cobalt-grid/dom/row-extras';
import { el } from './dom.js';
import type { Translate } from './locale.js';
import type { DrawResult, RowOptions } from './row-options.js';

// The pieces around the rows that the element draws for itself: the load more row, the draft row, the index bar, the add column button
// and the end panel. They are drawn into the hosts the view keeps, and each is updated after every draw.

/** Puts what a draw function returned in a box, and gives back what cleans it up */
export function place(box: HTMLElement, out: DrawResult): (() => void) | null {
  if (typeof out === 'function') return out;
  if (typeof out === 'string') box.textContent = out;
  else if (out) box.appendChild(out);
  return null;
}

/** Calls `onLoadMore` near the end of the rows, or shows the button that does. */
export class LoadMore {
  readonly el = el('div', 'cg-load-more');
  readonly #button = el('button', 'cg-btn', { type: 'button' });
  #busy = false;
  #calledFor = -1;
  #run: () => void | Promise<unknown> = () => undefined;

  constructor(private readonly t: Translate) {
    this.#button.addEventListener('click', () => this.#start());
    this.el.appendChild(this.#button);
  }

  #start(): void {
    let out: void | Promise<unknown>;
    try {
      out = this.#run();
    } catch {
      return;
    }
    if (out && typeof (out as Promise<unknown>).then === 'function') {
      this.#busy = true;
      this.#sync(true);
      const done = () => {
        this.#busy = false;
        this.#sync(true);
      };
      (out as Promise<unknown>).then(done, done);
    }
  }

  #showButton = false;
  #sync(button: boolean): void {
    this.#showButton = button;
    this.el.hidden = !button;
    this.#button.disabled = this.#busy;
    this.#button.toggleAttribute('aria-busy', this.#busy);
    this.#button.textContent = this.#busy ? this.t('loadingMore') : this.t('loadMore');
  }

  update(o: { rowCount: number; endIndex: number; threshold: number; hasMore: boolean; button: boolean; run: () => void | Promise<unknown> }): void {
    this.#run = o.run;
    this.#sync(o.button && o.hasMore);
    if (o.button || !o.hasMore || this.#busy || o.endIndex < o.rowCount - 1 - o.threshold || this.#calledFor === o.rowCount) return;
    this.#calledFor = o.rowCount;
    this.#start();
  }

  get showing(): boolean {
    return this.#showButton;
  }
}

/** The tools of a draft row: how pasted text is read and checked, which are the grid's own */
interface DraftInput<T> {
  engine: GridEngine<T>;
  layout: ColumnLayout<T>;
  colStart: number;
  colEnd: number;
  height: number;
  position: 'top' | 'bottom';
  commitOn: 'enter' | 'onLeave';
  defaults?: Partial<T>;
  onCommit?: (record: T) => T | false | void;
}

/** The draft row. Its boxes are plain text, read like pasted text when the row is added. */
export class DraftRow<T> {
  readonly el = el('div', 'cg-row cg-row-pinned cg-row-draft', { role: 'row' });
  #text: Record<string, string> = {};
  #error: { key: string; message: string } | null = null;
  #input!: DraftInput<T>;

  constructor(private readonly t: Translate) {
    this.el.setAttribute('aria-label', t('draftRowPlaceholder'));
    this.el.addEventListener('focusout', (e) => {
      if (this.#input?.commitOn !== 'onLeave') return;
      // Moving between the boxes of the row, or to its add button, is not leaving it
      if (!(e.relatedTarget instanceof Node && this.el.contains(e.relatedTarget))) this.#commit(true);
    });
  }

  #clear(): void {
    this.#text = {};
    this.#error = null;
    this.#draw();
  }

  #commit(leaving = false): void {
    const { engine, layout, defaults, onCommit, position } = this.#input;
    const columns = layout.columns as unknown as ColumnDef<T>[];
    let data = { ...(defaults ?? {}) } as T;
    const values: Array<[ColumnDef<T>, unknown]> = [];
    for (const col of columns) {
      const raw = this.#text[col.key];
      if (raw === undefined || raw.trim() === '') continue;
      const value = coercePastedValue(raw, col);
      values.push([col, value]);
      data = setFieldValue(data, col.field ?? col.key, value);
    }
    if (values.length === 0) return;
    const row = { id: '', data } as GridRow<T>;
    for (const [col, value] of values) {
      const res = validateCellValue(value, row, col);
      const message = isUnreadableEntry(value, col) ? `${col.title}: ${this.t('draftRowUnreadable')}` : !res.valid && res.severity !== 'warning' ? res.message || col.title : null;
      if (message) {
        this.#error = { key: col.key, message };
        this.#draw();
        // Focus is on its way elsewhere when the user is leaving, and is not pulled back
        if (!leaving) this.#box(col.key)?.focus();
        return;
      }
    }
    let record: T = data;
    if (onCommit) {
      const out = onCommit(data);
      if (out === false) return;
      if (out !== undefined && out !== null) record = out as T;
    }
    try {
      engine.addRow(record, position === 'top' ? 0 : undefined, 'ui');
    } catch (e) {
      this.#error = { key: '', message: e instanceof Error ? e.message : String(e) };
      this.#draw();
      return;
    }
    this.#clear();
    if (!leaving) this.el.querySelector<HTMLInputElement>('input')?.focus();
  }

  #drawn = '';

  #box(key: string): HTMLInputElement | undefined {
    return Array.from(this.el.querySelectorAll('input')).find((i) => i.dataset.col === key);
  }

  update(input: DraftInput<T>): void {
    this.#input = input;
    this.el.className = `cg-row cg-row-pinned cg-row-draft cg-row-draft-${input.position}`;
    this.el.style.height = `${input.height}px`;
    this.el.style.width = `${input.layout.totalWidth}px`;
    const { layout } = input;
    const key = [input.colStart, input.colEnd, layout.totalWidth, layout.columns.map((c) => c.key).join(',')].join('|');
    if (key === this.#drawn) return;
    this.#drawn = key;
    // A box the user is typing in keeps its focus and caret when a scroll draws the row again
    const held = (this.el.getRootNode() as Document | ShadowRoot).activeElement;
    const at = held instanceof HTMLInputElement && this.el.contains(held) ? { col: held.dataset.col ?? '', pos: held.selectionStart ?? held.value.length } : null;
    this.#draw();
    if (at) {
      const box = this.#box(at.col);
      box?.focus();
      box?.setSelectionRange(at.pos, at.pos);
    }
  }

  #draw(): void {
    const { layout, colStart, colEnd, defaults } = this.#input;
    const columns = layout.columns as unknown as ColumnDef<T>[];
    const probe = { id: '', data: (defaults ?? {}) as T } as GridRow<T>;
    const editable = (col: ColumnDef<T>) => isCellEditable(col, probe);
    const first = columns.findIndex(editable);
    const util = (width: number, side: 'start' | 'end', offset: number, pinned: 'left' | 'right') => {
      const c = el('div', `cg-cell cg-cell-util cg-pinned-${pinned}`, { role: 'gridcell' });
      c.style.width = `${width}px`;
      c.style.setProperty(side === 'start' ? 'inset-inline-start' : 'inset-inline-end', `${offset}px`);
      return c;
    };
    const cell = (ci: number, zone: 'left' | 'center' | 'right') => {
      const col = columns[ci];
      const c = el('div', 'cg-cell cg-draft-cell', { role: 'gridcell', 'aria-colindex': String(ci + 1) });
      c.style.width = `${layout.widths[ci]}px`;
      if (zone === 'left') {
        c.classList.add('cg-pinned-left');
        if (ci === layout.leftCount - 1) c.classList.add('cg-pinned-left-last');
        c.style.insetInlineStart = `${layout.stickyLeft[ci]}px`;
      } else if (zone === 'right') {
        c.classList.add('cg-pinned-right');
        if (ci === layout.centerEnd) c.classList.add('cg-pinned-right-first');
        c.style.insetInlineEnd = `${layout.stickyRight[ci]}px`;
      } else {
        c.classList.add('cg-cell-center-zone');
        c.style.insetInlineStart = `${layout.centerOffsets[ci]}px`;
      }
      if (editable(col)) {
        const input = el('input', 'cg-draft-input', { 'data-col': col.key, 'aria-label': `${col.title}, ${this.t('draftRowPlaceholder')}` });
        input.value = this.#text[col.key] ?? '';
        if (ci === first) input.placeholder = this.t('draftRowPlaceholder');
        const bad = this.#error?.key === col.key;
        if (bad) {
          input.setAttribute('aria-invalid', 'true');
          input.title = this.#error!.message;
        }
        input.addEventListener('input', () => {
          this.#text[col.key] = input.value;
          if (this.#error) {
            this.#error = null;
            this.el.querySelector('.cg-draft-error')?.remove();
            for (const b of this.el.querySelectorAll('[aria-invalid]')) b.removeAttribute('aria-invalid');
          }
        });
        input.addEventListener('keydown', (e) => {
          e.stopPropagation();
          if (e.key === 'Enter') {
            e.preventDefault();
            this.#commit();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            this.#clear();
          }
        });
        c.appendChild(input);
      }
      if (ci === first) {
        const add = el('button', 'cg-draft-add', { type: 'button', 'aria-label': this.t('draftRowAdd'), title: this.t('draftRowAdd') });
        add.textContent = '+';
        add.addEventListener('click', () => this.#commit());
        c.appendChild(add);
      }
      return c;
    };
    const kids: HTMLElement[] = [];
    if (layout.hasRowDrag && !layout.dragRight) kids.push(util(layout.dragWidth, 'start', 0, 'left'));
    if (layout.hasRowSelect && !layout.selectRight) kids.push(util(layout.selectWidth, 'start', layout.hasRowDrag && !layout.dragRight ? layout.dragWidth : 0, 'left'));
    if (layout.rowNumberWidth > 0) kids.push(util(layout.rowNumberWidth, 'start', layout.rowNumberStart, 'left'));
    for (let ci = 0; ci < layout.leftCount; ci++) kids.push(cell(ci, 'left'));
    const center = el('div', 'cg-center');
    center.style.width = `${layout.centerWidth}px`;
    for (let ci = colStart; ci < colEnd; ci++) center.appendChild(cell(ci, 'center'));
    kids.push(center);
    for (let ci = layout.centerEnd; ci < layout.columns.length; ci++) kids.push(cell(ci, 'right'));
    if (layout.hasRowSelect && layout.selectRight) kids.push(util(layout.selectWidth, 'end', layout.hasRowDrag && layout.dragRight ? layout.dragWidth : 0, 'right'));
    if (layout.hasRowDrag && layout.dragRight) kids.push(util(layout.dragWidth, 'end', 0, 'right'));
    if (this.#error) {
      const err = el('div', 'cg-draft-error', { role: 'alert' });
      err.textContent = this.#error.message;
      kids.push(err);
    }
    this.el.replaceChildren(...kids);
  }
}

/** The A to Z bar. Pressing or dragging over a letter scrolls to its first row. */
export class IndexBar<T> {
  readonly el = el('div', 'cg-index-bar', { role: 'toolbar', 'aria-orientation': 'vertical' });
  static readonly LETTERS = ['#', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
  #first = new Map<string, number>();
  #rows: GridRow<T>[] | null = null;
  #colKey: string | undefined;
  #buttons = new Map<string, HTMLButtonElement>();

  constructor(
    private readonly t: Translate,
    private readonly scrollToRow: (rowIndex: number) => void
  ) {
    this.el.setAttribute('aria-label', t('indexBar'));
    for (const letter of IndexBar.LETTERS) {
      const b = el('button', 'cg-index-letter', { type: 'button', tabindex: '-1', 'data-letter': letter, 'aria-label': letter === '#' ? t('indexBarOther') : letter });
      b.textContent = letter;
      b.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          this.#go(letter);
        }
      });
      this.#buttons.set(letter, b);
      this.el.appendChild(b);
    }
    const fromPointer = (e: PointerEvent) => {
      const rect = this.el.getBoundingClientRect();
      if (rect.height === 0) return;
      const i = Math.min(IndexBar.LETTERS.length - 1, Math.max(0, Math.floor(((e.clientY - rect.top) / rect.height) * IndexBar.LETTERS.length)));
      this.#go(IndexBar.LETTERS[i]);
    };
    this.el.addEventListener('pointerdown', (e) => {
      this.el.setPointerCapture?.(e.pointerId);
      fromPointer(e);
    });
    this.el.addEventListener('pointermove', (e) => {
      if (e.buttons === 1) fromPointer(e);
    });
    const release = () => {
      for (const b of this.#buttons.values()) b.classList.remove('cg-index-letter-active');
    };
    this.el.addEventListener('pointerup', release);
    this.el.addEventListener('pointercancel', release);
  }

  #go(letter: string): void {
    const at = indexTarget(this.#first, letter);
    for (const [l, b] of this.#buttons) b.classList.toggle('cg-index-letter-active', l === letter);
    if (at !== null) this.scrollToRow(at);
  }

  /** False when there is no column to read */
  update(rows: GridRow<T>[], columns: ColumnDef<T>[], sortModel: SortModelItem[], column: boolean | string, top: number, bottom: number): boolean {
    const key = typeof column === 'string' ? column : (sortModel[0]?.colKey ?? columns[0]?.key);
    const col = columns.find((c) => c.key === key);
    this.el.style.insetBlockStart = `${top}px`;
    this.el.style.insetBlockEnd = `${bottom}px`;
    if (!col) return false;
    if (rows !== this.#rows || key !== this.#colKey) {
      this.#rows = rows;
      this.#colKey = key;
      const map = new Map<string, number>();
      rows.forEach((row, i) => {
        if (row.kind === 'group' || row.kind === 'detail' || row.total) return;
        const letter = indexLetter(getCellValue(row, col));
        if (!map.has(letter)) map.set(letter, i);
      });
      this.#first = map;
      for (const [letter, b] of this.#buttons) b.disabled = !map.has(letter) && indexTarget(map, letter) === null;
    }
    return true;
  }
}

/** The `+` button at the end of the header */
export function addColumnButton(t: Translate, onAdd: () => void): HTMLElement {
  const slot = el('div', 'cg-add-column-slot');
  const b = el('button', 'cg-add-column', { type: 'button', 'aria-label': t('addColumn'), title: t('addColumn') });
  b.textContent = '+';
  b.addEventListener('click', onAdd);
  slot.appendChild(b);
  return slot;
}

export const ADD_COLUMN_WIDTH = 40;

/** The width of the header and body: the columns, the add column button or the end panel, and the space past them. */
export function contentWidth<T>(o: RowOptions<T>, totalWidth: number): number {
  const panel = o.endPanel ? (o.endPanelWidth ?? 240) : 0;
  return totalWidth + Math.max(o.onAddColumn ? ADD_COLUMN_WIDTH : 0, panel) + (o.overscrollX ?? 0);
}
