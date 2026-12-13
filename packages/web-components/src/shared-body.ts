import type { ColumnDef, GridEngine, GridRow, GridState } from '@cobalt-grid/core';
import { late } from '@cobalt-grid/dom/late';
import type { BodySlotHost, CellSlot, GridView, SlotRow, ViewOptions } from '@cobalt-grid/dom/internal';
import { createGridView } from '@cobalt-grid/dom/view';
import type { ColumnLayout } from '@cobalt-grid/dom/layout';
import type { ElementColumn } from './renderers.js';

// The body of the element drawn by the shared view, for the grids it can draw. Rows, pinned columns, the range, the active cell, boxes and
// the editor of a cell come from the view. What the view does not draw yet (group, tree and detail rows, spans, the rich cell types and
// the like) keeps the element's own body, which `whyNot` tells apart.

const RICH = new Set(['badge', 'progress', 'rating', 'sparkline', 'select']);

export interface PlainInput<T> {
  state: GridState<T>;
  /** The grid merges cells of equal values */
  merged: boolean;
}

/**
 * Why the shared view cannot draw this grid yet, or null when it can. A grid for which this says why keeps the element's own body, so the
 * view is safe to use for any grid.
 */
export function whyNot<T>({ state, merged }: PlainInput<T>): string | null {
  if (state.serverSide.enabled) return 'serverSide';
  if (state.grouping.columns.length > 0 || state.pivot.enabled) return 'grouping';
  if (state.treeData.enabled) return 'tree';
  if (state.masterDetail.enabled) return 'masterDetail';
  if (state.totals.groupTotals || state.totals.grandTotal) return 'totals';
  if (merged) return 'spans';
  for (const col of state.visibleColumns) {
    const c = col as ElementColumn<T>;
    if (c.colSpan || c.rowSpan) return 'spans';
    if (c.cellClass || c.cellStyle || c.tooltip || c.flashOnChange) return 'cellDecor';
    if (typeof c.renderCell === 'function' || typeof c.mountCell === 'function') return 'cellRenderers';
    if (c.dataType && RICH.has(c.dataType)) return 'richContent';
  }
  return null;
}

/** What one editor cell holds: its shell, which the element makes from the cell's model, and the editor in it */
interface Mounted {
  rec: ReturnType<NonNullable<typeof late.slow>['createCellRec']>;
  editor: HTMLElement;
  row: GridRow<never>;
  ri: number;
  ci: number;
}

/**
 * The cells of the grid that the element draws: the editor of the edited cell. The view makes the shell of a cell from its model for the
 * framework, and this puts the element's editor in it. Plain cells and the rest are the view's.
 */
export class ElementSlots<T> implements BodySlotHost<T> {
  readonly #mounted = new Map<string, Map<string, Mounted>>();
  readonly #make: (row: GridRow<T>, col: ColumnDef<T>, ri: number, ci: number) => HTMLElement;
  readonly #editing: () => string | null;

  /** `editing` says the key of the column being edited, so only its cells leave the quick path */
  constructor(make: (row: GridRow<T>, col: ColumnDef<T>, ri: number, ci: number) => HTMLElement, editing: () => string | null) {
    this.#make = make;
    this.#editing = editing;
  }

  wantsCell = (): boolean => false;
  wantsRow = (): boolean => false;
  wantsEditor = (col: ColumnDef<T>): boolean => col.key === this.#editing();

  attachRow(row: SlotRow<T>): void {
    this.updateRow(row, new Set(row.cells.keys()));
  }

  updateRow(row: SlotRow<T>, changed: ReadonlySet<string>): void {
    const S = late.slow;
    if (!S) return;
    let mine = this.#mounted.get(row.id);
    if (!mine) this.#mounted.set(row.id, (mine = new Map()));
    for (const key of changed) {
      const slot = row.cells.get(key) as CellSlot<T> | undefined;
      const have = mine.get(key);
      if (!slot || slot.kind !== 'editor') {
        if (have) this.#drop(mine, key);
        continue;
      }
      const p = slot.params;
      // The editor is made once for a cell, and again when the cell is another one
      if (have && (have.row !== (p.row as unknown) || have.ri !== p.rowIndex || have.ci !== p.colIndex)) this.#drop(mine, key);
      let m = mine.get(key);
      if (!m) {
        const doc = row.host.ownerDocument;
        const rec = S.createCellRec(doc);
        const editor = this.#make(p.row, p.column, p.rowIndex, p.colIndex);
        S.patchCell(rec, slot.model);
        rec.el.appendChild(editor);
        m = { rec, editor, row: p.row as unknown as GridRow<never>, ri: p.rowIndex, ci: p.colIndex };
        mine.set(key, m);
      } else S.patchCell(m.rec, slot.model);
      // Pinned cells sit in the row's second host, the others in the centre one
      const host = slot.model.zone === 'center' ? row.host : (row.pinnedHost ?? row.host);
      if (m.rec.el.parentNode !== host) host.appendChild(m.rec.el);
    }
  }

  detachRow(row: SlotRow<T>): void {
    const mine = this.#mounted.get(row.id);
    if (!mine) return;
    for (const key of [...mine.keys()]) this.#drop(mine, key);
    this.#mounted.delete(row.id);
  }

  flush(): void {}

  #drop(mine: Map<string, Mounted>, key: string): void {
    const m = mine.get(key);
    mine.delete(key);
    m?.rec.el.remove();
  }
}

export interface SharedInit<T> {
  host: HTMLElement;
  engine: GridEngine<T>;
  options: ViewOptions<T>;
  slots: ElementSlots<T>;
  onFirstData?: () => void;
}

/** Makes the view in the viewport. The element listens to the events itself, and tells the view of the scroll. */
export function createSharedView<T>(init: SharedInit<T>): GridView<T> {
  return createGridView<T>(init.host, {
    engine: init.engine,
    options: init.options,
    slots: init.slots,
    listen: false,
    features: [],
    editors: [],
    gestures: [],
    keyHandlers: [],
    adoptCss: () => undefined,
    callbacks: {
      onFirstDataRendered: init.onFirstData,
      // The element reads its own events, so the view's dispatcher is never asked for these
      editDeps: () => ({}) as never,
      clipboard: () => ({}) as never,
    },
  });
}

export type { ColumnLayout };
