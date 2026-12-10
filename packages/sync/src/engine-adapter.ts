import type {
  GridRow,
  RowId,
  RowsChangedEvent,
  RowTransaction,
  RowTransactionResult,
} from '@cobalt-grid/core';

/**
 * The part of GridEngine this package uses. GridEngine satisfies it as it is.
 */
export interface SyncEngine<T = Record<string, unknown>> {
  applyTransaction(tx: RowTransaction<T>): RowTransactionResult<T>;
  getRowById(rowId: RowId): GridRow<T> | undefined;
  getState(): { rawRows: GridRow<T>[] };
  setRows(rows: Array<T | GridRow<T>>): void;
  moveRow(fromRowId: RowId, toRowId: RowId, source?: string): boolean;
  replaceRowId(oldId: RowId, newId: RowId, source?: string): boolean;
  onRowsChanged(listener: (event: RowsChangedEvent<T>) => void): () => void;
  /** Present when the engine has a server-side row model. */
  refreshServerSide?(): void;
  /** Present when the engine's server-side row model can patch one cached row by key. */
  updateServerRow?(rowId: RowId, patch: Partial<T>): boolean;
  /** Present when the engine's server-side row model can mark blocks stale. */
  markServerBlocksStale?(blocks?: number[]): void;
  /** Present when the engine's server-side row model has lazy groups. */
  markServerGroupsStale?(paths?: unknown[][]): void;
}

/** The `source` of every row change this package makes, so its own changes are not sent back. */
export const SYNC_SOURCE = 'cobalt-sync';

/**
 * Every call this package makes on the engine goes through here.
 *
 * - Pushed adds use `applyTransaction` with `upsert`, so a replayed add is an update.
 * - A temporary key becomes the real key with `replaceRowId`, which keeps selection,
 *   expansion and the active cell on the row.
 * - Row adds, removes and moves made by anyone else arrive through `onLocalRowChanges`.
 *   Changes made here carry `SYNC_SOURCE` and are not reported.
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

  /** Listen for row adds, removes and moves that did not come from this adapter. */
  onLocalRowChanges(listener: (event: RowsChangedEvent<T>) => void): () => void {
    return this.engine.onRowsChanged((event) => {
      if (event.source !== SYNC_SOURCE) listener(event);
    });
  }

  /** The key of the row now at `index - 1`, or null for the first place. */
  keyBefore(index: number): string | null {
    if (index <= 0) return null;
    const row = this.engine.getState().rawRows[index - 1];
    return row ? String(row.id) : null;
  }

  /**
   * Insert after `afterKey`: undefined or an unknown key means the end, null the start.
   * A key the engine already holds is updated in place, so a replay changes nothing.
   */
  insert(key: string, data: Record<string, unknown>, afterKey: string | null | undefined): void {
    let at: number | undefined;
    if (afterKey === null) at = 0;
    else if (afterKey !== undefined) {
      const i = this.indexOf(afterKey);
      at = i < 0 ? undefined : i + 1;
    }
    this.engine.applyTransaction({
      add: [this.toRow(key, data)],
      addIndex: at,
      upsert: true,
      merge: true,
      source: SYNC_SOURCE,
    });
  }

  /** Merge changed fields into a row. Returns false when the engine holds no such row. */
  patch(key: string, fields: Record<string, unknown>): boolean {
    const res = this.engine.applyTransaction({
      update: [this.toRow(key, fields)],
      merge: true,
      source: SYNC_SOURCE,
    });
    return res.unmatchedUpdates.length === 0;
  }

  /** Remove a row. Returns false when the engine held no such row. */
  remove(key: string): boolean {
    const res = this.engine.applyTransaction({ remove: [key], source: SYNC_SOURCE });
    return res.unmatchedRemoves.length === 0;
  }

  /**
   * Give a row a new id in place. When the engine already holds the new id, the old row
   * is dropped instead.
   */
  replaceKey(oldKey: string, newKey: string, idField: string | null): boolean {
    if (!this.has(oldKey)) return false;
    if (this.has(newKey)) {
      this.remove(oldKey);
      return false;
    }
    this.engine.replaceRowId(oldKey, newKey, SYNC_SOURCE);
    if (idField) this.patch(newKey, { [idField]: newKey });
    return true;
  }

  /** Move a row so it sits straight after `afterKey`, or first when null. */
  move(key: string, afterKey: string | null): void {
    const rows = this.engine.getState().rawRows;
    const from = this.indexOf(key);
    if (from < 0 || rows.length < 2) return;
    if (afterKey === null) {
      if (from > 0) this.engine.moveRow(key, rows[0].id, SYNC_SOURCE);
      return;
    }
    const after = this.indexOf(afterKey);
    if (after < 0 || afterKey === key) return;
    if (from < after) {
      this.engine.moveRow(key, afterKey, SYNC_SOURCE);
    } else if (from > after + 1) {
      this.engine.moveRow(key, rows[after + 1].id, SYNC_SOURCE);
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

  /** Show new values on a row the server-side cache holds, with no refetch. False when it is not cached. */
  patchLoaded(key: string, data: Record<string, unknown>): boolean {
    return this.engine.updateServerRow?.(key, data as Partial<T>) ?? false;
  }

  /**
   * Mark every cached block stale. The old rows stay on screen and each block refetches when
   * next in view. An engine without that falls back to dropping the cache.
   */
  markStale(): void {
    if (this.engine.markServerBlocksStale) this.engine.markServerBlocksStale();
    else this.engine.refreshServerSide?.();
  }

  /**
   * Mark the group levels on the path of each given row stale, or every level when no paths
   * are given. An engine without lazy groups falls back to marking every block stale.
   */
  markGroupsStale(paths?: unknown[][]): void {
    if (this.engine.markServerGroupsStale) this.engine.markServerGroupsStale(paths);
    else this.markStale();
  }

  /** Ask a server-side engine to refetch what it holds. */
  invalidate(): void {
    this.engine.refreshServerSide?.();
  }
}
