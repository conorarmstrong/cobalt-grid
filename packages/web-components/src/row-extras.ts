// The row options of the element: frozen and sticky rows, captions, animated moves, dragging rows and cells, the ends of the grid, the
// draft row and the index bar. This module loads the first time a grid sets one, so a plain grid never downloads it.
import './locale-late.js';
import { coercePastedValue, type CellRange, type ColumnDef, type GridEngine, type GridRow, type GridState, type RowDropPosition, type RowId } from '@cobalt-grid/core';
import { setFieldValue } from '@cobalt-grid/core/internal';
import { lateLoad } from '@cobalt-grid/dom/late';
import { rowDragGesture } from '@cobalt-grid/dom/gestures';
import { Dirty, type ViewOptions } from '@cobalt-grid/dom/internal';
import type { ColumnLayout } from '@cobalt-grid/dom/layout';
import { attachCellDnd, createRowDrag, flipMoves, stickyGroups, type RowDrag, type RowDragOptions } from '@cobalt-grid/dom/row-extras';
import { ROW_EXTRAS_CSS } from '@cobalt-grid/dom/feature-css';
import { el } from './dom.js';
import { copyText } from './selection-copy.js';
import type { DetailRenderer } from './renderers.js';
import { ADD_COLUMN_WIDTH, addColumnButton, contentWidth, DraftRow, IndexBar, LoadMore, place } from './row-pieces.js';
import type { ContextMenuParams, MenuEntry } from './extras-types.js';
import type { DetailGridConfig, RowExtrasHost, RowOptions } from './row-options.js';
import { createSlotExtra, type SlotExtra } from './slot-extra.js';

export { ROW_EXTRAS_CSS };

/** The parts of the element this module uses */
type ElementLike = HTMLElement & { openColumnMenu(colKey: string): void; rowOptions: unknown; renderDetailRow: unknown; scrollToRow(rowIndex: number): void; scrollToCell(rowIndex: number, colIndex: number): void };
let nextId = 0;
/** What `dragOverRowId` and `dropMark` hold while nothing is over: they are never null, which would change how rows are drawn */
const NO_ROW: RowId = '\u0000';
const NO_MARK = { id: NO_ROW, position: 'before' } as const;

const plain = (row: GridRow<never> | undefined): boolean => !!row && row.kind !== 'group' && row.kind !== 'detail' && !row.total;

/** The row options that a draw does not need to know about: they take no part in what the view draws */
const noCaption = (cap: unknown) => cap === null || cap === undefined || cap === false || cap === '';

/** The state a detail grid keeps for a master row while its panel is open */
function detailRenderer<T extends Record<string, unknown>>(engine: GridEngine<T>, element: HTMLElement, config: DetailGridConfig): DetailRenderer<T> {
  const kept = new Map<RowId, unknown[]>();
  return (row, box) => {
    const masterId = (row.masterRowId ?? row.id) as RowId;
    // The panels of rows that have closed let their rows go
    const open = engine.getState().expandedMasterRows;
    for (const id of kept.keys()) if (!open.has(id)) kept.delete(id);
    const grid = box.ownerDocument.createElement(element.localName) as HTMLElement & { columns: unknown; rows: unknown; rowOptions: unknown };
    grid.style.height = `${config.height ?? 240}px`;
    grid.setAttribute('height', `${config.height ?? 240}px`);
    for (const k of Object.keys(config.attributes ?? {})) grid.setAttribute(k, config.attributes![k]);
    grid.columns = config.columns;
    if (config.detailGrid) grid.rowOptions = { detailGrid: config.detailGrid };
    box.className = 'cg-detail-grid';
    box.appendChild(grid);
    let live = true;
    const cached = kept.get(masterId);
    if (cached) grid.rows = cached;
    else {
      const master = { ...row, id: masterId, kind: 'data', masterRowId: undefined } as unknown as GridRow<never>;
      Promise.resolve()
        .then(() => config.getRows(master))
        .then(
          (found) => {
            const list = found ?? [];
            kept.set(masterId, list);
            if (live) grid.rows = list;
          },
          () => {
            if (live) grid.rows = [];
          }
        );
    }
    return () => {
      live = false;
      grid.remove();
    };
  };
}

