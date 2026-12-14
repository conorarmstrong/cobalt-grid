import { useCallback, useEffect, useRef, useState } from 'react';
import type { CellMutation, ColumnDef, GridEngine, GridRow, GridState, RowId } from '@cobalt-grid/core';
import { getCellValue, isColumnFormulaEnabled } from '@cobalt-grid/core';
import type { RowEdit, RowEditSession } from '@cobalt-grid/core/internal';
import type { BeforeCellChangeParams, BeforeCellChangeResult, InvalidEdits } from '../../hooks/cellEditGate.js';
import type { EditChange } from '../../hooks/editFlow.js';
import type { PasteResult, UseCobaltGridResult, ValidateFormulaParams } from '../../hooks/useCobaltGrid.js';
import type { CellEditorParams, EditMove } from './GridRow.js';
import { parseEntryText } from '../../hooks/cellEditGate.js';
import type { Translate } from './locale.js';
import { editorsPart, inputPart } from '../lazyParts.js';
import { unreadableKey } from './richColumns.js';
import { canSpreadGroup, limitColumnNumber, type EditBlur, type EditEnterMoves, type EditTrigger } from './editOptions.js';

export type { EditBlur, EditEnterMoves, EditTrigger } from './editOptions.js';

export type { BeforeCellChangeParams, BeforeCellChangeResult, InvalidEdits } from '../../hooks/cellEditGate.js';

export interface CellEditStartParams<T = Record<string, unknown>> {
  row: GridRow<T>;
  column: ColumnDef<T>;
  rowIndex: number;
  colIndex: number;
  /** What the editor opens on. A formula is its text. */
  value: unknown;
  /** The character typed to start the edit, if that is how it started */
  initialText: string | null;
}

export interface CellEditStopParams<T = Record<string, unknown>> {
  row: GridRow<T>;
  column: ColumnDef<T>;
  rowIndex: number;
  colIndex: number;
  /** What the cell holds now */
  value: unknown;
  /** True when the edit was abandoned: Escape, or the row or column went away */
  cancelled: boolean;
  /** True when the cell's value changed */
  changed: boolean;
}

export interface RowEditStartParams<T = Record<string, unknown>> {
  row: GridRow<T>;
  rowIndex: number;
}

export interface RowEditStopParams<T = Record<string, unknown>> {
  row: GridRow<T>;
  /** The cells that will be written. Empty when nothing changed or the edit was cancelled. */
  changes: CellMutation[];
  cancelled: boolean;
}

/** Props that control editing. `CobaltGridProps` includes them. */
export interface CobaltGridEditingProps<T = Record<string, unknown>> {
  /** Called before an editor opens. Return `false` to stop it. Not called in `editMode="row"`, which uses `onRowEditStart`. */
  onCellEditStart?: (params: CellEditStartParams<T>) => boolean | void;
  /** Called when an editor closes, after the value is saved or the edit is cancelled */
  onCellEditStop?: (params: CellEditStopParams<T>) => void;
  /**
   * Asked before each cell a user changes is written, whatever the way: editor, formula bar, boolean
   * toggle, paste, cut, clear, fill, undo, redo or row edit. Return `false` to refuse the cell, or
   * `{ value }` to store another value. Undo and redo can refuse only. It must answer at once.
   */
  onBeforeCellChange?: (params: BeforeCellChangeParams<T>) => BeforeCellChangeResult;
  /**
   * What happens to a typed or pasted value that a column validator or the unreadable-entry check
   * rejects. `'keep'` (default) stores it and marks the cell. `'block'` keeps the editor open with the
   * message. `'revert'` puts the old value back and shows a notice. Paste and fill skip such cells and count them.
   */
  invalidEdits?: InvalidEdits;
  /**
   * Asked about each typed or pasted formula, after the built-in check that it can be read. Return a
   * message, or `false`, to refuse it. Anything else passes it. What a refusal does follows `invalidEdits`.
   */
  validateFormula?: (params: ValidateFormulaParams<T>) => string | false | null | void;
  /** `'cell'` (default) edits one cell. `'row'` opens an editor in every editable cell of the row and saves them together. */
  editMode?: 'cell' | 'row';
  /** Called before a row edit opens. Return `false` to stop it. */
  onRowEditStart?: (params: RowEditStartParams<T>) => boolean | void;
  /** Called when a row edit ends. Return `false` from a save to keep the editors open. */
  onRowEditStop?: (params: RowEditStopParams<T>) => boolean | void;
  /**
   * What starts an edit with the pointer. `'doubleClick'` (default), `'click'` for one click on a
   * cell, `'secondClick'` for a click on the cell that is already the only one selected, or
   * `'keyboard'` for none. Typing, F2 and Enter start an edit in every mode.
   */
  editTrigger?: EditTrigger;
  /** Where the active cell goes when Enter ends an edit: `'down'` (default), `'right'` or `'stay'`. Shift moves the other way. */
  editEnterMoves?: EditEnterMoves;
  /** Where the active cell goes when Tab ends an edit: `'right'` (default), `'down'` or `'stay'`. Shift moves the other way. */
  editTabMoves?: EditEnterMoves;
  /** What clicking away from an editor does: `'commit'` (default) keeps the value, `'cancel'` drops it. Not in `editMode="row"`. */
  editBlur?: EditBlur;
  /** Ctrl or Cmd with Enter in a cell editor writes the value into every editable cell of the selection, as one undo step. Without it, that key does what Enter does. */
  fillSelectionOnCtrlEnter?: boolean;
}

