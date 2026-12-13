import type { GridRow } from '@cobalt-grid/core';
import type { CellSlot, SlotRow } from '../contracts/slots.js';
import type { PoolRow, RowKind, RowModel } from '../contracts/model.js';
import type { CellRec } from './cell-patch.js';
import type { FastCell } from './fast-row.js';
import { make } from './make.js';

/** Most idle cell elements a row keeps for reuse */
export const MAX_FREE_CELLS = 24;

/** The framework content of one pool row. The host elements are the portal targets. */
export class SlotRowImpl<T> implements SlotRow<T> {
  readonly cells = new Map<string, CellSlot<T>>();
  pinnedHost: HTMLElement | null = null;
  version = 0;
  epoch = -1;
  constructor(
    readonly id: string,
    readonly rowKind: RowKind,
    readonly host: HTMLElement
  ) {}
}

/**
 * One recycled row element and what the writer remembers of it. It is what the pool, the feature hooks and the slot host see
 * as a `PoolRow`. The cells are kept by key between binds, so a bind writes only differences.
 */
export class RowRec<T> implements PoolRow {
  readonly el: HTMLElement;
  readonly center: HTMLElement;
  model: RowModel;
  cls = '';
  attrs: Record<string, string | null> = {};
  style: Record<string, string> = {};
  centerWidth = '';
  centerOrder = '';
  readonly cells = new Map<string, CellRec>();
  readonly free: CellRec[] = [];
  /** Plain text cells the fast path writes, by column index, and the idle ones kept for reuse */
  readonly fast = new Map<number, FastCell>();
  readonly freeFast: FastCell[] = [];
  /** Counts the binds of the fast path, so a cell that was not visited in one can be told from those that were */
  gen = 0;
  /** What the fast path last wrote to the row's own style */
  h = -1;
  t = Number.NaN;
  w = -1;
  slotRow: SlotRowImpl<T> | null = null;
  /** The index and row this element shows, and the frame stamp it was written at. `bound` is false while it is out of the window. */
  ri = -1;
  row: GridRow<T> | null = null;
  stamp = '';
  /** What `rowVersion` said when the row was written */
  version = 0;
  bound = false;
  /** A hold put on by `keepAlive`, the active cell or an editor */
  keep = false;
  /** True once a bind has written the row, by either path */
  written = false;
  constructor(
    doc: Document,
    readonly slotId: string,
    readonly kind: RowKind
  ) {
    this.el = make(doc, 'div', 'cg-row', { role: 'row' });
    this.center = make(doc, 'div', 'cg-center');
    this.el.appendChild(this.center);
    this.model = null as unknown as RowModel;
  }
}

