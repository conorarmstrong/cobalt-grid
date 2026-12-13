import type { CellDataType, ColumnDef, ColumnKey } from '../types.js';

/** A column a user added or duplicated, as `serializeState` saves it. */
export interface UserColumnSpec {
  key: ColumnKey;
  title?: string;
  /** The data type of an added column */
  dataType?: CellDataType;
  width?: number;
  /** The column this one was copied from. It takes that column's definition, with its own key and title. */
  copyOf?: ColumnKey;
}

/** The columns users added or duplicated, and the columns they removed. See `getColumnEdits`. */
export interface ColumnEdits {
  added: UserColumnSpec[];
  removed: ColumnKey[];
}

export const NO_COLUMN_EDITS: ColumnEdits = { added: [], removed: [] };

/** The definition a user column stands for, or null while the column it copies is missing. */
function userColumnDef<T>(spec: UserColumnSpec, from: ReadonlyArray<ColumnDef<T>>): ColumnDef<T> | null {
  const title = spec.title ?? spec.key;
  const width = spec.width !== undefined ? { width: spec.width } : {};
  if (spec.copyOf === undefined) {
    return { key: spec.key, title, field: spec.key, dataType: spec.dataType ?? 'text', editable: true, renameable: true, ...width };
  }
  const src = from.find((c) => c.key === spec.copyOf);
  if (!src) return null;
  // A copy of a computed column stays computed. Any other copy holds its own values, under its own key.
  const own = src.valueGetter ? {} : { field: spec.key };
  return { ...src, ...own, key: spec.key, title: spec.title ?? `${src.title} copy`, ...width };
}

/** The columns the app gave, less the ones users removed, plus the ones users added. */
export function withColumnEdits<T>(columns: ColumnDef<T>[], edits: ColumnEdits): ColumnDef<T>[] {
  if (edits === NO_COLUMN_EDITS || (edits.added.length === 0 && edits.removed.length === 0)) return columns;
  // A copy is made from its source even when that was removed
  const all = columns.slice();
  const taken = new Set(columns.map((c) => c.key));
  const made: ColumnDef<T>[] = [];
  for (const spec of edits.added) {
    const def = taken.has(spec.key) ? null : userColumnDef(spec, all);
    if (!def) continue;
    taken.add(spec.key);
    all.push(def);
    made.push(def);
  }
  return [...columns, ...made].filter((c) => !edits.removed.includes(c.key));
}

/** A saved `ColumnEdits`, with what is not valid left out. */
export function cleanColumnEdits(v: unknown, drop: (path: string, reason: string) => void): ColumnEdits {
  const rec = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
  if (!rec(v)) {
    drop('columnEdits', 'not an object');
    return NO_COLUMN_EDITS;
  }
  const added: UserColumnSpec[] = [];
  const keys = new Set<string>();
  if (Array.isArray(v.added)) {
    v.added.forEach((s: unknown, i) => {
      if (!rec(s) || typeof s.key !== 'string' || !s.key || keys.has(s.key)) return drop(`columnEdits.added[${i}]`, 'not a column with its own key');
      keys.add(s.key);
      const spec: UserColumnSpec = { key: s.key };
      if (typeof s.title === 'string') spec.title = s.title;
      if (typeof s.dataType === 'string') spec.dataType = s.dataType as CellDataType;
      if (typeof s.width === 'number' && Number.isFinite(s.width) && s.width > 0) spec.width = s.width;
      if (typeof s.copyOf === 'string') spec.copyOf = s.copyOf;
      added.push(spec);
    });
  } else if (v.added !== undefined) drop('columnEdits.added', 'not a list');
  const removed = Array.isArray(v.removed) ? [...new Set(v.removed.filter((k): k is string => typeof k === 'string'))] : [];
  if (v.removed !== undefined && !Array.isArray(v.removed)) drop('columnEdits.removed', 'not a list');
  return { added, removed };
}
