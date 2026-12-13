import { isCellEditable } from '../cell-editability.js';
import type { ColumnKey, GridRow, GridState, RowId } from '../types.js';

/** Row mode drafts, held by row and column so they survive a row leaving the drawn window */
export class RowEditDrafts {
  #drafts = new Map<RowId, Map<ColumnKey, unknown>>();

  get(rowId: RowId, colKey: ColumnKey): unknown {
    return this.#drafts.get(rowId)?.get(colKey);
  }

  set(rowId: RowId, colKey: ColumnKey, value: unknown): void {
    const row = this.#drafts.get(rowId) ?? new Map<ColumnKey, unknown>();
    this.#drafts.set(rowId, row.set(colKey, value));
  }

  delete(rowId: RowId, colKey: ColumnKey): void {
    this.#drafts.get(rowId)?.delete(colKey);
  }

  /** The drafts of one row, in the order they were first made */
  entries(rowId: RowId): Array<[ColumnKey, unknown]> {
    return [...(this.#drafts.get(rowId) ?? [])];
  }

  /** Drops the drafts of one row, or every draft */
  clear(rowId?: RowId): void {
    if (rowId === undefined) this.#drafts.clear();
    else this.#drafts.delete(rowId);
  }
}

/** The row that is being edited in row mode */
export interface RowEdit {
  rowId: RowId;
  rowIndex: number;
  /** Keys of the columns that have an editor, in column order */
  keys: ColumnKey[];
  /** The column that has the focus */
  focusKey: ColumnKey;
  /** The key that opened the edit, for the focused editor */
  initialText: string | null;
  /** What `invalidEdits` refused, by column, the last time the row was saved */
  errors: Map<ColumnKey, string>;
}

/**
 * The state of a row edit: which row is open, and what has been typed in it and not yet saved. It holds no framework state, so the
 * React grid and the element keep it the same way.
 */
export class RowEditSession {
  readonly drafts = new RowEditDrafts();
  current: RowEdit | null = null;

  /** Opens the row. Every editable column of it gets an editor. Anything drafted for the row before is dropped. */
  begin<T>(state: Pick<GridState<T>, 'visibleColumns' | 'treeData' | 'readOnly'>, row: GridRow<T>, rowIndex: number, focusKey: ColumnKey, initialText: string | null): RowEdit {
    this.drafts.clear(row.id);
    this.current = {
      rowId: row.id,
      rowIndex,
      keys: state.visibleColumns.filter((c) => c.dataType !== 'sparkline' && isCellEditable(c, row, state.treeData, state.readOnly)).map((c) => c.key),
      focusKey,
      initialText,
      errors: new Map(),
    };
    return this.current;
  }

  /** Holds what was typed in a cell. A value that is what the cell holds takes back an earlier draft. */
  draft(colKey: ColumnKey, value: unknown, held: unknown): void {
    const r = this.current;
    if (!r) return;
    if (Object.is(value, held)) this.drafts.delete(r.rowId, colKey);
    else this.drafts.set(r.rowId, colKey, value);
    r.errors.delete(colKey);
  }

  /** The column Tab or Shift+Tab reaches from this one, going round at the ends */
  nextKey(from: ColumnKey, move: 'right' | 'left'): ColumnKey | undefined {
    const r = this.current;
    if (!r || r.keys.length === 0) return undefined;
    const at = r.keys.indexOf(from);
    return r.keys[(at + (move === 'right' ? 1 : -1) + r.keys.length) % r.keys.length];
  }

  /** Closes the row and drops its drafts. Returns the row that was open. */
  cancel(): RowEdit | null {
    const r = this.current;
    this.current = null;
    if (r) this.drafts.clear(r.rowId);
    return r;
  }
}