/** What the row hands each editor besides the usual parameters */
export type EditorExtras = Partial<
  Pick<CellEditorParams, 'error' | 'errorTick' | 'autoFocus' | 'rowMode' | 'draft' | 'onDraft' | 'initialText' | 'cancelOnBlur' | 'commitRange'>
>;

interface OpenCell<T> {
  row: GridRow<T>;
  col: ColumnDef<T>;
  rowIndex: number;
  colIndex: number;
}

/**
 * The state of a row edit, kept by core's `RowEditSession`, which loads with the input part. A row edit starts with a key or a press, which
 * come through that part, so it has loaded by then. A row that is not open has nothing to draft.
 */
function rowSessionHolder() {
  let session: RowEditSession | null = null;
  return {
    get current(): RowEdit | null {
      return session?.current ?? null;
    },
    /** Only read while a row is open */
    get drafts(): RowEditSession['drafts'] {
      return session!.drafts;
    },
    /** Needs the part, which `ready` says is there */
    ready: () => inputPart.get() !== undefined,
    begin<T>(state: Pick<GridState<T>, 'visibleColumns' | 'treeData' | 'readOnly'>, row: GridRow<T>, rowIndex: number, focusKey: string, initialText: string | null): RowEdit {
      session ??= new (inputPart.get()!.RowEditSession)();
      return session.begin(state, row, rowIndex, focusKey, initialText);
    },
    draft: (colKey: string, value: unknown, held: unknown) => session?.draft(colKey, value, held),
    nextKey: (from: string, move: 'right' | 'left') => session?.nextKey(from, move),
    cancel: (): RowEdit | null => session?.cancel() ?? null,
  };
}

export interface CellEditingArgs<T> {
  props: CobaltGridEditingProps<T>;
  engine: GridEngine<T>;
  stateRef: { current: GridState<T> };
  hook: UseCobaltGridResult<T>;
  /** The built-in parsing of typed text */
  coerce: (col: ColumnDef<T>, value: unknown) => unknown;
  enableFormulas: boolean;
  selectCell: (rowIndex: number, colIndex: number) => void;
  moveAfterEdit: (rowIndex: number, colIndex: number, move: EditMove) => void;
  scrollToCell: (rowIndex: number, colIndex: number) => void;
  focusGrid: () => void;
  showNotice: (text: string) => void;
  t: Translate;
}

