import type { ColumnKey, GridRow, RowId } from './types.js';

// ==================== UNDO / REDO HISTORY MANAGER ====================

export interface CellMutation {
  rowId: RowId;
  colKey: ColumnKey;
  before: unknown;
  after: unknown;
}

/**
 * One row lifecycle change inside a history step. `index` is a position in
 * `rawRows`: for adds it is after the change, for removes it is before it.
 * `prev` and `next` are the keys of the nearest rows beside it that were not part of the same
 * change, when it was made. `null` means it was at that edge. Undo and redo put the row back
 * beside whichever of them is still there, and use `index` when neither is.
 */
export type RowChange =
  // Rows keep the grid's own row type; history does not know it
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  | { kind: 'add'; row: GridRow<any>; index: number; prev?: RowId | null; next?: RowId | null }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  | { kind: 'remove'; row: GridRow<any>; index: number; prev?: RowId | null; next?: RowId | null }
  | { kind: 'move'; rowId: RowId; fromIndex: number; toIndex: number };

/** The two halves of a step that changes something other than cells and rows. */
export interface HistoryAction {
  undo: () => void;
  redo: () => void;
}

export interface HistoryEntry {
  id: string;
  label: string;
  timestamp: number;
  mutations: CellMutation[];
  /** Row adds, removes and moves in this step. Absent for a plain cell edit. */
  rowChanges?: RowChange[];
  /** A step made by code outside the engine, such as merging cells. Undo runs `undo`, redo runs `redo`. */
  action?: HistoryAction;
  /** Taken from `GridEngine.trackExternalChanges` when the step was recorded or last run. */
  stamp?: number;
  /** Set by `undo` and `redo` on the mutations they left out because a cell was stale. */
  dropped?: CellMutation[];
}

/**
 * Where to put the rows of an undo or redo back. Each goes beside the row it had before, or the row
 * it had after, whichever is still in `rawRows`, and at its old index when neither is. Rows that
 * shared a place keep their order. The `index` of each result is a position after every row is in,
 * which is what `GridEngine.insertRows` takes.
 */
export function placeRows<T>(
  rawRows: ReadonlyArray<GridRow<T>>,
  changes: ReadonlyArray<Extract<RowChange, { kind: 'add' | 'remove' }>>
): Array<{ row: GridRow<T>; index: number }> {
  const order: RowId[] = rawRows.map((r) => r.id);
  const sorted = changes.slice().sort((a, b) => a.index - b.index);
  let last: (typeof sorted)[number] | null = null;
  for (const c of sorted) {
    let at: number;
    if (last && c.prev !== undefined && last.prev === c.prev && last.next === c.next) {
      at = order.indexOf(last.row.id) + 1;
    } else {
      const p = c.prev == null ? -1 : order.indexOf(c.prev);
      const n = c.next == null ? -1 : order.indexOf(c.next);
      if (p >= 0) at = p + 1;
      else if (n >= 0) at = n;
      else at = c.index < 0 || c.index > order.length ? order.length : c.index;
    }
    order.splice(at, 0, c.row.id);
    last = c;
  }
  const final = new Map(order.map((id, i) => [id, i]));
  return sorted.map((c) => ({ row: c.row as GridRow<T>, index: final.get(c.row.id) as number }));
}

/** Says whether a step's cell was changed by someone else since the step was recorded. */
export type StaleCheck = (mutation: CellMutation, entry: HistoryEntry) => boolean;

/** Payload delivered to `onUndo` and `onRedo` listeners. */
export interface HistoryEvent {
  /** Whether this operation was an `'undo'` or `'redo'`. */
  direction: 'undo' | 'redo';
  /** The history entry that was undone or redone. */
  entry: HistoryEntry;
  /** `true` when the entry is a custom action pushed via `pushAction` / `pushUndoAction`. */
  isAction: boolean;
  /** Number of entries remaining on the undo stack after this operation. */
  undoCount: number;
  /** Number of entries remaining on the redo stack after this operation. */
  redoCount: number;
}

export type HistoryEventListener = (event: HistoryEvent) => void;

