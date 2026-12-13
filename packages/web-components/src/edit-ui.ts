import type { CellRange, GridState } from '@cobalt-grid/core';
import { ClipboardKeys, type ClipboardKeyHandlers } from './clipboard.js';
import type { GridContext } from './context.js';
import { el } from './dom.js';
import type { EditController } from './edit.js';
import { isFormField, normalizeRect, type SelectionController } from './selection.js';

/** Width of the checkbox column, in px. The same as the React grid. */
export const ROW_SELECT_WIDTH = 38;
const NOTICE_MS = 8000;

/** Styles for the parts in this file. The menus and the formula bar bring their own with them. */
export const EDIT_CSS = `
.rs{position:sticky;inset-inline-start:0;flex:none;width:${ROW_SELECT_WIDTH}px;display:flex;align-items:center;justify-content:center;z-index:4;background:var(--cg-pinned-bg);border-inline-end:1px solid var(--cg-border)}
.hrow .rs{background:var(--cg-header-bg)}
.wrap.rsel .pl{inset-inline-start:${ROW_SELECT_WIDTH}px}
.rs input{margin:0}
.row[aria-selected=true]{background:var(--cg-row-selected)}
.fill{position:absolute;inset-inline-end:0;bottom:0;width:8px;height:8px;background:var(--cg-accent);border:1px solid var(--cg-bg);cursor:crosshair;z-index:2}
.notice{position:absolute;inset-inline-end:12px;bottom:12px;z-index:30;display:flex;align-items:flex-start;gap:8px;max-width:min(420px,calc(100% - 24px));padding:8px 8px 8px 12px;color:var(--cg-text);background:var(--cg-surface-elevated);border:1px solid var(--cg-border-strong);border-inline-start:3px solid var(--cg-warning);border-radius:var(--cg-radius-sm);box-shadow:var(--cg-shadow);user-select:text}
.notice[hidden]{display:none}
.notice span{flex:1;min-width:0}
.notice button{flex:none;width:22px;height:22px;padding:0;line-height:1;color:var(--cg-text-muted);background:transparent;border:0;border-radius:var(--cg-radius-sm);cursor:pointer}
.notice button:hover{color:var(--cg-text);background:var(--cg-row-hover)}
.notice button:focus-visible{outline:2px solid var(--cg-accent);outline-offset:1px}
`;

export interface UiHost<T extends Record<string, unknown>> {
  ctx: GridContext<T>;
  edit: EditController<T>;
  selection: SelectionController<T>;
  /** The custom element, for its attributes */
  host: HTMLElement;
  wrap: HTMLElement;
  grid: HTMLElement;
  viewport: HTMLElement;
  header: HTMLElement;
  body: HTMLElement;
  /** The pinned rows above and below the body */
  pinned: HTMLElement[];
  /** The toolbar group that holds the buttons */
  actions: HTMLElement;
  /** The CSV, Excel and PDF buttons, which the export menu replaces */
  exportButtons: HTMLButtonElement[];
  status: HTMLElement;
  getCellEl(rowIndex: number, colIndex: number): HTMLElement | null;
  isEditing(): boolean;
  announce(text: string): void;
  /** Opens the cell context menu at a point, in client coordinates */
  openContextMenu(x: number, y: number, rowIndex: number, colIndex: number): void;
  /** Opens the export menu below a button */
  openExportMenu(anchor: DOMRect): void;
  /** True when the context menu is turned on */
  contextMenuOn(): boolean;
  /** True when a column or the element makes cells editable */
  anyEditable(): boolean;
}

function isSelectable(row: { kind?: string } | undefined): boolean {
  return row !== undefined && row.kind !== 'group' && row.kind !== 'detail';
}

/**
 * What editing needs on screen and from the keyboard: the row checkbox column, the fill handle, the
 * undo and redo buttons, the notice, and the keys and clipboard events that reach the edit controller.
 */