export interface CellEditing<T> {
  /** Runs before an editor opens. `refused` means do not open it. */
  begin: (rowIndex: number, colIndex: number, initialText: string | undefined) => 'go' | 'refused';
  commitEdit: (rowIndex: number, colIndex: number, value: unknown, move: EditMove) => void;
  cancelEdit: () => void;
  /**
   * Ends the open edit from code. With `cancel` the value is dropped. Otherwise the editor's value
   * is saved. False when the edit stays open, as when `invalidEdits="block"` refused the value.
   */
  stop: (cancel: boolean) => boolean;
  /** Saves the formula bar text into the active cell */
  commitFormulaBar: (row: GridRow<T>, col: ColumnDef<T>, text: string) => 'done' | 'blocked' | 'reverted';
  /**
   * Called when a click lands on a cell outside the editor. `stay` means the edit is blocked and the
   * click must not move on. In row mode a click on another row saves the row.
   */
  settle: (rowIndex: number) => 'close' | 'stay';
  /** Tells the user about cells a fill left out */
  reportFill: (result: PasteResult) => void;
  /** True when this cell shows an editor because its row is being edited */
  rowEditCell: (row: GridRow<T>, col: ColumnDef<T>) => boolean;
  editorExtras: (row: GridRow<T>, col: ColumnDef<T>) => EditorExtras | undefined;
  /** Changes when the editors of the open row need to draw again */
  tick: number;
}

/**
 * Everything about starting, ending and refusing edits that is not drawing: the edit events, the
 * `invalidEdits` modes for the editor and formula bar, and row editing. The checks on the values
 * themselves are in `useCobaltGrid`.
 */
