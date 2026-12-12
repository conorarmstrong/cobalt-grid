import { getCellValue, numberToEditText, serializeRangeToTSV, type CellAddress, type CellRange } from '@cobalt-grid/core';
import type { GridContext } from './context.js';
import { columnStepForKey, type Rect } from './layout.js';

// Text that starts like a formula runs as one when pasted into Excel, so a copy puts a quote in front
// of it. Text that already starts with quotes before such a character gets one more, so the grid's
// own paste can take exactly one off again. The same rule as the React grid.
const FORMULA_LOOKALIKE = /^'*=/;

export function normalizeRect(range: CellRange): Rect {
  return {
    r0: Math.min(range.start.rowIndex, range.end.rowIndex),
    r1: Math.max(range.start.rowIndex, range.end.rowIndex),
    c0: Math.min(range.start.colIndex, range.end.colIndex),
    c1: Math.max(range.start.colIndex, range.end.colIndex),
  };
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function isFormField(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('input, select, textarea') !== null;
}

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

/** Range selection, keyboard navigation and copy for the body. */
export class SelectionController<T extends Record<string, unknown>> {
  #dragging = false;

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
    if (key.length === 1 && !mod && !e.altKey) {
      if (this.#hooks.startEdit(active.rowIndex, active.colIndex, key)) {
        e.preventDefault();
        return true;
      }
    }
    return false;
  }

  // ---------- Copy ----------

  /** A range as tab-separated text. With `guard`, text that looks like a formula gets a quote in front. */
  public copyText(range: CellRange, withHeaders: boolean, guard = false): string {
    const s = this.#ctx.engine.getState();
    const cols = s.visibleColumns;
    const headers = withHeaders ? cols.map((c) => c.title) : undefined;
    const value = (r: number, c: number): unknown => {
      // A detail panel carries the data of the row above it
      if (s.visibleRows[r]?.kind === 'detail') return '';
      const v = this.#ctx.copyCell(r, c);
      if (guard && typeof v === 'string' && FORMULA_LOOKALIKE.test(v)) {
        const col = cols[c];
        const row = s.visibleRows[r];
        const raw = row && col ? (row.formulas?.[col.key] ?? getCellValue(row, col)) : undefined;
        if ((col?.dataType === undefined || col.dataType === 'text') && !(typeof raw === 'string' && raw.startsWith('='))) return `'${v}`;
      }
      // In the form the column's locale reads back, so a paste gives the same number
      return typeof v === 'number' ? numberToEditText(v, cols[c]?.locale) : v;
    };
    return serializeRangeToTSV(range, value, headers);
  }

  public copyHtml(range: CellRange, withHeaders: boolean): string {
    const s = this.#ctx.engine.getState();
    const n = normalizeRect(range);
    const cell = (tag: string, v: unknown) => `<${tag}>${escapeHtml(v === null || v === undefined ? '' : String(v))}</${tag}>`;
    let html = '<table>';
    if (withHeaders) {
      html += '<tr>';
      for (let c = n.c0; c <= n.c1; c++) html += cell('th', s.visibleColumns[c]?.title);
      html += '</tr>';
    }
    for (let r = n.r0; r <= n.r1; r++) {
      html += '<tr>';
      for (let c = n.c0; c <= n.c1; c++) {
        const v = s.visibleRows[r]?.kind === 'detail' ? '' : this.#ctx.copyCell(r, c);
        // Tells Excel that this is text, so a cell that only looks like a formula does not run
        html += typeof v === 'string' && /^[=+\-@]/.test(v) ? cell('td', v).replace('<td>', `<td style="mso-number-format:'\\@'">`) : cell('td', v);
      }
      html += '</tr>';
    }
    return `${html}</table>`;
  }
}
