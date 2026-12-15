// Header and column features the element loads when a grid uses one: renaming, the check-all box, the copy and read-more buttons,
// undoing column changes, highlighting the hovered column, the resize guide, header drag pictures, automatic row height, and the
// events for renamed and edited columns. This is its own download. The grid asks for it with `withExtras`.
import './locale-late.js';
import {
  RowHeightCache,
  addColumn,
  duplicateColumn,
  getCellValue,
  isCellEditable,
  removeColumn,
  responsiveColumns,
  rowValueSignature,
  scrollTopToVirtual,
  trackColumnHistory,
  virtualToScrollTop,
  type ColumnDef,
  type ColumnKey,
  type GridEngine,
  type GridRow,
  type GridState,
  type RowId,
} from '@cobalt-grid/core';
import { columnEditsPart, drawnScale } from '@cobalt-grid/core/internal';
import { attachColumnDragActions } from '@cobalt-grid/dom/column-drag-actions';
import { lateLoad } from '@cobalt-grid/dom/late';
import type { GridContext } from './context.js';
import { el } from './dom.js';
import type { EditController } from './edit.js';
import type { GridView } from '@cobalt-grid/dom/internal';
import type { CellLocation, CobaltGridElement } from './index.js';
import { MAX_VIEWPORT_PX } from './layout.js';
import { clearable } from './clearable.js';

export { clearable };

/** Whether a column takes part in automatic row height, by the rule of core's `isAutoHeightColumn`, which a lazy part does not import: the first load shares its file */
export const takesPartInHeight = (c: { wrapText?: boolean; autoHeight?: boolean }, grid: boolean): boolean => c.wrapText !== false && (c.autoHeight ?? (grid && c.wrapText === true));

export const EXTRAS_CSS = `
.cg-responsive-detail{display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:6px 16px;margin:0 0 8px}
.cg-responsive-item dt{font-size:11px;opacity:.7}
.cg-responsive-item dd{margin:0;overflow-wrap:anywhere}
.cg-col-hover{background:var(--cg-col-hover,var(--cg-row-hover))!important}
.cg-resize-guide{position:absolute;top:0;bottom:0;width:2px;margin-inline-start:-1px;background:var(--cg-accent);pointer-events:none;z-index:30}
.cg-copy-btn,.cg-readmore-btn{position:absolute;inset-inline-end:3px;top:50%;transform:translateY(-50%);display:none;align-items:center;justify-content:center;width:20px;height:20px;padding:0;color:var(--cg-text-muted);background:var(--cg-surface-elevated);border:1px solid var(--cg-border);border-radius:4px;cursor:pointer}
.cg-readmore-btn{inset-inline-end:3px}
.cg-copy-btn+.cg-readmore-btn{inset-inline-end:26px}
.cg-cell:hover>.cg-copy-btn,.cg-cell-active>.cg-copy-btn,.cg-cell:hover>.cg-readmore-btn,.cg-cell-active>.cg-readmore-btn{display:inline-flex}
.cg-copy-btn:hover,.cg-readmore-btn:hover{color:var(--cg-text)}
.cg-header-rename{position:absolute;z-index:5;box-sizing:border-box;padding:1px 4px;font:inherit;color:var(--cg-text);background:var(--cg-bg);border:1px solid var(--cg-accent);border-radius:3px;outline:none}
.reader{position:absolute;z-index:10000;display:flex;flex-direction:column;gap:8px;width:min(480px,calc(100% - 16px));padding:10px;color:var(--cg-text);background:var(--cg-surface-elevated);border:1px solid var(--cg-border-strong);border-radius:10px;box-shadow:var(--cg-shadow);font-size:12.5px}
.reader .txt{max-height:min(320px,50vh);overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;user-select:text;line-height:1.45}
.reader .acts{display:flex;justify-content:flex-end;gap:6px}
.hdr-tip{position:absolute;z-index:10000;max-width:320px;padding:6px 8px;color:var(--cg-text);background:var(--cg-surface-elevated);border:1px solid var(--cg-border-strong);border-radius:6px;box-shadow:var(--cg-shadow);font-size:12px}
.clr{position:relative;display:flex;flex:0 1 auto;min-width:0}
.clr[hidden]{display:none}
.clr>input{flex:1;min-width:0;padding-inline-end:22px}
.clr>input::-webkit-search-cancel-button{display:none}
.clr>.clr-btn{position:absolute;inset-inline-end:3px;top:50%;transform:translateY(-50%);display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px;padding:0;color:var(--cg-text-muted);background:transparent;border:0;border-radius:50%;cursor:pointer;font-size:14px;line-height:1}
.clr>.clr-btn:hover{color:var(--cg-text);background:var(--cg-row-hover)}
.clr>input:placeholder-shown+.clr-btn{display:none}
`;