export class HistoryManager {
  #undoStack: HistoryEntry[] = [];
  #redoStack: HistoryEntry[] = [];
  #undoListeners = new Set<HistoryEventListener>();
  #redoListeners = new Set<HistoryEventListener>();
  #maxDepth: number;
  #onChange?: () => void;

  #seq = 0;

  /** `onChange` runs when undo or redo changes the stacks without a step to apply, or a step is put back. */
  constructor(maxDepth = 100, onChange?: () => void) {
    this.#onChange = onChange;
    this.#maxDepth = Number.isFinite(maxDepth) ? Math.max(1, Math.floor(maxDepth)) : 100;
  }

  public push(label: string, mutations: CellMutation[]): HistoryEntry | null {
    if (mutations.length === 0) return null;
    const entry: HistoryEntry = {
      id: `hist-${Date.now()}-${++this.#seq}-${Math.random().toString(36).slice(2, 7)}`,
      label,
      timestamp: Date.now(),
      // Copied so later edits to the caller's array cannot corrupt undo history.
      mutations: mutations.map((m) => ({ ...m })),
    };
    this.#undoStack.push(entry);
    if (this.#undoStack.length > this.#maxDepth) {
      this.#undoStack.shift();
    }
    this.#redoStack = [];
    return entry;
  }

  /** Push a step that holds row adds, removes or moves, with any cell edits that go with them. */
  public pushRows(
    label: string,
    rowChanges: RowChange[],
    mutations: CellMutation[] = []
  ): HistoryEntry | null {
    if (rowChanges.length === 0) return null;
    const entry: HistoryEntry = {
      id: `hist-${Date.now()}-${++this.#seq}-${Math.random().toString(36).slice(2, 7)}`,
      label,
      timestamp: Date.now(),
      mutations: mutations.map((m) => ({ ...m })),
      rowChanges: rowChanges.map((c) => ({ ...c })),
    };
    this.#undoStack.push(entry);
    if (this.#undoStack.length > this.#maxDepth) {
      this.#undoStack.shift();
    }
    this.#redoStack = [];
    return entry;
  }

  /** Push a step that is not about cells or rows. Undo calls `action.undo`, redo calls `action.redo`. */
  public pushAction(label: string, action: HistoryAction): HistoryEntry {
    const entry: HistoryEntry = {
      id: `hist-${Date.now()}-${++this.#seq}-${Math.random().toString(36).slice(2, 7)}`,
      label,
      timestamp: Date.now(),
      mutations: [],
      action,
    };
    this.#undoStack.push(entry);
    if (this.#undoStack.length > this.#maxDepth) {
      this.#undoStack.shift();
    }
    this.#redoStack = [];
    return entry;
  }

  public canUndo(): boolean {
    return this.#undoStack.length > 0;
  }

  public canRedo(): boolean {
    return this.#redoStack.length > 0;
  }

  /** Subscribe to undo events. Returns an unsubscribe function. */
  public onUndo(listener: HistoryEventListener): () => void {
    this.#undoListeners.add(listener);
    return () => {
      this.#undoListeners.delete(listener);
    };
  }

  /** Subscribe to redo events. Returns an unsubscribe function. */
  public onRedo(listener: HistoryEventListener): () => void {
    this.#redoListeners.add(listener);
    return () => {
      this.#redoListeners.delete(listener);
    };
  }

  /**
   * Take the latest step. With `isStale`, mutations it flags are left out of the step and
   * listed in `dropped`. A step left with nothing to do is dropped and not offered for redo.
   * With `deferEvent`, listeners are not told: the caller applies the step, then calls
   * `emitApplied`, so listeners only hear of steps that went through.
   */
  public undo(isStale?: StaleCheck, deferEvent = false): HistoryEntry | null {
    const entry = this.#undoStack.pop();
    if (!entry) return null;
    if (this.#dropStale(entry, isStale)) {
      this.#onChange?.();
      return entry;
    }
    this.#redoStack.push(entry);
    if (!deferEvent) this.#emit('undo', entry);
    return entry;
  }

  /**
   * As `undo`, in the other direction. With `deferEvent`, listeners are not told: the caller
   * applies the step, then calls `emitApplied`, so listeners only hear of steps that went through.
   */
  public redo(isStale?: StaleCheck, deferEvent = false): HistoryEntry | null {
    const entry = this.#redoStack.pop();
    if (!entry) return null;
    if (this.#dropStale(entry, isStale)) {
      this.#onChange?.();
      return entry;
    }
    this.#undoStack.push(entry);
    if (!deferEvent) this.#emit('redo', entry);
    return entry;
  }

