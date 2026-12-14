import './locale-late.js';
import type { CellAddress, CellRange, GridState } from '@cobalt-grid/core';
import { isImeKey } from '@cobalt-grid/core/internal';
import { editStartFor } from '@cobalt-grid/core/internal/lazy';
import type { GridContext } from './context.js';
import { columnStepForKey } from './column-rules.js';
import type { Rect } from './layout.js';
import { copyHtml, copyText } from './selection-copy.js';
import { normalizeRect } from './selection-util.js';
import { createTouchGate } from './touch-gate.js';

export interface SelectionHooks {
  scrollToCell(rowIndex: number, colIndex: number): void;
  startEdit(rowIndex: number, colIndex: number, initial?: string): boolean;
  openColumnMenu(colIndex: number): void;
  toggleRow(rowIndex: number): void;
  /** Flips a boolean cell. False when the cell is not an editable boolean. */
  toggleBoolean(rowIndex: number, colIndex: number): boolean;
  /** Rows that fit in the viewport, for PageUp and PageDown */
  pageRows(): number;
  /** Takes a key before the grid's own handling. Returns true when it was handled. */
  onKey?(e: KeyboardEvent): boolean;
}

const MAX_STATS_CELLS = 10_000;

/** Range selection, keyboard navigation and copy for the body. */
export class SelectionController<T extends Record<string, unknown>> {
  #dragging = false;
  /** Starts the touch code when it is wanted */
  public readonly touch = createTouchGate<T>();

  #ctx: GridContext<T>;
  #hooks: SelectionHooks;

  constructor(ctx: GridContext<T>, hooks: SelectionHooks) {
    this.#ctx = ctx;
    this.#hooks = hooks;
  }

  public rects(): Rect[] {
    return this.#ctx.engine.getState().selectionRanges.map(normalizeRect);
  }

  public select(rowIndex: number, colIndex: number, mode: 'replace' | 'extend' | 'add' = 'replace'): void {
    const { engine } = this.#ctx;
    const s = engine.getState();
    const rCount = s.visibleRows.length;
    const cCount = s.visibleColumns.length;
    if (rCount === 0 || cCount === 0) return;
    const r = Math.max(0, Math.min(rCount - 1, rowIndex));
    const c = Math.max(0, Math.min(cCount - 1, colIndex));
    const addr: CellAddress = { rowIndex: r, colIndex: c, rowId: s.visibleRows[r]?.id, colKey: s.visibleColumns[c]?.key };
    const anchor = s.activeCell;
    engine.batch(() => {
      if (mode === 'extend' && anchor) {
        engine.setSelectionRanges([...s.selectionRanges.slice(0, -1), { start: anchor, end: addr }]);
      } else if (mode === 'add' && anchor) {
        engine.setActiveCell(addr);
        engine.setSelectionRanges([...s.selectionRanges, { start: addr, end: addr }]);
      } else {
        engine.setActiveCell(addr);
      }
    });
    this.#hooks.scrollToCell(r, c);
  }

