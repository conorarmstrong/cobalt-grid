import type { ColumnDef, GridEngine, GridRow } from '@cobalt-grid/core';
import { getCellValue } from '@cobalt-grid/core';
import type { EditController } from './edit.js';
import type { ElementColumn } from './renderers.js';

/** What the in-place edits need from the element */
export interface InPlaceHost<T extends Record<string, unknown>> {
  viewport: HTMLElement;
  engine: GridEngine<T>;
  edit(): EditController<T> | null;
  isEditable(col: ColumnDef<T>, row: GridRow<T>): boolean;
  isRtl(): boolean;
}

/** A rating or progress cell with `editInPlace` */
const inPlaceColumn = <T>(col: ColumnDef<T> | undefined): col is ElementColumn<T> =>
  col !== undefined && (col as ElementColumn<T>).editInPlace === true && (col.dataType === 'rating' || col.dataType === 'progress');

/**
 * The value a key sets in a rating or progress cell with `editInPlace`, or undefined when the key does nothing there. A progress cell
 * keeps the digits for typing a number.
 */
export function inPlaceKeyValue(col: { dataType?: string; editInPlace?: boolean; step?: number }, current: unknown, key: string): number | undefined {
  const rating = col.dataType === 'rating';
  if (!col.editInPlace || (!rating && col.dataType !== 'progress')) return undefined;
  const now = Number(current) || 0;
  const step = rating ? 1 : (col.step ?? 10);
  if (rating && /^[0-5]$/.test(key)) return Number(key);
  return key === '-' ? Math.max(0, now - step) : key === '+' || key === '=' ? Math.min(rating ? 5 : 100, now + step) : undefined;
}

/**
 * Edits a rating or a progress cell where it is drawn. A click on a star sets the rating. A click or drag on the bar sets the progress,
 * and the value is written when the pointer is released, so a drag is one undo step. The write is the grid's own edit commit. A press that
 * lands on one of these is not a press on the cell: it selects nothing and starts no range.
 */
export class InPlace<T extends Record<string, unknown>> {
  readonly #h: InPlaceHost<T>;
  readonly #off: Array<() => void> = [];

  constructor(host: InPlaceHost<T>) {
    this.#h = host;
    const on = (type: string, fn: (e: MouseEvent) => void) => {
      const l = fn as EventListener;
      host.viewport.addEventListener(type, l, true);
      this.#off.push(() => host.viewport.removeEventListener(type, l, true));
    };
    on('mouseover', (e) => this.#mark(e));
    // The press is the gesture's and the selection's otherwise, and neither is wanted here
    on('pointerdown', (e) => void (this.#target(e) && e.stopPropagation()));
    on('mousedown', (e) => this.#press(e));
  }

  destroy(): void {
    for (const off of this.#off.splice(0)) off();
  }

  /** The rating or bar under a pointer that is on a cell that can be edited in place */
  #target(e: MouseEvent): { row: GridRow<T>; col: ColumnDef<T>; el: HTMLElement; kind: 'rating' | 'progress' } | null {
    if (!(e.target instanceof Element) || e.button !== 0) return null;
    const el = e.target.closest<HTMLElement>('.cg-rating, .cg-progress');
    const rowEl = el?.closest<HTMLElement>('.cg-row[data-ri]');
    const cellEl = el?.closest<HTMLElement>('[data-ci]');
    if (!el || !rowEl || !cellEl) return null;
    const s = this.#h.engine.getState();
    const row = s.visibleRows[Number(rowEl.dataset.ri)];
    const col = s.visibleColumns[Number(cellEl.dataset.ci)];
    if (!row || !inPlaceColumn(col) || !this.#h.isEditable(col, row)) return null;
    const kind = el.classList.contains('cg-rating') ? 'rating' : 'progress';
    return (kind === 'rating') === (col.dataType === 'rating') ? { row, col, el, kind } : null;
  }

  /** The stars and the bar show that they can be clicked */
  #mark(e: MouseEvent): void {
    const t = this.#target(e);
    if (t) t.el.classList.add(t.kind === 'rating' ? 'cg-rating-edit' : 'cg-progress-edit');
  }

  #press(e: MouseEvent): void {
    const t = this.#target(e);
    if (!t) return;
    // The click sets the value and does not select the cell or start a drag selection
    e.stopPropagation();
    e.preventDefault();
    if (t.kind === 'rating') {
      const r = t.el.getBoundingClientRect();
      const along = r.width > 0 ? (this.#h.isRtl() ? r.right - e.clientX : e.clientX - r.left) / r.width : 1;
      this.#set(t.row, t.col, Math.max(1, Math.min(5, Math.ceil(along * 5))));
      return;
    }
    const track = t.el.querySelector<HTMLElement>('.cg-progress-track');
    const fill = track?.firstElementChild as HTMLElement | null;
    const label = t.el.lastElementChild as HTMLElement | null;
    if (!track || !fill || !label) return;
    const was = { width: fill.style.width, text: label.textContent };
    const show = (x: number) => {
      const r = track.getBoundingClientRect();
      const v = r.width > 0 ? Math.round(Math.max(0, Math.min(1, (this.#h.isRtl() ? r.right - x : x - r.left) / r.width)) * 100) : Number(getCellValue(t.row, t.col)) || 0;
      fill.style.width = `${v}%`;
      label.textContent = `${v}%`;
      return v;
    };
    let value = show(e.clientX);
    const move = (ev: MouseEvent) => (value = show(ev.clientX));
    const up = () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      // A value that was not written goes back to what the cell holds
      if (!this.#set(t.row, t.col, value)) {
        fill.style.width = was.width;
        label.textContent = was.text;
      }
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  }

  /** Writes a value as an edit. False when it was not stored. */
  #set(row: GridRow<T>, col: ColumnDef<T>, value: number): boolean {
    const edit = this.#h.edit();
    if (!edit) return false;
    const before = getCellValue(row, col);
    edit.commit(row, col, value);
    return before !== value && getCellValue(this.#h.engine.getRowById(row.id) ?? row, col) === value;
  }

  /** Runs the key of an in-place cell. False when the cell is not one, or the key does nothing there. */
  key(rowIndex: number, colIndex: number, text: string): boolean {
    const s = this.#h.engine.getState();
    const row = s.visibleRows[rowIndex];
    const col = s.visibleColumns[colIndex];
    if (!row || !inPlaceColumn(col)) return false;
    const value = inPlaceKeyValue(col, getCellValue(row, col), text);
    if (value === undefined) return false;
    this.#set(row, col, value);
    return true;
  }
}
