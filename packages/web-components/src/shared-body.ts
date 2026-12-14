import type { CellRange, ColumnDef, GridEngine, GridRow, RowId } from '@cobalt-grid/core';
import { late } from '@cobalt-grid/dom/late';
import type { BodySlotHost, CellParams, CellSlot, FeatureRef, GridView, RenderFeature, SlotRow, ViewOptions } from '@cobalt-grid/dom/internal';
import { createGridView } from '@cobalt-grid/dom/view';
import type { ColumnLayout } from '@cobalt-grid/dom/layout';
import type { Translate } from './locale.js';
import type { CellRendererParams, ElementColumn } from './renderers.js';

// The body of the element, drawn by the shared view. Rows, pinned columns, the range, the active cell, boxes, the editor of a cell, group,
// tree, detail and loading rows, spans and the rich cell types come from the view and its features. What the element adds is what code
// draws: the editor of a cell, `renderCell` and `mountCell` cells and the panel of a detail row.

type Renderers = typeof import('./renderers.js');
type Rec = ReturnType<NonNullable<typeof late.slow>['createCellRec']>;

/** What the element draws into cells and rows that the view leaves to it */
export interface SlotKit<T> {
  /** The editor of a cell, made from the cell's row and column */
  makeEditor(row: GridRow<T>, col: ColumnDef<T>, ri: number, ci: number): HTMLElement;
  /** The key of the column being edited, so only its cells leave the quick path */
  editing(): string | null;
  /** The renderers module, or null while it has not loaded. Asking starts the load. */
  renderers(): Renderers | null;
  /** Whether the master row a detail panel belongs to is still open */
  expanded(master: unknown): boolean;
  /** Draws the panel of a detail row, or null when the app gave no renderer */
  detail(): ((row: GridRow<T>, el: HTMLElement) => string | Node | null | void | (() => void)) | null;
  t: Translate;
}

/** True for a column whose cells the app's code draws: `renderCell` and `mountCell` */
export function isCustom<T>(col: ColumnDef<T>): boolean {
  const c = col as ElementColumn<T>;
  return typeof c.mountCell === 'function' || typeof c.renderCell === 'function';
}

/** What one editor or custom cell holds: its shell, which the element makes from the cell's model, and what is drawn in it */
interface Mounted {
  rec: Rec;
  /** An editor, or custom content */
  kind: 'editor' | 'custom';
  /** The editor, or the host custom content is drawn in */
  inner: HTMLElement;
  row: GridRow<never>;
  ri: number;
  ci: number;
  /** The column whose `mountCell` owns `inner` */
  col: ElementColumn<never> | null;
  /** The `paramsRev` last drawn */
  rev: number;
  /** The params last drawn, for drawing again when the renderers have loaded */
  params: CellSlot<never>['params'] | null;
}

/** The panel of a detail row, and what cleans it up */
interface Panel {
  row: GridRow<never>;
  /** The id of the master row, which the detail row names */
  master: unknown;
  /** The renderer's cleanup has run and the box is empty, because the master row closed */
  cleared: boolean;
  box: HTMLElement;
  done: (() => void) | null;
}

/**
 * The cells and rows of the grid that the element draws itself. The view makes the shell of a cell from its model for the framework, and
 * this puts the element's content in it. Plain cells and the rest are the view's.
 */
export class ElementSlots<T> implements BodySlotHost<T> {
  readonly #mounted = new Map<string, Map<string, Mounted>>();
  readonly #panels = new Map<string, Panel>();
  readonly #kit: SlotKit<T>;

  constructor(kit: SlotKit<T>) {
    this.#kit = kit;
  }

  wantsCell = (kind: 'cell' | 'groupCell' | 'loadingCell', col: ColumnDef<T>): boolean => kind === 'cell' && isCustom(col);
  wantsRow = (kind: string): boolean => kind === 'detail' && this.#kit.detail() !== null;
  wantsEditor = (col: ColumnDef<T>): boolean => col.key === this.#kit.editing();

  attachRow(row: SlotRow<T>): void {
    this.updateRow(row, new Set([...row.cells.keys(), '*row']));
  }

