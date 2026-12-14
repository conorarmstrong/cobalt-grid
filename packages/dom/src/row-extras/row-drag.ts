import { freeRowId, rowDropPosition, rowFraction } from '@cobalt-grid/core/internal/lazy';
import { getCellValue, isCellEditable, type CellChangeSource, type CellMutation, type ColumnDef, type ColumnKey, type GridEngine, type GridRow, type GridState, type RowDropPosition, type RowId } from '@cobalt-grid/core';
import { ROW_DRAG_MIME } from './cell-dnd.js';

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
  /** `'inside'` is a drop on a group row or a tree parent, with `rowDragInto`. The grid does not edit the rows then. */
  position: RowDropPosition | 'inside';
}

/** What `onRowsDragEnd` gets when a drag ends and no grid took the rows. */
export interface RowsDragEndParams<T = Record<string, unknown>> {
  rows: GridRow<T>[];
  /** `'none'` when the drag was cancelled or dropped where nothing accepts it */
  dropEffect: 'none' | 'copy' | 'move' | 'link';
  /** The element under the pointer at the end, when there is one */
  target: Element | null;
}

/** The options of row drag that the logic reads */
export interface RowDragOptions<T = Record<string, unknown>> {
  rowDragEntireRow?: boolean;
  rowDragMultiple?: boolean;
  rowDragGroup?: string;
  rowDragMode?: 'move' | 'copy';
  rowDragInto?: boolean;
  canRowDrop?: (params: RowDropParams<T>) => boolean;
  isRowLocked?: (row: GridRow<T>) => boolean;
  onRowsMoved?: (params: RowsMovedParams) => void;
  onRowsReceived?: (params: RowsReceivedParams<T>) => GridRow<T>[] | false | void;
  onRowsDragEnd?: (params: RowsDragEndParams<T>) => void;
}

/** What the drag logic reads from the grid. `live.current` is read again on every event. */
export interface RowDragInput<T> {
  engine: GridEngine<T>;
  stateRef: { current: GridState<T> };
  gridId: string;
  props: RowDragOptions<T>;
  /** The mark of a drag begun in this grid */
  dragRowId: { current: RowId | null };
  setDragOverRowId: (id: RowId | null) => void;
  setAnnouncement: (text: string) => void;
  t: (key: string, vars?: Record<string, unknown>) => string;
  /** Puts the active cell on the row and scrolls to it */
  focusRow: (rowId: RowId) => void;
  /** Asked for each row before it moves. `false` refuses the move. */
  beforeAction?: (params: { action: 'rowMove'; rowId: RowId; targetRowId: RowId }) => boolean | void;
  /** Writes cells as one undo step, through the edit gate */
  commitEdits: (
    edits: { rowId: RowId; colKey: ColumnKey; value: unknown }[],
    label: string,
    confirm?: (mutations: CellMutation[]) => boolean,
    source?: CellChangeSource
  ) => { ok: boolean; mutations: unknown[]; requested?: boolean };
}