export class EditUi<T extends Record<string, unknown>> {
  #undoBtn: HTMLButtonElement;
  #redoBtn: HTMLButtonElement;
  #exportBtn: HTMLButtonElement;
  #selectedSpan: HTMLSpanElement;
  #noticeEl: HTMLDivElement;
  #noticeText: HTMLSpanElement;
  #noticeClose: HTMLButtonElement;
  #noticeTimer: ReturnType<typeof setTimeout> | null = null;
  #fillEl: HTMLDivElement;
  #fillSource: CellRange | null = null;
  #lastIndex: number | null = null;
  #checks = false;
  #noticeCount = 0;
  readonly #keys: ClipboardKeys;

  #h: UiHost<T>;

  constructor(h: UiHost<T>) {
    this.#h = h;
    const { ctx } = h;
    this.#undoBtn = el('button', 'btn', { type: 'button' });
    this.#undoBtn.addEventListener('click', () => this.#run(() => h.edit.undo()));
    this.#redoBtn = el('button', 'btn', { type: 'button' });
    this.#redoBtn.addEventListener('click', () => this.#run(() => h.edit.redo()));
    this.#exportBtn = el('button', 'btn', { type: 'button', 'aria-haspopup': 'menu' });
    this.#exportBtn.addEventListener('click', () => h.openExportMenu(this.#exportBtn.getBoundingClientRect()));

    this.#selectedSpan = el('span');
    h.status.insertBefore(this.#selectedSpan, h.status.children[1] ?? null);

    this.#noticeText = el('span');
    this.#noticeClose = el('button', undefined, { type: 'button' });
    this.#noticeClose.textContent = '×';
    this.#noticeClose.addEventListener('click', () => this.#dismiss());
    this.#noticeEl = el('div', 'notice');
    this.#noticeEl.hidden = true;
    this.#noticeEl.append(this.#noticeText, this.#noticeClose);
    h.wrap.appendChild(this.#noticeEl);

    this.#fillEl = el('div', 'fill', { 'data-fill': '', 'aria-hidden': 'true' });

    const handlers: ClipboardKeyHandlers = {
      onFail: () => this.notify(ctx.t('clipboardFailed')),
      read: () => {
        const range = ctx.engine.getState().selectionRanges.at(-1);
        return range ? { text: h.selection.copyText(range, false, true), html: h.selection.copyHtml(range, false) } : null;
      },
      onCut: () => {
        const range = ctx.engine.getState().selectionRanges.at(-1);
        if (range) h.edit.clear([range], 'Cut', 'cut');
      },
      onPasteText: (text) => h.edit.pasteText(text),
    };
    this.#keys = new ClipboardKeys(() => handlers);

    h.viewport.addEventListener('click', (e) => this.#onCheckClick(e));
    h.body.addEventListener('mousedown', (e) => this.#onFillDown(e), true);
    h.body.addEventListener('mouseover', (e) => this.#onFillOver(e));
    h.body.addEventListener('contextmenu', (e) => this.#onContextMenu(e));
    // The grid answers a copy itself. This only tells the Firefox fallback that the event came.
    h.grid.addEventListener('copy', () => this.#keys.disarm('c'));
    h.grid.addEventListener('cut', (e) => this.#onCut(e as ClipboardEvent));
    h.grid.addEventListener('paste', (e) => this.#onPaste(e as ClipboardEvent));
    this.relabel();
  }

  #run(fn: () => void): void {
    fn();
    this.#h.ctx.focusGrid();
  }

  public relabel(): void {
    const t = this.#h.ctx.t;
    for (const [btn, key] of [[this.#undoBtn, 'undo'], [this.#redoBtn, 'redo']] as const) {
      btn.textContent = t(key);
      btn.title = t(key);
    }
    this.#exportBtn.textContent = t('export');
    this.#noticeClose.setAttribute('aria-label', t('noticeDismiss'));
  }

  // ---------- Notice ----------

  public notify(text: string): void {
    this.#noticeText.textContent = text;
    this.#noticeEl.hidden = false;
    if (this.#noticeTimer) clearTimeout(this.#noticeTimer);
    this.#noticeTimer = setTimeout(() => this.#dismiss(), NOTICE_MS);
    // The mark makes the same text announce again
    this.#noticeCount++;
    this.#h.announce(text + (this.#noticeCount % 2 ? '' : '​'));
  }

  #dismiss(): void {
    if (this.#noticeTimer) clearTimeout(this.#noticeTimer);
    this.#noticeTimer = null;
    this.#noticeEl.hidden = true;
  }

  // ---------- What is drawn ----------

  /** Width the checkbox column adds to every row */
  public leadWidth(): number {
    return this.#h.host.hasAttribute('row-selection') ? ROW_SELECT_WIDTH : 0;
  }

  /** Called after the rows are drawn. */
  public paint(state: GridState<T>): void {
    const { host, wrap, header, body } = this.#h;
    const on = host.hasAttribute('row-selection');
    if (on !== this.#checks) {
      this.#checks = on;
      wrap.classList.toggle('rsel', on);
    }
    this.#syncChecks(state, on, header, body);
    this.#syncFill(state);
  }

  #syncChecks(state: GridState<T>, on: boolean, header: HTMLElement, body: HTMLElement): void {
    const t = this.#h.ctx.t;
    const lead = (row: Element, make: () => HTMLElement): HTMLElement | null => {
      const have = (Array.from(row.children).find((n) => n.classList.contains('rs')) as HTMLElement | undefined) ?? null;
      if (!on) {
        have?.remove();
        return null;
      }
      if (have) {
        // A row reused for a group has its label put in front
        if (row.firstChild !== have) row.insertBefore(have, row.firstChild);
        return have;
      }
      const node = make();
      row.insertBefore(node, row.firstChild);
      return node;
    };
    const headerRow = Array.from(header.children).find((n) => !n.classList.contains('brow'));
    for (const row of Array.from(header.children)) {
      const first = row === headerRow;
      const cell = lead(row, () => {
        const node = el('div', 'rs', { role: first ? 'columnheader' : 'presentation' });
        if (first) {
          const box = el('input', undefined, { type: 'checkbox', 'aria-label': t('selectAllRows') });
          box.addEventListener('change', () => this.#h.ctx.engine.selectAllRows(box.checked));
          node.appendChild(box);
        }
        return node;
      });
      const box = cell?.querySelector('input');
      if (box) {
        const picked = state.selectedRowIds.size;
        const all = picked > 0 && this.#allSelected(state);
        box.checked = all;
        box.indeterminate = picked > 0 && !all;
        box.setAttribute('aria-label', t('selectAllRows'));
      }
    }
    for (const rowEl of Array.from(body.querySelectorAll<HTMLElement>('.row[data-ri]'))) {
      const ri = Number(rowEl.dataset.ri);
      const row = state.visibleRows[ri];
      // A detail panel is as wide as the view, and has no room for one
      if (rowEl.classList.contains('detail')) {
        rowEl.querySelector(':scope > .rs')?.remove();
        rowEl.removeAttribute('aria-selected');
        continue;
      }
      const cell = lead(rowEl, () => el('div', 'rs', { role: 'gridcell' }));
      if (!cell) {
        rowEl.removeAttribute('aria-selected');
        continue;
      }
      const selectable = isSelectable(row) && row?.kind !== 'loading';
      let box = cell.querySelector('input');
      if (selectable && !box) {
        box = el('input', undefined, { type: 'checkbox', tabindex: '-1' });
        cell.appendChild(box);
      } else if (!selectable && box) {
        box.remove();
        box = null;
      }
      const picked = selectable && state.selectedRowIds.has(row.id);
      if (box) {
        box.checked = picked;
        box.setAttribute('aria-label', t('selectRow'));
      }
      if (picked) rowEl.setAttribute('aria-selected', 'true');
      else rowEl.removeAttribute('aria-selected');
    }
    // Pinned rows have nothing to tick, but their columns start where the others do
    for (const part of this.#h.pinned) {
      for (const rowEl of Array.from(part.querySelectorAll('.row'))) lead(rowEl, () => el('div', 'rs', { role: 'presentation' }));
    }
    this.#selectedSpan.textContent = on && state.selectedRowIds.size > 0 ? `${t('selected')}: ${this.#h.ctx.num(state.selectedRowIds.size)}` : '';
  }

  #allKey: unknown[] = [];
  #allValue = false;

  /** Whether every selectable row is selected. Walks the rows only when the rows or the selection changed. */
  #allSelected(state: GridState<T>): boolean {
    if (this.#allKey[0] !== state.processedRows || this.#allKey[1] !== state.selectedRowIds) {
      this.#allKey = [state.processedRows, state.selectedRowIds];
      let selectable = 0;
      for (const r of state.processedRows) if (isSelectable(r)) selectable++;
      this.#allValue =
        selectable > 0 &&
        state.selectedRowIds.size >= selectable &&
        state.processedRows.every((r) => !r || !isSelectable(r) || state.selectedRowIds.has(r.id));
    }
    return this.#allValue;
  }

  #fillOn(): boolean {
    return !this.#h.host.hasAttribute('no-fill-handle') && this.#h.anyEditable();
  }

  #syncFill(state: GridState<T>): void {
    const range = state.selectionRanges.at(-1);
    const cell = range && this.#fillOn() && !this.#h.isEditing() && (!state.serverSide.enabled || state.serverSide.editable) ? this.#cellAt(range) : null;
    if (!cell) {
      this.#fillEl.remove();
      return;
    }
    if (this.#fillEl.parentElement !== cell) cell.appendChild(this.#fillEl);
  }

  /** The last cell of a range, which carries the fill handle */
  #cellAt(range: CellRange): HTMLElement | null {
    const n = normalizeRect(range);
    return this.#h.getCellEl(n.r1, n.c1);
  }

  /** Buttons that depend on what can be done now, and on attributes */
  public sync(): void {
    const { host, edit, exportButtons } = this.#h;
    // The buttons are in the toolbar only while an attribute asks for them
    const { actions } = this.#h;
    const buttons = host.hasAttribute('undo-buttons');
    if (buttons !== this.#undoBtn.isConnected) {
      if (buttons) actions.prepend(this.#undoBtn, this.#redoBtn);
      else {
        this.#undoBtn.remove();
        this.#redoBtn.remove();
      }
    }
    this.#undoBtn.disabled = !edit.canUndo;
    this.#redoBtn.disabled = !edit.canRedo;
    const menu = host.hasAttribute('export-menu');
    if (menu !== this.#exportBtn.isConnected) {
      if (menu) actions.append(this.#exportBtn);
      else this.#exportBtn.remove();
    }
    for (const b of exportButtons) b.hidden = menu;
  }

  // ---------- Row selection ----------

  #onCheckClick(e: MouseEvent): void {
    const target = e.target instanceof Element ? e.target : null;
    const box = target?.closest('.row .rs input');
    const rowEl = box?.closest<HTMLElement>('.row[data-ri]');
    if (!box || !rowEl) return;
    const { engine } = this.#h.ctx;
    const s = engine.getState();
    const index = Number(rowEl.dataset.ri);
    const row = s.visibleRows[index];
    if (!row) return;
    if (e.shiftKey && this.#lastIndex !== null) {
      const next = new Set(s.selectedRowIds);
      for (let i = Math.min(this.#lastIndex, index); i <= Math.max(this.#lastIndex, index); i++) {
        const r = s.visibleRows[i];
        if (r && isSelectable(r)) next.add(r.id);
      }
      engine.setSelectedRowIds(next);
    } else {
      engine.toggleRowSelection(row.id);
    }
    this.#lastIndex = index;
    this.#h.ctx.focusGrid();
  }

  /** Space on the active row, with Shift to take the rows between */
  #toggleActiveRow(shift: boolean): boolean {
    const s = this.#h.ctx.engine.getState();
    const active = s.activeCell;
    const row = active ? s.visibleRows[active.rowIndex] : undefined;
    if (!active || !row || !isSelectable(row)) return false;
    const { engine } = this.#h.ctx;
    if (shift && this.#lastIndex !== null) {
      const next = new Set(s.selectedRowIds);
      for (let i = Math.min(this.#lastIndex, active.rowIndex); i <= Math.max(this.#lastIndex, active.rowIndex); i++) {
        const r = s.visibleRows[i];
        if (r && isSelectable(r)) next.add(r.id);
      }
      engine.setSelectedRowIds(next);
    } else {
      engine.toggleRowSelection(row.id);
    }
    this.#lastIndex = active.rowIndex;
    return true;
  }

  // ---------- Fill handle ----------

  #hit(target: EventTarget | null): { ri: number; ci: number } | null {
    if (!(target instanceof Element)) return null;
    const cell = target.closest<HTMLElement>('.cell[data-ci]');
    const row = target.closest<HTMLElement>('.row[data-ri]');
    return cell && row ? { ri: Number(row.dataset.ri), ci: Number(cell.dataset.ci) } : null;
  }

  #onFillDown(e: MouseEvent): void {
    if (e.button !== 0 || !(e.target instanceof Element) || !e.target.closest('.fill')) return;
    const range = this.#h.ctx.engine.getState().selectionRanges.at(-1);
    if (!range) return;
    e.preventDefault();
    e.stopPropagation();
    const n = normalizeRect(range);
    this.#fillSource = { start: { rowIndex: n.r0, colIndex: n.c0 }, end: { rowIndex: n.r1, colIndex: n.c1 } };
    const end = () => {
      document.removeEventListener('mouseup', end, true);
      this.#endFill = null;
      const src = this.#fillSource;
      this.#fillSource = null;
      const target = this.#h.ctx.engine.getState().selectionRanges.at(-1);
      if (!src || !target) return;
      const a = normalizeRect(src);
      const b = normalizeRect(target);
      if (a.r0 !== b.r0 || a.r1 !== b.r1 || a.c0 !== b.c0 || a.c1 !== b.c1) this.#h.edit.smartFill(src, target);
    };
    document.addEventListener('mouseup', end, true);
    this.#endFill = () => document.removeEventListener('mouseup', end, true);
  }

  #endFill: (() => void) | null = null;

  #onFillOver(e: MouseEvent): void {
    const src = this.#fillSource;
    const at = src ? this.#hit(e.target) : null;
    if (!src || !at) return;
    const n = normalizeRect(src);
    // Extend along the dominant axis only, like a spreadsheet fill
    const dRow = at.ri < n.r0 ? n.r0 - at.ri : at.ri > n.r1 ? at.ri - n.r1 : 0;
    const dCol = at.ci < n.c0 ? n.c0 - at.ci : at.ci > n.c1 ? at.ci - n.c1 : 0;
    let { r0, r1, c0, c1 } = n;
    if (dRow >= dCol) {
      r0 = Math.min(n.r0, at.ri);
      r1 = Math.max(n.r1, at.ri);
    } else {
      c0 = Math.min(n.c0, at.ci);
      c1 = Math.max(n.c1, at.ci);
    }
    this.#h.ctx.engine.setSelectionRanges([{ start: { rowIndex: r0, colIndex: c0 }, end: { rowIndex: r1, colIndex: c1 } }]);
  }

  // ---------- Context menu ----------

  #onContextMenu(e: MouseEvent): void {
    if (!this.#h.contextMenuOn() || isFormField(e.target)) return;
    const at = this.#hit(e.target);
    if (!at) return;
    e.preventDefault();
    const s = this.#h.ctx.engine.getState();
    const inside = s.selectionRanges.some((r) => {
      const n = normalizeRect(r);
      return at.ri >= n.r0 && at.ri <= n.r1 && at.ci >= n.c0 && at.ci <= n.c1;
    });
    if (!inside) this.#h.selection.select(at.ri, at.ci);
    this.#h.openContextMenu(e.clientX, e.clientY, at.ri, at.ci);
  }

  #openForActiveCell(): boolean {
    const active = this.#h.ctx.engine.getState().activeCell;
    if (!active || !this.#h.contextMenuOn()) return false;
    const rect = (this.#h.getCellEl(active.rowIndex, active.colIndex) ?? this.#h.grid).getBoundingClientRect();
    this.#h.openContextMenu(this.#h.ctx.isRtl() ? rect.right - 12 : rect.left + 12, rect.bottom, active.rowIndex, active.colIndex);
    return true;
  }

  // ---------- Keyboard ----------

  /** Keys for editing. Returns true when the key was handled. */
  public onKeyDown(e: KeyboardEvent): boolean {
    const { edit, ctx } = this.#h;
    const s = ctx.engine.getState();
    const mod = e.metaKey || e.ctrlKey;
    const key = e.key;
    const lower = key.toLowerCase();
    if (mod && !e.shiftKey && !e.altKey && (lower === 'c' || lower === 'x' || lower === 'v')) {
      // Firefox sends no clipboard event to the grid, so fall back if none arrives
      this.#keys.arm(lower as 'c' | 'x' | 'v');
      return false;
    }
    if (mod && !e.altKey && lower === 'z') {
      e.preventDefault();
      if (e.shiftKey) edit.redo();
      else edit.undo();
      return true;
    }
    if (mod && !e.altKey && lower === 'y') {
      e.preventDefault();
      edit.redo();
      return true;
    }
    if (key === 'ContextMenu' || (key === 'F10' && e.shiftKey)) {
      if (!this.#openForActiveCell()) return false;
      e.preventDefault();
      return true;
    }
    const active = s.activeCell;
    if (!active) return false;
    if (key === 'Backspace' || key === 'Delete') {
      e.preventDefault();
      edit.clear(s.selectionRanges.length > 0 ? s.selectionRanges : [{ start: active, end: active }]);
      return true;
    }
    if (mod && lower === 'd') {
      const last = s.selectionRanges.at(-1);
      if (last && this.#fillOn() && edit.fillDown(last)) {
        e.preventDefault();
        return true;
      }
      return false;
    }
    if (key === ' ' && !mod && !e.altKey && this.#checks) {
      // A boolean cell that can be edited takes the space first
      const row = s.visibleRows[active.rowIndex];
      const col = s.visibleColumns[active.colIndex];
      if (row && col && col.dataType === 'boolean' && ctx.isEditable(col, row)) return false;
      if (this.#toggleActiveRow(e.shiftKey)) {
        e.preventDefault();
        return true;
      }
    }
    return false;
  }

  // ---------- Clipboard events ----------

  #onCut(e: ClipboardEvent): void {
    if (isFormField(e.target)) return;
    const { edit, selection, ctx } = this.#h;
    const range = ctx.engine.getState().selectionRanges.at(-1);
    if (!range) return;
    this.#keys.disarm('x');
    const text = selection.copyText(range, false, true);
    e.preventDefault();
    e.clipboardData?.setData('text/plain', text);
    e.clipboardData?.setData('text/html', selection.copyHtml(range, false));
    const n = normalizeRect(range);
    ctx.emit('cobalt-cut', { text, rows: n.r1 - n.r0 + 1, columns: n.c1 - n.c0 + 1 });
    edit.clear([range], 'Cut', 'cut');
  }

  #onPaste(e: ClipboardEvent): void {
    if (isFormField(e.target)) return;
    this.#keys.disarm('v');
    e.preventDefault();
    this.#h.edit.pasteText(e.clipboardData?.getData('text/plain') ?? '');
  }

  public destroy(): void {
    this.#keys.disarm('c', 'x', 'v');
    this.#endFill?.();
    this.#endFill = null;
    this.#fillSource = null;
    if (this.#noticeTimer) clearTimeout(this.#noticeTimer);
  }
}
