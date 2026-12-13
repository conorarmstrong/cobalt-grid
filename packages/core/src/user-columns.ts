import type { GridEngine } from './grid-engine.js';
import type { ColumnEdits, UserColumnSpec } from './internal/column-edits.js';
import type { CellDataType, ColumnKey } from './types.js';

export { cleanColumnEdits, withColumnEdits } from './internal/column-edits.js';
export type { ColumnEdits, UserColumnSpec } from './internal/column-edits.js';

/** A user added, duplicated or removed a column. See `onColumnsEdited`. */
export interface ColumnsEditedEvent {
  kind: 'added' | 'duplicated' | 'removed';
  colKey: ColumnKey;
  /** For `'duplicated'`, the column that was copied */
  copyOf?: ColumnKey;
}

const NONE: ColumnEdits = { added: [], removed: [] };

/** What `addColumn` takes. */
export interface AddColumnOptions {
  /** The key, and the field the values are kept in. Made up (`column1`, `column2`) when left out or taken. */
  key?: ColumnKey;
  title?: string;
  /** The data type. Text when left out. */
  dataType?: CellDataType;
  width?: number;
  /** Place the column after this one. It goes last when left out or unknown. */
  after?: ColumnKey;
  /** A value every row starts with. Rows hold nothing in the column when left out. */
  initialValue?: unknown;
}

/** What `duplicateColumn` takes. */
export interface DuplicateColumnOptions {
  key?: ColumnKey;
  /** The title. The source's title and " copy" when left out. */
  title?: string;
}

function freeKey<T>(engine: GridEngine<T>, wanted: string | undefined, stem: string): string {
  const taken = new Set([...engine.getState().columns.map((c) => c.key), ...(engine.getColumnEdits() ?? NONE).removed]);
  if (wanted && !taken.has(wanted)) return wanted;
  for (let n = 1; ; n++) if (!taken.has(`${stem}${n}`)) return `${stem}${n}`;
}

/** Applies `edits`, puts the column order back as it was, and says what changed. */
function apply<T>(engine: GridEngine<T>, edits: ColumnEdits, order: ColumnKey[] | null): void {
  engine.batch(() => {
    engine.setColumnEdits(edits.added.length > 0 || edits.removed.length > 0 ? edits : null);
    if (order) {
      const have = new Set(engine.getState().columnOrder);
      const placed = order.filter((k) => have.has(k));
      const rest = engine.getState().columnOrder.filter((k) => !placed.includes(k));
      engine.restoreState({ columnOrder: [...placed, ...rest] }, { only: ['columnOrder'] });
    }
  });
}

/** Puts a new column in the order right after `after`. */
function orderWith<T>(engine: GridEngine<T>, key: ColumnKey, after: ColumnKey | undefined): ColumnKey[] {
  const order = engine.getState().columnOrder.filter((k) => k !== key);
  const at = after === undefined ? -1 : order.indexOf(after);
  if (at < 0) return [...order, key];
  return [...order.slice(0, at + 1), key, ...order.slice(at + 1)];
}

/** One undo step that goes from `before` to `after`, and back. */
function record<T>(engine: GridEngine<T>, label: string, before: ColumnEdits, orderBefore: ColumnKey[], after: ColumnEdits, orderAfter: ColumnKey[]): void {
  engine.pushUndoAction(label, {
    undo: () => apply(engine, before, orderBefore),
    redo: () => apply(engine, after, orderAfter),
  });
}

/**
 * Adds an empty column that holds its values in the rows, under its key. It can be edited, and renamed. It is
 * saved by `serializeState` as `columnEdits`, and one undo step takes it away again. Returns the key.
 * Not for a server-side grid, which has no rows here to hold the values.
 */
export function addColumn<T>(engine: GridEngine<T>, options: AddColumnOptions = {}): ColumnKey {
  const key = freeKey(engine, options.key, 'column');
  const before = engine.getColumnEdits() ?? NONE;
  const orderBefore = engine.getState().columnOrder;
  const spec: UserColumnSpec = { key };
  if (options.title !== undefined) spec.title = options.title;
  if (options.dataType !== undefined) spec.dataType = options.dataType;
  if (options.width !== undefined) spec.width = options.width;
  const after = { added: [...before.added, spec], removed: before.removed };
  const orderAfter = orderWith(engine, key, options.after);
  apply(engine, after, orderAfter);
  if (options.initialValue !== undefined) {
    engine.updateCells(engine.getState().rawRows.map((r) => ({ rowId: r.id, colKey: key, value: options.initialValue })));
  }
  record(engine, 'Add column', before, orderBefore, after, orderAfter);
  return key;
}

