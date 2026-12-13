import type { ColumnDef, ColumnKey, GridRow, RowId } from '@cobalt-grid/core';
import type { BodySlotKind } from './slots.js';
import type { EditorPlacement } from './editor.js';
import type { VNode } from './vnode.js';

export type RowKind = 'data' | 'group' | 'total' | 'detail' | 'fullWidth' | 'loading' | 'pinnedTop' | 'pinnedBottom' | (string & {});

/** What one row draws, as plain data. No DOM and no framework. */
export interface RowModel {
  kind: RowKind;
  rowId: RowId;
  /** Index into the zone's row list (visibleRows for the body) */
  ri: number;
  /** aria-rowindex, header rows included */
  ariaRowIndex: number;
  /** cg-row, cg-row-even or cg-row-odd, cg-row-selected, cg-row-group and so on */
  cls: string[];
  /** data-ri, aria-selected, aria-expanded, aria-level and so on */
  attrs: Record<string, string | undefined>;
  /** height, top (relative to the rebase) and width */
  style: Record<string, string | number | undefined>;
  top: number;
  height: number;
  /** Width of the .cg-center element. Added to the contract in step 4.0, because the row writers need it. */
  centerWidth: number;
  /** Nodes drawn first in the row, before its cells: the group label of a group row, or the whole content of a row that has no cells. Added in step 5. */
  lead?: ReadonlyArray<VNode>;
  /** The row has no cells and no centre: `lead` is everything it draws (detail and full-width rows). Added in step 5. */
  bare?: boolean;
  /** The app draws the expand mark of the row's button, so the button is left empty. `into` is the path to the button: from `lead`, or with `cell` from the element of that column's cell. Added in step 5. */
  icon?: { params: unknown; into: ReadonlyArray<number>; cell?: number };
  /** Null: the row draws cells from `cells`. Non-null: a row-kind writer draws its body (group label, detail host). */
  body: RowBodyModel | null;
  /** Cells to draw: pinned left, centre in the drawn range plus span origins, pinned right */
  cells: CellModel[];
  /** Utility cells: drag handle, checkbox, row number. Each is a CellModel with `ci` -1 and `utility` set. */
  utility: CellModel[];
  /** A node drawn in the row before its pinned cells: the handle that sets the row's height. Added in step 7. */
  anchor?: VNode;
  /**
   * The row's dirty key. Two models with equal keys produce identical DOM, so the patch is skipped.
   * Built from the dirty bits that touched the row plus each feature's `rowModel` key part.
   */
  key: string;
}

export interface RowBodyModel {
  /** The feature that owns this row kind */
  feature: string;
  /** Opaque to the view. The feature's `RowKindWriter` reads it. */
  data: unknown;
  /** Framework content for the whole row (group row, detail, full-width slots) */
  slot?: { kind: BodySlotKind; params: unknown; /** Where the framework's host goes: child indices from the row's `lead`, the first being the index in `lead`. Added in step 5. */ into?: ReadonlyArray<number> };
}

export type CellContent =
  /** The fast path: span.cg-cell-text */
  | { kind: 'text'; text: string }
  /** Built-in and rich content */
  | { kind: 'nodes'; nodes: ReadonlyArray<VNode> }
  /** The element's `renderCell`, called by the patcher only */
  | { kind: 'dom'; render: () => string | Node | null }
  /** Framework content */
  | { kind: 'slot'; slotKind: BodySlotKind }
  /** The editing cell */
  | { kind: 'editor'; placement: EditorPlacement }
  | { kind: 'skeleton' }
  | { kind: 'empty' };

export interface CellModel {
  /** Index into visibleColumns, -1 for a utility cell */
  ci: number;
  colKey: ColumnKey | null;
  utility?: 'drag' | 'select' | 'rowNumber';
  role: 'gridcell' | 'rowheader';
  zone: 'left' | 'center' | 'right';
  /** cg-cell, the zone classes, state classes */
  cls: string[];
  /** aria-colindex, aria-selected, aria-invalid, aria-busy, aria-description, title, id (active cell), data-ci, data-ck, data-col-key */
  attrs: Record<string, string | undefined>;
  /** width, inset-inline-start, order, cellStyle */
  style: Record<string, string | number | undefined>;
  span?: { colSpan: number; rowSpan: number };
  /** Drawn before the content, in order: flash marks */
  before: VNode[];
  content: CellContent;
  /** Wraps the content: the tree cell with its toggle. The content goes where `contentAt` points, as child indices from `node`. */
  wrap?: { node: VNode; contentAt: number[] };
  /** Drawn after the content, in order: copy button, note marker, remote cursor labels, fill handle */
  after: VNode[];
  /** Equality key for the whole model. The patcher skips the cell when it is unchanged. */
  key: string;
}

/** What renderers, slots and features receive about one cell. Shape matches today's `CellRendererParams`. */
export interface CellParams<T> {
  value: unknown;
  formattedValue: string;
  row: GridRow<T>;
  column: ColumnDef<T>;
  rowIndex: number;
  colIndex: number;
  context?: unknown;
}

/** What the pool exposes to features and the slot host. The algorithm behind it is step 4's. */
export interface PoolRow {
  /** Stable while the row element lives. Namespaced by kind: "data:7", "detail:2". */
  readonly slotId: string;
  readonly kind: RowKind;
  /** The .cg-row element */
  readonly el: HTMLElement;
  /** The .cg-center element. Absent for body-kind rows. */
  readonly center: HTMLElement;
  /** The model last written */
  readonly model: RowModel;
}
