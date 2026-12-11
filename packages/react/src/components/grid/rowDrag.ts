import { useRef, useState } from 'react';
import { freeRowId } from '@cobalt-grid/core/internal';
import type { GridEngine, GridRow, GridState, RowDropPosition, RowId } from '@cobalt-grid/core';
import type { Translate } from './locale.js';

const MIME = 'application/x-cobalt-rows';

/** What `canRowDrop` is asked about a drop. */
export interface RowDropParams<T = Record<string, unknown>> {
  /** The rows being dragged, in grid order */
  rows: GridRow<T>[];
  rowIds: RowId[];
  targetRowId: RowId;
  position: RowDropPosition;
}

/** What `onRowsMoved` reports after rows are dropped in this grid. */
export interface RowsMovedParams {
  rowIds: RowId[];
  targetRowId: RowId;
  position: RowDropPosition;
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

interface ActiveDrag {
  gridId: string;
  group: string | undefined;
  rowIds: RowId[];
  rows: GridRow<unknown>[];
  mode: 'move' | 'copy';
  /** Set by the grid that took the rows */
  taken: 'move' | 'copy' | null;
}

// One drag at a time in a page. Another grid reads it to see what is being dragged.
let active: ActiveDrag | null = null;

export interface RowDragInput<T> {
  engine: GridEngine<T>;
  stateRef: React.MutableRefObject<GridState<T>>;
  gridId: string;
  props: CobaltGridRowDragProps<T> & { enableRowDrag?: boolean; onRowMoved?: (moved: RowId, target: RowId) => void };
  /** The mark of a drag begun in this grid. Touch input reads it too. */
  dragRowId: React.MutableRefObject<RowId | null>;
  setDragOverRowId: (id: RowId | null) => void;
  setAnnouncement: (text: string) => void;
  t: Translate;
  /** Puts the active cell on the row and scrolls to it */
  focusRow: (rowId: RowId) => void;
}

export interface RowDrag<T> {
  /** Where the dropped rows would land, for the row indicator */
  dropMark: { id: RowId; position: RowDropPosition } | null;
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

/** Dragging rows inside a grid and between grids, and the keyboard move. */
export function useRowDrag<T>(input: RowDragInput<T>): RowDrag<T> {
  const { engine, stateRef } = input;
  const [dropMark, setDropMark] = useState<RowDrag<T>['dropMark']>(null);
  const live = useRef(input);
  live.current = input;

  const positional = () => {
    const p = live.current.props;
    return Boolean(p.rowDragMultiple || p.canRowDrop || p.rowDragGroup);
  };
  const locked = (row: GridRow<T>) => live.current.props.isRowLocked?.(row) === true;
  const canDrag = (row: GridRow<T>) => plain(row) && !locked(row);

  const mark = (next: RowDrag<T>['dropMark']) => {
    setDropMark((prev) => (prev?.id === next?.id && prev?.position === next?.position ? prev : next));
  };

  /** The rows a drag from `row` carries */
  const carried = (row: GridRow<T>): GridRow<T>[] => {
    const s = stateRef.current;
    if (!live.current.props.rowDragMultiple || !s.selectedRowIds.has(row.id)) return [row];
    const out: GridRow<T>[] = [];
    for (const r of s.visibleRows) if (s.selectedRowIds.has(r.id) && canDrag(r)) out.push(r);
    return out.length > 0 ? out : [row];
  };

  const rawRows = (ids: RowId[]) => ids.map((id) => engine.getRowById(id)).filter((r): r is GridRow<T> => Boolean(r));

  const targetFor = (e: React.DragEvent): { row: GridRow<T>; position: RowDropPosition } | null => {
    if (!(e.target instanceof Element)) return null;
    const rowEl = e.target.closest<HTMLElement>('[data-ri]');
    if (!rowEl) return null;
    const row = stateRef.current.visibleRows[Number(rowEl.dataset.ri)];
    if (!row || !plain(row) || locked(row)) return null;
    const box = rowEl.getBoundingClientRect();
    return { row, position: e.clientY < box.top + box.height / 2 ? 'before' : 'after' };
  };

  const finishLocal = (ids: RowId[], targetId: RowId, position: RowDropPosition) => {
    const { onRowMoved, onRowsMoved } = live.current.props;
    if (ids.length === 1) onRowMoved?.(ids[0], targetId);
    onRowsMoved?.({ rowIds: ids, targetRowId: targetId, position });
  };

  /** Moves rows inside this grid. False when a rule or the data refuses. */
  const moveLocal = (ids: RowId[], targetId: RowId, position: RowDropPosition, source: string): boolean => {
    const p = live.current.props;
    if (engine.isServerSide() || ids.includes(targetId)) return false;
    const rows = rawRows(ids);
    if (rows.length === 0 || rows.some((r) => locked(r))) return false;
    const target = engine.getRowById(targetId);
    if (!target || locked(target)) return false;
    if (p.canRowDrop && p.canRowDrop({ rows, rowIds: ids, targetRowId: targetId, position }) === false) return false;
    const ok = positional() || source === 'key' ? engine.moveRows(ids, targetId, position, source) : engine.moveRow(ids[0], targetId, source);
    if (ok) finishLocal(ids, targetId, position);
    return ok;
  };

  const receive = (a: ActiveDrag, target: { row: GridRow<T>; position: RowDropPosition } | null, copy: boolean): boolean => {
    const p = live.current.props;
    if (engine.isServerSide()) return false;
    const mode = copy || a.mode === 'copy' ? 'copy' : 'move';
    const position = target?.position ?? 'after';
    const from = a.rows.map((r) => ({ ...(r as GridRow<T>), data: { ...(r.data as object) } as T }));
    let rows = from;
    if (p.onRowsReceived) {
      const res = p.onRowsReceived({ rows: from, sourceGridId: a.gridId, mode, targetRowId: target?.row.id ?? null, position });
      if (res === false) return false;
      if (Array.isArray(res)) rows = res;
    }
    const taken = new Set<RowId>();
    const entries: Array<{ row: GridRow<T>; index: number }> = [];
    const raw = engine.getState().rawRows;
    const base = target ? raw.findIndex((r) => r.id === target.row.id) + (position === 'after' ? 1 : 0) : raw.length;
    for (const row of rows) {
      const id = freeRowId(row.id, { has: (x) => taken.has(x) || Boolean(engine.getRowById(x)) });
      taken.add(id);
      entries.push({ row: id === row.id ? row : { ...row, id }, index: base + entries.length });
    }
    if (entries.length > 0) engine.insertRows(entries, 'drag');
    a.taken = mode;
    return true;
  };

  const foreign = (): ActiveDrag | null => {
    const group = live.current.props.rowDragGroup;
    return active && group !== undefined && active.group === group && active.gridId !== live.current.gridId ? active : null;
  };

  const drag: RowDrag<T> = {
    dropMark,
    canDrag,
    start(row, e) {
      const { gridId, dragRowId } = live.current;
      const rows = carried(row);
      const ids = rows.map((r) => r.id);
      const p = live.current.props;
      const mode = p.rowDragMode === 'copy' ? 'copy' : 'move';
      dragRowId.current = row.id;
      active = { gridId, group: p.rowDragGroup, rowIds: ids, rows: rawRows(ids) as GridRow<unknown>[], mode, taken: null };
      const t = e.dataTransfer;
      t.effectAllowed = mode === 'copy' || engine.isServerSide() ? 'copy' : p.rowDragGroup ? 'copyMove' : 'move';
      t.setData('text/plain', ids.map(String).join('\n'));
      try {
        t.setData(MIME, JSON.stringify({ gridId, ids, rows: active.rows.map((r) => r.data) }));
      } catch {
        // Data that cannot be written as JSON still drags inside the page
      }
    },
    end(e) {
      const { dragRowId, setDragOverRowId } = live.current;
      const a = active;
      active = null;
      dragRowId.current = null;
      setDragOverRowId(null);
      mark(null);
      if (!a || !e) return;
      if (a.taken === 'move') {
        engine.removeRows(a.rowIds, 'drag');
      } else if (a.taken === null && live.current.props.onRowsDragEnd) {
        const target = typeof document !== 'undefined' && typeof document.elementFromPoint === 'function' ? document.elementFromPoint(e.clientX, e.clientY) : null;
        live.current.props.onRowsDragEnd({
          rows: a.rows as GridRow<T>[],
          dropEffect: e.dataTransfer.dropEffect,
          target: target && !target.closest('.cg-body') ? target : null,
        });
      }
    },
    over(e) {
      const { dragRowId, setDragOverRowId } = live.current;
      if (dragRowId.current !== null && active) {
        const target = targetFor(e);
        if (!target || engine.isServerSide() || active.rowIds.includes(target.row.id)) return;
        const p = live.current.props;
        if (p.canRowDrop && p.canRowDrop({ rows: rawRows(active.rowIds), rowIds: active.rowIds, targetRowId: target.row.id, position: target.position }) === false) return;
        e.preventDefault();
        if (positional()) mark({ id: target.row.id, position: target.position });
        else setDragOverRowId(target.row.id);
        return;
      }
      const a = foreign();
      if (!a || engine.isServerSide()) return;
      e.preventDefault();
      if (a.mode === 'copy') e.dataTransfer.dropEffect = 'copy';
      const target = targetFor(e);
      mark(target ? { id: target.row.id, position: target.position } : null);
    },
    drop(e) {
      const { dragRowId, setDragOverRowId } = live.current;
      if (dragRowId.current !== null && active) {
        e.preventDefault();
        const target = targetFor(e);
        const ids = active.rowIds;
        if (target && !ids.includes(target.row.id) && moveLocal(ids, target.row.id, target.position, 'drag')) active.taken = 'copy';
        // A move inside this grid is finished here. The mark stops the end handler removing rows.
        dragRowId.current = null;
        setDragOverRowId(null);
        mark(null);
        return;
      }
      const a = foreign();
      if (!a) return;
      e.preventDefault();
      receive(a, targetFor(e), e.dataTransfer.dropEffect === 'copy');
      mark(null);
    },
    dropRow(movedId, targetId) {
      const row = engine.getRowById(movedId);
      if (!row) return;
      const ids = carried(row).map((r) => r.id);
      const from = engine.getState().rawRows;
      const down = from.findIndex((r) => r.id === movedId) < from.findIndex((r) => r.id === targetId);
      moveLocal(ids, targetId, down ? 'after' : 'before', 'drag');
    },
    moveByKey(direction) {
      const { setAnnouncement, t, focusRow } = live.current;
      const s = stateRef.current;
      const at = s.activeCell;
      const row = at ? s.visibleRows[at.rowIndex] : undefined;
      if (!row || !plain(row)) return false;
      if (engine.isServerSide()) {
        setAnnouncement(t('announceRowsNotMoved'));
        return true;
      }
      const rows = locked(row) ? [] : carried(row);
      if (rows.length === 0) {
        setAnnouncement(t('announceRowsNotMoved'));
        return true;
      }
      const ids = new Set(rows.map((r) => r.id));
      const index = rows.map((r) => s.visibleRows.indexOf(r)).filter((i) => i >= 0);
      let i = direction < 0 ? Math.min(...index) - 1 : Math.max(...index) + 1;
      while (s.visibleRows[i] && (ids.has(s.visibleRows[i].id) || !plain(s.visibleRows[i]) || locked(s.visibleRows[i]))) i += direction;
      const target = s.visibleRows[i];
      if (!target) return true;
      const list = rows.map((r) => r.id);
      if (moveLocal(list, target.id, direction < 0 ? 'before' : 'after', 'key')) {
        focusRow(row.id);
        const now = stateRef.current.visibleRows.findIndex((r) => r.id === row.id);
        setAnnouncement(
          list.length > 1
            ? t('announceRowsMoved', { count: list.length, pos: now + 1 })
            : t('announceRowMoved', { pos: now + 1, total: stateRef.current.visibleRows.length })
        );
      } else {
        setAnnouncement(t('announceRowsNotMoved'));
      }
      return true;
    },
  };
  return drag;
}