export function useCellEditing<T>(args: CellEditingArgs<T>): CellEditing<T> {
  const a = useRef(args);
  a.current = args;
  const [tick, setTick] = useState(0);
  const [rowSession] = useState(rowSessionHolder);
  const open = useRef<OpenCell<T> | null>(null);
  const cellError = useRef<{ rowId: RowId; colKey: string; message: string; n: number } | null>(null);
  const errorCount = useRef(0);
  /** The cell whose value `checkEdits` is looking at. Anything else that happens to the editor drops it. */
  const checking = useRef<{ rowId: RowId; colKey: string } | null>(null);
  const bump = useCallback(() => setTick((n) => n + 1), []);

  const parse = useCallback((row: GridRow<T>, col: ColumnDef<T>, value: unknown): unknown => {
    const { coerce, enableFormulas } = a.current;
    // An option picked from a list is a value already
    const limit = (v: unknown) => limitColumnNumber(col as ColumnDef<unknown>, v);
    if (typeof value !== 'string' || col.searchable || col.loadOptions || col.dataType === 'select') return limit(coerce(col, value));
    return limit(parseEntryText(value, row, col, isColumnFormulaEnabled(col, enableFormulas), (text) => coerce(col, text)));
  }, []);

  /** What a cell holds now, as the editor shows it: a formula as A1 text */
  const oldOf = useCallback((row: GridRow<T>, col: ColumnDef<T>, rowIndex?: number, colIndex?: number): unknown => {
    const { stateRef, hook } = a.current;
    const s = stateRef.current;
    const ri = rowIndex ?? s.visibleRows.findIndex((r) => r.id === row.id);
    const ci = colIndex ?? s.visibleColumns.findIndex((c) => c.key === col.key);
    return ri >= 0 && ci >= 0 ? hook.getRawFormulaOrValue(ri, ci) : (row.formulas?.[col.key] ?? getCellValue(row, col));
  }, []);

  const rowChecking = useRef(false);
  const barChecking = useRef(false);

  const stopCheck = useCallback(() => {
    const c = checking.current;
    checking.current = null;
    // A held cell keeps its mark
    if (c && !a.current.hook.isEditHeld(c.rowId, c.colKey)) a.current.engine.confirmChange({ rowId: c.rowId, colKey: c.colKey });
  }, []);

  const closeCell = useCallback((cancelled: boolean, changed: boolean) => {
    const cur = open.current;
    open.current = null;
    cellError.current = null;
    stopCheck();
    if (!cur) return;
    const { props, engine } = a.current;
    const row = engine.getRowById(cur.row.id) ?? cur.row;
    props.onCellEditStop?.({
      row,
      column: cur.col,
      rowIndex: cur.rowIndex,
      colIndex: cur.colIndex,
      value: row.formulas?.[cur.col.key] ?? getCellValue(row, cur.col),
      cancelled,
      changed,
    });
  }, [stopCheck]);

  const endRow = useCallback(() => {
    rowSession.cancel();
    a.current.engine.setEditingCell(null);
    a.current.focusGrid();
    bump();
  }, [bump, rowSession]);

  const cancelRow = useCallback(() => {
    const r = rowSession.cancel();
    if (!r) return;
    const row = a.current.engine.getRowById(r.rowId);
    if (row) a.current.props.onRowEditStop?.({ row, changes: [], cancelled: true });
    a.current.engine.setEditingCell(null);
    a.current.focusGrid();
    bump();
  }, [bump, rowSession]);

  /** Saves the drafts of the open row. Returns false when the editors stay open. */
  const saveRow = useCallback((checked = false): boolean => {
    const r = rowSession.current;
    if (!r) return true;
    const { engine, hook, props, showNotice, t } = a.current;
    const row = engine.getRowById(r.rowId);
    if (!row) {
      endRow();
      return true;
    }
    const cols = new Map(engine.getState().columns.map((c) => [c.key, c]));
    const edits: { rowId: RowId; colKey: string; value: unknown }[] = [];
    for (const [colKey, draft] of rowSession.drafts.entries(r.rowId)) {
      const col = cols.get(colKey);
      if (col) edits.push({ rowId: row.id, colKey, value: parse(row, col, draft) });
    }
    // `checkEdits` sees every change of the row at once. The editors stay open while it answers.
    if (hook.runCheck && !checked) {
      if (rowChecking.current) return false;
      const changes: EditChange<T>[] = [];
      for (const e of edits) {
        const column = cols.get(e.colKey);
        const before = column ? oldOf(row, column) : undefined;
        if (column && !Object.is(before, e.value)) changes.push({ row, column, before, after: e.value });
      }
      if (changes.length > 0) {
        rowChecking.current = true;
        bump();
        void hook.runCheck({ changes, source: 'edit' }, t('editCheckFailed')).then((message) => {
          rowChecking.current = false;
          // The edit ended, or moved to another row, while the check ran
          if (rowSession.current !== r) return;
          if (message !== null) {
            showNotice(message);
            bump();
            return;
          }
          saveRow(true);
        });
        return false;
      }
    }
    const result = hook.commitCellEdits(edits, 'Row Edit', (changes) => props.onRowEditStop?.({ row, changes, cancelled: false }) !== false);
    if (!result.ok) {
      r.errors = new Map(result.invalid.map((i) => [i.colKey, i.message]));
      errorCount.current++;
      if (result.invalid.length > 0) {
        showNotice(result.invalid[0].message);
        const first = result.invalid[0].colKey;
        if (first !== r.focusKey) focusRowCell(first);
      }
      bump();
      return false;
    }
    if (result.invalid.length > 0) showNotice(t('editReverted', { message: result.invalid[0].message }));
    endRow();
    return true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bump, endRow, oldOf, parse]);

  function focusRowCell(colKey: string) {
    const r = rowSession.current;
    if (!r) return;
    const { engine, stateRef, selectCell, scrollToCell } = a.current;
    const colIndex = stateRef.current.visibleColumns.findIndex((c) => c.key === colKey);
    if (colIndex < 0) return;
    r.focusKey = colKey;
    r.initialText = null;
    selectCell(r.rowIndex, colIndex);
    scrollToCell(r.rowIndex, colIndex);
    engine.setEditingCell({ rowIndex: r.rowIndex, colIndex, rowId: r.rowId, colKey });
    bump();
  }

  const begin = useCallback<CellEditing<T>['begin']>(
    (rowIndex, colIndex, initialText) => {
      const { props, stateRef, hook } = a.current;
      const s = stateRef.current;
      const row = s.visibleRows[rowIndex];
      const col = s.visibleColumns[colIndex];
      if (!row || !col) return 'refused';
      if (props.editMode === 'row') {
        const open = rowSession.current;
        if (open && open.rowId !== row.id && !saveRow()) return 'refused';
        if (open && open.rowId === row.id) return 'go';
        if (!rowSession.ready()) {
          // The part that keeps the row edit is not here yet. The next try finds it.
          void inputPart.load().catch(() => undefined);
          return 'refused';
        }
        if (props.onRowEditStart?.({ row, rowIndex }) === false) return 'refused';
        rowSession.begin(s, row, rowIndex, col.key, initialText ?? null);
        return 'go';
      }
      const value = hook.getRawFormulaOrValue(rowIndex, colIndex);
      if (props.onCellEditStart?.({ row, column: col, rowIndex, colIndex, value, initialText: initialText ?? null }) === false) {
        return 'refused';
      }
      if (open.current) closeCell(true, false);
      open.current = { row, col, rowIndex, colIndex };
      cellError.current = null;
      return 'go';
    },
    [closeCell, saveRow, rowSession]
  );

  /** Writes a cell the editor holds, and closes the editor unless the entry is blocked */
  function finishCell(rowIndex: number, colIndex: number, typed: unknown, move: EditMove) {
    const { engine, stateRef, hook, moveAfterEdit, focusGrid, showNotice, t } = a.current;
    const row = stateRef.current.visibleRows[rowIndex];
    const col = stateRef.current.visibleColumns[colIndex];
    if (!row || !col) return;
    const outcome = hook.commitCellEdit(row.id, col.key, typed, 'Cell Edit', 'edit');
    if (outcome.status === 'blocked') {
      cellError.current = { rowId: row.id, colKey: col.key, message: outcome.message, n: ++errorCount.current };
      showNotice(outcome.message);
      bump();
      return;
    }
    if (outcome.status === 'reverted') showNotice(t('editReverted', { message: outcome.message }));
    engine.setEditingCell(null);
    closeCell(false, outcome.status === 'applied');
    moveAfterEdit(rowIndex, colIndex, move);
    focusGrid();
  }

  /** Edits a group's total by writing the rows under it. The code for it loads when it is first used. */
  function spread(rowIndex: number, colIndex: number, row: GridRow<T>, col: ColumnDef<T>, typed: unknown, move: EditMove) {
    const cur = open.current;
    if (!cur) return;
    editorsPart
      .load()
      .then(({ spreadGroup }) => {
        // The edit may have ended while the code loaded
        if (open.current !== cur) return;
        const { engine, hook, moveAfterEdit, focusGrid, showNotice, t } = a.current;
        const out = spreadGroup<T>({ engine, hook, row, col, value: typed, unreadable: t(unreadableKey(col)) });
        if (out.status === 'blocked' || out.status === 'reverted') {
          cellError.current = { rowId: row.id, colKey: col.key, message: out.message, n: ++errorCount.current };
          showNotice(out.message);
          bump();
          return;
        }
        engine.setEditingCell(null);
        closeCell(false, out.status === 'applied');
        moveAfterEdit(rowIndex, colIndex, move);
        focusGrid();
      })
      .catch(() => a.current.showNotice(a.current.t('loadFailed')));
  }

  const commitEdit = useCallback<CellEditing<T>['commitEdit']>(
    (rowIndex, colIndex, value, move) => {
      const { engine, stateRef, hook, focusGrid, t } = a.current;
      const s = stateRef.current;
      const row = s.visibleRows[rowIndex];
      const col = s.visibleColumns[colIndex];
      if (rowSession.current) {
        if (!col) return;
        // A value that is what the cell holds is no change, and takes back an earlier draft
        rowSession.draft(col.key, value, hook.getRawFormulaOrValue(rowIndex, colIndex));
        if (move === 'down' || move === 'up') saveRow();
        else if (move === 'right' || move === 'left') {
          const next = rowSession.nextKey(col.key, move);
          if (next !== undefined) focusRowCell(next);
        }
        return;
      }
      // The edit was cancelled already, as by `stopEditing(true)`: the closing editor has nothing to save
      if (!open.current) return;
      if (!row || !col) {
        engine.setEditingCell(null);
        closeCell(true, false);
        focusGrid();
        return;
      }
      // A total edited on a group row, or an aggregated tree parent, is spread over the rows under it
      const tree = engine.getState().treeData;
      if (row.kind === 'group' || canSpreadGroup(col, row, false, tree.enabled && tree.aggregate === true)) {
        spread(rowIndex, colIndex, row, col, parse(row, col, value), move);
        return;
      }
      const typed = parse(row, col, value);
      if (checking.current) return;
      const check = hook.runCheck;
      if (check && !Object.is(typed, hook.getRawFormulaOrValue(rowIndex, colIndex))) {
        // Wait for the check. The editor stays open and the cell shows it is waiting.
        const target = { rowId: row.id, colKey: col.key };
        checking.current = target;
        engine.markPending(target);
        bump();
        void check(
          { changes: [{ row, column: col, before: hook.getRawFormulaOrValue(rowIndex, colIndex), after: typed }], source: 'edit' },
          t('editCheckFailed')
        ).then((message) => {
          // The edit was cancelled, or moved elsewhere, while the check ran
          if (checking.current !== target) return;
          stopCheck();
          const at = stateRef.current.visibleRows.findIndex((r) => r.id === target.rowId);
          const col2 = stateRef.current.visibleColumns.findIndex((c) => c.key === target.colKey);
          if (at < 0 || col2 < 0) return;
          if (message !== null) {
            cellError.current = { rowId: target.rowId, colKey: target.colKey, message, n: ++errorCount.current };
            a.current.showNotice(message);
            bump();
            return;
          }
          finishCell(at, col2, typed, move);
        });
        return;
      }
      finishCell(rowIndex, colIndex, typed, move);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [bump, closeCell, parse, saveRow]
  );

  const cancelEdit = useCallback(() => {
    if (rowSession.current) {
      cancelRow();
      return;
    }
    a.current.engine.setEditingCell(null);
    closeCell(true, false);
    a.current.focusGrid();
  }, [cancelRow, closeCell, rowSession]);

  const commitFormulaBar = useCallback<CellEditing<T>['commitFormulaBar']>(
    (row, col, text) => {
      const { hook, showNotice, t } = a.current;
      const typed = parse(row, col, text);
      const settled = (outcome: ReturnType<typeof hook.commitCellEdit>): 'done' | 'blocked' | 'reverted' => {
        if (outcome.status === 'blocked') {
          showNotice(outcome.message);
          return 'blocked';
        }
        if (outcome.status === 'reverted') {
          showNotice(t('editReverted', { message: outcome.message }));
          return 'reverted';
        }
        return 'done';
      };
      const before = oldOf(row, col);
      if (hook.runCheck && !Object.is(before, typed)) {
        if (barChecking.current) return 'blocked';
        barChecking.current = true;
        const target = { rowId: row.id, colKey: col.key };
        a.current.engine.markPending(target);
        void hook.runCheck({ changes: [{ row, column: col, before, after: typed }], source: 'edit' }, t('editCheckFailed')).then((message) => {
          barChecking.current = false;
          if (!a.current.hook.isEditHeld(target.rowId, target.colKey)) a.current.engine.confirmChange(target);
          if (message !== null) {
            showNotice(message);
            return;
          }
          if (settled(hook.commitCellEdit(row.id, col.key, typed, 'Formula Bar Edit', 'formulaBar')) === 'done') a.current.focusGrid();
        });
        // The bar keeps the text while the check runs
        return 'blocked';
      }
      return settled(hook.commitCellEdit(row.id, col.key, typed, 'Formula Bar Edit', 'formulaBar'));
    },
    [oldOf, parse]
  );

  const settle = useCallback<CellEditing<T>['settle']>(
    (rowIndex) => {
      const { engine, props, stateRef } = a.current;
      const r = rowSession.current;
      if (r) {
        if (stateRef.current.visibleRows[rowIndex]?.id === r.rowId) return 'stay';
        return saveRow() ? 'close' : 'stay';
      }
      // The editor commits when it loses focus. A browser that takes an editor out of the page does not send that, so it is sent here,
      // before the click moves on. If the editor stays open, the entry was refused.
      const el = document.activeElement;
      if (el instanceof HTMLElement && el.closest('.cg-cell-editing, .cg-editor-pop')) el.blur();
      if (props.invalidEdits !== 'block') return 'close';
      return engine.getState().editingCell ? 'stay' : 'close';
    },
    [saveRow, rowSession]
  );

  const forceCommit = useRef(false);

  const stop = useCallback<CellEditing<T>['stop']>(
    (cancel) => {
      const { engine } = a.current;
      if (!engine.getState().editingCell) return true;
      if (cancel) {
        cancelEdit();
        return true;
      }
      if (rowSession.current) return saveRow();
      // The editor commits when it loses focus
      const el = document.activeElement;
      forceCommit.current = true;
      if (el instanceof HTMLElement && el.closest('.cg-cell-editing, .cg-editor-pop')) el.blur();
      forceCommit.current = false;
      return !engine.getState().editingCell;
    },
    [cancelEdit, saveRow, rowSession]
  );

  /** Ctrl or Cmd with Enter: the value goes into every editable cell of the selection, as one undo step */
  const commitRange = useCallback(
    (value: unknown) => {
      const cur = open.current;
      if (!cur) return;
      // Typing in one cell is the common case, so the code for a whole range loads only when it is used
      editorsPart
        .load()
        .then(({ commitToRange }) => {
          // The edit may have ended while the code loaded
          if (open.current !== cur) return;
          const { engine, stateRef, hook, focusGrid, showNotice, t } = a.current;
          const blocked = (message: string) => {
            cellError.current = { rowId: cur.row.id, colKey: cur.col.key, message, n: ++errorCount.current };
            showNotice(message);
            bump();
          };
          commitToRange<T>(
            {
              state: stateRef.current,
              hook,
              rowIndex: cur.rowIndex,
              colIndex: cur.colIndex,
              parse,
              single: () => commitEdit(cur.rowIndex, cur.colIndex, value, null),
              blocked,
              shownValue: oldOf,
              check: hook.runCheck
                ? (changes, go) => {
                    if (checking.current) return;
                    const target = { rowId: cur.row.id, colKey: cur.col.key };
                    checking.current = target;
                    engine.markPending(target);
                    bump();
                    void hook.runCheck!({ changes, source: 'edit' }, t('editCheckFailed')).then((message) => {
                      // The edit was cancelled, or moved elsewhere, while the check ran
                      if (checking.current !== target || open.current !== cur) return;
                      stopCheck();
                      if (message !== null) blocked(message);
                      else go();
                    });
                  }
                : undefined,
              done: (changed, reverted) => {
                if (reverted) showNotice(t('editReverted', { message: reverted }));
                engine.setEditingCell(null);
                closeCell(false, changed);
                focusGrid();
              },
            },
            value
          );
        })
        .catch(() => a.current.showNotice(a.current.t('loadFailed')));
    },
    [bump, closeCell, commitEdit, oldOf, parse, stopCheck]
  );

  const reportFill = useCallback((result: PasteResult) => {
    if (result.skipped > 0) a.current.showNotice(a.current.t('pasteNotice', result as unknown as Record<string, number>));
  }, []);

  const rowEditCell = useCallback<CellEditing<T>['rowEditCell']>(
    (row, col) => {
      const r = rowSession.current;
      return !!r && r.rowId === row.id && r.keys.includes(col.key);
    },
    [rowSession]
  );

  const editorExtras = useCallback<CellEditing<T>['editorExtras']>(
    (row, col) => {
      const r = rowSession.current;
      if (r && r.rowId === row.id) {
        const focus = col.key === r.focusKey;
        return {
          rowMode: true,
          autoFocus: focus,
          initialText: focus ? r.initialText : null,
          draft: rowSession.drafts.get(r.rowId, col.key),
          onDraft: (v) => void rowSession.drafts.set(r.rowId, col.key, v),
          error: r.errors.get(col.key),
          errorTick: errorCount.current,
        };
      }
      const e = cellError.current;
      const extras: EditorExtras = {
        cancelOnBlur: () => a.current.props.editBlur === 'cancel' && !forceCommit.current,
        commitRange: a.current.props.fillSelectionOnCtrlEnter ? commitRange : undefined,
      };
      if (e && e.rowId === row.id && e.colKey === col.key) {
        extras.error = e.message;
        extras.errorTick = e.n;
      }
      return extras;
    },
    [commitRange, rowSession]
  );

  // An editor that closes for another reason, such as its row being removed, ends the edit as cancelled
  const editingCell = args.stateRef.current.editingCell;
  useEffect(() => {
    if (editingCell) return;
    const r = rowSession.cancel();
    if (r) {
      const row = a.current.engine.getRowById(r.rowId);
      if (row) a.current.props.onRowEditStop?.({ row, changes: [], cancelled: true });
      bump();
    }
    if (open.current) closeCell(true, false);
  }, [bump, closeCell, editingCell, rowSession]);

  return { begin, commitEdit, cancelEdit, stop, commitFormulaBar, settle, reportFill, rowEditCell, editorExtras, tick };
}
