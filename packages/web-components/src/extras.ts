// The menus and the formula bar. This module loads the first time one is wanted, so a grid that
// shows neither does not pay for it.
import './locale-late.js';
import { colIndexToLetter, type CellAddress, type ColumnDef, type GridRow, type GridState } from '@cobalt-grid/core';
import { writeClipboardText } from '@cobalt-grid/core/internal';
import { clampRowHeight, fillFromEdge, ROW_RESIZE_STEP } from '@cobalt-grid/core/internal/lazy';
import { normalizeRect } from './selection-util.js';
import { coerceEditValue } from './editor.js';
import { el } from './dom.js';
import type { ContextMenuParams, ExportFormat, ExtrasHost, MenuEntry } from './extras-types.js';
import { formulaBarText } from '@cobalt-grid/core/internal';

const EXTRAS_CSS = `
.mi[aria-disabled=true]{opacity:.45;cursor:default}
.mi[aria-disabled=true]:hover{background:none}
.mi .sc{margin-inline-start:auto;padding-inline-start:16px;color:var(--cg-text)}
.mi.danger{color:var(--cg-danger)}
.mgrp{padding:4px 10px 2px;color:var(--cg-text-muted);font-size:11px}
.mgrp+.mi,.mi.ind{padding-inline-start:22px}
.fbar{display:flex;align-items:center;gap:8px;padding:5px 10px;background:var(--cg-surface);border-bottom:1px solid var(--cg-border);font-family:var(--cg-font-mono);font-size:12px;flex:none}
.fbar[hidden]{display:none}
.fbar .fa{min-width:54px;height:24px;display:inline-flex;align-items:center;justify-content:center;padding:0 6px;border-radius:4px;background:var(--cg-bg);border:1px solid var(--cg-border);color:var(--cg-text);font-weight:600}
.fbar .fx{color:var(--cg-text-muted);font-style:italic;font-weight:700}
.fbar input{flex:1;height:24px;min-width:0;padding:0 8px;font-family:var(--cg-font-mono);font-size:12px;color:var(--cg-text);background:var(--cg-bg);border:1px solid var(--cg-border);border-radius:4px;outline:none}
.fbar input:focus{border-color:var(--cg-accent)}
`;

const isMac = (): boolean => typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform ?? '');

/** The menus and the formula bar of one element. */
export class Extras<T extends Record<string, unknown>> {
  #bar: HTMLDivElement | null = null;
  #address!: HTMLSpanElement;
  #input!: HTMLInputElement;
  /** What the bar last drew, so typing is not overwritten */
  #shown: unknown[] = [];
  #typing = false;

  #h: ExtrasHost<T>;

  constructor(h: ExtrasHost<T>) {
    this.#h = h;
    h.addCss(EXTRAS_CSS);
  }

  // ---------- Menus ----------

