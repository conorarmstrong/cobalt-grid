import { changeKey } from './pending-changes.js';
import type { ChangeReason, ChangeTarget } from './pending-changes.js';
import type {
  CellUpdate,
  ColumnDef,
  ColumnKey,
  GridRow,
  RowId,
  ServerDataSource,
  ServerEditError,
  ServerEditResult,
  ServerRefusal,
  ServerRowChange,
} from './types.js';

/** What the controller needs from the engine. Keeps this file free of the engine's internals. */
export interface ServerEditHost<T> {
  findRow(id: RowId): GridRow<T> | undefined;
  mapRow(id: RowId, fn: (row: GridRow<T>) => GridRow<T>): boolean;
  column(key: ColumnKey): ColumnDef<T> | undefined;
  readCell(row: GridRow<T>, col: ColumnDef<T>): unknown;
  writeCell(row: GridRow<T>, col: ColumnDef<T>, value: unknown): GridRow<T>;
  batch(fn: () => void): void;
  markPending(target: ChangeTarget): void;
  confirm(target: ChangeTarget): void;
  reject(target: ChangeTarget, reason: ChangeReason): void;
  /** True when an edit to this column can move a row, or change a group's count or total. */
  affectsOrder(col: ColumnDef<T>): boolean;
  /** Rows were accepted for update, and `reorder` says a refetch may be needed to place them. */
  updated(reorder: boolean): void;
  /** Rows were added or removed. `total` is the server's new count, when it gave one. */
  rowsChanged(total?: number): void;
  removed(ids: RowId[]): void;
}

/** One cell the user changed that the server has not finished with. */
interface Edit {
  rowId: RowId;
  colKey: ColumnKey;
  /** What the cell held on the server before the first unconfirmed edit. A refusal goes back to it. */
  baseline: unknown;
  /** What the user last entered. */
  latest: unknown;
  /** What the call in flight carries. */
  sent?: unknown;
  sending: boolean;
  /** `latest` has not been sent yet. */
  dirty: boolean;
}

const asReason = (err: unknown): ChangeReason => ({
  message: err instanceof Error ? err.message : String(err),
  code: typeof (err as { code?: unknown } | null)?.code === 'string' ? (err as { code: string }).code : undefined,
});

/**
 * Edits, adds and removes for a server-side grid.
 *
 * An edit shows at once and is marked pending. It goes to `updateRows` and is confirmed or
 * rolled back from the answer. While a cell's edit is in flight, a later edit to the same
 * cell waits and is sent after, so the server sees them in order and a refusal of the
 * first never undoes the second. Pending edits are kept by row id, so a block that is
 * fetched again shows them too.
 */
export class ServerEdits<T> {
  #edits = new Map<string, Map<ColumnKey, Edit>>();
  #tempIds = 0;

  #ds: ServerDataSource<T>;

  #host: ServerEditHost<T>;

  constructor(ds: ServerDataSource<T>, host: ServerEditHost<T>) {

    this.#ds = ds;

    this.#host = host;

  }

  get canUpdate(): boolean {
    return typeof this.#ds.updateRows === 'function';
  }
  get canAdd(): boolean {
    return typeof this.#ds.addRows === 'function';
  }
  get canRemove(): boolean {
    return typeof this.#ds.removeRows === 'function';
  }

  /** Lay the waiting edits over a row as its block arrives. */
  public decorate = (row: GridRow<T>): GridRow<T> => {
    const mine = this.#edits.get(String(row.id));
    if (!mine) return row;
    let out = row;
    for (const e of mine.values()) {
      const col = this.#host.column(e.colKey);
      if (col) out = this.#host.writeCell(out, col, e.latest);
    }
    return out;
  };

