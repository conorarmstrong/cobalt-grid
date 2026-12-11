import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CellMutation, ColumnDef, ColumnKey, GridEngine, GridRow, RowId, RowsChangedEvent } from '@cobalt-grid/core';
import type { CellChangeSource, GateResult, PendingCellEdit } from './cellEditGate.js';

/** One cell in a batch the grid reports to your app. */
export interface EditChange<T = Record<string, unknown>> {
  row: GridRow<T>;
  column: ColumnDef<T>;
  /** What the cell holds now. A formula shows as A1 text. */
  oldValue: unknown;
  /** What it would hold after the change */
  newValue: unknown;
}

export interface CellEditRequestParams<T = Record<string, unknown>> {
  /** Every cell of one user action: an edit, paste, fill, clear or row edit */
  changes: EditChange<T>[];
  /** `'add'` is a new record from the record form. Its row has no key, and `oldValue` is `undefined`. Add it to the rows you pass in. */
  source: CellChangeSource | 'add';
}

/** A cell changed here that has not been saved yet. `oldValue` is what it held before the first change. */
export interface HeldEdit<T = Record<string, unknown>> {
  rowId: RowId;
  colKey: ColumnKey;
  row: GridRow<T>;
  column: ColumnDef<T>;
  oldValue: unknown;
  newValue: unknown;
}

export interface SaveEditsParams<T = Record<string, unknown>> {
  changes: HeldEdit<T>[];
}

export interface CheckEditsParams<T = Record<string, unknown>> {
  changes: EditChange<T>[];
  /** `'edit'` is the cell editor, `'record'` the record form, `'add'` a new record */
  source: 'edit' | 'record' | 'add';
}

/**
 * What a check says. Nothing, `true` or `null` passes. A string or `{ message }` refuses, and shows the
 * message. `false` refuses with a general message.
 */
export type EditCheckResult = string | boolean | { message: string } | void | null | undefined;

/** Where the held edits stand */
export interface HeldEditsState {
  /** How many cells are changed and not yet saved */
  count: number;
  saving: boolean;
  /** True when the last save did not go through */
  failed: boolean;
}

/** Options for edits that wait for your app, a server or a person to settle. */
export interface EditFlowOptions<T = Record<string, unknown>> {
  /**
   * Turns on request mode. The grid no longer writes a user's change. It tells you what was asked, and
   * you change the rows you pass in. Called once for each user action. Undo and redo are off, since
   * the grid keeps no history of changes it did not make. A paste does not add rows in this mode.
   */
  onCellEditRequest?: (params: CellEditRequestParams<T>) => void;
  /**
   * Keeps what a user changes unsaved. Changed cells show a mark, and `saveEdits` or `revertEdits`
   * settles them all together. Each action is still one undo step. Not for server-side rows, which refuse edits.
   */
  holdEdits?: boolean;
  /**
   * Called by `saveEdits` with every held cell. Return a promise to wait. Return `false`, or reject, to
   * keep the edits held and mark the save as failed. Without it, a save clears the marks.
   */
  onSaveEdits?: (params: SaveEditsParams<T>) => void | boolean | Promise<void | boolean>;
  /**
   * Asked before a change from the cell editor or the record form is written, and may take time. The
   * editor stays open and the cell shows it is waiting. A refusal keeps the editor open with the
   * message. `onBeforeCellChange` and `invalidEdits` run after a check passes.
   */
  checkEdits?: (params: CheckEditsParams<T>) => EditCheckResult | Promise<EditCheckResult>;
}

/** What a failed check says, as text. `null` means it passed. */
export async function runEditCheck<T>(
  check: NonNullable<EditFlowOptions<T>['checkEdits']>,
  params: CheckEditsParams<T>,
  fallback: string
): Promise<string | null> {
  let result: EditCheckResult;
  try {
    result = await check(params);
  } catch (err) {
    return err instanceof Error && err.message ? err.message : fallback;
  }
  if (result === false) return fallback;
  if (typeof result === 'string') return result || fallback;
  if (result && typeof result === 'object') return result.message || fallback;
  return null;
}

const same = (a: unknown, b: unknown): boolean =>
  Object.is(a, b) || (a instanceof Date && b instanceof Date && a.getTime() === b.getTime());

interface Held {
  rowId: RowId;
  colKey: ColumnKey;
  original: unknown;
  value: unknown;
}

const keyOf = (rowId: RowId, colKey: ColumnKey) => `${String(rowId)}\u0000${colKey}`;

/**
 * Request mode, held edits and the check for `useCobaltGrid`. It does not write anything itself. The
 * hook calls `gate` on the result of the edit gate, and `note` after each write.
 */
