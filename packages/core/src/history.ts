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
 */
export type RowChange =
  // Rows keep the grid's own row type; history does not know it
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  | { kind: 'add'; row: GridRow<any>; index: number }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  | { kind: 'remove'; row: GridRow<any>; index: number }
  | { kind: 'move'; rowId: RowId; fromIndex: number; toIndex: number };

export interface HistoryEntry {
  id: string;
  label: string;
  timestamp: number;
  mutations: CellMutation[];
  /** Row adds, removes and moves in this step. Absent for a plain cell edit. */
  rowChanges?: RowChange[];
  /** Taken from `GridEngine.trackExternalChanges` when the step was recorded or last run. */
  stamp?: number;
  /** Set by `undo` and `redo` on the mutations they left out because a cell was stale. */
  dropped?: CellMutation[];
}

/**
 * True for a `RowsChangedEvent.source` that marks a change as coming from
 * elsewhere, such as `@cobalt-grid/sync` (`'cobalt-sync'`) or a source that
 * starts with `remote`. Such changes must never enter the undo stack.
 */
export function isRemoteRowSource(source: string): boolean {
  return source === 'cobalt-sync' || source === 'remote' || source.startsWith('remote:');
}

/** Says whether a step's cell was changed by someone else since the step was recorded. */
export type StaleCheck = (mutation: CellMutation, entry: HistoryEntry) => boolean;

export class HistoryManager {
  private undoStack: HistoryEntry[] = [];
  private redoStack: HistoryEntry[] = [];
  private maxDepth: number;

  private seq = 0;

  constructor(maxDepth = 100) {
    this.maxDepth = Number.isFinite(maxDepth) ? Math.max(1, Math.floor(maxDepth)) : 100;
  }

  public push(label: string, mutations: CellMutation[]): HistoryEntry | null {
    if (mutations.length === 0) return null;
    const entry: HistoryEntry = {
      id: `hist-${Date.now()}-${++this.seq}-${Math.random().toString(36).slice(2, 7)}`,
      label,
      timestamp: Date.now(),
      // Copied so later edits to the caller's array cannot corrupt undo history.
      mutations: mutations.map((m) => ({ ...m })),
    };
    this.undoStack.push(entry);
    if (this.undoStack.length > this.maxDepth) {
      this.undoStack.shift();
    }
    this.redoStack = [];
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
      id: `hist-${Date.now()}-${++this.seq}-${Math.random().toString(36).slice(2, 7)}`,
      label,
      timestamp: Date.now(),
      mutations: mutations.map((m) => ({ ...m })),
      rowChanges: rowChanges.map((c) => ({ ...c })),
    };
    this.undoStack.push(entry);
    if (this.undoStack.length > this.maxDepth) {
      this.undoStack.shift();
    }
    this.redoStack = [];
    return entry;
  }

  public canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  public canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  /**
   * Take the latest step. With `isStale`, mutations it flags are left out of the step and
   * listed in `dropped`. A step left with nothing to do is dropped and not offered for redo.
   */
  public undo(isStale?: StaleCheck): HistoryEntry | null {
    const entry = this.undoStack.pop();
    if (!entry) return null;
    if (this.dropStale(entry, isStale)) return entry;
    this.redoStack.push(entry);
    return entry;
  }

  /** As `undo`, in the other direction. */
  public redo(isStale?: StaleCheck): HistoryEntry | null {
    const entry = this.redoStack.pop();
    if (!entry) return null;
    if (this.dropStale(entry, isStale)) return entry;
    this.undoStack.push(entry);
    return entry;
  }

  /** Returns true when nothing is left in the step. */
  private dropStale(entry: HistoryEntry, isStale?: StaleCheck): boolean {
    entry.dropped = undefined;
    if (!isStale) return false;
    const dropped = entry.mutations.filter((m) => isStale(m, entry));
    if (dropped.length === 0) return false;
    entry.dropped = dropped;
    entry.mutations = entry.mutations.filter((m) => !dropped.includes(m));
    return entry.mutations.length === 0 && !entry.rowChanges?.length;
  }

  /**
   * Point every undo and redo step at a new row key, so history survives
   * `GridEngine.replaceRowId`. Returns how many mutations were rewritten.
   */
  public replaceRowId(oldId: RowId, newId: RowId): number {
    let count = 0;
    for (const entry of [...this.undoStack, ...this.redoStack]) {
      for (const m of entry.mutations) {
        if (m.rowId === oldId) {
          m.rowId = newId;
          count++;
        }
      }
      for (const c of entry.rowChanges ?? []) {
        if (c.kind === 'move') {
          if (c.rowId === oldId) {
            c.rowId = newId;
            count++;
          }
        } else if (c.row.id === oldId) {
          c.row = { ...c.row, id: newId };
          count++;
        }
      }
    }
    return count;
  }

  public clear(): void {
    this.undoStack = [];
    this.redoStack = [];
  }

  public getUndoCount(): number {
    return this.undoStack.length;
  }

  public getRedoCount(): number {
    return this.redoStack.length;
  }
}

// ==================== RANGE SELECTION & LIVE AGGREGATIONS ====================