  #at(rowId: RowId, colKey: ColumnKey): Edit | undefined {
    return this.#edits.get(String(rowId))?.get(colKey);
  }

  #drop(rowId: RowId, colKey: ColumnKey): void {
    const key = String(rowId);
    const mine = this.#edits.get(key);
    mine?.delete(colKey);
    if (mine && mine.size === 0) this.#edits.delete(key);
  }

  /** Show the edits and send them. Returns how many cells were found. */
  public edit(updates: CellUpdate[]): number {
    let applied = 0;
    this.#host.batch(() => {
      for (const u of updates) {
        const row = this.#host.findRow(u.rowId);
        const col = this.#host.column(u.colKey);
        if (!row || !col) continue;
        let e = this.#at(u.rowId, u.colKey);
        // Undo of an edit the server refused asks for what is there already
        if (!e && Object.is(this.#host.readCell(row, col), u.value)) {
          applied++;
          continue;
        }
        if (e) {
          e.latest = u.value;
          e.dirty = true;
        } else {
          e = { rowId: u.rowId, colKey: u.colKey, baseline: this.#host.readCell(row, col), latest: u.value, sending: false, dirty: true };
          const key = String(u.rowId);
          if (!this.#edits.has(key)) this.#edits.set(key, new Map());
          this.#edits.get(key)!.set(u.colKey, e);
        }
        this.#host.mapRow(u.rowId, (r) => this.#host.writeCell(r, col, u.value));
        this.#host.markPending({ rowId: u.rowId, colKey: u.colKey });
        applied++;
      }
    });
    if (applied > 0) this.#flush();
    return applied;
  }

  /** Send every edit that is waiting and not already in flight, one call for all. */
  #flush(): void {
    const send: Edit[] = [];
    for (const mine of this.#edits.values()) {
      for (const e of mine.values()) {
        if (e.sending || !e.dirty) continue;
        e.sending = true;
        e.dirty = false;
        e.sent = e.latest;
        send.push(e);
      }
    }
    if (send.length === 0) return;
    const rows = new Map<string, ServerRowChange<T>>();
    for (const e of send) {
      const key = String(e.rowId);
      let change = rows.get(key);
      if (!change) {
        change = { id: e.rowId, changes: {}, row: (this.#host.findRow(e.rowId)?.data ?? {}) as T };
        rows.set(key, change);
      }
      change.changes[e.colKey] = e.sent;
    }
    this.#call(() => this.#ds.updateRows!(Array.from(rows.values()))).then(
      (res) => this.#settle(send, res.rejected ?? [], null),
      (err: unknown) => this.#settle(send, [], asReason(err))
    );
  }

  #call(fn: () => Promise<ServerEditResult | void>): Promise<ServerEditResult> {
    try {
      return Promise.resolve(fn()).then((res) => res ?? {});
    } catch (err) {
      return Promise.reject(err);
    }
  }

  #settle(sent: Edit[], rejected: ServerRefusal[], failure: ChangeReason | null): void {
    const byCell = new Map<string, ServerRefusal>();
    const byRow = new Map<string, ServerRefusal>();
    for (const r of rejected) {
      if (r.colKey === undefined) byRow.set(String(r.id), r);
      else byCell.set(changeKey(r.id, r.colKey), r);
    }
    const refused: RowId[] = [];
    let last: ChangeReason | null = null;
    let reorder = false;
    let accepted = false;
    this.#host.batch(() => {
      for (const e of sent) {
        e.sending = false;
        const target = { rowId: e.rowId, colKey: e.colKey };
        const refusal = byCell.get(changeKey(e.rowId, e.colKey)) ?? byRow.get(String(e.rowId));
        const reason = failure ?? refusal;
        const col = this.#host.column(e.colKey);
        if (reason) {
          const restore = refusal && 'value' in refusal ? refusal.value : e.baseline;
          last = { code: reason.code, message: reason.message };
          refused.push(e.rowId);
          if (e.dirty) {
            // A newer edit is waiting and still shows. The refusal only moves the way back.
            e.baseline = restore;
          } else {
            this.#drop(e.rowId, e.colKey);
            if (col) this.#host.mapRow(e.rowId, (r) => this.#host.writeCell(r, col, restore));
            this.#host.reject(target, last);
          }
        } else {
          accepted = true;
          if (col && this.#host.affectsOrder(col)) reorder = true;
          e.baseline = e.sent;
          if (!e.dirty) {
            this.#drop(e.rowId, e.colKey);
            this.#host.confirm(target);
          }
        }
      }
    });
    if (last) this.#fail('update', last, refused);
    if (accepted) this.#host.updated(reorder);
    this.#flush();
  }

  #fail(kind: ServerEditError['kind'], reason: ChangeReason, rowIds?: RowId[]): void {
    try {
      this.#ds.onEditError?.({ kind, message: reason.message, code: reason.code, rowIds });
    } catch {
      // A host callback that throws must not break the grid
    }
  }

  /** Ask the server to add rows. The grid refetches when it answers. */
  public add(rows: T[], index?: number): GridRow<T> {
    const options = index !== undefined && index >= 0 ? { index } : undefined;
    this.#call(() => this.#ds.addRows!(rows, options)).then(
      (res) => {
        const refusal = res.rejected?.[0];
        if (refusal) this.#fail('add', refusal);
        this.#host.rowsChanged(res.totalRows);
      },
      (err: unknown) => this.#fail('add', asReason(err))
    );
    return { id: `cg-new-${++this.#tempIds}`, data: rows[0], kind: 'data' };
  }

  /** Ask the server to remove rows. They show as pending until it answers. */
  public remove(ids: RowId[]): void {
    if (ids.length === 0) return;
    this.#host.batch(() => {
      for (const id of ids) this.#host.markPending({ rowId: id });
    });
    const done = (refused: Map<string, ChangeReason>, total?: number): void => {
      const gone: RowId[] = [];
      this.#host.batch(() => {
        for (const id of ids) {
          const reason = refused.get(String(id));
          if (reason) this.#host.reject({ rowId: id }, reason);
          else {
            this.#host.confirm({ rowId: id });
            gone.push(id);
          }
        }
      });
      if (gone.length > 0) {
        for (const id of gone) this.#edits.delete(String(id));
        this.#host.removed(gone);
        this.#host.rowsChanged(total);
      }
    };
    this.#call(() => this.#ds.removeRows!(ids)).then(
      (res) => {
        const refused = new Map<string, ChangeReason>();
        for (const r of res.rejected ?? []) refused.set(String(r.id), { code: r.code, message: r.message });
        for (const r of refused.values()) this.#fail('remove', r);
        done(refused, res.totalRows);
      },
      (err: unknown) => {
        const reason = asReason(err);
        this.#fail('remove', reason, ids);
        done(new Map(ids.map((id) => [String(id), reason])));
      }
    );
  }
}
