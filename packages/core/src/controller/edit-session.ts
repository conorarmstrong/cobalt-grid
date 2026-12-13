import { getCellValue } from '../data-pipeline.js';
import { isColumnFormulaEnabled } from '../formula-sheet.js';
import type { GridEngine } from '../grid-engine.js';
import type { CellMutation } from '../history.js';
import type { CellChangeSource, CellUpdate, ColumnDef, ColumnKey, GridRow, RowId } from '../types.js';
import type { GateResult, InvalidEdits, PendingCellEdit } from './edit-gate.js';

/** What `commitCellEdit` did. `blocked` and `reverted` carry the reason, from `invalidEdits`. */
export type EditOutcome =
  | { status: 'applied' | 'unchanged' | 'refused' }
  | { status: 'blocked' | 'reverted'; message: string };

/** What `commitCellEdits` did. `ok` is false when nothing was written. */
export interface CellEditsResult {
  ok: boolean;
  /** The cells that were written */
  mutations: CellMutation[];
  /** Cells held back by `invalidEdits`, with the reason */
  invalid: { rowId: RowId; colKey: ColumnKey; message: string }[];
  /** Cells `onBeforeCellChange` refused */
  refused: number;
  /** True when `onCellEditRequest` took the change, so `ok` is true and nothing was written here */
  requested?: boolean;
}

/** The gate's answer, with the cells an app took through `onCellEditRequest` */
export type GatedEdits<E> = GateResult<E> & { requested?: E[]; request?: () => void };

/** What a write tells its host, once the cells are stored */
export interface EditWrite {
  label: string;
  source: CellChangeSource;
  mutations: CellMutation[];
  /** For the audit trail */
  audit: { action: 'cell-edit' | 'formula-edit' | 'batch-edit'; summary: string };
}

/** What the edit commit path needs from the grid that runs it. */
export interface EditSessionDeps<T> {
  engine: GridEngine<T>;
  /** Turns typed A1 text into the bound text that is stored. Other values come back as they were. */
  bind: (value: unknown, col: ColumnDef<T>) => unknown;
  /** Runs every checker over the edits. `send` false leaves an `onCellEditRequest` call to the caller. */
  gate: <E extends PendingCellEdit<T>>(
    edits: E[],
    source: CellChangeSource,
    send?: boolean,
    override?: { mode?: InvalidEdits; unchecked?: boolean }
  ) => GatedEdits<E>;
  /** The `invalidEdits` mode now */
  mode: () => InvalidEdits | undefined;
  /** True when the grid reads `=` text as a formula */
  formulas: boolean;
  /** True when this A1 text is the formula the cell holds already, so it is no change */
  sameFormula?: (row: GridRow<T>, col: ColumnDef<T>, text: string) => boolean;
  /** Called once cells are stored: history, audit trail, validation and the change events, in the host's order */
  wrote: (write: EditWrite) => void;
}

/** What a cell holds now, a formula as its bound text */
const storedOf = <T>(row: GridRow<T>, col: ColumnDef<T>): unknown => row.formulas?.[col.key] ?? getCellValue(row, col);

/**
 * The other cells that edits of columns with `onEditCascade` change. Cells already in `edits`, and
 * cells that hold the value already, are left out.
 */
export function cascadeEdits<T>(deps: EditSessionDeps<T>, edits: PendingCellEdit<T>[]): PendingCellEdit<T>[] {
  const { engine, bind } = deps;
  const s = engine.getState();
  const at = (rowId: RowId, colKey: ColumnKey) => `${String(rowId)}\u0000${colKey}`;
  const taken = new Set(edits.map((e) => at(e.row.id, e.col.key)));
  const out: PendingCellEdit<T>[] = [];
  for (const e of edits) {
    if (!e.col.onEditCascade) continue;
    let changes: ReturnType<NonNullable<ColumnDef<T>['onEditCascade']>>;
    try {
      changes = e.col.onEditCascade({ row: e.row, column: e.col, before: e.before, after: bind(e.value, e.col), context: engine.getContext() });
    } catch {
      // A callback that throws adds nothing
      continue;
    }
    for (const c of changes ?? []) {
      const row = engine.getRowById(c.rowId ?? e.row.id);
      const col = s.columns.find((k) => k.key === c.colKey);
      if (!row || !col || taken.has(at(row.id, col.key))) continue;
      taken.add(at(row.id, col.key));
      const before = storedOf(row, col);
      if (before === bind(c.value, col)) continue;
      out.push({ row, col, before, value: c.value });
    }
  }
  return out;
}

/**
 * Writes several cells as one step. `partial` is the `applyEdits` case: cells that are refused or
 * invalid are left out and the rest are written. Without it one invalid cell stops the write.
 */
