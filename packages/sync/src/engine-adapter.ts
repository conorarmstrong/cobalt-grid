import type { GridRow, RowId, RowTransaction, RowTransactionResult } from '@cobalt-grid/core';

/**
 * The part of GridEngine this package uses. GridEngine satisfies it as it is.
 */
export interface SyncEngine<T = Record<string, unknown>> {
  applyTransaction(tx: RowTransaction<T>): RowTransactionResult<T>;
  getRowById(rowId: RowId): GridRow<T> | undefined;
  getState(): { rawRows: GridRow<T>[] };
  setRows(rows: Array<T | GridRow<T>>): void;
  moveRow(fromRowId: RowId, toRowId: RowId): boolean;
  /** Present when the engine has a server-side row model. */
  refreshServerSide?(): void;
}

/**
 * Every call this package makes on the engine goes through here, so an engine that gains
 * keyed upsert, replaceRowId or row events needs a change in this one file. Today:
 *
 * - upsert is `applyTransaction` with `update` and `merge`, or `add`.
 * - replaceRowId is one `applyTransaction` that removes the old row and adds the new one
 *   at the same index. Selection and expansion on the old id are lost.
 * - there are no row events, so row adds, removes and moves enter through SyncClient
 *   methods instead of an engine callback.
 */
export class EngineAdapter<T = Record<string, unknown>> {
  constructor(private readonly engine: SyncEngine<T>) {}

  has(key: string): boolean {
    return this.engine.getRowById(key) !== undefined;
  }

  getData(key: string): Record<string, unknown> | undefined {
    const row = this.engine.getRowById(key);
    return row ? (row.data as Record<string, unknown>) : undefined;
  }

  keys(): string[] {
    return this.engine.getState().rawRows.map((r) => String(r.id));
  }

  private indexOf(key: string): number {
    const rows = this.engine.getState().rawRows;
    for (let i = 0; i < rows.length; i++) if (rows[i].id === key) return i;
    return -1;
  }

  private toRow(key: string, data: Record<string, unknown>): GridRow<T> {
    return { id: key, data: data as T, kind: 'data' };
  }

  /** Insert after `afterKey`: undefined or an unknown key means the end, null the start. */
  insert(key: string, data: Record<string, unknown>, afterKey: string | null | undefined): void {
    let at: number | undefined;
    if (afterKey === null) at = 0;
    else if (afterKey !== undefined) {
      const i = this.indexOf(afterKey);
      at = i < 0 ? undefined : i + 1;
    }
    this.engine.applyTransaction({ add: [this.toRow(key, data)], addIndex: at });
  }

  /** Merge changed fields into a row. */
  patch(key: string, fields: Record<string, unknown>): void {
    this.engine.applyTransaction({ update: [this.toRow(key, fields)], merge: true });
  }

  remove(key: string): void {
    this.engine.applyTransaction({ remove: [key] });
  }

  /** Give a row a new id in place. */
  replaceKey(oldKey: string, newKey: string, idField: string | null): boolean {
    const i = this.indexOf(oldKey);
    if (i < 0) return false;
    const row = this.engine.getState().rawRows[i];
    const data = { ...(row.data as Record<string, unknown>) };
    if (idField) data[idField] = newKey;
    this.engine.applyTransaction({ remove: [oldKey], add: [this.toRow(newKey, data)], addIndex: i });
    return true;
  }

  /** Move a row so it sits straight after `afterKey`, or first when null. */
  move(key: string, afterKey: string | null): void {
    const rows = this.engine.getState().rawRows;
    const from = this.indexOf(key);
    if (from < 0 || rows.length < 2) return;
    if (afterKey === null) {
      if (from > 0) this.engine.moveRow(key, rows[0].id);
      return;
    }
    const after = this.indexOf(afterKey);
    if (after < 0 || afterKey === key) return;
    if (from < after) {
      this.engine.moveRow(key, afterKey);
    } else if (from > after + 1) {
      this.engine.moveRow(key, rows[after + 1].id);
    }
  }

  /** Put the engine's rows in the given key order. Rows not named keep their relative order, last. */
  reorder(keys: string[]): void {
    const rows = this.engine.getState().rawRows;
    const byKey = new Map<string, GridRow<T>>();
    for (const r of rows) byKey.set(String(r.id), r);
    const out: GridRow<T>[] = [];
    for (const k of keys) {
      const r = byKey.get(k);
      if (r) {
        out.push(r);
        byKey.delete(k);
      }
    }
    for (const r of byKey.values()) out.push(r);
    this.engine.setRows(out);
  }

  replaceAll(rows: Array<{ key: string; data: Record<string, unknown> }>): void {
    this.engine.setRows(rows.map((r) => this.toRow(r.key, r.data)));
  }

  /** Ask a server-side engine to refetch what it holds. */
  invalidate(): void {
    this.engine.refreshServerSide?.();
  }
}