/** The height each auto-height column of a row needs. Tests may replace it, since jsdom has no layout. */
export function measureRow(rowEl: HTMLElement, keys: Set<string>): Map<ColumnKey, number> | null {
  const out = new Map<ColumnKey, number>();
  const view = rowEl.ownerDocument.defaultView;
  const scale = drawnScale(rowEl);
  const border = view ? parseFloat(view.getComputedStyle(rowEl).borderBottomWidth) || 0 : 0;
  rowEl.querySelectorAll<HTMLElement>('[data-ck]').forEach((cell) => {
    const key = cell.getAttribute('data-ck');
    if (!key || !keys.has(key) || cell.classList.contains('cg-cell-spanned')) return;
    const content = cell.querySelector<HTMLElement>('.cg-cell-text') ?? cell.firstElementChild;
    if (!content) return;
    const cs = view?.getComputedStyle(cell);
    const pad = cs ? (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0) : 0;
    out.set(key, content.getBoundingClientRect().height / scale + pad + border);
  });
  return out.size > 0 ? out : null;
}

/** The part's state for one element */
export class ColumnExtras<T extends Record<string, unknown>> {
  readonly #el: CobaltGridElement<T>;
  readonly #ctx: GridContext<T>;
  /** What the view draws the copy and read-more buttons with. A cell button's own click is worked from the grid, so these stay empty. */
  public readonly buttons = { copy: () => undefined, read: () => undefined };
  #root: ShadowRoot;
  #engine: GridEngine<T>;
  #stopHistory: (() => void) | null = null;
  #stopHover: (() => void) | null = null;
  #stopDrag: (() => void) | null = null;
  #stopEvents: (() => void) | null = null;
  #stopTip: (() => void) | null = null;
  #stopButtons: (() => void) | null = null;
  #stopResize: (() => void) | null = null;
  #stopScroll: (() => void) | null = null;
  #responsive: { left: ReadonlySet<ColumnKey>; notify: () => void; stop: () => void; owned: boolean; app: unknown; mine: unknown; width: ResizeObserver | null } | null = null;
  #stopRename: (() => void) | null = null;
  #closeReader: (() => void) | null = null;
  #searchWrapped: HTMLInputElement | null = null;
  #height: { cache: RowHeightCache; observer: ResizeObserver | null; frame: number; key: string; keys: string; font: string } | null = null;
  #titles: ReadonlyMap<ColumnKey, string>;
  #edits: unknown;
  #columns: unknown;
  #order: ColumnKey[];
  #resizeFrame = 0;

