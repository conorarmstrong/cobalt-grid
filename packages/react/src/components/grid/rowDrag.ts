import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { GridEngine, GridRow, GridState, RowDropPosition, RowId } from '@cobalt-grid/core';
import type { UseCobaltGridResult } from '../../hooks/useCobaltGrid.js';
import type { Translate } from './locale.js';
import type { BeforeActionHandler } from './beforeAction.js';
import { rowDragPart } from '../lazyParts.js';
import type { CobaltGridRowExtrasProps } from './rowExtrasProps.js';

/** What `canRowDrop` is asked about a drop. */
export interface RowDropParams<T = Record<string, unknown>> {
  /** The rows being dragged, in grid order */
  rows: GridRow<T>[];
  rowIds: RowId[];
  targetRowId: RowId;
  /** `'inside'` is a drop on a group row or a tree parent, with `rowDragInto` */
  position: RowDropPosition | 'inside';
}

/** What `onRowsMoved` reports after rows are dropped in this grid. */
export interface RowsMovedParams {
  rowIds: RowId[];
  targetRowId: RowId;
  position: RowDropPosition | 'inside';
}

/** What `onRowsReceived` gets when rows are dropped from another grid. */
export interface RowsReceivedParams<T = Record<string, unknown>> {
  rows: GridRow<T>[];
  sourceGridId: string;
  mode: 'move' | 'copy';
  /** The row they are dropped on, or null when dropped below the last row */
  targetRowId: RowId | null;
  position: RowDropPosition;
}

/** What `onRowsDragEnd` gets when a drag ends and no grid took the rows. */
export interface RowsDragEndParams<T = Record<string, unknown>> {
  rows: GridRow<T>[];
  /** `'none'` when the drag was cancelled or dropped where nothing accepts it */
  dropEffect: 'none' | 'copy' | 'move' | 'link';
  /** The element under the pointer at the end, when there is one */
  target: Element | null;
}

export interface CobaltGridRowDragProps<T = Record<string, unknown>> {
  /** Drag a row by any part of it. Needs `enableRowDrag`. Dragging then replaces selecting cells with the mouse. */
  rowDragEntireRow?: boolean;
  /** Dragging a selected row drags every selected row. Needs `enableRowDrag`. */
  rowDragMultiple?: boolean;
  /** Grids with the same group name can swap rows by drag and drop. Needs `enableRowDrag` on the grid the rows start in. */
  rowDragGroup?: string;
  /** `'copy'` makes a drag to another grid a copy. Otherwise the rows move, and Ctrl (Option on Mac) copies. */
  rowDragMode?: 'move' | 'copy';
  /**
   * Dropping on a group row, or on a row in another group, sets the grouped columns of the dragged
   * rows to that group's values. In a tree with `parentIdField`, dropping on the middle of a row
   * puts the dragged rows under it, and the top or bottom quarter moves them next to it. The changes
   * are cell edits: they go through `onBeforeCellChange` and are one undo step. Needs `enableRowDrag`.
   */
  rowDragInto?: boolean;
  /** Say where rows may drop. Return `false` to refuse. Dropped rows land before or after the target row. */
  canRowDrop?: (params: RowDropParams<T>) => boolean;
  /** Return `true` for a row that cannot be dragged, moved by key or dropped on */
  isRowLocked?: (row: GridRow<T>) => boolean;
  /** Fired after rows are moved inside this grid by a drag or the keyboard */
  onRowsMoved?: (params: RowsMovedParams) => void;
  /** Called when rows are dropped here from another grid. Return other rows to add them instead, or `false` to refuse. */
  onRowsReceived?: (params: RowsReceivedParams<T>) => GridRow<T>[] | false | void;
  /** Fired when a drag of rows ends and no grid took them, for dropping rows on your own target */
  onRowsDragEnd?: (params: RowsDragEndParams<T>) => void;
}

export interface RowDragInput<T> {
  engine: GridEngine<T>;
  stateRef: React.MutableRefObject<GridState<T>>;
  gridId: string;
  props: CobaltGridRowDragProps<T> & { enableRowDrag?: boolean; enableRowActions?: boolean };
  /** The mark of a drag begun in this grid. Touch input reads it too. */
  dragRowId: React.MutableRefObject<RowId | null>;
  setDragOverRowId: (id: RowId | null) => void;
  setAnnouncement: (text: string) => void;
  t: Translate;
  /** Puts the active cell on the row and scrolls to it */
  focusRow: (rowId: RowId) => void;
  /** Asked for each row before it moves. `false` refuses the move. */
  beforeAction?: BeforeActionHandler;
  /** Writes cells as one undo step, through the edit gate */
  commitEdits: UseCobaltGridResult<T>['commitCellEdits'];
}

export interface RowDrag<T> {
  /** Where the dropped rows would land, for the row indicator */
  dropMark: { id: RowId; position: RowDropPosition | 'inside' } | null;
  canDrag: (row: GridRow<T>) => boolean;
  start: (row: GridRow<T>, e: React.DragEvent) => void;
  end: (e?: React.DragEvent) => void;
  over: (e: React.DragEvent) => void;
  drop: (e: React.DragEvent) => void;
  /** A drop that did not come from the browser's drag events, as touch makes */
  dropRow: (movedId: RowId, targetId: RowId) => void;
  /** Alt + Shift + Up or Down. Returns true when the key was taken. */
  moveByKey: (direction: -1 | 1) => boolean;
}

const plain = (row: GridRow<unknown>): boolean => row.kind !== 'group' && row.kind !== 'detail' && !row.total;

/**
 * The code behind row dragging, row actions and the pieces around the rows, once it has loaded. It
 * loads when a prop of one of them is set, so a grid that uses none never loads it.
 */
export function wantsRowPart<T>(p: CobaltGridRowExtrasProps<T> & { enableRowDrag?: boolean }): boolean {
  return Boolean(p.enableRowDrag || p.enableRowActions || p.frozenRows || p.stickyGroupRows || p.stickyGroupTotals || p.enableCellDragOut || p.animateRows || p.animateColumns || p.enableCellDrop || p.rowCaption || p.onLoadMore || p.draftRow || p.indexBar || p.onAddColumn || p.endPanel || p.overscrollX || p.overscrollY);
}

export function useRowPart<T>(p: CobaltGridRowExtrasProps<T> & { enableRowDrag?: boolean }) {
  const wanted = wantsRowPart(p);
  useEffect(() => {
    if (wanted) rowDragPart.request();
  }, [wanted]);
  return useSyncExternalStore(rowDragPart.subscribe, rowDragPart.get, () => undefined);
}

/** Row dragging. The work is in the row part. */
export function useRowDrag<T>(input: RowDragInput<T>, part: ReturnType<typeof useRowPart>): RowDrag<T> {
  const [dropMark, setDropMark] = useState<RowDrag<T>['dropMark']>(null);
  const live = useRef(input);
  live.current = input;
  const handlers = useMemo(() => (part ? part.createRowDrag<T>(live, setDropMark) : null), [part]);
  // Rows keep the functions they were drawn with, so these read the handlers when they run
  const now = useRef(handlers);
  now.current = handlers;
  return {
    dropMark,
    canDrag: (row) => plain(row) && live.current.props.isRowLocked?.(row) !== true && !live.current.stateRef.current.readOnly,
    start: (row, e) => now.current?.start(row, e),
    end: (e) => now.current?.end(e),
    over: (e) => now.current?.over(e),
    drop: (e) => now.current?.drop(e),
    dropRow: (a, b) => now.current?.dropRow(a, b),
    moveByKey: (d) => now.current?.moveByKey(d) ?? false,
  };
}
