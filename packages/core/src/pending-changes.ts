import type { ColumnKey, RowId } from './types.js';

/** A cell, or with no `colKey`, a whole row. */
export interface ChangeTarget {
  rowId: RowId;
  colKey?: ColumnKey;
}

/** Why a server refused a change. `code` is the protocol error code when there is one. */
export interface ChangeReason {
  code?: string;
  message: string;
}

export interface ChangeRejection extends ChangeReason {
  rowId: RowId;
  colKey?: ColumnKey;
  /** Counts up with every rejection, so a UI can tell a new one from one it has shown. */
  seq: number;
}

export interface PendingChangesState {
  /** Cells with an optimistic change not yet accepted, keyed by `rowId::colKey`. */
  cells: Record<string, true>;
  /** Rows with an optimistic change not yet accepted, keyed by row id. */
  rows: Record<string, true>;
  /** The latest rejection for a cell (`rowId::colKey`) or a row (row id). */
  rejections: Record<string, ChangeRejection>;
  rejectionSeq: number;
}

export function emptyPendingChanges(): PendingChangesState {
  return { cells: {}, rows: {}, rejections: {}, rejectionSeq: 0 };
}

export function changeKey(rowId: RowId, colKey?: ColumnKey): string {
  return colKey === undefined ? String(rowId) : `${String(rowId)}::${colKey}`;
}

function without<V>(map: Record<string, V>, key: string): Record<string, V> {
  if (!(key in map)) return map;
  const { [key]: _gone, ...rest } = map;
  return rest;
}

export function withPending(s: PendingChangesState, t: ChangeTarget): PendingChangesState {
  const key = changeKey(t.rowId, t.colKey);
  const rejections = without(s.rejections, key);
  if (t.colKey === undefined) {
    return { ...s, rows: { ...s.rows, [key]: true }, rejections };
  }
  return { ...s, cells: { ...s.cells, [key]: true }, rejections };
}

export function withConfirmed(s: PendingChangesState, t: ChangeTarget): PendingChangesState {
  const key = changeKey(t.rowId, t.colKey);
  if (t.colKey === undefined) {
    return { ...s, rows: without(s.rows, key), rejections: without(s.rejections, key) };
  }
  return { ...s, cells: without(s.cells, key), rejections: without(s.rejections, key) };
}

export function withRejected(s: PendingChangesState, t: ChangeTarget, reason: ChangeReason): PendingChangesState {
  const key = changeKey(t.rowId, t.colKey);
  const seq = s.rejectionSeq + 1;
  const rejection: ChangeRejection = { rowId: t.rowId, colKey: t.colKey, code: reason.code, message: reason.message, seq };
  return {
    cells: t.colKey === undefined ? s.cells : without(s.cells, key),
    rows: t.colKey === undefined ? without(s.rows, key) : s.rows,
    rejections: { ...s.rejections, [key]: rejection },
    rejectionSeq: seq,
  };
}

export function withoutRejection(s: PendingChangesState, t: ChangeTarget): PendingChangesState {
  const key = changeKey(t.rowId, t.colKey);
  if (!(key in s.rejections)) return s;
  return { ...s, rejections: without(s.rejections, key) };
}

/** Carry every flag on a row over to its new id. */
export function withRenamedRow(s: PendingChangesState, oldId: RowId, newId: RowId): PendingChangesState {
  const oldKey = String(oldId);
  const prefix = `${oldKey}::`;
  const rename = <V>(map: Record<string, V>, fix?: (v: V, k: string) => V): Record<string, V> => {
    const out: Record<string, V> = {};
    for (const [k, v] of Object.entries(map)) {
      if (k === oldKey) out[String(newId)] = fix ? fix(v, k) : v;
      else if (k.startsWith(prefix)) out[`${String(newId)}::${k.slice(prefix.length)}`] = fix ? fix(v, k) : v;
      else out[k] = v;
    }
    return out;
  };
  const touches = (map: Record<string, unknown>) => Object.keys(map).some((k) => k === oldKey || k.startsWith(prefix));
  if (!touches(s.cells) && !touches(s.rows) && !touches(s.rejections)) return s;
  return {
    ...s,
    cells: rename(s.cells),
    rows: rename(s.rows),
    rejections: rename(s.rejections, (r) => ({ ...r, rowId: newId })),
  };
}