  constructor(el: CobaltGridElement<T>, ctx: GridContext<T>) {
    this.#el = el;
    this.#ctx = ctx;
    this.#root = el.shadowRoot!;
    this.#engine = ctx.engine;
    const s = this.#engine.getState();
    this.#titles = this.#engine.getColumnTitles();
    this.#edits = this.#engine.getColumnEdits();
    this.#columns = s.columns;
    this.#order = s.columnOrder;
    this.#stopEvents = this.#engine.subscribe(() => this.#changed());
    void lateLoad('geometry');
    const wrap = this.#wrap();
    if (wrap) {
      this.#stopDrag = attachColumnDragActions({
        root: wrap,
        engine: this.#engine,
        dragToPin: false,
        dragToHide: false,
        rtl: ctx.isRtl(),
        listen: this.#root,
        hooks: {
          get current() {
            return {
              columnDragImage: el.columnDragImage as never,
              onColumnDragOutside: (e: { colKey: string; clientX: number; clientY: number }) => ctx.emit('cobalt-column-drag-outside', { ...e }),
            };
          },
        },
      });
      this.#stopTip = this.#tooltips(wrap);
      this.#stopButtons = this.#cellButtons(wrap);
      this.#stopResize = this.#guidedResize(wrap);
    }
  }

  #wrap(): HTMLElement | null {
    return this.#root.querySelector<HTMLElement>('.wrap');
  }

  #viewport(): HTMLElement | null {
    return this.#root.querySelector<HTMLElement>('.cg-viewport');
  }

  /** Reads the attributes and the columns again. Called after each draw. */
  public sync(): void {
    const on = (name: string) => this.#el.hasAttribute(name);
    if (on('undo-column-changes') !== (this.#stopHistory !== null)) {
      if (this.#stopHistory) {
        this.#stopHistory();
        this.#stopHistory = null;
      } else this.#stopHistory = trackColumnHistory(this.#engine).dispose;
    }
    if (on('highlight-hovered-column') !== (this.#stopHover !== null)) {
      if (this.#stopHover) {
        this.#stopHover();
        this.#stopHover = null;
      } else this.#stopHover = this.#hover();
    }
    this.#syncHeight();
    this.#syncSearch();
    this.#syncResponsive();
    // The grid paints as it scrolls, which brings other rows to measure
    const vp = this.#viewport();
    if (this.#height && !this.#stopScroll && vp) {
      const scroll = () => this.painted();
      vp.addEventListener('scroll', scroll);
      this.#stopScroll = () => vp.removeEventListener('scroll', scroll);
    }
  }

  /** Measures the auto-height rows once the view has painted them */
  public painted(): void {
    if (this.#height && !this.#height.frame) {
      this.#height.frame = requestAnimationFrame(() => {
        if (!this.#height) return;
        this.#height.frame = 0;
        this.#measure();
      });
    }
  }

  public destroy(): void {
    this.#unwatchResponsive();
    for (const stop of [this.#stopHistory, this.#stopHover, this.#stopDrag, this.#stopEvents, this.#stopTip, this.#stopButtons, this.#stopResize, this.#stopScroll, this.#stopRename, this.#closeReader]) stop?.();
    this.#stopHistory = this.#stopHover = this.#stopDrag = this.#stopEvents = this.#stopTip = this.#stopButtons = this.#stopResize = this.#stopScroll = this.#stopRename = this.#closeReader = null;
    this.#unwatchHeight();
    cancelAnimationFrame(this.#resizeFrame);
  }

  // ---- events for renamed and edited columns ----

  #changed(): void {
    const e = this.#engine;
    const s = e.getState();
    const titles = e.getColumnTitles();
    const edits = e.getColumnEdits();
    const prevColumns = this.#columns as GridState<T>['columns'];
    const sameKeys = prevColumns === s.columns || (this.#order.length === s.columnOrder.length && this.#order.every((k) => s.columnOrder.includes(k)));
    if (edits !== this.#edits) {
      const was = this.#edits as ReturnType<GridEngine<T>['getColumnEdits']>;
      this.#edits = edits;
      // The code that works out the events is the part the edit itself loaded
      void columnEditsPart.load().then((m) => {
        for (const ev of m.columnEditEvents(was, edits)) this.#ctx.emit('cobalt-columns-edited', { ...ev });
      });
    }
    if (titles !== this.#titles && s.columns !== prevColumns && sameKeys) {
      for (const c of s.columns) {
        if (this.#titles.get(c.key) === titles.get(c.key)) continue;
        const old = prevColumns.find((p) => p.key === c.key);
        if (old && old.title !== c.title) this.#ctx.emit('cobalt-column-renamed', { colKey: c.key, title: c.title, previousTitle: old.title });
      }
    }
    this.#titles = titles;
    this.#columns = s.columns;
    this.#order = s.columnOrder;
    this.painted();
  }

  // ---- renaming ----

  /** Turns a header title into a box. Enter or leaving it saves, Escape cancels, and empty text goes back to the column's own title. */
  public startRename(colKey: string | null): void {
    this.#stopRename?.();
    this.#stopRename = null;
    if (colKey === null) return;
    const header = this.#root.querySelector<HTMLElement>('.cg-header');
    const cell = Array.from(header?.querySelectorAll<HTMLElement>('.cg-header-cell[data-col-key]') ?? []).find((c) => c.dataset.colKey === colKey);
    const col = this.#engine.getState().columns.find((c) => c.key === colKey);
    if (!header || !cell || !col) return;
    const { t } = this.#ctx;
    const box = el('input', 'cg-header-rename', { type: 'text', 'aria-label': t('renameColumn'), spellcheck: 'false' });
    box.value = col.title;
    const h = header.getBoundingClientRect();
    const c = cell.getBoundingClientRect();
    box.style.left = `${c.left - h.left}px`;
    box.style.top = `${c.top - h.top}px`;
    box.style.width = `${c.width}px`;
    box.style.height = `${c.height}px`;
    let done = false;
    const finish = (save: boolean) => {
      if (done) return;
      done = true;
      this.#stopRename = null;
      const text = box.value;
      box.remove();
      if (save && text.trim() !== col.title) this.#engine.setColumnTitle(col.key, text);
      this.#ctx.focusGrid();
    };
    box.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') {
        e.preventDefault();
        close(true);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        close(false);
      }
    });
    for (const type of ['click', 'dblclick', 'mousedown']) box.addEventListener(type, (e) => e.stopPropagation());
    box.addEventListener('blur', () => {
      // Taken out of the page with its header, not left by the user: it goes back below
      if (box.isConnected) close(true);
    });
    header.appendChild(box);
    // The grid may draw a new header while the box is open, the first time its view takes over for one.
    // The box then moves into the new header and keeps its text and focus.
    const watch = new MutationObserver(() => {
      if (done || box.isConnected) return;
      const now = this.#root.querySelector<HTMLElement>('.cg-header');
      if (!now) return;
      now.appendChild(box);
      box.focus();
    });
    watch.observe(this.#root, { childList: true, subtree: true });
    const stop = finish;
    const close = (save: boolean) => {
      watch.disconnect();
      stop(save);
    };
    this.#stopRename = () => close(false);
    box.focus();
    box.select();
  }

  // ---- check all ----

  /** Sets every editable cell of a boolean column in the filtered rows, as one undo step */
  public checkAll(col: ColumnDef<T>, checked: boolean, edit: EditController<T> | null): void {
    // The filtered rows are not known while the filter code loads, so this waits for them and does nothing if they never come
    if (this.#engine.isLoadingParts() || this.#engine.getPartError()) {
      this.#engine.ready().then(() => this.checkAll(col, checked, edit), () => undefined);
      return;
    }
    const s = this.#engine.getState();
    if (!edit || (s.serverSide.enabled && !s.serverSide.editable)) return;
    const edits = s.processedRows
      .filter((r) => (r.kind ?? 'data') === 'data' && !r.total && isCellEditable(col, r, s.treeData) && Boolean(getCellValue(r, col)) !== checked)
      .map((r) => ({ rowId: r.id, colKey: col.key, value: checked }));
    if (edits.length > 0) edit.commitMany(edits, 'Cell Edit', 'toggle');
  }

  // ---- cell buttons ----

  /** The element reads its own events, so the buttons drawn by the view are worked from here */
  #cellButtons(wrap: HTMLElement): () => void {
    const hit = (e: Event) => {
      const button = (e.target as Element).closest?.<HTMLElement>('.cg-copy-btn, .cg-readmore-btn');
      const ci = Number(button?.closest('.cg-cell')?.getAttribute('data-ci'));
      const ri = Number(button?.closest('.cg-row')?.getAttribute('data-ri'));
      return button && ci >= 0 && ri >= 0 ? { button, ri, ci } : null;
    };
    // A press on a button is not a press on the cell: it must not start a selection or an edit
    const stop = (e: Event) => {
      if (hit(e)) e.stopPropagation();
    };
    const click = (e: Event) => {
      const h = hit(e);
      if (!h) return;
      e.stopPropagation();
      if (h.button.classList.contains('cg-copy-btn')) this.copy(h.ri, h.ci);
      else this.read(h.ri, h.ci, h.button);
    };
    wrap.addEventListener('mousedown', stop, true);
    wrap.addEventListener('dblclick', stop, true);
    wrap.addEventListener('click', click, true);
    return () => {
      wrap.removeEventListener('mousedown', stop, true);
      wrap.removeEventListener('dblclick', stop, true);
      wrap.removeEventListener('click', click, true);
    };
  }

  public copy(ri: number, ci: number): void {
    const text = this.#ctx.copyCell(ri, ci);
    const out = text === null || text === undefined ? '' : String(text);
    void navigator.clipboard?.writeText(out).catch(() => undefined);
  }

  /** Opens a pop-up with the whole text of a `longText` cell */
  public read(ri: number, ci: number, anchor: HTMLElement): void {
    this.#closeReader?.();
    const ctx = this.#ctx;
    const text = ctx.copyCell(ri, ci);
    const wrap = this.#wrap();
    if (!wrap) return;
    const body = el('div', 'txt', { tabindex: '0' });
    body.textContent = text === null || text === undefined ? '' : String(text);
    const close = el('button', 'btn', { type: 'button' });
    close.textContent = ctx.t('readerClose');
    const acts = el('div', 'acts');
    acts.appendChild(close);
    const pop = el('div', 'reader', { role: 'dialog', 'aria-label': ctx.t('showFullText'), tabindex: '-1' });
    pop.append(body, acts);
    pop.dir = ctx.isRtl() ? 'rtl' : 'ltr';
    const w = wrap.getBoundingClientRect();
    const a = anchor.getBoundingClientRect();
    pop.style.left = `${Math.max(8, a.left - w.left)}px`;
    pop.style.top = `${a.bottom - w.top + 2}px`;
    wrap.appendChild(pop);
    const onDown = (e: Event) => {
      if (!e.composedPath().includes(pop)) shut();
    };
    const shut = () => {
      document.removeEventListener('pointerdown', onDown, true);
      pop.remove();
      this.#closeReader = null;
      ctx.focusGrid();
    };
    pop.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        shut();
      }
    });
    close.addEventListener('click', shut);
    document.addEventListener('pointerdown', onDown, true);
    this.#closeReader = shut;
    body.focus();
  }

  // ---- columns that give way to a narrow grid ----

  /**
   * Applies the columns' `responsive` rules to the grid's own width. The columns that give way are left out by a pipeline hook, so the
   * grid's hidden columns and saved layout are not touched. While some are to be shown in the detail row, master-detail is turned on,
   * unless the app has it on, and the detail panel starts with their values.
   */
  #syncResponsive(): void {
    const engine = this.#engine;
    const s = engine.getState();
    const uses = s.columns.some((c) => c.responsive);
    let r = this.#responsive;
    if (!uses) return void (r && this.#unwatchResponsive());
    const vp = this.#viewport();
    if (!vp) return;
    if (!r) {
      // The hook is on the state before it is registered, since registering draws the grid, which asks this again
      const hook = { left: new Set<ColumnKey>() as ReadonlySet<ColumnKey>, notify: () => undefined as void };
      const width = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => this.#syncResponsive());
      r = this.#responsive = Object.assign(hook, { stop: () => undefined as void, owned: false, app: undefined as unknown, mine: undefined as unknown, width });
      width?.observe(vp);
      r.stop = engine.registerPipelineHook({
        transformColumns: (columns) => (hook.left.size > 0 ? columns.filter((c) => !hook.left.has(c.key)) : columns),
        onReady: (notify) => {
          hook.notify = notify;
          return () => undefined;
        },
      });
    }
    const gridWidth = vp.clientWidth;
    const lead = Array.from(this.#root.querySelectorAll<HTMLElement>('.cg-header .cg-cell-util')).reduce((n, e) => n + e.offsetWidth, 0);
    const found = gridWidth > 0 ? responsiveColumns(s.columns, gridWidth, gridWidth - lead, (c) => s.columnWidths[c.key] ?? c.width ?? 150, s.hiddenColumns) : null;
    const left = found?.left ?? new Set<ColumnKey>();
    if (left.size !== r.left.size || [...left].some((k) => !r.left.has(k))) {
      r.left = left;
      r.notify();
    }
    const keys = found?.collapsed ?? [];
    const grid = this.#el as unknown as { renderDetailRow: unknown };
    if (keys.length > 0 && !engine.getState().masterDetail.enabled) {
      r.owned = true;
      engine.setMasterDetail({ enabled: true, autoDetailHeight: true });
    } else if (keys.length === 0 && r.owned) {
      r.owned = false;
      engine.setMasterDetail({ enabled: false, autoDetailHeight: false });
    }
    // The detail panel draws the collapsed values first, then what the app draws. A renderer the app sets later is kept and wrapped again.
    if (grid.renderDetailRow !== r.mine) r.app = grid.renderDetailRow;
    if (keys.length === 0) {
      if (r.mine && grid.renderDetailRow === r.mine) grid.renderDetailRow = r.app;
      r.mine = undefined;
      return;
    }
    const app = r.app as ((row: GridRow<T>, host: HTMLElement) => unknown) | null | undefined;
    const same = r.mine && (r.mine as { keys?: string }).keys === keys.join('\u0000');
    if (same && grid.renderDetailRow === r.mine) return;
    const mine = (row: GridRow<T>, host: HTMLElement) => {
      const master = (row.masterRowId !== undefined ? engine.getRowById(row.masterRowId) : undefined) ?? row;
      const dl = el('dl', 'cg-responsive-detail');
      for (const key of keys) {
        const item = el('div', 'cg-responsive-item', { 'data-col-key': key });
        const dt = el('dt');
        dt.textContent = engine.getState().columns.find((c) => c.key === key)?.title ?? key;
        const dd = el('dd');
        dd.textContent = engine.formatCellValue(master, key);
        item.append(dt, dd);
        dl.appendChild(item);
      }
      host.appendChild(dl);
      const rest = el('div');
      host.appendChild(rest);
      return app?.(row, rest) as void;
    };
    (mine as unknown as { keys: string }).keys = keys.join('\u0000');
    r.mine = mine;
    grid.renderDetailRow = mine;
  }

  #unwatchResponsive(): void {
    const r = this.#responsive;
    if (!r) return;
    this.#responsive = null;
    r.width?.disconnect();
    r.stop();
    r.notify();
    if (r.owned) this.#engine.setMasterDetail({ enabled: false, autoDetailHeight: false });
    const grid = this.#el as unknown as { renderDetailRow: unknown };
    if (r.mine && grid.renderDetailRow === r.mine) grid.renderDetailRow = r.app;
  }

  // ---- finding a cell on the page ----

  /** The cell under a point of the page */
  public cellAt(view: GridView<T> | null, x: number, y: number): CellLocation | null {
    const h = view?.pointToCell(x, y, { pinnedRows: false });
    const c = h && h.zone === 'body' ? this.#engine.getState().visibleColumns[h.ci] : undefined;
    return h && c ? { rowId: h.rowId, colKey: c.key, rowIndex: h.ri, colIndex: h.ci } : null;
  }

  /** The box of a cell on the page */
  public cellRect(view: GridView<T> | null, cell: { colKey: string } & ({ rowId: RowId } | { rowIndex: number })): DOMRect | null {
    const s = this.#engine.getState();
    const ri = 'rowIndex' in cell ? cell.rowIndex : s.visibleRows.findIndex((r) => r.id === cell.rowId);
    return view?.cellRect(ri, s.visibleColumns.findIndex((c) => c.key === cell.colKey)) ?? null;
  }

  // ---- user columns ----

  /** The column menu entries Add, Duplicate and Remove */
  public userColumn(kind: 'add' | 'duplicate' | 'remove', colKey: ColumnKey): void {
    if (kind === 'add') void addColumn(this.#engine, { after: colKey });
    else if (kind === 'duplicate') void duplicateColumn(this.#engine, colKey);
    else void removeColumn(this.#engine, colKey);
  }

  // ---- the hovered column ----

  #hover(): () => void {
    const root = this.#root;
    let col = '';
    const mark = (next: string) => {
      if (next === col) return;
      for (const e of Array.from(root.querySelectorAll('.cg-col-hover'))) e.classList.remove('cg-col-hover');
      col = next;
      if (!col) return;
      for (const e of Array.from(root.querySelectorAll(`.cg-header-cell[data-col-key][aria-colindex="${col}"], .cg-cell[data-ci][aria-colindex="${col}"]`))) e.classList.add('cg-col-hover');
    };
    const over = (e: Event) => {
      const cell = (e.target as Element).closest?.('.cg-header-cell[data-col-key], .cg-cell[data-ci]');
      mark(cell?.getAttribute('aria-colindex') ?? '');
    };
    const out = () => mark('');
    root.addEventListener('mouseover', over);
    root.addEventListener('mouseleave', out);
    return () => {
      root.removeEventListener('mouseover', over);
      root.removeEventListener('mouseleave', out);
      mark('');
    };
  }

  // ---- header tooltips drawn by the app ----

  #tooltips(wrap: HTMLElement): () => void {
    let tip: HTMLElement | null = null;
    // The header the tooltip is for
    let source: HTMLElement | null = null;
    let describedBy: string | null = null;
    // True while the tooltip is up because the header has the keyboard focus
    let viaFocus = false;
    // The header Escape put away, which stays away until the pointer or the focus has left it
    let dismissed: HTMLElement | null = null;
    const hide = () => {
      if (source) {
        if (describedBy === null) source.removeAttribute('aria-describedby');
        else source.setAttribute('aria-describedby', describedBy);
      }
      tip?.remove();
      tip = null;
      source = null;
      viaFocus = false;
    };
    const show = (cell: HTMLElement, focus: boolean) => {
      // The `tooltips` part draws this one, with the others
      if (this.#el.hasAttribute('enable-tooltips') || (this.#el as unknown as { tooltips?: unknown }).tooltips) return;
      if (cell === source) return;
      if (cell !== dismissed) dismissed = null;
      else return;
      hide();
      const col = this.#engine.getState().visibleColumns.find((c) => c.key === cell.dataset.colKey) as (ColumnDef<T> & { headerTooltipRenderer?: (p: { column: ColumnDef<T>; text: string; context?: unknown }) => string | Node | null | undefined }) | undefined;
      const made = col?.headerTooltipRenderer?.({ column: col, text: cell.getAttribute('title') ?? col.title, context: this.#engine.getContext() });
      if (made === null || made === undefined || made === '') return;
      tip = el('div', 'hdr-tip', { role: 'tooltip', id: `${cell.id || 'cg-hdr'}-tip` });
      if (typeof made === 'string') tip.textContent = made;
      else tip.appendChild(made);
      const w = wrap.getBoundingClientRect();
      const c = cell.getBoundingClientRect();
      tip.style.left = `${c.left - w.left}px`;
      // Touching the header, so the pointer can move onto the tooltip without leaving both
      tip.style.top = `${c.bottom - w.top}px`;
      wrap.appendChild(tip);
      source = cell;
      viaFocus = focus;
      describedBy = cell.getAttribute('aria-describedby');
      cell.setAttribute('aria-describedby', describedBy ? `${describedBy} ${tip.id}` : tip.id);
      // The browser's own tooltip would say the same thing twice
      cell.removeAttribute('title');
    };
    const over = (e: Event) => {
      const target = e.target as Element;
      // The pointer is on the tooltip, which is part of the header's
      if (tip?.contains(target)) return;
      const cell = target.closest?.<HTMLElement>('.cg-header-cell[data-col-key]') ?? null;
      if (dismissed && cell !== dismissed) dismissed = null;
      if (!cell) hide();
      else show(cell, false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !tip) return;
      // Put away without moving the focus
      dismissed = source;
      hide();
    };
    // The header with the keyboard focus is the one the grid names in `aria-activedescendant`
    const onFocusMove = () => {
      const active = this.#root.activeElement;
      const ref = active && wrap.contains(active) ? active.getAttribute('aria-activedescendant') : null;
      const cell = ref ? this.#root.getElementById(ref)?.closest<HTMLElement>('.cg-header-cell[data-col-key]') : null;
      if (cell) show(cell, true);
      else if (viaFocus) hide();
    };
    const onFocusOut = (e: FocusEvent) => {
      if (viaFocus && !(e.relatedTarget instanceof Node && wrap.contains(e.relatedTarget))) hide();
    };
    const watcher = typeof MutationObserver === 'undefined' ? null : new MutationObserver(onFocusMove);
    watcher?.observe(wrap, { attributes: true, attributeFilter: ['aria-activedescendant'], subtree: true });
    wrap.addEventListener('focusin', onFocusMove);
    wrap.addEventListener('focusout', onFocusOut);
    wrap.addEventListener('mouseover', over);
    wrap.addEventListener('mouseleave', hide);
    document.addEventListener('keydown', onKey, true);
    return () => {
      watcher?.disconnect();
      wrap.removeEventListener('focusin', onFocusMove);
      wrap.removeEventListener('focusout', onFocusOut);
      wrap.removeEventListener('mouseover', over);
      wrap.removeEventListener('mouseleave', hide);
      document.removeEventListener('keydown', onKey, true);
      hide();
    };
  }

  // ---- resizing with a guide ----

  /** A press on a resize handle of a grid with `column-resize-mode="onRelease"` draws a guide line and sets the width on release */
  #guidedResize(wrap: HTMLElement): () => void {
    const down = (e: Event) => {
      const ev = e as MouseEvent;
      const handle = (ev.target as Element).closest?.<HTMLElement>('.cg-resize-handle');
      const cell = handle?.closest<HTMLElement>('.cg-header-cell[data-col-key]');
      const engine = this.#engine;
      const col = engine.getState().visibleColumns.find((c) => c.key === cell?.dataset.colKey);
      const viewport = this.#viewport();
      if (!handle || !cell || !col || !viewport || this.#el.getAttribute('column-resize-mode') !== 'onRelease') return;
      // The header's own press would start a live resize
      ev.stopPropagation();
      ev.preventDefault();
      const rtl = this.#ctx.isRtl();
      const rightPinned = cell.classList.contains('cg-pinned-right');
      const width = engine.getColumnWidth(col.key);
      const startX = ev.clientX;
      const scale = drawnScale(viewport);
      const min = col.minWidth ?? 48;
      const max = col.maxWidth ?? 1200;
      const guide = el('div', 'cg-resize-guide');
      wrap.appendChild(guide);
      const sign = (rtl ? -1 : 1) * (rightPinned ? -1 : 1);
      let latest = width;
      const place = () => {
        const w = Math.max(min, Math.min(max, latest));
        guide.style.left = `${startX + (w - width) * scale * sign - wrap.getBoundingClientRect().left - wrap.clientLeft}px`;
      };
      place();
      wrap.classList.add('cg-resizing');
      const move = (m: MouseEvent) => {
        const delta = ((m.clientX - startX) / scale) * (rtl ? -1 : 1);
        latest = width + (rightPinned ? -delta : delta);
        place();
      };
      const up = () => {
        document.removeEventListener('mousemove', move, true);
        document.removeEventListener('mouseup', up, true);
        guide.remove();
        wrap.classList.remove('cg-resizing');
        engine.setColumnWidth(col.key, latest);
      };
      document.addEventListener('mousemove', move, true);
      document.addEventListener('mouseup', up, true);
    };
    wrap.addEventListener('mousedown', down, true);
    return () => wrap.removeEventListener('mousedown', down, true);
  }

  // ---- clear button of the search box ----

  #syncSearch(): void {
    const input = this.#root.querySelector<HTMLInputElement>('.toolbar input[type=search]');
    if (!input || input === this.#searchWrapped) return;
    this.#searchWrapped = input;
    // The box moves into its wrapper, so a box being typed in is given focus and its caret back
    const focused = this.#root.activeElement === input;
    const caret = [input.selectionStart, input.selectionEnd] as const;
    clearable(input, this.#ctx.t('clearInput'), () => {
      input.value = '';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.focus();
    });
    if (focused) {
      input.focus();
      if (caret[0] !== null) input.setSelectionRange(caret[0], caret[1]);
    }
  }

  // ---- automatic row height ----

  #usesHeight(): boolean {
    const grid = this.#el.hasAttribute('auto-height');
    return this.#engine.getState().visibleColumns.some((c) => takesPartInHeight(c, grid));
  }

  #syncHeight(): void {
    const want = this.#usesHeight();
    if (want && !this.#height) {
      const cache = new RowHeightCache();
      this.#height = { cache, observer: null, frame: 0, key: '', keys: '', font: '' };
      this.#engine.setRowHeightResolver((row) => (row.kind === 'group' || row.kind === 'detail' ? undefined : cache.get(row.id)));
      const vp = this.#viewport();
      if (vp) vp.style.overflowAnchor = 'none';
      this.painted();
    } else if (!want && this.#height) this.#unwatchHeight();
    else if (want) this.painted();
  }

  #unwatchHeight(): void {
    const h = this.#height;
    if (!h) return;
    this.#height = null;
    h.observer?.disconnect();
    cancelAnimationFrame(h.frame);
    this.#engine.setRowHeightResolver(null);
    const vp = this.#viewport();
    if (vp) vp.style.overflowAnchor = '';
  }

  #measure(): void {
    const h = this.#height;
    const vp = this.#viewport();
    if (!h || !vp) return;
    const engine = this.#engine;
    const s = engine.getState();
    const grid = this.#el.hasAttribute('auto-height');
    const columns = s.visibleColumns.filter((c) => takesPartInHeight(c, grid));
    const rowHeight = engine.getDefaultRowHeight();
    const win = getComputedStyle(vp).font;
    let sig = `${rowHeight}|${win}`;
    for (const c of columns) sig += `|${c.key}:${engine.getColumnWidth(c.key)}`;
    h.cache.setLayoutSignature(sig);
    const keys = new Set(columns.map((c) => c.key));
    const pending: Array<{ row: GridRow<T>; heights: Map<ColumnKey, number>; sig: string }> = [];
    vp.querySelectorAll<HTMLElement>('.cg-body .cg-row[data-ri]').forEach((rowEl) => {
      const row = s.visibleRows[Number(rowEl.getAttribute('data-ri'))];
      if (!row || row.kind === 'group' || row.kind === 'detail' || engine.getFixedRowHeight(row) !== undefined) return;
      const heights = measureRow(rowEl, keys);
      if (heights && heights.size > 0) pending.push({ row, heights, sig: rowValueSignature(row, columns) });
    });
    // Rows that change size later are measured again
    if (typeof ResizeObserver !== 'undefined') {
      h.observer ??= new ResizeObserver(() => this.painted());
      h.observer.disconnect();
      vp.querySelectorAll('.cg-body .cg-row[data-ri] [data-ck]').forEach((cell) => {
        const target = cell.querySelector('.cg-cell-text') ?? cell.firstElementChild;
        if (target) h.observer?.observe(target);
      });
    }
    if (pending.length === 0) return;
    const virt = engine.getVirtualizer();
    const count = s.visibleRows.length;
    const totalNow = () => (count === 0 ? 0 : virt.getRowOffset(count - 1) + virt.getRowHeight(count - 1));
    const body = vp.clientHeight - (this.#root.querySelector('.cg-header')?.clientHeight ?? 0);
    const before = totalNow();
    const vTop = scrollTopToVirtual(vp.scrollTop, before, body, MAX_VIEWPORT_PX);
    const anchor = virt.getRowIndexAtOffset(vTop);
    const within = vTop - virt.getRowOffset(anchor);
    let changed = false;
    for (const p of pending) if (h.cache.record(p.row.id, p.heights, p.sig, rowHeight)) changed = true;
    if (!changed) return;
    engine.refreshRowHeights();
    const target = virtualToScrollTop(virt.getRowOffset(anchor) + within, totalNow(), body, MAX_VIEWPORT_PX);
    if (Math.abs(target - vp.scrollTop) >= 1) vp.scrollTop = target;
  }
}