  public selectAll(): void {
    const { engine } = this.#ctx;
    const s = engine.getState();
    const rCount = s.visibleRows.length;
    const cCount = s.visibleColumns.length;
    if (rCount === 0 || cCount === 0) return;
    engine.batch(() => {
      if (!s.activeCell) engine.setActiveCell({ rowIndex: 0, colIndex: 0 });
      engine.setSelectionRanges([{ start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: rCount - 1, colIndex: cCount - 1 } }]);
    });
  }

  // ---------- Mouse ----------

  public onMouseDown(e: MouseEvent, hit: { ri: number; ci: number }): void {
    if (e.button !== 0) return;
    this.select(hit.ri, hit.ci, e.shiftKey ? 'extend' : e.metaKey || e.ctrlKey ? 'add' : 'replace');
    this.#dragging = true;
    const end = () => {
      this.#dragging = false;
      document.removeEventListener('mouseup', end, true);
    };
    document.addEventListener('mouseup', end, true);
  }

  public onMouseOver(hit: { ri: number; ci: number }): void {
    if (!this.#dragging) return;
    const last = this.#ctx.engine.getState().selectionRanges.at(-1);
    if (last && last.end.rowIndex === hit.ri && last.end.colIndex === hit.ci) return;
    this.select(hit.ri, hit.ci, 'extend');
  }

  // ---------- Keyboard ----------

  /** Returns true when the key was handled. */
  public onKeyDown(e: KeyboardEvent): boolean {
    const { engine } = this.#ctx;
    const s = engine.getState();
    if (s.editingCell) return false;
    if (this.#hooks.onKey?.(e)) return true;
    const mod = e.metaKey || e.ctrlKey;
    const key = e.key;
    const rCount = s.visibleRows.length;
    const cCount = s.visibleColumns.length;

    if (key === 'ArrowDown' && e.altKey) {
      e.preventDefault();
      this.#hooks.openColumnMenu(s.activeCell?.colIndex ?? 0);
      return true;
    }
    if (mod && key.toLowerCase() === 'a') {
      if (rCount === 0 || cCount === 0) return false;
      e.preventDefault();
      this.selectAll();
      return true;
    }
    if (rCount === 0 || cCount === 0) return false;

    const active = s.activeCell;
    if (!active) {
      if (key.startsWith('Arrow')) {
        e.preventDefault();
        this.select(0, 0);
        return true;
      }
      return false;
    }

    const last = s.selectionRanges.at(-1);
    const cursor = e.shiftKey && last ? last.end : active;
    const page = this.#hooks.pageRows();
    let target: [number, number] | null = null;
    switch (key) {
      case 'ArrowUp':
        target = [mod ? 0 : cursor.rowIndex - 1, cursor.colIndex];
        break;
      case 'ArrowDown':
        target = [mod ? rCount - 1 : cursor.rowIndex + 1, cursor.colIndex];
        break;
      case 'ArrowLeft':
      case 'ArrowRight': {
        const step = columnStepForKey(key, this.#ctx.isRtl());
        target = [cursor.rowIndex, mod ? (step > 0 ? cCount - 1 : 0) : cursor.colIndex + step];
        break;
      }
      case 'Home':
        target = [mod ? 0 : cursor.rowIndex, 0];
        break;
      case 'End':
        target = [mod ? rCount - 1 : cursor.rowIndex, cCount - 1];
        break;
      case 'PageUp':
        target = [cursor.rowIndex - page, cursor.colIndex];
        break;
      case 'PageDown':
        target = [cursor.rowIndex + page, cursor.colIndex];
        break;
      default:
        break;
    }
    if (target) {
      e.preventDefault();
      this.select(target[0], target[1], e.shiftKey ? 'extend' : 'replace');
      return true;
    }

    if (key === 'Tab') {
      let r = active.rowIndex;
      let c = active.colIndex + (e.shiftKey ? -1 : 1);
      if (c >= cCount) {
        c = 0;
        r += 1;
      } else if (c < 0) {
        c = cCount - 1;
        r -= 1;
      }
      if (r < 0 || r >= rCount) return false; // let focus leave the grid
      e.preventDefault();
      this.select(r, c);
      return true;
    }
    if (key === 'Enter' || key === 'F2') {
      e.preventDefault();
      const row = s.visibleRows[active.rowIndex];
      if (row && (row.kind === 'group' || (row.hasChildren && active.colIndex === 0 && key === 'Enter'))) {
        this.#hooks.toggleRow(active.rowIndex);
      } else if (!this.#hooks.startEdit(active.rowIndex, active.colIndex) && key === 'Enter') {
        this.select(active.rowIndex + (e.shiftKey ? -1 : 1), active.colIndex);
      }
      return true;
    }
    if (key === 'Escape') {
      if (s.selectionRanges.length > 1 || (last && (last.start.rowIndex !== last.end.rowIndex || last.start.colIndex !== last.end.colIndex))) {
        engine.setActiveCell(active);
        return true;
      }
      return false;
    }
    if (key === ' ' && !mod && !e.altKey && this.#hooks.toggleBoolean(active.rowIndex, active.colIndex)) {
      e.preventDefault();
      return true;
    }
    // Typing replaces the cell content, like a spreadsheet
    // A key an input method has opens the editor empty, so the composition goes on in it
    const start = editStartFor({ key, ctrl: e.ctrlKey, meta: e.metaKey, alt: e.altKey, ime: isImeKey(e) }, true);
    if (start?.kind === 'key' && this.#hooks.startEdit(active.rowIndex, active.colIndex, start.text)) {
      if (start.text !== '') e.preventDefault();
      return true;
    }
    return false;
  }

  // ---------- Status ----------

  /** The status line for the selected range: how many cells, and for numbers their sum, average, least and greatest. */
  public summary(state: GridState<T>): string {
    const t = this.#ctx.t;
    let cells = 0;
    for (const range of state.selectionRanges) {
      const n = normalizeRect(range);
      cells += (n.r1 - n.r0 + 1) * (n.c1 - n.c0 + 1);
    }
    if (cells <= 1) return '';
    let text = `${t('selected')}: ${this.#ctx.num(cells)}`;
    if (cells <= MAX_STATS_CELLS) {
      let sum = 0;
      let numeric = 0;
      let min = Infinity;
      let max = -Infinity;
      for (const range of state.selectionRanges) {
        const n = normalizeRect(range);
        for (let r = n.r0; r <= n.r1; r++) {
          // It carries the data of the row above it
          if (state.visibleRows[r]?.kind === 'detail') continue;
          for (let c = n.c0; c <= n.c1; c++) {
            const v = this.#ctx.evaluateCell(r, c);
            if (typeof v === 'number' && Number.isFinite(v)) {
              sum += v;
              numeric++;
              if (v < min) min = v;
              if (v > max) max = v;
            }
          }
        }
      }
      if (numeric > 1) {
        text += `  ${t('sum')}: ${this.#ctx.num(sum)}  ${t('avg')}: ${this.#ctx.num(sum / numeric, { maximumFractionDigits: 2 })}`;
        text += `  ${t('min')}: ${this.#ctx.num(min, { maximumFractionDigits: 2 })}  ${t('max')}: ${this.#ctx.num(max, { maximumFractionDigits: 2 })}`;
      }
    }
    return text;
  }

  // ---------- Copy ----------

  /** A range as tab-separated text. With `guard`, text that looks like a formula gets a quote in front. */
  public copyText(range: CellRange, withHeaders: boolean, guard = false): string {
    return copyText(this.#ctx, range, withHeaders, guard);
  }

  public copyHtml(range: CellRange, withHeaders: boolean): string {
    return copyHtml(this.#ctx, range, withHeaders);
  }
}
