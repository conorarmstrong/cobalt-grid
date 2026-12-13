import type { ColumnDef } from '@cobalt-grid/core';
import type { HeaderSlotHost } from '../slots.js';
import type { EditorSlotParams } from './editor.js';
import type { CellModel, CellParams, RowKind } from './model.js';

export type BodySlotKind = 'cell' | 'groupCell' | 'loadingCell' | 'editor' | 'groupRow' | 'detail' | 'fullWidth' | 'caption' | 'overlay';

/** One cell drawn by the framework. React draws the whole .cg-cell element from `model`. */
export interface CellSlot<T> {
  /** Unique within its SlotRow and stable while the cell lives: the column key, or "editor:<colKey>" */
  readonly key: string;
  readonly kind: 'cell' | 'groupCell' | 'loadingCell' | 'editor';
  /**
   * Where the framework draws this cell. A div with `display: contents` that the view puts among the row's other cells in column order (cells that follow each other share one host),
   * so the reading order of the row is the order of its columns. The adapter draws the whole `.cg-cell` element into it.
   */
  readonly host: HTMLElement;
  /** The cell's model, with content.kind of 'slot' or 'editor'. The framework renders cls, attrs, style, before, wrap and after from it. */
  model: CellModel;
  params: CellParams<T>;
  /** Editor slots only */
  editor?: EditorSlotParams<T>;
  /** Counts up when `params` changed: the user renderer must run again */
  paramsRev: number;
  /** Counts up when `model` changed: the shell must render again (selection, flash, decor) */
  modelRev: number;
}

/**
 * A recycled row's framework content. `host` is the row-level portal target. React draws one `SlotRow` component per record,
 * one `createPortal` into `host`, and one cell shell per `CellSlot` inside it.
 */
export interface SlotRow<T> {
  /** Equals `PoolRow.slotId` */
  readonly id: string;
  readonly rowKind: RowKind;
  /** Centre host: div.cg-row-slots { display: contents }, the last child of .cg-center */
  readonly host: HTMLElement;
  /** Pinned host: div.cg-row-slots-pinned { display: contents }, the last child of .cg-row. Only when a pinned column wants a slot. */
  readonly pinnedHost: HTMLElement | null;
  /** Cells whose zone is 'center' go to `host`, 'left' and 'right' to `pinnedHost` */
  readonly cells: ReadonlyMap<string, CellSlot<T>>;
  /** Whole-row content (group row, detail, full-width). Its host is `host`, placed by the row-kind writer. */
  /** Draws the whole-row content (`row`) into it. A different element from `host`, which holds the cells. Added in step 5. */
  readonly rowHost?: HTMLElement;
  /** The expand mark the app draws in a group, tree or detail button, and the element it goes in. Added in step 5. */
  readonly iconHost?: HTMLElement;
  readonly icon?: { params: unknown; rev: number };
  readonly row?: { kind: 'groupRow' | 'detail' | 'fullWidth' | 'caption'; params: unknown; rev: number };
  /** Counts up on any change. React's `useSyncExternalStore` snapshot. */
  version: number;
}

export interface BodySlotHost<T> {
  /** Asked while models are built. Must be pure and cheap: called per column per frame with COLUMNS dirty. */
  wantsCell(kind: 'cell' | 'groupCell' | 'loadingCell', col: ColumnDef<T>): boolean;
  wantsRow(kind: 'groupRow' | 'detail' | 'fullWidth' | 'caption' | 'expandIcon' | 'loadingCell'): boolean;
  wantsEditor(col: ColumnDef<T>): boolean;
  /** A SlotRow got its first slot, so its host exists */
  attachRow(row: SlotRow<T>): void;
  /** Cells were added, removed or changed. `changed` lists cell keys. "*row" means the row content. */
  updateRow(row: SlotRow<T>, changed: ReadonlySet<string>): void;
  /** The pool row was trimmed or the view destroyed. The host leaves the DOM after this returns. */
  detachRow(row: SlotRow<T>): void;
  /** End of the write phase. React publishes versions here. The element does nothing. */
  flush(): void;
}

/** The adapters implement the header and the body on one store object, so React has one slot layer and the element one bridge. */
export type GridSlotHost<T> = BodySlotHost<T> & HeaderSlotHost<T>;