  /** Tell `onUndo` or `onRedo` listeners a step taken with `deferEvent` has been applied. */
  public emitApplied(direction: 'undo' | 'redo', entry: HistoryEntry): void {
    this.#emit(direction, entry);
  }

  /** Put an undone step back on the undo stack, for when applying it failed. */
  public cancelUndo(entry: HistoryEntry): void {
    const i = this.#redoStack.lastIndexOf(entry);
    if (i >= 0) this.#redoStack.splice(i, 1);
    this.#undoStack.push(entry);
    this.#onChange?.();
  }

  /** Put a redone step back on the redo stack, for when applying it failed. */
  public cancelRedo(entry: HistoryEntry): void {
    const i = this.#undoStack.lastIndexOf(entry);
    if (i >= 0) this.#undoStack.splice(i, 1);
    this.#redoStack.push(entry);
    this.#onChange?.();
  }

  #emit(direction: 'undo' | 'redo', entry: HistoryEntry): void {
    const listeners = direction === 'undo' ? this.#undoListeners : this.#redoListeners;
    if (listeners.size === 0) return;
    const event: HistoryEvent = {
      direction,
      entry,
      isAction: Boolean(entry.action),
      undoCount: this.#undoStack.length,
      redoCount: this.#redoStack.length,
    };
    let failure: unknown;
    let failed = false;
    for (const listener of Array.from(listeners)) {
      try {
        listener(event);
      } catch (err) {
        if (!failed) failure = err;
        failed = true;
      }
    }
    if (failed) {
      queueMicrotask(() => {
        throw failure;
      });
    }
  }

  /** Returns true when nothing is left in the step. */
  #dropStale(entry: HistoryEntry, isStale?: StaleCheck): boolean {
    entry.dropped = undefined;
    if (!isStale) return false;
    const dropped = entry.mutations.filter((m) => isStale(m, entry));
    if (dropped.length === 0) return false;
    entry.dropped = dropped;
    entry.mutations = entry.mutations.filter((m) => !dropped.includes(m));
    return entry.mutations.length === 0 && !entry.rowChanges?.length && !entry.action;
  }

  /**
   * Point every undo and redo step at a new row key, so history survives
   * `GridEngine.replaceRowId`. Rows held in a step that name the old key as their `parentId`,
   * or hold it in `parentIdField` of their data, follow the new key. Returns how many
   * mutations and row keys were rewritten.
   */
  public replaceRowId(oldId: RowId, newId: RowId, parentIdField?: string): number {
    let count = 0;
    const oldText = String(oldId);
    for (const entry of [...this.#undoStack, ...this.#redoStack]) {
      for (const m of entry.mutations) {
        if (m.rowId === oldId) {
          m.rowId = newId;
          count++;
        }
      }
      for (const c of entry.rowChanges ?? []) {
        if (c.kind !== 'move') {
          if (c.prev === oldId) c.prev = newId;
          if (c.next === oldId) c.next = newId;
        }
        if (c.kind === 'move') {
          if (c.rowId === oldId) {
            c.rowId = newId;
            count++;
          }
        } else {
          let row = c.row;
          if (row.id === oldId) {
            row = { ...row, id: newId };
            count++;
          }
          if (row.parentId === oldId) row = { ...row, parentId: newId };
          const data = row.data as Record<string, unknown> | undefined;
          const parent = parentIdField && data ? data[parentIdField] : undefined;
          if (data && parentIdField && parent != null && String(parent) === oldText) {
            row = { ...row, data: { ...data, [parentIdField]: newId } };
          }
          c.row = row;
        }
      }
    }
    return count;
  }

  public clear(): void {
    this.#undoStack = [];
    this.#redoStack = [];
  }

  public getUndoCount(): number {
    return this.#undoStack.length;
  }

  public getRedoCount(): number {
    return this.#redoStack.length;
  }
}

// ==================== RANGE SELECTION & LIVE AGGREGATIONS ====================