  updateRow(row: SlotRow<T>, changed: ReadonlySet<string>): void {
    const S = late.slow;
    if (!S) return;
    if (changed.has('*row') || row.row) this.#panel(row);
    let mine = this.#mounted.get(row.id);
    if (!mine) this.#mounted.set(row.id, (mine = new Map()));
    for (const key of changed) {
      if (key === '*row') continue;
      const slot = row.cells.get(key) as CellSlot<T> | undefined;
      const have = mine.get(key);
      if (!slot) {
        if (have) this.#drop(mine, key);
        continue;
      }
      const p = slot.params;
      // An editor is made again when the cell is another one. Custom content stays while the column does, and is drawn again for new data.
      const kind = slot.kind === 'editor' ? 'editor' : 'custom';
      if (have && (have.kind !== kind || (kind === 'editor' && (have.row?.id !== (p.row as { id?: unknown } | undefined)?.id || have.ri !== p.rowIndex || have.ci !== p.colIndex)))) this.#drop(mine, key);
      let m = mine.get(key);
      if (!m) {
        const rec = S.createCellRec(row.host.ownerDocument);
        const inner = kind === 'editor' ? this.#kit.makeEditor(p.row, p.column, p.rowIndex, p.colIndex) : this.#host(rec);
        m = { rec, kind, inner, row: p.row as unknown as GridRow<never>, ri: p.rowIndex, ci: p.colIndex, col: null, rev: -1, params: null };
        mine.set(key, m);
      }
      const inner = m.inner;
      if (kind === 'editor') {
        // The cell shows the editor alone, as the editor of a cell always has, so the marks around its content are left out
        const first = m.rec.model === null;
        S.patchCell(m.rec, { ...slot.model, wrap: undefined, before: [], after: [] });
        if (first) m.rec.el.appendChild(inner);
      } else {
        // The content is placed as the renderer of a `dom` cell is, so the wrap, the marks before and the marks after it stay where the model puts them
        S.patchCell(m.rec, { ...slot.model, content: { kind: 'dom', render: () => inner } });
      }
      if (slot.kind !== 'editor' && m.rev !== slot.paramsRev) {
        m.rev = slot.paramsRev;
        m.params = p as unknown as CellSlot<never>['params'];
        this.#draw(m, p);
      }
      // The view keeps the cell's host among the row's cells in column order
      if (m.rec.el.parentNode !== slot.host) {
        // Cells that follow each other share a host, and go in it in column order
        const after = Array.from(slot.host.children).find((c) => Number((c as HTMLElement).dataset.ci) > p.colIndex);
        slot.host.insertBefore(m.rec.el, after ?? null);
      }
    }
  }

  detachRow(row: SlotRow<T>): void {
    this.#dropPanel(row.id);
    const mine = this.#mounted.get(row.id);
    if (!mine) return;
    for (const key of [...mine.keys()]) this.#drop(mine, key);
    this.#mounted.delete(row.id);
  }

  flush(): void {}

  /** Draws the custom cells again, for when the renderers have loaded and the cells showed their text */
  redraw(): void {
    for (const mine of this.#mounted.values()) for (const m of mine.values()) if (m.kind === 'custom' && m.params) this.#draw(m, m.params as unknown as CellSlot<T>['params']);
  }

  /** The box custom content is drawn in: it takes no box of its own, so the cell lays its content out as it does plain text */
  #host(rec: Rec): HTMLElement {
    const host = rec.el.ownerDocument.createElement('span');
    host.style.display = 'contents';
    return host;
  }

