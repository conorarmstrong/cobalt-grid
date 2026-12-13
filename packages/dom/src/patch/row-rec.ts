import type { GridRow } from '@cobalt-grid/core';
import type { CellSlot, SlotRow } from '../contracts/slots.js';
import type { VNode } from '../contracts/vnode.js';
import type { PoolRow, RowKind, RowModel } from '../contracts/model.js';
import type { CellRec } from './cell-patch.js';
import type { FastCell } from './fast-row.js';
import { make } from './make.js';

/** A row's framework content as the writer keeps it: the slot row of the contract, with the parts the writer changes */
export type SlotRowState<T> = Omit<SlotRow<T>, 'cells' | 'pinnedHost' | 'version' | 'rowHost' | 'row' | 'iconHost' | 'icon'> & {
  readonly cells: Map<string, CellSlot<T>>;
  pinnedHost: HTMLElement | null;
  version: number;
  epoch: number;
  rowHost: HTMLElement | undefined;
  iconHost: HTMLElement | undefined;
  icon: { params: unknown; rev: number } | undefined;
  row: { kind: 'groupRow' | 'detail' | 'fullWidth' | 'caption'; params: unknown; rev: number } | undefined;
};

/**
 * Gives the cells a framework draws their hosts while a row is written, in column order. Cells that follow each other in a zone share one
 * host, so a grid whose cells are all drawn by the framework has one host for each zone, and a plain cell between two of them splits the
 * run in two. The hosts sit among the plain cells in the row, so the reading order of the row is the order of its columns. A host is a
 * portal target, which costs a framework its listeners, and that is why the cells of a run share one.
 */
export function slotRuns(rec: { slotHosts: Map<string, HTMLElement>; cellHost: Map<string, string> }, doc: Document) {
  const used = new Map<string, HTMLElement>();
  const was = rec.cellHost;
  let now: Map<string, string> | null = null;
  let into: unknown = null;
  let host: HTMLElement | null = null;
  let hostKey = '';
  return {
    used,
    /**
     * The host for the framework cell `cellKey` that goes into the list `list`. It is pushed on the list when the run starts. A run keeps
     * the host of a cell it held before, or else the first host that no run has taken, so a run keeps its host while the columns scroll
     * and a plain cell that appears or goes between two runs does not remake the cells of the later one.
     */
    slot(list: HTMLElement[], cellKey: string): HTMLElement {
      if (!now) rec.cellHost = now = new Map();
      if (host && into === list) {
        now.set(cellKey, hostKey);
        return host;
      }
      let key = was.get(cellKey);
      if (key === undefined || used.has(key) || !rec.slotHosts.has(key)) {
        key = undefined;
        for (const k of rec.slotHosts.keys()) {
          if (used.has(k)) continue;
          key = k;
          break;
        }
        key ??= `r:${cellKey}`;
      }
      let h = rec.slotHosts.get(key);
      if (!h) {
        h = make(doc, 'div', 'cg-row-slots');
        h.style.display = 'contents';
        rec.slotHosts.set(key, h);
      }
      used.set(key, h);
      list.push(h);
      into = list;
      host = h;
      hostKey = key;
      now.set(cellKey, key);
      return h;
    },
    /** A plain cell ends the run */
    plain(): void {
      host = null;
      into = null;
    },
  };
}

/** Most idle cell elements a row keeps for reuse */
export const MAX_FREE_CELLS = 24;

/**
 * One recycled row element and what the writer remembers of it. It is what the pool, the feature hooks and the slot host see
 * as a `PoolRow`. The cells are kept by key between binds, so a bind writes only differences.
 */
export class RowRec<T> implements PoolRow {
  readonly el: HTMLElement;
  readonly center: HTMLElement;
  model: RowModel;
  /** The row's resize handle, and the key of what it was made from */
  anchorEl: HTMLElement | null = null;
  anchorKey = '';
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
  /** The nodes the row's `lead` made, and the model they were made from */
  lead: ReadonlyArray<VNode> = [];
  leadNodes: Node[] = [];
  /** What the fast path last wrote to the row's own style */
  h = -1;
  t = Number.NaN;
  w = -1;
  slotRow: SlotRowState<T> | null = null;
  /** The host of each cell a framework draws, by cell key. They sit among the row's cells in column order. */
  readonly slotHosts = new Map<string, HTMLElement>();
  /** The key of the host each framework cell was last drawn in, so a run keeps its host as the columns scroll */
  cellHost = new Map<string, string>();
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