/**
 * Copies a column and the values in it, and puts the copy next to it. A column worked out by a `valueGetter` is
 * copied as it is. Returns the new key, or null when the column is not there.
 */
export function duplicateColumn<T>(engine: GridEngine<T>, colKey: ColumnKey, options: DuplicateColumnOptions = {}): ColumnKey | null {
  const src = engine.getState().columns.find((c) => c.key === colKey);
  if (!src) return null;
  const key = freeKey(engine, options.key, `${colKey}_copy`);
  const before = engine.getColumnEdits() ?? NONE;
  const orderBefore = engine.getState().columnOrder;
  const spec: UserColumnSpec = { key, copyOf: colKey };
  if (options.title !== undefined) spec.title = options.title;
  const after = { added: [...before.added, spec], removed: before.removed };
  const orderAfter = orderWith(engine, key, colKey);
  apply(engine, after, orderAfter);
  if (!src.valueGetter) {
    const updates = engine.getState().rawRows.map((r) => ({ rowId: r.id, colKey: key, value: engine.getCellValue(r, colKey) }));
    engine.updateCells(updates.filter((u) => u.value !== undefined));
  }
  record(engine, 'Duplicate column', before, orderBefore, after, orderAfter);
  return key;
}

/**
 * Takes a column away, whether the app gave it or a user added it. Its values stay in the rows. One undo step
 * brings it back in its place. Sorting, filters and grouping on it are dropped, and are not brought back. Returns false
 * when the column is not there.
 */
export function removeColumn<T>(engine: GridEngine<T>, colKey: ColumnKey): boolean {
  if (!engine.getState().columns.some((c) => c.key === colKey)) return false;
  const before = engine.getColumnEdits() ?? NONE;
  const orderBefore = engine.getState().columnOrder;
  const wasAdded = before.added.some((s) => s.key === colKey);
  // A user column takes its copies with it, because they are defined by it
  const gone = new Set([colKey]);
  if (wasAdded) for (const s of before.added) if (s.copyOf !== undefined && gone.has(s.copyOf)) gone.add(s.key);
  const added = before.added.filter((s) => !gone.has(s.key));
  const after: ColumnEdits = { added, removed: wasAdded ? before.removed : [...before.removed, colKey] };
  engine.batch(() => {
    const s = engine.getState();
    if (s.sortModel.some((m) => gone.has(m.colKey))) engine.setSortModel(s.sortModel.filter((m) => !gone.has(m.colKey)));
    if (s.filters.some((f) => gone.has(f.colKey))) engine.setFilters(s.filters.filter((f) => !gone.has(f.colKey)));
    if (s.grouping.columns.some((k) => gone.has(k))) engine.setGrouping({ columns: s.grouping.columns.filter((k) => !gone.has(k)) });
    apply(engine, after, null);
  });
  record(engine, 'Remove column', before, orderBefore, after, engine.getState().columnOrder);
  return true;
}

/** What happened to the user columns between two `getColumnEdits` results. For the grid's `onColumnsEdited`. */
export function columnEditEvents(wasEdits: ColumnEdits | null, nowEdits: ColumnEdits | null): ColumnsEditedEvent[] {
  const was = wasEdits ?? NONE;
  const now = nowEdits ?? NONE;
  const out: ColumnsEditedEvent[] = [];
  for (const c of now.added) {
    if (!was.added.some((w) => w.key === c.key)) out.push(c.copyOf !== undefined ? { kind: 'duplicated', colKey: c.key, copyOf: c.copyOf } : { kind: 'added', colKey: c.key });
  }
  for (const w of was.added) if (!now.added.some((c) => c.key === w.key)) out.push({ kind: 'removed', colKey: w.key });
  for (const k of now.removed) if (!was.removed.includes(k)) out.push({ kind: 'removed', colKey: k });
  return out;
}