export class RowExtras<T extends Record<string, unknown>> {
  readonly #host: RowExtrasHost<T>;
  readonly #element: ElementLike;
  readonly #engine: GridEngine<T>;
  readonly #id = `rx${nextId++}`;
  /** The content the view leaves to the element: group rows, the expand mark, captions and loading cells */
  readonly slots: SlotExtra<T>;
  /** The panel of a detail row, when `detailGrid` is set */
  detail: DetailRenderer<T> | null = null;
  #detailFor: DetailGridConfig | undefined;
  #cssAdded = false;
  #viewSeen: unknown = null;
  #unsub: (() => void) | null = null;
  #snap = { rowEnd: 0, headerHeight: 0, bottomHeight: 0, colStart: 0, colEnd: 0 };
  #loadMore: LoadMore | null = null;
  #draft: DraftRow<T> | null = null;
  #index: IndexBar<T> | null = null;
  #addCol: HTMLElement | null = null;
  #panel: { box: HTMLElement; fn: unknown; done: (() => void) | null } | null = null;
  #overscroll: HTMLElement | null = null;
  #ownsHeight = false;
  #lastRows: unknown = null;
  #lastColumns: unknown = null;
  #cellDnd: (() => void) | null = null;
  #drag: RowDrag<T> | null = null;
  #dragOver: RowId | null = null;
  #dropMark: ViewOptions<T>['dropMark'] = null;
  #dragRowId: { current: RowId | null } = { current: null };
  #dragListeners: Array<() => void> = [];
  #gesture = false;
  #keys: (() => void) | null = null;
  #flipOn = false;
  #bar: InstanceType<typeof import('./filter-bar.js').FilterBar<T>> | null = null;
  #barAsked = false;

  constructor(host: RowExtrasHost<T>, element: ElementLike) {
    this.#host = host;
    this.#element = element;
    this.#engine = host.ctx.engine;
    this.slots = createSlotExtra<T>(
      () => host.options(),
      (row) => host.toggle(row),
      (key) => this.#engine.getState().columns.find((c) => c.key === key)?.title ?? key ?? ''
    );
  }