  #render(entries: MenuEntry[], close: () => void): HTMLElement {
    const menu = el('div', 'menu', { role: 'menu' });
    const add = (list: MenuEntry[], nested: boolean) => {
      for (const entry of list) {
        if (entry.kind === 'separator') {
          menu.appendChild(el('div', 'sep', { role: 'separator' }));
          continue;
        }
        if (entry.items && entry.items.length > 0) {
          const group = el('div', 'mgrp', { role: 'presentation' });
          group.textContent = entry.label;
          menu.appendChild(group);
          add(entry.items, true);
          continue;
        }
        const b = el('button', (nested ? 'mi ind' : 'mi') + (entry.danger ? ' danger' : ''), { type: 'button', role: entry.checked !== undefined ? 'menuitemcheckbox' : 'menuitem' });
        if (entry.checked !== undefined) b.setAttribute('aria-checked', String(entry.checked));
        const mark = el('span', 'chk');
        mark.textContent = entry.checked ? '✓' : '';
        const text = el('span');
        text.textContent = entry.label;
        b.append(mark, text);
        if (entry.shortcut) {
          const sc = el('span', 'sc', { 'aria-hidden': 'true' });
          sc.textContent = entry.shortcut;
          b.appendChild(sc);
        }
        if (entry.disabled) b.setAttribute('aria-disabled', 'true');
        b.addEventListener('click', () => {
          if (entry.disabled) return;
          close();
          entry.onSelect?.();
        });
        menu.appendChild(b);
      }
    };
    add(entries, false);
    return menu;
  }

  /** Writes text to the clipboard, and says so when it cannot */
  async #copy(text: string): Promise<boolean> {
    const ok = await writeClipboardText(text);
    if (!ok) this.#h.notify(this.#h.ctx.t('clipboardFailed'));
    return ok;
  }

  /** Reads the clipboard and pastes it at the selection, and says so when it cannot */
  #pasteFromClipboard(): void {
    const clip = typeof navigator === 'undefined' ? undefined : navigator.clipboard;
    const fail = () => this.#h.notify(this.#h.ctx.t('clipboardFailed'));
    if (!clip?.readText) fail();
    else clip.readText().then((text) => this.#h.edit.pasteText(text), fail);
  }

  #defaultItems(rowIndex: number, colIndex: number, anchor?: CellAddress | null): MenuEntry[] {
    const { ctx, edit, selection } = this.#h;
    const t = ctx.t;
    const s = ctx.engine.getState();
    const range = s.selectionRanges.at(-1) ?? { start: { rowIndex, colIndex }, end: { rowIndex, colIndex } };
    const k = (letter: string) => (isMac() ? `⌘${letter}` : `Ctrl+${letter}`);
    const items: MenuEntry[] = [
      { label: t('copy'), shortcut: k('C'), onSelect: () => void this.#copy(selection.copyText(range, false, true)) },
      { label: t('copyWithHeaders'), onSelect: () => void this.#copy(selection.copyText(range, true, true)) },
      {
        label: t('cut'),
        shortcut: k('X'),
        onSelect: () => {
          // Only clear once the clipboard holds the data
          void this.#copy(selection.copyText(range, false, true)).then((ok) => {
            if (ok) edit.clear([range], 'Cut', 'cut');
          });
        },
      },
      { label: t('paste'), shortcut: k('V'), onSelect: () => this.#pasteFromClipboard() },
      { label: t('clearCells'), shortcut: 'Del', onSelect: () => edit.clear(s.selectionRanges.length > 0 ? s.selectionRanges : [range]) },
    ];
    // A click for Shift and click, which a finger cannot do. It shows when it would change the range.
    const from = anchor ?? s.activeCell;
    if (from && s.visibleRows.length > 0) {
      const to = normalizeRect({ start: from, end: { rowIndex, colIndex } });
      const now = normalizeRect(range);
      if (to.r0 !== now.r0 || to.r1 !== now.r1 || to.c0 !== now.c0 || to.c1 !== now.c1) {
        items.push({ kind: 'separator' }, {
          label: t('selectToHere'),
          onSelect: () => {
            const addr: CellAddress = { rowIndex, colIndex, rowId: s.visibleRows[rowIndex]?.id, colKey: s.visibleColumns[colIndex]?.key };
            const { engine } = ctx;
            const prior = engine.getState().selectionRanges.slice(0, -1);
            engine.batch(() => {
              engine.setActiveCell(from);
              engine.setSelectionRanges([...prior, { start: from, end: addr }]);
            });
          },
        });
      }
    }
    // A click for what the fill handle drags and Ctrl + D do. Each shows when the selection has more than one row or column along that way.
    if (this.#h.fillOn() && !s.readOnly) {
      const block = normalizeRect(range);
      for (const way of ['down', 'up', 'right', 'left'] as const) {
        const fill = fillFromEdge(block, way);
        if (fill) items.push({ label: t(`fill${way[0].toUpperCase()}${way.slice(1)}` as 'fillDown'), shortcut: way === 'down' ? k('D') : undefined, onSelect: () => edit.smartFill(fill.source, fill.target) });
      }
    }
    const row = s.visibleRows[rowIndex];
    // The height of the row, by click, where the drag of its bottom edge sets it
    if (row && row.kind !== 'group' && row.kind !== 'detail' && row.kind !== 'loading' && !s.serverSide.enabled && this.#h.element.hasAttribute('row-resize')) {
      const { engine } = ctx;
      const set = (to: number | null) => {
        if (engine.setRowHeight(row.id, to === null ? null : clampRowHeight(to))) ctx.emit('cobalt-row-resized', { rowId: row.id, height: engine.getRowHeightOverrides().get(row.id) ?? null });
      };
      const now = engine.getVirtualizer().getRowHeight(rowIndex) - engine.getRowSpacing();
      items.push(
        { kind: 'separator' },
        { label: t('rowTaller'), onSelect: () => set(now + ROW_RESIZE_STEP) },
        { label: t('rowShorter'), onSelect: () => set(now - ROW_RESIZE_STEP) }
      );
      if (engine.getRowHeightOverrides().has(row.id)) items.push({ label: t('rowResetHeight'), onSelect: () => set(null) });
    }
    if (row && row.kind !== 'group' && row.kind !== 'detail' && row.kind !== 'loading' && !s.serverSide.enabled) {
      const rawAt = s.rawRows.findIndex((r) => r.id === row.id);
      const doomed = s.selectedRowIds.has(row.id) ? Array.from(s.selectedRowIds) : [row.id];
      items.push(
        { kind: 'separator' },
        { label: t('insertRowAbove'), onSelect: () => edit.insertRow(rawAt) },
        { label: t('insertRowBelow'), onSelect: () => edit.insertRow(rawAt + 1) },
        { label: t('deleteRows'), onSelect: () => edit.deleteRows(doomed) }
      );
    }
    // The buttons a swipe shows, for a keyboard or screen reader user who cannot swipe
    const swipe = this.#h.swipeActions();
    if (swipe && row && row.kind !== 'group' && row.kind !== 'detail' && !row.total) {
      const sp = { row, rowIndex };
      const list = (a?: NonNullable<typeof swipe.left>) =>
        (a ?? []).filter((x) => x.visible?.(sp) !== false).map((x): MenuEntry => ({
          label: x.label,
          danger: x.tone === 'danger',
          onSelect: () => {
            x.onAction?.(sp);
            ctx.emit('cobalt-swipe-action', { key: x.key, rowId: row.id, row: row.data, rowIndex });
          },
        }));
      const acts = [...list(swipe.left), ...list(swipe.right)];
      if (acts.length > 0) items.push({ kind: 'separator' }, { label: t('swipeActionsLabel'), items: acts });
    }
    // The click for what pulling the grid down does
    const own = (this.#h.element as { onRefresh?: () => unknown }).onRefresh;
    if (own || this.#h.element.hasAttribute('pull-to-refresh')) {
      items.push({ kind: 'separator' }, {
        label: t('refreshNow'),
        // The app's function and the event both run, as for a pull
        onSelect: () => {
          void own?.();
          ctx.emit('cobalt-refresh', { waitUntil: () => undefined });
        },
      });
    }
    items.push(
      { kind: 'separator' },
      { label: `${t('export')} ${t('exportXlsx')}`, onSelect: () => this.#h.exportAs('xlsx') },
      { label: `${t('export')} ${t('exportCsv')}`, onSelect: () => this.#h.exportAs('csv') }
    );
    return items;
  }

  /** Opens the cell context menu at a point in client coordinates. */
  public openContextMenu(x: number, y: number, rowIndex: number, colIndex: number, anchor?: CellAddress | null): void {
    const { ctx, menu } = this.#h;
    const s = ctx.engine.getState();
    const defaults = this.#defaultItems(rowIndex, colIndex, anchor);
    const params: ContextMenuParams<T> = {
      row: s.visibleRows[rowIndex] as GridRow<T> | undefined,
      column: s.visibleColumns[colIndex],
      rowIndex,
      colIndex,
      element: this.#h.element,
    };
    const items = this.#h.customItems(params, defaults);
    menu.show(this.#render(items, () => menu.close()), this.#cellLabel(rowIndex, colIndex), { x, y });
    ctx.emit('cobalt-menu-open', { menu: 'context', rowIndex, colIndex });
  }

  #cellLabel(rowIndex: number, colIndex: number): string {
    return `${colIndexToLetter(colIndex)}${rowIndex + 1}`;
  }

  /** Opens the export menu below a button. */
  public openExportMenu(anchor: DOMRect): void {
    const { ctx, menu } = this.#h;
    const t = ctx.t;
    const format = (label: string, f: ExportFormat): MenuEntry => ({ label, onSelect: () => this.#h.exportAs(f) });
    const items: MenuEntry[] = [
      format(t('exportXlsx'), 'xlsx'),
      format(t('exportCsv'), 'csv'),
      format(t('exportJson'), 'json'),
      format(t('exportPdf'), 'pdf'),
      { kind: 'separator' },
      { label: t('copyMarkdown'), onSelect: () => void this.#h.markdown().then((text) => this.#copy(text), () => this.#h.notify(t('loadFailed'))) },
    ];
    menu.show(this.#render(items, () => menu.close()), t('export'), { x: ctx.isRtl() ? anchor.right : anchor.left, y: anchor.bottom + 2 });
    ctx.emit('cobalt-menu-open', { menu: 'export' });
  }

  // ---------- Formula bar ----------

  /** Shows or hides the formula bar. */
  public setFormulaBar(on: boolean): void {
    if (!on) {
      if (this.#bar) this.#bar.hidden = true;
      return;
    }
    if (!this.#bar) this.#build();
    this.#bar!.hidden = false;
    this.#shown = [];
  }

  #build(): void {
    const { ctx } = this.#h;
    const bar = el('div', 'fbar');
    this.#address = el('span', 'fa');
    const fx = el('span', 'fx', { 'aria-hidden': 'true' });
    fx.textContent = 'fx';
    this.#input = el('input', undefined, { type: 'text', spellcheck: 'false', autocomplete: 'off' });
    this.#input.addEventListener('input', () => (this.#typing = true));
    this.#input.addEventListener('blur', () => {
      if (!this.#typing) return;
      this.#typing = false;
      this.#shown = [];
      this.sync(this.#h.ctx.engine.getState());
    });
    this.#input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') {
        e.preventDefault();
        this.#commit();
        this.#h.focusGrid();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        this.#shown = [];
        this.sync(ctx.engine.getState());
        this.#h.focusGrid();
      }
    });
    bar.append(this.#address, fx, this.#input);
    this.#h.wrap.insertBefore(bar, this.#h.before);
    this.#bar = bar;
    this.relabel();
  }

  public relabel(): void {
    if (!this.#bar) return;
    const t = this.#h.ctx.t;
    this.#input.placeholder = t('formulaPlaceholder');
    this.#input.setAttribute('aria-label', t('formulaLabel'));
  }

  #commit(): void {
    const s = this.#h.ctx.engine.getState();
    const active = s.activeCell;
    const row = active ? s.visibleRows[active.rowIndex] : undefined;
    const col = active ? s.visibleColumns[active.colIndex] : undefined;
    if (!row || !col || row.kind === 'group' || row.kind === 'detail' || row.kind === 'loading' || (s.serverSide.enabled && !s.serverSide.editable)) return;
    if (!this.#h.isEditable(col as ColumnDef<T>, row as GridRow<T>)) return;
    this.#h.edit.commit(row as GridRow<T>, col as ColumnDef<T>, coerceEditValue(col, this.#input.value), 'Formula Bar Edit', 'formulaBar');
  }

  /** Brings the bar to the active cell. Called after each render. */
  public sync(state: GridState<T>): void {
    if (!this.#bar || this.#bar.hidden) return;
    const active = state.activeCell;
    // Redrawn when the cell, or its data, or its columns changed, and not while someone types
    const key = [active?.rowIndex, active?.colIndex, state.dataVersion, state.visibleColumns];
    if (key.every((v, i) => v === this.#shown[i])) return;
    const root = this.#input.getRootNode() as Document | ShadowRoot;
    const sameCell = key[0] === this.#shown[0] && key[1] === this.#shown[1];
    if (sameCell && this.#typing && root.activeElement === this.#input) return;
    this.#typing = false;
    this.#shown = key;
    this.#address.textContent = active ? this.#cellLabel(active.rowIndex, active.colIndex) : ' ';
    if (!active) {
      this.#input.value = '';
      return;
    }
    this.#input.value = formulaBarText(this.#h.rawAt(active.rowIndex, active.colIndex), state.visibleColumns[active.colIndex]);
  }

  public destroy(): void {
    this.#bar?.remove();
  }
}

export function createExtras<T extends Record<string, unknown>>(host: ExtrasHost<T>): Extras<T> {
  return new Extras(host);
}