  /** Draws the content of a custom cell: the app's `mountCell` or its `renderCell` */
  #draw(m: Mounted, p: CellSlot<T>['params']): void {
    const col = p.column as ElementColumn<T>;
    const params: CellRendererParams<T> = { value: p.value, formattedValue: p.formattedValue, row: p.row, column: p.column, rowIndex: p.rowIndex, colIndex: p.colIndex };
    if (typeof col.mountCell === 'function') {
      if (m.col !== (col as ElementColumn<never>)) {
        this.#unmount(m);
        m.inner.replaceChildren();
        m.col = col as ElementColumn<never>;
      }
      col.mountCell(m.inner, params);
      return;
    }
    this.#unmount(m);
    const R = this.#kit.renderers();
    // Until the renderers module is in, the cell shows its text
    if (!R) m.inner.textContent = params.formattedValue;
    else if (typeof col.renderCell === 'function') {
      if (!R.fillCustom(m.inner, col, params)) m.inner.textContent = params.formattedValue;
    }
  }

  /** Tells the framework that owns a cell's content that the cell is done with it */
  #unmount(m: Mounted): void {
    const col = m.col;
    m.col = null;
    col?.unmountCell?.(m.inner);
  }

  #panel(row: SlotRow<T>): void {
    const host = row.rowHost;
    const info = row.row;
    const render = this.#kit.detail();
    if (!host || !info || info.kind !== 'detail' || !render) {
      this.#dropPanel(row.id);
      return;
    }
    const params = info.params as { row: GridRow<never> };
    let panel = this.#panels.get(row.id);
    if (panel && panel.row === params.row && !panel.cleared) return;
    this.#dropPanel(row.id);
    const box = host.ownerDocument.createElement('div');
    host.appendChild(box);
    panel = { row: params.row, master: (params.row as { masterRowId?: unknown }).masterRowId, cleared: false, box, done: null };
    this.#panels.set(row.id, panel);
    this.#fill(panel, render);
  }

  /** Runs the app's renderer into the box of a panel */
  #fill(panel: Panel, render: NonNullable<ReturnType<SlotKit<T>['detail']>>): void {
    const out = (render as unknown as (r: GridRow<never>, el: HTMLElement) => string | Node | null | void | (() => void))(panel.row, panel.box);
    if (typeof out === 'function') panel.done = out;
    else if (typeof out === 'string') panel.box.textContent = out;
    else if (out) panel.box.appendChild(out);
  }

  /** Hands back the panels of master rows that have closed, which the view keeps in the rows it recycles. They are drawn again if the row opens. */
  sweep(): void {
    for (const panel of this.#panels.values()) {
      if (panel.cleared || this.#kit.expanded(panel.master)) continue;
      panel.cleared = true;
      panel.done?.();
      panel.done = null;
      panel.box.replaceChildren();
    }
  }

  /** The app gave another renderer, so the panels on show are drawn again */
  redrawPanels(): void {
    const render = this.#kit.detail();
    for (const panel of this.#panels.values()) {
      panel.done?.();
      panel.done = null;
      panel.box.replaceChildren();
      if (render && !panel.cleared) this.#fill(panel, render);
    }
  }

  #dropPanel(id: string): void {
    const panel = this.#panels.get(id);
    if (!panel) return;
    this.#panels.delete(id);
    panel.done?.();
    panel.box.remove();
  }

  #drop(mine: Map<string, Mounted>, key: string): void {
    const m = mine.get(key);
    mine.delete(key);
    if (!m) return;
    this.#unmount(m);
    m.rec.el.remove();
  }

  /** Lets go of every panel and every mounted cell, for when the grid is torn down */
  releaseAll(): void {
    for (const id of [...this.#panels.keys()]) this.#dropPanel(id);
    for (const mine of this.#mounted.values()) for (const key of [...mine.keys()]) this.#drop(mine, key);
    this.#mounted.clear();
  }
}

export interface SharedInit<T> {
  host: HTMLElement;
  engine: GridEngine<T>;
  options: ViewOptions<T>;
  slots: ElementSlots<T>;
  features: ReadonlyArray<RenderFeature<T> | FeatureRef<T>>;
  /** Where the pop-ups and dialogs of editors go, inside the element's own markup so they take its theme */
  overlayRoot?: Node;
  /** The app's renderer for every cell that has none of its own */
  renderCell?: (p: CellParams<T>) => string | Node | null;
  onFirstData?: () => void;
  /** The gestures of the view. Parts add to the list. */
  gestures?: Array<never>;
  /** The fill handle was dragged: fill `target` from `source` */
  onFill?: (source: CellRange, target: CellRange) => void;
  /** The user set or cleared the height of a row */
  onRowResized?: (resized: { rowId: RowId; height: number | null }) => void;
}

/** Makes the view in the viewport. The element listens to the events itself, and tells the view of the scroll. */
export function createSharedView<T>(init: SharedInit<T>): GridView<T> {
  return createGridView<T>(init.host, {
    engine: init.engine,
    options: init.options,
    slots: init.slots,
    overlayRoot: init.overlayRoot,
    renderCell: init.renderCell,
    listen: false,
    features: init.features,
    editors: [],
    gestures: init.gestures ?? [],
    keyHandlers: [],
    adoptCss: () => undefined,
    callbacks: {
      onFirstDataRendered: init.onFirstData,
      onFill: init.onFill,
      onRowResized: init.onRowResized,
      // The element reads its own events, so the view's dispatcher is never asked for these
      editDeps: () => ({}) as never,
      clipboard: () => ({}) as never,
    },
  });
}

export type { ColumnLayout };