  get #o(): RowOptions<T> {
    return this.#host.options();
  }

  /** What the shared view is told, on top of what the element already tells it */
  viewOptions(state: GridState<T>, layout: ColumnLayout<T>, slots: Parameters<SlotExtra<T>['install']>[0] | null): Partial<ViewOptions<T>> {
    const o = this.#o;
    this.#sync();
    if (slots) this.slots.install(slots);
    const out: Partial<ViewOptions<T>> = {
      frozenRows: o.frozenRows,
      groupRowFull: Boolean(o.renderGroupRow),
      // The view draws again when an app renderer is added or taken away on its own
      ...({ slotWants: `${Boolean(o.renderGroupRow)}${Boolean(o.renderExpandIcon)}${Boolean(o.renderLoadingCell)}${Boolean(o.rowCaption)}${Boolean(this.detail)}` } as object),
    };
    if ((o.stickyGroupRows || o.stickyGroupTotals) && state.grouping.columns.length > 0) {
      out.stickyOf = this.#sticky;
    }
    // The functions keep their identity, since the view draws everything again for an option that changes
    if (o.rowCaption) out.caption = this.#caption;
    if (o.enableRowDrag) {
      out.rowDrag = true;
      out.rowDraggable = this.#canDrag;
      out.dragWholeRow = Boolean(o.rowDragEntireRow);
      // The view draws a row another way while a drag is over it. A mark that is always there keeps the cells the pointer is over from
      // being drawn again, which would end the browser's drag.
      out.dragOverRowId = this.#dragOver ?? NO_ROW;
      out.dropMark = this.#dropMark ?? NO_MARK;
    }
    const draft = this.#draftAt(state);
    out.bottomExtras = draft === 'bottom' || undefined;
    out.headerExtras = draft === 'top' || Boolean(o.onAddColumn && !this.#element.hasAttribute('hide-header'));
    out.afterExtras = Boolean(o.overscrollY || (o.onLoadMore && !state.serverSide.enabled));
    const width = contentWidth(o, layout.totalWidth);
    out.contentWidth = width === layout.totalWidth ? undefined : width;
    return out;
  }

  /** The classes and style of a row with a caption, or null. The line itself is drawn by the slot content. */
  readonly #caption: NonNullable<ViewOptions<T>['caption']> = (row) => {
    const o = this.#o;
    return noCaption(o.rowCaption?.(row)) ? null : { cls: `cg-row-caption-${o.rowCaptionPosition ?? 'below'}`, style: { '--cg-caption-h': `${o.rowCaptionHeight ?? 20}px` } };
  };

  /** The sticky rows and totals, read when the view asks, so the function keeps its identity */
  readonly #sticky: NonNullable<ViewOptions<T>['stickyOf']> = (top, bodyHeight, frozenHeight) => {
    const o = this.#o;
    const state = this.#engine.getState();
    if (!(o.stickyGroupRows || o.stickyGroupTotals) || state.grouping.columns.length === 0) return null;
    return stickyGroups({
      rows: state.visibleRows,
      virtualizer: this.#engine.getVirtualizer() as never,
      top,
      bodyHeight,
      frozenHeight,
      groups: Boolean(o.stickyGroupRows),
      totals: Boolean(o.stickyGroupTotals) && state.totals.groupTotals === 'bottom',
    });
  };

  #draftAt(state: GridState<T>): 'top' | 'bottom' | undefined {
    const draft = this.#o.draftRow;
    return draft && !state.readOnly && !(state.serverSide.enabled && !this.#engine.serverEditing().add) ? (typeof draft === 'string' ? draft : draft.position) : undefined;
  }

  /** Settings that act on the engine, not on what is drawn */
  #sync(): void {
    const o = this.#o;
    const engine = this.#engine;
    if (!this.#cssAdded) {
      this.#cssAdded = true;
      this.#host.addCss(ROW_EXTRAS_CSS);
    }
    // A row with a caption is taller by the caption line
    if (o.rowCaption && !this.#ownsHeight) {
      this.#ownsHeight = true;
      engine.setRowHeightFn((row) => {
        const cur = this.#o;
        if (row.kind === 'group' || row.kind === 'detail' || row.total || noCaption(cur.rowCaption?.(row as GridRow<T>))) return undefined;
        return engine.getDefaultRowHeight() + (cur.rowCaptionHeight ?? 20);
      });
    } else if (!o.rowCaption && this.#ownsHeight) {
      this.#ownsHeight = false;
      engine.setRowHeightFn(null);
    }
    if (o.detailGrid !== this.#detailFor) {
      this.#detailFor = o.detailGrid;
      const mine = this.detail;
      // `renderDetailRow` wins: the panel is set here only while the app has none of its own
      if (!this.#element.renderDetailRow || this.#element.renderDetailRow === mine) {
        this.detail = o.detailGrid ? detailRenderer(engine, this.#element, o.detailGrid) : null;
        this.#element.renderDetailRow = this.detail;
        if (o.detailGrid) engine.setMasterDetail({ enabled: true, detailHeight: o.detailGrid.height ?? 240 });
      }
    }
  }

  /** The pieces around the rows, the animation and the drag, after the view has drawn */
  paint(state: GridState<T>, layout: ColumnLayout<T>): void {
    const host = this.#host;
    const view = host.view();
    if (!view) return;
    const o = this.#o;
    if (view !== this.#viewSeen) {
      this.#viewSeen = view;
      this.#unsub?.();
      this.#unsub = view.subscribeViewport((v) => {
        this.#snap = { rowEnd: v.rowEnd, headerHeight: v.headerHeight, bottomHeight: v.bottomHeight, colStart: v.colStart, colEnd: v.colEnd };
        this.#pieces(this.#engine.getState(), this.#host.view()!, this.#layoutNow());
      });
      const v = view.viewport();
      this.#snap = { rowEnd: v.rowEnd, headerHeight: v.headerHeight, bottomHeight: v.bottomHeight, colStart: v.colStart, colEnd: v.colEnd };
    }
    this.#layout = layout;
    this.#pieces(state, view, layout);
    this.#motion(state, layout, o);
    this.#dnd(o);
    this.#rowDrag(o, view);
    this.#filterBar(state, o);
    this.#groupPanel(state, o);
  }

  /** Draws again with the options the view reads: a drag moved a mark */
  #repaint(): void {
    this.#element.rowOptions = this.#host.options();
  }

  #root(): HTMLElement {
    return this.#element.shadowRoot!.querySelector('.wrap') as HTMLElement;
  }

  #announce(text: string): void {
    const live = this.#element.shadowRoot?.querySelector('[aria-live]');
    if (live) live.textContent = text;
  }

  /** Puts the active cell on a row and scrolls to it */
  #focusRow(id: RowId): void {
    const s = this.#engine.getState();
    const rowIndex = s.visibleRows.findIndex((r) => r.id === id);
    if (rowIndex < 0) return;
    this.#element.scrollToCell(rowIndex, 0);
    this.#engine.setActiveCell({ rowIndex, colIndex: Math.max(0, s.activeCell?.colIndex ?? 0) });
  }

  #layout: ColumnLayout<T> | null = null;
  #layoutNow(): ColumnLayout<T> {
    return this.#layout!;
  }

  #pieces(state: GridState<T>, view: NonNullable<ReturnType<RowExtrasHost<T>['view']>>, layout: ColumnLayout<T>): void {
    const o = this.#o;
    const host = this.#host;
    const t = host.ctx.t;
    const { rowEnd, headerHeight, bottomHeight, colStart, colEnd } = this.#snap;
    const dom = view.dom;
    const draft = this.#draftAt(state);

    // The header: the top draft row and the add column button
    const header: HTMLElement[] = [];
    if (draft === 'top') {
      const d = (this.#draft ??= new DraftRow<T>(t));
      d.update({ engine: this.#engine, layout, colStart, colEnd, height: this.#engine.getDefaultRowHeight(), position: 'top', commitOn: typeof o.draftRow === 'object' ? (o.draftRow.commit ?? 'enter') : 'enter', defaults: o.draftRowDefaults, onCommit: o.onDraftRowCommit });
      header.push(d.el);
    }
    if (o.onAddColumn && !this.#element.hasAttribute('hide-header')) {
      const add = (this.#addCol ??= addColumnButton(t, () => this.#o.onAddColumn?.()));
      add.style.insetInlineStart = `${layout.totalWidth}px`;
      add.style.width = `${ADD_COLUMN_WIDTH}px`;
      header.push(add);
    }
    if (dom.headerExtraHost.childNodes.length !== header.length || header.some((n, i) => dom.headerExtraHost.childNodes[i] !== n)) dom.headerExtraHost.replaceChildren(...header);

    // After the rows: the space past the last row and the load more row
    const after: HTMLElement[] = [];
    if (o.overscrollY) {
      const gap = (this.#overscroll ??= el('div', 'cg-overscroll-y', { 'aria-hidden': 'true' }));
      gap.style.height = `${o.overscrollY}px`;
      after.push(gap);
    }
    if (o.onLoadMore && !state.serverSide.enabled) {
      const more = (this.#loadMore ??= new LoadMore(t));
      more.update({ rowCount: state.visibleRows.length, endIndex: rowEnd + 1, threshold: o.loadMoreThreshold ?? 10, hasMore: o.hasMoreRows !== false, button: o.loadMoreButton === true, run: () => this.#o.onLoadMore?.() });
      after.push(more.el);
    }
    if (dom.afterHost.childNodes.length !== after.length || after.some((n, i) => dom.afterHost.childNodes[i] !== n)) dom.afterHost.replaceChildren(...after);

    // The bottom draft row
    if (draft === 'bottom') {
      const d = (this.#draft ??= new DraftRow<T>(t));
      d.update({ engine: this.#engine, layout, colStart, colEnd, height: this.#engine.getDefaultRowHeight(), position: 'bottom', commitOn: typeof o.draftRow === 'object' ? (o.draftRow.commit ?? 'enter') : 'enter', defaults: o.draftRowDefaults, onCommit: o.onDraftRowCommit });
      if (d.el.parentNode !== dom.bottomHost) dom.bottomHost.prepend(d.el);
    } else if (this.#draft && !header.includes(this.#draft.el)) this.#draft.el.remove();

    // The panel past the last column
    const wantPanel = o.endPanel;
    if (wantPanel && this.#panel?.fn !== wantPanel) {
      this.#dropPanel();
      const box = el('div', 'cg-end-panel');
      dom.body.appendChild(box);
      this.#panel = { box, fn: wantPanel, done: place(box, wantPanel(box)) };
    } else if (!wantPanel) this.#dropPanel();
    if (this.#panel) {
      this.#panel.box.style.insetInlineStart = `${layout.totalWidth}px`;
      this.#panel.box.style.width = `${o.endPanelWidth ?? 240}px`;
      if (this.#panel.box.parentNode !== dom.body) dom.body.appendChild(this.#panel.box);
    }

    // The A to Z bar beside the rows
    const main = dom.viewport.parentElement;
    if (o.indexBar && main) {
      const bar = (this.#index ??= new IndexBar<T>(t, (i) => this.#element.scrollToRow(i)));
      if (bar.update(state.visibleRows, state.visibleColumns as ColumnDef<T>[], state.sortModel, o.indexBar, headerHeight + 4, bottomHeight + 4)) {
        if (bar.el.parentNode !== main) main.appendChild(bar.el);
      } else bar.el.remove();
    } else this.#index?.el.remove();
  }

  #dropPanel(): void {
    this.#panel?.done?.();
    this.#panel?.box.remove();
    this.#panel = null;
  }

  /** The bar of filter tools above the grid. Its code is fetched the first time a grid wants one. */
  #filterBar(state: GridState<T>, o: RowOptions<T>): void {
    const want = Boolean(o.filterPills || o.filterExpression || o.savedFilters);
    if (!want) {
      this.#bar?.el.remove();
      return;
    }
    if (!this.#bar) {
      if (this.#barAsked) return;
      this.#barAsked = true;
      void import('./filter-bar.js').then((m) => {
        this.#host.addCss(m.FILTER_BAR_CSS);
        this.#bar = new m.FilterBar<T>(
          this.#host.ctx,
          () => this.#o,
          (key) => this.#element.openColumnMenu(key),
          (text) => this.#announce(text)
        );
        this.#repaint();
      });
      return;
    }
    const grid = this.#grid();
    if (grid) {
      // The group panel sits against the grid when it is above it, and the bar goes before both
      const panel = grid.previousElementSibling?.classList.contains('gpanel') ? grid.previousElementSibling : grid;
      if (this.#bar.el.nextElementSibling !== panel) panel.before(this.#bar.el);
    }
    this.#bar.update(state);
  }

  /** The box that holds the grid, which the group panel and the filter bar sit beside */
  #grid(): HTMLElement | null | undefined {
    return this.#root().querySelector('.grid')?.parentElement;
  }

  /** `groupPanelShow` and `groupPanelPosition`, which act on the group panel the element already has */
  #groupPanel(state: GridState<T>, o: RowOptions<T>): void {
    const show = o.groupPanelShow;
    const element = this.#element;
    if (show) {
      const on = show === 'always' || (show === 'onlyWhenGrouping' && state.grouping.columns.length > 0);
      // The attribute is what the element reads to show the panel and to offer grouping in its menus
      if (on !== element.hasAttribute('group-panel')) element.toggleAttribute('group-panel', on);
    }
    const panel = element.shadowRoot?.querySelector('.gpanel');
    const grid = this.#grid();
    if (!panel || !grid) return;
    if (o.groupPanelPosition === 'bottom') {
      if (panel.previousElementSibling !== grid) grid.after(panel);
    } else if (panel.nextElementSibling !== grid && !panel.nextElementSibling?.classList.contains('fbar')) grid.before(panel);
  }

  /** The slide of rows and columns that moved */
  #motion(state: GridState<T>, layout: ColumnLayout<T>, o: RowOptions<T>): void {
    const on = Boolean(o.animateRows || o.animateColumns);
    if (!on && !this.#flipOn) return;
    this.#flipOn = on;
    if (on && state.visibleRows === this.#lastRows && layout.columns === this.#lastColumns) return;
    this.#lastRows = state.visibleRows;
    this.#lastColumns = layout.columns;
    flipMoves(this.#root(), state.visibleRows, layout, o);
  }

  /** Drag and drop of cells */
  #dnd(o: RowOptions<T>): void {
    if (this.#cellDnd || !(o.enableCellDragOut || o.enableCellDrop)) return;
    const host = this.#host;
    const engine = this.#engine;
    const live = {
      engine,
      get state() {
        return engine.getState();
      },
      latest: () => engine.getState(),
      get props() {
        return host.options();
      },
      clipboardText: (range: CellRange) => copyText(host.ctx, range, false),
      pasteText: (text: string, _mode: undefined, at: { rowIndex: number; colIndex: number }) => {
        const cell = { rowIndex: at.rowIndex, colIndex: at.colIndex };
        engine.setActiveCell(cell);
        engine.setSelectionRanges([{ start: cell, end: cell }]);
        host.paste(text);
      },
    };
    this.#cellDnd = attachCellDnd(this.#root(), { current: live as never });
  }

  readonly #canDrag = (row: GridRow<T>): boolean => plain(row as never) && this.#o.isRowLocked?.(row) !== true && !this.#engine.getState().readOnly;

  /** Dragging rows, and moving them by key */
  #rowDrag(o: RowOptions<T>, view: NonNullable<ReturnType<RowExtrasHost<T>['view']>>): void {
    const host = this.#host;
    if (!this.#drag && (o.enableRowDrag || o.enableRowActions)) {
      const engine = this.#engine;
      const stateRef = {
        get current() {
          return engine.getState();
        },
      };
      const props = () => this.#dragOptions();
      const input = {
        engine,
        stateRef,
        gridId: this.#id,
        get props() {
          return props();
        },
        dragRowId: this.#dragRowId,
        setDragOverRowId: (id: RowId | null) => {
          if (id === this.#dragOver) return;
          this.#dragOver = id;
          this.#repaint();
        },
        setAnnouncement: (text: string) => this.#announce(text),
        t: host.ctx.t,
        focusRow: (id: RowId) => this.#focusRow(id),
        commitEdits: (edits: Array<{ rowId: RowId; colKey: string; value: unknown }>) => {
          const n = engine.updateCells(edits);
          return { ok: n === edits.length, mutations: new Array(n) };
        },
      } as never;
      this.#drag = createRowDrag<T>(
        {
          get current() {
            return input;
          },
        },
        (next) => {
          const mark = next(this.#dropMark as never) as ViewOptions<T>['dropMark'];
          if (mark !== this.#dropMark && !(mark && this.#dropMark && mark.id === this.#dropMark.id && mark.position === this.#dropMark.position)) {
            this.#dropMark = mark;
            this.#repaint();
          }
        }
      ) as RowDrag<T>;
      // Alt + Shift + Up and Down step the active row
      const onKey = (e: KeyboardEvent) => {
        if (!(this.#o.enableRowActions || this.#o.enableRowDrag) || !e.altKey || !e.shiftKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') || e.target instanceof HTMLInputElement) return;
        if (this.#drag?.moveByKey(e.key === 'ArrowUp' ? -1 : 1)) {
          e.preventDefault();
          e.stopPropagation();
        }
      };
      const vp = view.dom.viewport;
      vp.addEventListener('keydown', onKey, true);
      this.#keys = () => vp.removeEventListener('keydown', onKey, true);
    }
    if (this.#drag && o.enableRowDrag && !this.#gesture) {
      this.#gesture = true;
      const drag = this.#drag;
      // The element reads its own edit and clipboard events, so the view's hooks for them stay empty
      view.update({
        callbacks: {
          editDeps: () => ({}) as never,
          clipboard: () => ({}) as never,
          rowDrag: {
            canDrag: this.#canDrag,
            start: (row: GridRow<T>, e: DragEvent) => drag.start(row, e),
            over: (e: DragEvent) => drag.over(e),
            drop: (e: DragEvent) => drag.drop(e),
            end: (e?: DragEvent) => {
              drag.end(e);
              this.#dragOver = null;
              this.#dropMark = null;
              this.#repaint();
            },
          },
        },
      });
      if (!host.gestures.some((x) => (x as { id: string }).id === 'rowDrag')) host.gestures.push(rowDragGesture<T>());
      for (const type of ['dragstart', 'dragover', 'drop'] as const) {
        const fn = (e: Event) => void this.#host.view()?.dispatch(type, e);
        view.dom.viewport.addEventListener(type, fn);
        this.#dragListeners.push(() => view.dom.viewport.removeEventListener(type, fn));
      }
      // The dispatcher of events is a part of the view. It is loaded now so the first drag is not lost.
      void lateLoad('events');
      view.invalidate(Dirty.FEATURES | Dirty.OPTIONS | Dirty.DATA | Dirty.ROWS | Dirty.COLUMNS);
    }
  }

  /** The options of row drag, with the events added: the page hears of a move and of a drag nothing took */
  #dragOptions(): RowDragOptions<T> {
    const o = this.#o;
    const emit = this.#host.ctx.emit;
    return {
      ...o,
      onRowsMoved: (p) => {
        emit('cobalt-rows-moved', { ...p });
        o.onRowsMoved?.(p);
      },
      onRowsDragEnd: (p) => {
        emit('cobalt-rows-drag-end', { rows: p.rows, dropEffect: p.dropEffect });
        o.onRowsDragEnd?.(p);
      },
    };
  }

  /** The entries of the cell menu for rows: cut, paste above and below, and step */
  menuItems(params: ContextMenuParams<T>, defaults: MenuEntry[]): MenuEntry[] {
    const o = this.#o;
    const row = params.row;
    if (!(o.enableRowActions || o.enableRowDrag) || !row || !plain(row as never)) return defaults;
    const host = this.#host;
    const t = host.ctx.t;
    const engine = this.#engine;
    const s = engine.getState();
    const picked: RowId[] = s.selectedRowIds.has(row.id) ? Array.from(s.selectedRowIds) : [row.id];
    const rawAt = s.rawRows.findIndex((r) => r.id === row.id);
    const cut = () => {
      const last = s.visibleColumns.length - 1;
      const parts: string[] = [];
      s.visibleRows.forEach((r, i) => {
        if (!picked.includes(r.id) || !plain(r as never)) return;
        parts.push(copyText(host.ctx, { start: { rowIndex: i, colIndex: 0 }, end: { rowIndex: i, colIndex: last } }, false));
      });
      if (parts.length === 0) return;
      // Only remove once the clipboard holds the rows
      void navigator.clipboard?.writeText(parts.join('\n')).then(
        () => engine.removeRows(picked, 'ui'),
        () => this.#announce(t('clipboardFailed'))
      );
    };
    const paste = (below: boolean) => {
      void navigator.clipboard?.readText().then((text) => {
        const records = recordsFromText(text, s.visibleColumns as ColumnDef<T>[]);
        if (records.length === 0) return;
        engine.applyTransaction({ add: records, addIndex: rawAt < 0 ? undefined : below ? rawAt + 1 : rawAt, source: 'paste' });
      }, () => this.#announce(t('clipboardFailed')));
    };
    // Stepping a row changes the stored order, which a sort or a group hides, and a server owns
    const free = s.sortModel.length === 0 && s.grouping.columns.length === 0 && !s.serverSide.enabled;
    const here = s.visibleRows.findIndex((r) => r.id === row.id);
    const step = (dir: -1 | 1) => {
      const target = s.visibleRows[here + dir];
      if (target && plain(target as never)) engine.moveRow(row.id, target.id, 'ui');
    };
    const locked = (r: GridRow<T> | undefined) => !r || o.isRowLocked?.(r) === true;
    const can = (dir: -1 | 1) => free && !locked(row) && plain(s.visibleRows[here + dir] as never) && !locked(s.visibleRows[here + dir] as GridRow<T>);
    // A click for what a row drag does. `enableRowDrag` alone has no cut or paste.
    if (!o.enableRowActions) {
      if (s.readOnly) return defaults;
      return [
        ...defaults,
        { kind: 'separator' },
        { label: t('moveRowUp'), shortcut: 'Alt+Shift+Up', disabled: !can(-1), onSelect: () => step(-1) },
        { label: t('moveRowDown'), shortcut: 'Alt+Shift+Down', disabled: !can(1), onSelect: () => step(1) },
      ];
    }
    return [
      ...defaults,
      { kind: 'separator' },
      { label: t('cutRows'), onSelect: cut },
      { label: t('pasteRowsAbove'), onSelect: () => paste(false) },
      { label: t('pasteRowsBelow'), onSelect: () => paste(true) },
      { label: t('moveRowUp'), shortcut: 'Alt+Shift+Up', disabled: !can(-1), onSelect: () => step(-1) },
      { label: t('moveRowDown'), shortcut: 'Alt+Shift+Down', disabled: !can(1), onSelect: () => step(1) },
    ];
  }

  /** Lets go of everything drawn and listened to, for when the view goes */
  detach(): void {
    this.#unsub?.();
    this.#unsub = null;
    this.#viewSeen = null;
    this.#bar?.destroy();
    this.#bar = null;
    this.#barAsked = false;
    this.#dropPanel();
    this.slots.releaseAll();
    this.#keys?.();
    this.#keys = null;
    for (const off of this.#dragListeners) off();
    this.#dragListeners = [];
    this.#gesture = false;
    this.#cellDnd?.();
    this.#cellDnd = null;
    this.#drag = null;
    for (const piece of [this.#draft?.el, this.#loadMore?.el, this.#index?.el, this.#addCol, this.#overscroll]) piece?.remove();
  }
}

/** The records of pasted text, one for each line, read into the visible columns from the first. */
function recordsFromText<T>(text: string, columns: ColumnDef<T>[]): T[] {
  return text
    .split(/\r?\n/)
    .filter((line) => line.trim() !== '')
    .map((line) => {
      let data = {} as T;
      line.split('\t').forEach((raw, i) => {
        const col = columns[i];
        if (col && raw !== '') data = setFieldValue(data, col.field ?? col.key, coercePastedValue(raw, col));
      });
      return data;
    });
}

export type { RowDropPosition };

export function createRowExtras<T extends Record<string, unknown>>(host: RowExtrasHost<T>, element: ElementLike): RowExtras<T> {
  return new RowExtras<T>(host, element);
}