export function useEditFlow<T>(engine: GridEngine<T>, options: EditFlowOptions<T>) {
  const opts = useRef(options);
  opts.current = options;
  const held = useRef(new Map<string, Held>());
  const [status, setStatus] = useState({ saving: false, failed: false });
  const saving = useRef(false);
  const [, setTick] = useState(0);

  /** A held cell whose row or column is gone cannot be saved or put back, so it is dropped. */
  const prune = useCallback(() => {
    if (held.current.size === 0) return;
    const s = engine.getState();
    const cols = new Set(s.columns.map((c) => c.key));
    const gone: Held[] = [];
    for (const [key, h] of held.current) {
      if (engine.getRowById(h.rowId) && cols.has(h.colKey)) continue;
      held.current.delete(key);
      gone.push(h);
    }
    if (gone.length === 0) return;
    engine.batch(() => {
      for (const h of gone) engine.confirmChange({ rowId: h.rowId, colKey: h.colKey });
    });
    setTick((n) => n + 1);
    setStatus((st) => (st.failed ? { ...st, failed: false } : st));
  }, [engine]);

  // Rows removed, or given other keys, take their held cells with them
  useEffect(
    () =>
      engine.onRowsChanged((event: RowsChangedEvent<T>) => {
        if (held.current.size === 0) return;
        for (const { oldId, newId } of event.replaced) {
          for (const [key, h] of Array.from(held.current)) {
            if (h.rowId !== oldId) continue;
            held.current.delete(key);
            held.current.set(keyOf(newId, h.colKey), { ...h, rowId: newId });
          }
        }
        prune();
      }),
    [engine, prune]
  );

  const gate = useCallback(
    <E extends PendingCellEdit<T>>(
      res: GateResult<E>,
      source: CellChangeSource,
      edits: E[],
      /** How a stored value reads to the app: a formula as A1 text */
      shown?: (row: GridRow<T>, col: ColumnDef<T>, stored: unknown) => unknown,
      /** False leaves the request to the caller, which sends `request` once the whole edit is known to go ahead */
      send = true
    ): GateResult<E> & { requested?: E[]; request?: () => void } => {
      const o = opts.current;
      const user = source !== 'undo' && source !== 'redo' && source !== 'revert';
      if (o.onCellEditRequest && user) {
        // A row a paste would add has no key yet
        const requested = res.accepted.filter((e) => e.row.id !== '');
        const request = () => {
          const changes = requested.map((e) => ({ row: e.row, column: e.col, oldValue: shown ? shown(e.row, e.col, e.before) : e.before, newValue: e.value }));
          if (changes.length > 0) o.onCellEditRequest?.({ changes, source });
        };
        if (send) request();
        return { ...res, accepted: [], requested, request };
      }
      // Server-side rows write to the server at once, so there is nothing to hold
      if (o.holdEdits && engine.serverEditing().update && edits.length > 0) {
        return { ...res, accepted: [], refused: [...res.refused, ...res.accepted] };
      }
      return res;
    },
    [engine]
  );

  /** Called after cells were written. Keeps the held list and the marks in step. */
  const note = useCallback(
    (changes: CellMutation[], source: string) => {
      if (!opts.current.holdEdits) return;
      const reverse = source === 'undo';
      let touched = false;
      engine.batch(() => {
        for (const m of changes) {
          const key = keyOf(m.rowId, m.colKey);
          const from = reverse ? m.after : m.before;
          const to = reverse ? m.before : m.after;
          const entry = held.current.get(key);
          const original = entry ? entry.original : from;
          const target = { rowId: m.rowId, colKey: m.colKey };
          if (same(original, to)) {
            if (entry) {
              held.current.delete(key);
              engine.confirmChange(target);
              touched = true;
            }
          } else {
            held.current.set(key, { rowId: m.rowId, colKey: m.colKey, original, value: to });
            engine.markPending(target);
            touched = true;
          }
        }
      });
      // A failed save is about the set that was tried, so a changed set starts clean
      if (touched) setStatus((st) => (st.failed ? { ...st, failed: false } : st));
    },
    [engine]
  );

  /** The record form asks for a new record. True when the app was asked, so nothing is added here. */
  const requestAdd = useCallback((changes: EditChange<T>[]): boolean => {
    const request = opts.current.onCellEditRequest;
    if (!request) return false;
    request({ changes, source: 'add' });
    return true;
  }, []);

  const isHeld = useCallback((rowId: RowId, colKey: ColumnKey) => held.current.has(keyOf(rowId, colKey)), []);

  const list = useCallback((): HeldEdit<T>[] => {
    const s = engine.getState();
    const cols = new Map(s.columns.map((c) => [c.key, c]));
    const out: HeldEdit<T>[] = [];
    for (const h of held.current.values()) {
      const row = engine.getRowById(h.rowId);
      const column = cols.get(h.colKey);
      if (!row || !column) continue;
      out.push({ rowId: h.rowId, colKey: h.colKey, row, column, oldValue: h.original, newValue: h.value });
    }
    return out;
  }, [engine]);

  const save = useCallback(async (): Promise<boolean> => {
    if (saving.current) return false;
    prune();
    const changes = list();
    if (changes.length === 0) return true;
    saving.current = true;
    setStatus({ saving: true, failed: false });
    let ok: boolean;
    try {
      ok = (await opts.current.onSaveEdits?.({ changes })) !== false;
    } catch {
      ok = false;
    }
    saving.current = false;
    if (ok) {
      engine.batch(() => {
        for (const c of changes) {
          const key = keyOf(c.rowId, c.colKey);
          const entry = held.current.get(key);
          if (!entry) continue;
          // Changed again while the save ran: what was saved becomes the starting point
          if (same(entry.value, c.newValue)) {
            held.current.delete(key);
            engine.confirmChange({ rowId: c.rowId, colKey: c.colKey });
          } else entry.original = c.newValue;
        }
      });
      // Rows that went while the save ran leave nothing to save
      prune();
    }
    setStatus({ saving: false, failed: !ok });
    return ok;
  }, [engine, list, prune]);

  /** The writes that put every held cell back. The hook runs them as one undo step. */
  const revertEdits = useCallback(
    () => {
      prune();
      return list().map((h) => ({ rowId: h.rowId, colKey: h.colKey, value: h.oldValue }));
    },
    [list, prune]
  );

  const state: HeldEditsState = { count: held.current.size, saving: status.saving, failed: status.failed };
  return useMemo(
    () => ({
      gate,
      note,
      prune,
      requestAdd,
      list,
      isHeld,
      save,
      revertEdits,
      state,
      check: options.checkEdits ? (p: CheckEditsParams<T>, fallback: string) => runEditCheck(opts.current.checkEdits!, p, fallback) : undefined,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [gate, note, prune, requestAdd, list, isHeld, save, revertEdits, state.count, state.saving, state.failed, Boolean(options.checkEdits)]
  );
}