export function commitCellEdits<T>(
  deps: EditSessionDeps<T>,
  edits: { rowId: RowId; colKey: ColumnKey; value: unknown }[],
  label: string,
  confirm: ((mutations: CellMutation[]) => boolean) | undefined,
  source: CellChangeSource = 'rowEdit',
  extra?: { partial?: boolean; validate?: boolean }
): CellEditsResult {
  const { engine, bind, gate } = deps;
  const s = engine.getState();
  const pending: PendingCellEdit<T>[] = [];
  for (const e of edits) {
    const row = engine.getRowById(e.rowId);
    const col = s.columns.find((c) => c.key === e.colKey);
    if (!row || !col) continue;
    const before = storedOf(row, col);
    if (before === bind(e.value, col)) continue;
    pending.push({ row, col, before, value: e.value });
  }
  // In request mode the app is asked only once the whole edit is known to go ahead
  const gated = gate(pending, source, false, extra?.partial ? { mode: 'block', unchecked: extra.validate === false } : undefined);
  const result: CellEditsResult = {
    ok: false,
    mutations: [],
    invalid: gated.invalid.map((i) => ({ rowId: i.edit.row.id, colKey: i.edit.col.key, message: i.message })),
    refused: gated.refused.length,
  };
  const mode = extra?.partial ? 'block' : deps.mode();
  if (gated.invalid.length > 0 && mode !== 'revert' && !extra?.partial) return result;
  const base = gated.requested ?? gated.accepted;
  // A column that cascades adds the cells its edit changes, checked the same way
  let more: GatedEdits<PendingCellEdit<T>> | null = null;
  if (!extra?.partial && base.some((e) => e.col.onEditCascade)) {
    const others = cascadeEdits(deps, base);
    if (others.length > 0) {
      more = gate(others, 'cascade', false);
      result.refused += more.refused.length;
      result.invalid.push(...more.invalid.map((i) => ({ rowId: i.edit.row.id, colKey: i.edit.col.key, message: i.message })));
      if (more.refused.length > 0 || more.invalid.length > 0) return result;
    }
  }
  const updates: CellUpdate[] = [];
  const wanted: CellMutation[] = [];
  for (const e of [...base, ...(more?.requested ?? more?.accepted ?? [])]) {
    const value = bind(e.value, e.col);
    if (e.before === value) continue;
    updates.push({ rowId: e.row.id, colKey: e.col.key, value });
    wanted.push({ rowId: e.row.id, colKey: e.col.key, before: e.before, after: value });
  }
  if (confirm && !confirm(wanted)) return result;
  result.ok = !extra?.partial || (result.refused === 0 && result.invalid.length === 0);
  if (gated.requested) {
    gated.request?.();
    more?.request?.();
    result.requested = wanted.length > 0;
    return result;
  }
  result.mutations = wanted;
  if (updates.length === 0) return result;
  engine.updateCells(updates);
  deps.wrote({
    label,
    source,
    mutations: result.mutations,
    audit: { action: 'batch-edit', summary: `${label}: ${result.mutations.length} cells` },
  });
  return result;
}

/** Writes one cell from the user: the editor, formula bar or a toggle. */
export function commitCellEdit<T>(
  deps: EditSessionDeps<T>,
  rowId: RowId,
  colKey: ColumnKey,
  typedValue: unknown,
  label = 'Cell Edit',
  source: CellChangeSource = 'edit'
): EditOutcome {
  const { engine, bind } = deps;
  const s = engine.getState();
  const row = engine.getRowById(rowId);
  const col = s.columns.find((c) => c.key === colKey);
  if (!row || !col) return { status: 'unchanged' };

  let nextValue = bind(typedValue, col);
  const before = storedOf(row, col);
  if (before === nextValue) return { status: 'unchanged' };
  // An unchanged formula shown as A1 text binds to what is already stored
  if (deps.sameFormula && col.formulas !== false && typeof nextValue === 'string' && nextValue.startsWith('=') && deps.sameFormula(row, col, nextValue)) {
    return { status: 'unchanged' };
  }

  const invalidStatus = () => (deps.mode() === 'revert' ? 'reverted' : 'blocked');
  // An edit that cascades is written with the cells it changes, as one step
  if (col.onEditCascade) {
    const r = commitCellEdits(deps, [{ rowId, colKey, value: typedValue }], label, undefined, source);
    if (r.refused > 0) return { status: 'refused' };
    if (r.invalid.length > 0) return { status: invalidStatus(), message: r.invalid[0].message };
    return { status: r.mutations.length > 0 ? 'applied' : 'unchanged' };
  }
  const gated = deps.gate([{ row, col, before, value: typedValue }], source);
  if (gated.refused.length > 0) return { status: 'refused' };
  if (gated.invalid.length > 0) return { status: invalidStatus(), message: gated.invalid[0].message };
  // Request mode: the app was told, and nothing is written here
  if (gated.accepted.length === 0) return { status: 'unchanged' };
  if (gated.accepted[0].value !== typedValue) {
    nextValue = bind(gated.accepted[0].value, col);
    if (before === nextValue) return { status: 'unchanged' };
  }

  // A server-side source that takes no edits changes nothing
  if (!engine.updateCell(rowId, colKey, nextValue)) return { status: 'unchanged' };
  const mutation: CellMutation = { rowId, colKey, before, after: nextValue };
  deps.wrote({
    label,
    source,
    mutations: [mutation],
    audit: {
      action: isColumnFormulaEnabled(col, deps.formulas) && typeof nextValue === 'string' && nextValue.startsWith('=') ? 'formula-edit' : 'cell-edit',
      summary: `${label} (${String(rowId)}.${colKey})`,
    },
  });
  return { status: 'applied' };
}

/**
 * How the keys and the pointer start, move and end an edit. Step 6 adds the functions that read it. The type is here so the
 * renderer's contracts can name it. The unions are the contract's and are not yet checked against the React prop types.
 */
export interface EditRules {
  editTrigger: 'type' | 'dblclick' | 'f2' | 'click' | 'none' | ReadonlyArray<string>;
  editEnterMoves: 'down' | 'right' | 'none' | 'downThenRight';
  editTabMoves: 'right' | 'none';
  editBlur: 'commit' | 'cancel';
  rowMode: boolean;
}