export interface RowDrag<T> {
  /** Where the dropped rows would land, for the row indicator */
  dropMark: { id: RowId; position: RowDropPosition | 'inside' } | null;
  canDrag: (row: GridRow<T>) => boolean;
  start: (row: GridRow<T>, e: DragEvent) => void;
  end: (e?: DragEvent) => void;
  over: (e: DragEvent) => void;
  drop: (e: DragEvent) => void;
  /** A drop that did not come from the browser's drag events, as touch makes */
  dropRow: (movedId: RowId, targetId: RowId) => void;
  /** Alt + Shift + Up or Down. Returns true when the key was taken. */
  moveByKey: (direction: -1 | 1) => boolean;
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

const plain = (row: GridRow<unknown>): boolean => row.kind !== 'group' && row.kind !== 'detail' && !row.total;

/**
 * Dragging rows inside a grid and between grids, and the keyboard move. This is a lazy part: it loads when a
 * grid sets `enableRowDrag`. `live` always holds the grid's latest input and `setDropMark` draws the drop line.
 */
export function createRowDrag<T>(
  live: { current: RowDragInput<T> },
  setDropMark: (next: (prev: RowDrag<T>['dropMark']) => RowDrag<T>['dropMark']) => void
): Omit<RowDrag<T>, 'dropMark' | 'canDrag'> {
  const { engine, stateRef } = live.current;

  const positional = () => {
    const p = live.current.props;
    return Boolean(p.rowDragMultiple || p.canRowDrop || p.rowDragGroup || p.rowDragInto);
  };
  const locked = (row: GridRow<T>) => live.current.props.isRowLocked?.(row) === true;
  const canDrag = (row: GridRow<T>) => plain(row) && !locked(row) && !stateRef.current.readOnly;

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

  /** Asks `onBeforeAction` about each row. Any `false` refuses the whole move. */
  const allowed = (ids: RowId[], targetRowId: RowId) => ids.every((rowId) => live.current.beforeAction?.({ action: 'rowMove', rowId, targetRowId }) !== false);

  const rawRows = (ids: RowId[]) => ids.map((id) => engine.getRowById(id)).filter((r): r is GridRow<T> => Boolean(r));

  type Hit = { row: GridRow<T>; position: RowDropPosition | 'inside'; index: number };

  const targetFor = (e: DragEvent): Hit | null => {
    if (!(e.target instanceof Element)) return null;
    const rowEl = e.target.closest<HTMLElement>('[data-ri]');
    if (!rowEl) return null;
    const s = stateRef.current;
    const index = Number(rowEl.dataset.ri);
    const row = s.visibleRows[index];
    if (!row || row.kind === 'detail' || row.total || locked(row)) return null;
    const box = rowEl.getBoundingClientRect();
    const frac = rowFraction(e.clientY - box.top, box.height);
    if (live.current.props.rowDragInto) {
      if (s.grouping.columns.length > 0) return { row, position: 'inside', index };
      if (treeParentColumn(s) && row.kind !== 'group') {
        return { row, position: rowDropPosition(frac, true), index };
      }
    }
    if (!plain(row)) return null;
    return { row, position: rowDropPosition(frac, false), index };
  };

  /** The column that holds a tree row's parent, when the tree is built from a parent field */
  const treeParentColumn = (s: GridState<T>) => {
    const tree = s.treeData;
    if (!tree.enabled || tree.getDataPath || !tree.parentIdField) return undefined;
    return s.columns.find((c) => (c.field ?? c.key) === tree.parentIdField);
  };

  /**
   * What a group's rows hold in the grouped column. A group row carries a label, such as "(Blank)", so the
   * value is read from the first row inside it. A closed group has none shown, and then a blank group is told by its key.
   */
  const groupCellValue = (index: number, group: GridRow<T>, col: ColumnDef<T>): unknown => {
    const rows = stateRef.current.visibleRows;
    const depth = group.depth ?? 0;
    for (let j = index + 1; j < rows.length; j++) {
      const r = rows[j];
      if (r.kind === 'group' && (r.depth ?? 0) <= depth) break;
      if (plain(r)) return getCellValue(r, col);
    }
    return /(^|::|=)\(Blank\)(#\d+)?$/.test(group.groupKey ?? '') ? null : group.groupValue;
  };

  /** The cell edits that put rows into the group or under the parent. Null when the drop cannot happen. */
  const planInto = (ids: RowId[], hit: Hit): { rowId: RowId; colKey: ColumnKey; value: unknown }[] | null => {
    const s = stateRef.current;
    const rows = rawRows(ids);
    const edits: { rowId: RowId; colKey: ColumnKey; value: unknown }[] = [];
    const norm = (v: unknown) => (v === undefined || v === null || v === '' ? null : v);
    if (s.grouping.columns.length > 0) {
      const want = new Map<ColumnKey, unknown>();
      if (hit.row.kind === 'group') {
        let need = hit.row.depth ?? 0;
        for (let i = hit.index; i >= 0 && need >= 0; i--) {
          const r = s.visibleRows[i];
          if (r.kind === 'group' && !r.total && r.depth === need && r.groupField !== undefined) {
            const col = s.columns.find((c) => c.key === r.groupField);
            // A group made by a function of the value has no one value to write
            if (!col || col.groupBy) return null;
            want.set(r.groupField, groupCellValue(i, r, col));
            need--;
          }
        }
      } else {
        for (const key of s.grouping.columns) {
          const col = s.columns.find((c) => c.key === key);
          if (col) want.set(key, getCellValue(hit.row, col));
        }
      }
      for (const row of rows) {
        for (const [key, value] of want) {
          const col = s.columns.find((c) => c.key === key);
          if (!col) continue;
          if (norm(getCellValue(row, col)) === norm(value)) continue;
          if (!isCellEditable(col, row, s.treeData, s.readOnly)) return null;
          edits.push({ rowId: row.id, colKey: key, value: norm(value) });
        }
      }
      return edits;
    }
    const col = treeParentColumn(s);
    if (!col) return null;
    const value = s.treeData.idField ? (hit.row.data as Record<string, unknown>)[s.treeData.idField] : hit.row.id;
    // A row cannot go under itself or one of its own children
    const mine = new Set(ids);
    for (let cur: GridRow<T> | undefined = hit.row, n = 0; cur && n < 10_000; n++) {
      if (mine.has(cur.id)) return null;
      cur = cur.parentId !== undefined && cur.parentId !== null ? engine.getRowById(cur.parentId) : undefined;
    }
    for (const row of rows) {
      if (norm(getCellValue(row, col)) === norm(value)) continue;
      if (!isCellEditable(col, row, s.treeData, s.readOnly)) return null;
      edits.push({ rowId: row.id, colKey: col.key, value });
    }
    return edits;
  };

  /** Puts rows into a group or under a tree parent. False when refused. */
  const moveInto = (ids: RowId[], hit: Hit): boolean => {
    const p = live.current.props;
    if (engine.isServerSide() || ids.includes(hit.row.id)) return false;
    const rows = rawRows(ids);
    if (rows.length === 0 || rows.some((r) => locked(r))) return false;
    if (p.canRowDrop && p.canRowDrop({ rows, rowIds: ids, targetRowId: hit.row.id, position: 'inside' }) === false) return false;
    const edits = planInto(ids, hit);
    if (!edits) return false;
    if (!allowed(ids, hit.row.id)) return false;
    if (edits.length > 0) {
      const res = live.current.commitEdits(edits, 'Move Rows', (done) => done.length === edits.length, 'drag');
      // In request mode nothing is written here, and the app was asked
      if (!res.ok || (res.mutations.length === 0 && !res.requested)) return false;
    }
    live.current.props.onRowsMoved?.({ rowIds: ids, targetRowId: hit.row.id, position: 'inside' });
    return true;
  };

  const finishLocal = (ids: RowId[], targetId: RowId, position: RowDropPosition) => {
    const { onRowsMoved } = live.current.props;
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
    const all = positional() || source === 'key';
    if (!allowed(all ? ids : ids.slice(0, 1), targetId)) return false;
    const ok = all ? engine.moveRows(ids, targetId, position, source) : engine.moveRow(ids[0], targetId, source);
    if (ok) finishLocal(ids, targetId, position);
    return ok;
  };

  const receive = (a: ActiveDrag, target: Hit | null, copy: boolean): boolean => {
    const p = live.current.props;
    if (engine.isServerSide()) return false;
    const mode = copy || a.mode === 'copy' ? 'copy' : 'move';
    const position: RowDropPosition | 'inside' = target ? target.position : 'after';
    const from = a.rows.map((r) => ({ ...(r as GridRow<T>), data: { ...(r.data as object) } as T }));
    let rows = from;
    if (p.onRowsReceived) {
      const res = p.onRowsReceived({ rows: from, sourceGridId: a.gridId, mode, targetRowId: target?.row.id ?? null, position });
      if (res === false) return false;
      // An inside drop makes no cell edits of its own, so the handler must return the edited rows, or [] after handling it
      if (position === 'inside' && !Array.isArray(res)) return false;
      if (Array.isArray(res)) {
        rows = res;
        // [] means the app handled the drop and moves the data itself: nothing is added, and the source removes nothing
        if (res.length === 0) {
          a.taken = 'copy';
          return true;
        }
      }
    }
    const taken = new Set<RowId>();
    const entries: Array<{ row: GridRow<T>; index: number }> = [];
    const raw = engine.getState().rawRows;
    // A group row is not stored, so a drop on one adds the rows at the end
    const at = target ? raw.findIndex((r) => r.id === target.row.id) : -1;
    const base = at < 0 ? raw.length : at + (position === 'before' ? 0 : 1);
    for (const row of rows) {
      const id = freeRowId(row.id, { has: (x) => taken.has(x) || Boolean(engine.getRowById(x)) });
      taken.add(id);
      entries.push({ row: id === row.id ? row : { ...row, id }, index: base + entries.length });
    }
    if (entries.length > 0) engine.insertRows(entries, 'drag');
    a.taken = mode;
    return true;
  };

  /**
   * Where rows from another grid would land: `null` target is below the last row. Refused (`false`) when the pointer is
   * on a row that cannot take them, when `canRowDrop` says no, or on a group or parent without `onRowsReceived`. The cell
   * edits of such a drop belong to the rows' new owner, so the app makes them, and the drop is reported as `'inside'`.
   */
  const receiveTarget = (a: ActiveDrag, e: DragEvent): { target: Hit | null } | false => {
    const onRow = e.target instanceof Element && e.target.closest('[data-ri]') !== null;
    const target = targetFor(e);
    const p = live.current.props;
    if ((onRow && !target) || (target?.position === 'inside' && !p.onRowsReceived)) return false;
    if (p.canRowDrop) {
      const last = engine.getState().rawRows[engine.getState().rawRows.length - 1];
      const where = target ? { id: target.row.id, position: target.position } : last ? { id: last.id, position: 'after' as const } : null;
      if (where && p.canRowDrop({ rows: a.rows as GridRow<T>[], rowIds: a.rowIds, targetRowId: where.id, position: where.position }) === false) return false;
    }
    return { target };
  };

  const foreign = (): ActiveDrag | null => {
    const group = live.current.props.rowDragGroup;
    return active && !stateRef.current.readOnly && group !== undefined && active.group === group && active.gridId !== live.current.gridId ? active : null;
  };

  const drag: Omit<RowDrag<T>, 'dropMark' | 'canDrag'> = {
    start(row, e) {
      const { gridId, dragRowId } = live.current;
      const rows = carried(row);
      const ids = rows.map((r) => r.id);
      const p = live.current.props;
      const mode = p.rowDragMode === 'copy' ? 'copy' : 'move';
      dragRowId.current = row.id;
      active = { gridId, group: p.rowDragGroup, rowIds: ids, rows: rawRows(ids) as GridRow<unknown>[], mode, taken: null };
      const t = e.dataTransfer;
      if (!t) return;
      t.effectAllowed = mode === 'copy' || engine.isServerSide() ? 'copy' : p.rowDragGroup ? 'copyMove' : 'move';
      t.setData('text/plain', ids.map(String).join('\n'));
      t.setData(ROW_DRAG_MIME, '1');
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
          dropEffect: e.dataTransfer?.dropEffect ?? 'none',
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
      const where = receiveTarget(a, e);
      if (!where) {
        mark(null);
        return;
      }
      e.preventDefault();
      // Ctrl, or Option on a Mac, copies. A browser may pick copy or move for itself, so say which.
      if (e.dataTransfer) e.dataTransfer.dropEffect = a.mode === 'copy' || e.ctrlKey || e.altKey ? 'copy' : 'move';
      const { target } = where;
      mark(target ? { id: target.row.id, position: target.position } : null);
    },
    drop(e) {
      const { dragRowId, setDragOverRowId } = live.current;
      if (dragRowId.current !== null && active) {
        e.preventDefault();
        const target = targetFor(e);
        const ids = active.rowIds;
        if (target && !ids.includes(target.row.id)) {
          const done = target.position === 'inside' ? moveInto(ids, target) : moveLocal(ids, target.row.id, target.position, 'drag');
          if (done) active.taken = 'copy';
        }
        // A move inside this grid is finished here. The mark stops the end handler removing rows.
        dragRowId.current = null;
        setDragOverRowId(null);
        mark(null);
        return;
      }
      const a = foreign();
      if (!a) return;
      e.preventDefault();
      const where = receiveTarget(a, e);
      if (where) receive(a, where.target, e.ctrlKey || e.altKey);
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
      if (!row || !plain(row) || s.readOnly) return false;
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
      // One pass, since a large selection would make an indexOf per row a stall and a spread a RangeError
      let first = -1;
      let last = -1;
      for (let j = 0; j < s.visibleRows.length; j++) {
        if (!ids.has(s.visibleRows[j].id)) continue;
        if (first < 0) first = j;
        last = j;
      }
      if (first < 0) return true;
      let i = direction < 0 ? first - 1 : last + 1;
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

