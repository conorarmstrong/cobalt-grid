'use client';

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  AuditGovernanceManager,
  FORMULA_PENDING,
  FormulaSheet,
  GridEngine,
  placeRows,
  rowChangesFromEvent,
  type FillRule,
  type EnterpriseLabels,
  getCellValue,
  formatCellValue,
  extractRangeValues,
  isRemoteRowSource,
  isFormulaError,
  parseClipboardMatrix,
  coercePastedValue,
  cellCopyText,
  numberToEditText,
  serializeRangeToTSV,
  isCellEditable,
  isColumnFormulaEnabled,
  isUnreadableEntry,
  validationCellKey,
  validateGridRows,
  revalidateGridRows,
  type CellChangeSource,
  type CellAddress,
  type CellMutation,
  type CobaltGridPlugin,
  type CellRange,
  type CellUpdate,
  type FormulaCellProvider,
  type FormulaEngine,
  type StableFormulaSheet,
  type LazyStatus,
  type ColumnDef,
  type ColumnKey,
  type GridOptions,
  type GridRow,
  type GridState,
  type HistoryAction,
  type HistoryEntry,
  type HistoryEventListener,
  type HistoryManager,
  type RangeValuesOptions,
  type RowChange,
  type RowId,
  type RowsChangedEvent,
  type StaleCheck,
  type ValidationResult,
} from '@cobalt-grid/core';
import { createLazyEnterpriseHook, formulasPart } from '@cobalt-grid/core/internal';
import { useColumnSettings } from './useColumnSettings.js';
import { liveFunctions, useLiveSettings } from './useLiveSettings.js';
import { useDevWarnings } from './useDevWarnings.js';
import { usePlugins } from './usePlugins.js';
import { useFilterOptions } from './useFilterOptions.js';
import { createTranslator } from '../components/grid/locale.js';
import {
  canPasteAddRows,
  writeDraftCell,
  type NewPasteRow,
  type ProcessCopyParams,
  type ProcessPasteParams,
} from '../components/grid/clipboardHooks.js';
import type { FillOperationParams } from '../components/grid/fillRules.js';
import { fillPart, formulaAssistPart } from '../components/lazyParts.js';
import type { FormulaEntryContext } from '../components/grid/formulaEntry.js';
import { normalizeRect } from '../components/grid/layout.js';
import {
  applyChangeGate,
  parseEntryText,
  type BeforeCellChangeParams,
  type BeforeCellChangeResult,
  type InvalidEdits,
  type PendingCellEdit,
} from './cellEditGate.js';
import { unreadableKey } from '../components/grid/richColumns.js';
import { useEditFlow, type CheckEditsParams, type EditChange, type EditFlowOptions, type HeldEdit, type HeldEditsState } from './editFlow.js';

// Text that starts like a formula runs as one when pasted into Excel. The copy puts a quote in front of it.
// Text that already starts with quotes before such a character gets one more, so the grid's own
// paste can take exactly one off again and a round trip inside the grid returns the original.
// Only = is guarded. Phone numbers, lists and handles start with the others, and Excel's own copy
// comes from the HTML, which marks such cells as text.
const FORMULA_LOOKALIKE = /^'*=/;
const GUARDED_LOOKALIKE = /^'+=/;

/** What a paste did, in cells. `skipped` did not fit or could not be changed. `unparsed` was kept as text. */
export interface PasteResult {
  applied: number;
  skipped: number;
  unparsed: number;
  /** Rows the paste added, with `pasteAddsRows`. Absent when it added none. */
  rowsAdded?: number;
  /** Why a paste that needed new rows was refused, such as a row that could not be given a key. Nothing was pasted. */
  refused?: string;
}

/** One cell a paste or fill would change, as `previewChanges` shows it before anything is written. */
export interface PreviewChange {
  rowIndex: number;
  colIndex: number;
  colKey: string;
  /** The cell now. Absent for a row a paste would add, which has a `rowIndex` past the last row on show. */
  before: unknown;
  /** What the cell would hold, before the column reads it */
  after: unknown;
}

/** How `pasteMatrixAt` places the rows of a paste. */
export interface PasteOptions {
  /** The row each pasted row goes to, as an index into the rows on show. -1 skips that row. Without it the rows go in order from the start row. */
  rowIndexes?: number[];
  /** Adds rows for the pasted rows that run past the last row on show, as `pasteAddsRows` does, even when that is off */
  addRows?: boolean;
  /** Called with the cells that would change. Nothing is written. */
  preview?: (changes: PreviewChange[]) => void;
}

const previewOf = <T>(e: PendingCellEdit<T> & { rowIndex: number; colIndex: number }): PreviewChange => ({
  rowIndex: e.rowIndex,
  colIndex: e.colIndex,
  colKey: e.col.key,
  before: e.before,
  after: e.value,
});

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

/** What `validateFormula` is asked about. */
export interface ValidateFormulaParams<T = Record<string, unknown>> {
  /** The typed text, starting with `=`, with references as typed (`A1`) */
  formula: string;
  row: GridRow<T>;
  column: ColumnDef<T>;
}

/** What `previewFormula` gives. */
export type FormulaPreview = { ok: true; value: unknown } | { ok: false; message: string };

/** What `applyEdits` takes besides the changes. */
export interface ApplyEditsOptions {
  /**
   * Run `onBeforeCellChange` (with source `'api'`), the column validators and the unreadable-entry
   * check on every change, as for a user edit. Default `true`. With `false` the changes are written
   * as they are, still as one undo step.
   */
  validate?: boolean;
  /** The name of the undo step. Default `'Bulk Edit'`. */
  undoLabel?: string;
}

export interface UseCobaltGridResult<T = Record<string, unknown>> {
  engine: GridEngine<T>;
  state: GridState<T>;
  /** The formula engine, or null until formulas have loaded. See `loadFormulas`. */
  formulaEngine: FormulaEngine | null;
  /** Loads formulas, if they have not loaded, and gives this grid's engine. */
  loadFormulas: () => Promise<FormulaEngine>;
  /** How far the formula download has got */
  formulaStatus: LazyStatus;
  history: HistoryManager;
  audit: AuditGovernanceManager;
  getEvaluatedValue: (rowIndex: number, colIndex: number) => unknown;
  /** Reads typed formula text and works it out as if the cell held it, storing nothing. Null until formulas have loaded or when the cell takes none. */
  previewFormula: (text: string, at: CellAddress | null) => FormulaPreview | null;
  getRawFormulaOrValue: (rowIndex: number, colIndex: number) => unknown;
  /** Writes formulas as A1 text for the layout of an export. Rows pass through in positional mode. */
  prepareRowsForExport: (rows: GridRow<T>[], columns: ColumnDef<T>[]) => GridRow<T>[];
  /**
   * Rows with each formula cell holding its computed value, for an export that has no formulas. In
   * positional mode a row that is not on the current page keeps its formula text, since A1 references
   * read the rows shown.
   */
  valuesForExport: (rows: GridRow<T>[], columns: ColumnDef<T>[]) => GridRow<T>[];
  commitCellEdit: (
    rowId: RowId,
    colKey: ColumnKey,
    nextValue: unknown,
    label?: string,
    source?: CellChangeSource
  ) => EditOutcome;
  /** Where held edits stand. Needs `holdEdits`. */
  heldEdits: HeldEditsState;
  /** The cells changed and not yet saved, with what each held before the first change. Empty without `holdEdits`. */
  getHeldEdits: () => HeldEdit<T>[];
  /** True when this cell is held. See `getHeldEdits`. */
  isEditHeld: (rowId: RowId, colKey: ColumnKey) => boolean;
  /**
   * Passes every held cell to `onSaveEdits` and waits. Resolves `true` when they are saved, `false`
   * when the save failed or one is already running. The cells stay held after a failure.
   */
  saveEdits: () => Promise<boolean>;
  /** Puts every held cell back as one undo step. A cell `onBeforeCellChange` refuses stays held. */
  revertEdits: () => void;
  /** Asks `onCellEditRequest` to add a record, with `source: 'add'`. True when it did, and the record must not be added here. */
  requestAdd: (changes: EditChange<T>[]) => boolean;
  /** Turns typed A1 text into the text a formula cell stores. Other values pass through. */
  bindEntry: (value: unknown, column?: ColumnDef<T>) => unknown;
  /** Runs `checkEdits`. Resolves to the message of a refusal, or `null`. Absent without `checkEdits`. */
  runCheck?: (params: CheckEditsParams<T>, fallback: string) => Promise<string | null>;
  /**
   * Writes several cells, possibly of one row, as one undoable step and one `onCellValueChanged`.
   * `confirm` sees what will be written and can refuse the whole step by returning false.
   * `source` is what `onBeforeCellChange` is told. It is `rowEdit` unless given.
   */
  commitCellEdits: (
    edits: { rowId: RowId; colKey: ColumnKey; value: unknown }[],
    label: string,
    confirm?: (mutations: CellMutation[]) => boolean,
    source?: CellChangeSource
  ) => CellEditsResult;
  /**
   * Writes cells from code as one undoable step, one audit entry and one `onCellValueChanged` with
   * source `'api'`. By default each change goes through the same checks as a user edit, and
   * the ones that fail are left out and reported in `refused` and `invalid`. `ok` is true when nothing
   * was refused or invalid. Formulas typed as A1 text are bound as in the editor. Column
   * `onEditCascade` does not run.
   */
  applyEdits: (changes: { rowId: RowId; colKey: ColumnKey; value: unknown }[], options?: ApplyEditsOptions) => CellEditsResult;
  /** Fills a range. The result counts cells left out by `onBeforeCellChange` or `invalidEdits` as `skipped`. */
  applySmartFill: (sourceRange: CellRange, targetRange: CellRange, preview?: (changes: PreviewChange[]) => void) => PasteResult;
  /**
   * Reads a rectangular range of cell values from the visible rows and columns as a 2D array.
   * Evaluates formulas by default; pass `{ raw: true }` for stored/formula text or
   * `{ formatted: true }` for display strings.
   */
  getRangeValues: (range: CellRange, options?: RangeValuesOptions<T>) => unknown[][];
  /**
   * Tab separated text for a range. With `guardFormulas`, text cells that are not formulas and start
   * with `=`, `+`, `-` or `@` get a leading quote, so a spreadsheet reads them as text. `pasteTSVAt` removes it.
   */
  copyRangeToTSV: (range: CellRange, includeHeaders?: boolean, guardFormulas?: boolean) => string;
  pasteTSVAt: (startRowIndex: number, startColIndex: number, tsvText: string) => PasteResult;
  /** As `pasteTSVAt`, for text already read into rows and cells */
  pasteMatrixAt: (startRowIndex: number, startColIndex: number, matrix: string[][], options?: PasteOptions) => PasteResult;
  /** Blank every editable cell in the given ranges as one undoable step */
  clearRanges: (ranges: CellRange[], label?: string, source?: 'clear' | 'cut') => void;
  /** Insert a blank row at a position in `rawRows` (end when omitted). One undoable step. Returns its key. */
  insertRow: (index?: number) => RowId | null;
  /** Remove rows by key as one undoable step */
  deleteRows: (rowIds: RowId[]) => void;
  undo: () => void;
  redo: () => void;
  /**
   * Push a custom undoable action onto the grid's undo stack.
   * Undoing invokes `action.undo()`, redoing invokes `action.redo()`, and both fire `onUndo`/`onRedo`.
   */
  pushUndoAction: (label: string, action: HistoryAction) => HistoryEntry;
  canUndo: boolean;
  canRedo: boolean;
  /** Becomes true once any formula cell has been evaluated */
  formulaSeen: { current: boolean };
  /** Changes when a formula result in this row may have changed, so a row can skip drawing again */
  rowDataTick: (row: GridRow<T>) => number;
}

export interface UseCobaltGridOptions<T = Record<string, unknown>> extends GridOptions<T>, EditFlowOptions<T> {
  /** Use an engine you own, such as a workbook sheet's. The hook then leaves its lifetime to you. */
  engine?: GridEngine<T>;
  /**
   * A formula sheet you own, such as a workbook sheet's. The hook then uses it and its
   * `FormulaEngine` instead of making its own, so other code reads the same bound formulas.
   */
  formulaSheet?: StableFormulaSheet<T>;
  /** Wrap the formula provider, for example to reach other sheets */
  extendFormulaProvider?: (base: FormulaCellProvider) => FormulaCellProvider;
  /** Names for ranges, such as `{ Sales: 'B2:B10' }`, so a formula can say `=SUM(Sales)`. Read against the grid as it is when this changes. */
  namedRanges?: Record<string, string>;
  /** The warning text for a cell holding text a number or date column could not read. English when omitted. */
  unreadableMessage?: (column: ColumnDef<T>) => string;
  /**
   * Words for blank groups, the pivot `All` column, row totals and the grand total. Group keys and
   * pivot column keys stay English. Ignored when you pass your own `engine`.
   */
  labels?: EnterpriseLabels;
  /** Fired after any committed edit, paste, fill, clear, undo or redo */
  onCellValueChanged?: (changes: CellMutation[], source: CellChangeSource) => void;
  /**
   * Asked before each cell a user changes is written, whatever the way: editor, formula bar, toggle,
   * paste, cut, clear, fill, undo, redo or row edit. Return `false` to refuse, or `{ value }` to
   * store another value. Undo and redo can refuse only. It cannot be asynchronous.
   */
  onBeforeCellChange?: (params: BeforeCellChangeParams<T>) => BeforeCellChangeResult;
  /** What to do with typed or pasted values a validator or the unreadable-entry check rejects. Default `'keep'`. */
  invalidEdits?: InvalidEdits;
  /**
   * Asked about each typed or pasted formula, after the built-in check that it can be read. Return a
   * message, or `false`, to refuse it. Anything else passes it. What a refusal does follows `invalidEdits`.
   */
  validateFormula?: (params: ValidateFormulaParams<T>) => string | false | null | void;
  /** The text for a formula that cannot be read, given the reason, or for one `validateFormula` refused without a message, given an empty reason. English when omitted. */
  formulaProblemMessage?: (detail: string) => string;
  /**
   * Fired after rows are added, removed, moved or re-keyed, including by undo and redo
   * (source `'undo'` or `'redo'`). Cell edits are not reported.
   */
  onRowsChanged?: (event: RowsChangedEvent<T>) => void;
  /** Fired after an undo step completes (cell edit, row change, or custom action). */
  onUndo?: HistoryEventListener;
  /** Fired after a redo step completes (cell edit, row change, or custom action). */
  onRedo?: HistoryEventListener;
  /**
   * Changes each cell as it is copied or cut, for the clipboard text and HTML. Return the value to
   * copy. The guard that stops a text cell running as a formula in a spreadsheet still applies after this.
   */
  processCopyValue?: (params: ProcessCopyParams<T>) => unknown;
  /**
   * Changes each cell's text as it is pasted, before it is read as a number, percentage, date or
   * boolean. Return a string to have it read by the column, any other value to store it as it is, or
   * `undefined` to keep the pasted text.
   */
  processPasteValue?: (params: ProcessPasteParams<T>) => unknown;
  /**
   * Let a paste that runs past the last row add rows, as one undo step. `true` adds `{}`, so
   * `getRowId` or an `id` field must make the key when `strictRowKeys` is on. Give a function to
   * make each new record. Not in server-side, grouped, tree or pivot views. See the API guide.
   */
  pasteAddsRows?: boolean | NewPasteRow<T>;
  /**
   * Plugins for this grid. Each can add a row pipeline hook and listen to state changes. They start
   * after the first draw and stop when the list changes or the grid unmounts. See the API guide.
   */
  plugins?: readonly CobaltGridPlugin<T>[];
  /**
   * Your own fill rule, called for each cell a drag of the fill handle, a double-click on it or
   * Ctrl+D, Ctrl+R and their Shift forms is about to write. Return the value, or `undefined` to
   * leave that cell to the built-in series. Return `null` to blank it.
   */
  fillOperation?: (params: FillOperationParams<T>) => unknown;
}

/** What a formula cell reads as while formulas are loading. */
export const FORMULA_LOADING = '\u2026';

const serverFormulaStatus = (): LazyStatus => (formulasPart.preloaded() ? 'ready' : 'idle');

function isEditable<T>(col: ColumnDef<T>, row: GridRow<T>, s: GridState<T>): boolean {
  // Server-side rows are the server's to change, so only a data source with updateRows takes edits
  return (!s.serverSide.enabled || Boolean(s.serverSide.editable)) && isCellEditable(col, row, s.treeData, s.readOnly);
}

const viewRowsCache = new WeakMap<object, { top: unknown; bottom: unknown; out: unknown }>();

/**
 * The records in the order a person counts them for `A1`: rows pinned from the data to the top, the
 * body, then rows pinned to the bottom. Rows given in the pinned options are not records of the data.
 */
function viewRows<T>(s: GridState<T>): GridRow<T>[] {
  if (s.pinnedTopRows.length === 0 && s.pinnedBottomRows.length === 0) return s.visibleRows;
  const hit = viewRowsCache.get(s.visibleRows);
  if (hit && hit.top === s.pinnedTopRows && hit.bottom === s.pinnedBottomRows) return hit.out as GridRow<T>[];
  const own = (r: GridRow<T>): boolean => r.kind !== 'pinned-top' && r.kind !== 'pinned-bottom' && !r.total;
  const top = s.pinnedTopRows.filter(own);
  const bottom = s.pinnedBottomRows.filter(own);
  const out = top.length === 0 && bottom.length === 0 ? s.visibleRows : [...top, ...s.visibleRows, ...bottom];
  viewRowsCache.set(s.visibleRows, { top: s.pinnedTopRows, bottom: s.pinnedBottomRows, out });
  return out;
}

export function useCobaltGrid<T = Record<string, unknown>>(
  options: UseCobaltGridOptions<T>
): UseCobaltGridResult<T> {
  const engineRef = useRef<GridEngine<T> | null>(null);
  const sheetRef = useRef<FormulaSheet<T> | null>(null);
  const auditRef = useRef<AuditGovernanceManager | null>(null);
  const enterpriseRef = useRef<ReturnType<typeof createLazyEnterpriseHook<T>> | null>(null);

  const latestOptions = useRef(options);
  latestOptions.current = options;
  if (!engineRef.current) {
    if (options.engine) {
      engineRef.current = options.engine;
    } else {
      // A server render never shows fetched blocks, so it must not start the fetch.
      const serverSide =
        options.serverSide && typeof window === 'undefined'
          ? { ...options.serverSide, getRows: () => new Promise<never>(() => undefined) }
          : options.serverSide;
      // Functions inside `treeData` and `masterDetail` call the latest the app passed, since an inline one is new every render
      const made = {
        ...options,
        serverSide,
        treeData: liveFunctions(options.treeData, () => latestOptions.current.treeData),
        masterDetail: liveFunctions(options.masterDetail, () => latestOptions.current.masterDetail),
      };
      const eng = new GridEngine<T>(made);
      const enterprise = createLazyEnterpriseHook<T>({ labels: options.labels });
      enterpriseRef.current = enterprise;
      eng.registerPipelineHook(enterprise);
      engineRef.current = eng;
    }
  }
  if (!sheetRef.current) {
    sheetRef.current = options.formulaSheet ?? new FormulaSheet<T>();
  }
  if (!auditRef.current) {
    auditRef.current = new AuditGovernanceManager();
  }

  const engine = engineRef.current;
  const sheet = sheetRef.current;
  // Formulas load when the first one is met. A hydrating render must match what the server sent, so
  // it goes by the store and not by what this page happens to have loaded.
  const partStatus = useSyncExternalStore(formulasPart.subscribe, formulasPart.status, serverFormulaStatus);
  const takeEngine = useCallback((): FormulaEngine | null => {
    const mod = formulasPart.get();
    if (!sheet.engine && mod) sheet.attachEngine(new mod.FormulaEngine());
    return sheet.engine;
  }, [sheet]);
  const formulaEngine = options.formulaSheet ? sheet.engine : partStatus === 'ready' ? takeEngine() : null;
  const formulaStatus: LazyStatus = formulaEngine ? 'ready' : partStatus;
  const loadFormulas = useCallback(async () => {
    await formulasPart.load();
    return takeEngine() as FormulaEngine;
  }, [takeEngine]);
  const history = engine.getHistory();
  const audit = auditRef.current;

  const ownsEngine = !options.engine;
  const [state, setState] = useState<GridState<T>>(() => engine.getState());

  // Stable references bind formulas to row and column keys. Positional mode reads A1 as the visible grid.
  const stable = options.enableFormulas !== false && options.formulaReferences !== 'positional';
  // The sheet is shared with code that reads it, so its mode follows this grid
  sheet.setPositional(options.formulaReferences === 'positional');
  // The grid's locale decides whether 3/5/2024 in a formula is March or May
  sheet.setLocale(engine.getFormat().locale);
  // invalidateCaches leaves the rows as they were, so the sheet has to be told
  sheet.setEpoch(engine.cacheVersion);
  sheet.setData(state.rawRows, state.columns);
  sheet.setView(viewRows(state), state.visibleColumns);
  if (!options.formulaSheet || options.namedRanges) sheet.setNames(options.namedRanges);
  // In stable mode formulas are evaluated by the sheet, so the wrapper goes there
  sheet.wrapProvider(stable ? options.extendFormulaProvider : undefined);
  /** Turns typed A1 text into the bound text that is stored */
  const bindEntry = useCallback(
    (value: unknown, column?: ColumnDef<T>): unknown => {
      if (!stable || column?.formulas === false || typeof value !== 'string' || !value.startsWith('=')) return value;
      const s = engine.getState();
      sheet.setData(s.rawRows, s.columns);
      sheet.setView(viewRows(s), s.visibleColumns);
      return sheet.bind(value);
    },
    [engine, sheet, stable]
  );

  // Release the engine's subscriptions on unmount. `attach` undoes `destroy`, so the
  // setup, cleanup, setup sequence React StrictMode runs in development is safe.
  useEffect(() => {
    engine.attach();
    return () => {
      if (ownsEngine) engine.destroy();
    };
  }, [engine, ownsEngine]);

  useEffect(() => {
    // Catch anything that changed between first render and subscription
    setState((prev) => (prev === engine.getState() ? prev : engine.getState()));
    const unsub = engine.subscribe((next) => setState(next));
    return unsub;
  }, [engine]);

  useEffect(() => {
    const offUndo = engine.onUndo((ev) => latestOptions.current.onUndo?.(ev));
    const offRedo = engine.onRedo((ev) => latestOptions.current.onRedo?.(ev));
    return () => {
      offUndo();
      offRedo();
    };
  }, [engine]);

  // An engine you own keeps its own setting unless you set one
  useEffect(() => {
    if (options.readOnly !== undefined) engine.setReadOnly(options.readOnly);
  }, [engine, options.readOnly]);

  const onChangedRef = useRef(options.onCellValueChanged);
  onChangedRef.current = options.onCellValueChanged;
  const onRowsChangedRef = useRef(options.onRowsChanged);
  onRowsChangedRef.current = options.onRowsChanged;

  // Cell changes that belong in the undo step of the rows a paste is adding
  const pasteStepRef = useRef<CellMutation[] | null>(null);
  const processCopyRef = useRef(options.processCopyValue);
  processCopyRef.current = options.processCopyValue;
  const processPasteRef = useRef(options.processPasteValue);
  processPasteRef.current = options.processPasteValue;
  const fillOperationRef = useRef(options.fillOperation);
  fillOperationRef.current = options.fillOperation;
  const pasteAddsRef = useRef(options.pasteAddsRows);
  pasteAddsRef.current = options.pasteAddsRows;

  // True while a custom action's undo or redo runs, so its own changes are not recorded as new steps.
  const inHistoryAction = useRef(false);

  // Row adds, removes and moves made locally become undo steps. Undo and redo themselves,
  // remote changes (see isRemoteRowSource) and streaming transactions are never recorded.
  const recordRowChanges = useCallback(
    (event: RowsChangedEvent<T>) => {
      const { source } = event;
      if (source === 'undo' || source === 'redo' || source === 'transaction') return;
      if (inHistoryAction.current) return;
      if (isRemoteRowSource(source)) return;
      const changes = rowChangesFromEvent(event, engine.getState().rawRows);
      if (changes.length === 0) return;
      const nAdd = event.added.length;
      const nRemove = event.removed.length;
      const nMove = event.moved.length;
      const kind = nMove > 0 && nAdd + nRemove === 0 ? 'move' : nRemove === 0 ? 'add' : nAdd === 0 ? 'remove' : 'mixed';
      const count = kind === 'move' ? nMove : kind === 'add' ? nAdd : kind === 'remove' ? nRemove : nAdd + nRemove;
      const label =
        kind === 'move' ? 'Move Row' : kind === 'add' ? 'Add Rows' : kind === 'remove' ? 'Delete Rows' : 'Change Rows';
      const withRows = pasteStepRef.current;
      pasteStepRef.current = null;
      const entry = history.pushRows(source === 'paste' ? 'Paste' : label, changes, withRows ?? []);
      if (entry && withRows && withRows.length > 0) entry.stamp = engine.trackExternalChanges(withRows);
      audit.record({
        actor: 'user',
        action: kind === 'move' ? 'row-move' : kind === 'remove' ? 'row-delete' : 'row-add',
        summary: `${label}: ${count} ${count === 1 ? 'row' : 'rows'}`,
        changes: [],
      });
    },
    [audit, engine, history]
  );

  // Undo history and the audit log hold row keys. Keep them on the right row when a key is swapped.
  useEffect(() => {
    return engine.onRowsChanged((event) => {
      for (const { oldId, newId } of event.replaced) {
        const tree = engine.getState().treeData;
        const parentField =
          tree.enabled && !tree.getDataPath && !tree.idField ? tree.parentIdField : undefined;
        history.replaceRowId(oldId, newId, parentField);
        audit.replaceRowId(oldId, newId);
        sheet.alias(oldId, newId);
      }
      if (stable && event.added.length > 0) {
        const s = engine.getState();
        sheet.setData(s.rawRows, s.columns);
        sheet.bindLoaded(event.added.map((a) => a.row));
      }
      recordRowChanges(event);
      onRowsChangedRef.current?.(event);
    });
  }, [audit, engine, history, recordRowChanges, sheet, stable]);

  // Bind formulas that arrive with the first rows
  useEffect(() => {
    if (!stable) return;
    const s = engine.getState();
    sheet.setData(s.rawRows, s.columns);
    sheet.bindLoaded(s.rawRows);
  }, [engine, sheet, stable]);

  const flow = useEditFlow<T>(engine, options);
  const flowNote = flow.note;
  const flowPrune = flow.prune;
  const notifyChanged = useCallback((changes: CellMutation[], source: CellChangeSource) => {
    flowNote(changes, source);
    onChangedRef.current?.(changes, source);
  }, [flowNote]);

  // Keep rows/columns/pinned rows synced when controlled props change identity
  const prevRowsRef = useRef(options.rows);
  const prevColsRef = useRef(options.columns);
  const prevPinnedTopRef = useRef(options.pinnedTopRows);
  const prevPinnedBottomRef = useRef(options.pinnedBottomRows);
  const prevHiddenRowIdsRef = useRef(options.hiddenRowIds);

  useEffect(() => {
    if (options.rows && options.rows !== prevRowsRef.current) {
      prevRowsRef.current = options.rows;
      engine.setRows(options.rows);
      flowPrune();
      if (stable) {
        const s = engine.getState();
        sheet.setData(s.rawRows, s.columns);
        sheet.bindLoaded(s.rawRows);
      }
    }
  }, [engine, flowPrune, options.rows, sheet, stable]);

  // Before the columns effect, so new columns take the new format. An engine you own keeps its own unless you set one.
  const { locale, currency } = options;
  const formatSeen = useRef(false);
  const labelsSeen = useRef(options.labels);
  useEffect(() => {
    if (labelsSeen.current === options.labels) return;
    labelsSeen.current = options.labels;
    enterpriseRef.current?.setLabels(options.labels);
    engine.invalidateCaches();
  }, [engine, options.labels]);

  useEffect(() => {
    if (locale === undefined && currency === undefined && !ownsEngine && !formatSeen.current) return;
    formatSeen.current = true;
    engine.setFormat({ locale, currency });
  }, [engine, ownsEngine, locale, currency]);

  useColumnSettings(engine, ownsEngine, options);
  useLiveSettings(engine, ownsEngine, options);
  useDevWarnings(options);
  usePlugins(engine, options.plugins);
  useFilterOptions(engine, ownsEngine, options);
  // The engine we made has them already. A change after that, or an engine of your own, gets them here.
  const { sortTypes, postSort } = options;
  const sortSeen = useRef(false);
  useEffect(() => {
    if (sortSeen.current || (!ownsEngine && (sortTypes || postSort))) engine.setSortOptions({ sortTypes, postSort });
    sortSeen.current = true;
  }, [engine, ownsEngine, sortTypes, postSort]);

  useEffect(() => {
    if (options.columns !== prevColsRef.current) {
      const prev = prevColsRef.current;
      prevColsRef.current = options.columns;
      // An empty list means auto columns, and a fresh [] each render must not switch them off
      const stillEmpty = options.columns?.length === 0 && (prev === undefined || prev.length === 0);
      if (options.columns !== undefined && !stillEmpty) {
        engine.setColumns(options.columns);
      }
    }
  }, [engine, options.columns]);

  useEffect(() => {
    if (options.pinnedTopRows && options.pinnedTopRows !== prevPinnedTopRef.current) {
      prevPinnedTopRef.current = options.pinnedTopRows;
      engine.setPinnedTopRows(options.pinnedTopRows);
    }
  }, [engine, options.pinnedTopRows]);

  useEffect(() => {
    if (options.pinnedBottomRows && options.pinnedBottomRows !== prevPinnedBottomRef.current) {
      prevPinnedBottomRef.current = options.pinnedBottomRows;
      engine.setPinnedBottomRows(options.pinnedBottomRows);
    }
  }, [engine, options.pinnedBottomRows]);

  useEffect(() => {
    if (options.hiddenRowIds !== prevHiddenRowIdsRef.current) {
      prevHiddenRowIdsRef.current = options.hiddenRowIds;
      engine.setHiddenRowIds(options.hiddenRowIds ?? []);
    }
  }, [engine, options.hiddenRowIds]);

  const prevTotalsRef = useRef({ group: options.groupTotals, grand: options.grandTotal });
  useEffect(() => {
    const prev = prevTotalsRef.current;
    if (prev.group === options.groupTotals && prev.grand === options.grandTotal) return;
    prevTotalsRef.current = { group: options.groupTotals, grand: options.grandTotal };
    engine.setTotals({ groupTotals: options.groupTotals ?? null, grandTotal: options.grandTotal ?? null });
  }, [engine, options.groupTotals, options.grandTotal]);

  const extendProvider = options.extendFormulaProvider;
  const provider = useMemo(
    () => (extendProvider ?? ((p: FormulaCellProvider) => p))({
      getRawCellValue: (r: number, c: number) => {
        const row = state.visibleRows[r];
        const col = state.visibleColumns[c];
        if (!row || !col) return undefined;
        return getCellValue(row, col);
      },
      getFormula: (r: number, c: number) => {
        const row = state.visibleRows[r];
        const col = state.visibleColumns[c];
        if (!row || !col || col.formulas === false) return undefined;
        const f = row.formulas?.[col.key];
        if (f) return f;
        const raw = getCellValue(row, col);
        return typeof raw === 'string' && raw.startsWith('=') ? raw : undefined;
      },
      isFormulaAllowed: (_r: number, c: number) => state.visibleColumns[c]?.formulas !== false,
      getUsedRange: () => ({ rows: state.visibleRows.length, cols: state.visibleColumns.length }),
    }),
    [state.visibleRows, state.visibleColumns, extendProvider]
  );

  const formulaSeenRef = useRef(false);

  const pendingValue = useCallback((): unknown => {
    formulaSeenRef.current = true;
    // A server sends the page without waiting, so it has nothing to load for
    if (typeof window !== 'undefined') formulasPart.request();
    return FORMULA_LOADING;
  }, []);

  const getRawFormulaOrValue = useCallback(
    (rowIndex: number, colIndex: number): unknown => {
      const row = state.visibleRows[rowIndex];
      const col = state.visibleColumns[colIndex];
      if (!row || !col) return undefined;
      if (stable) return sheet.display(row, col);
      return row.formulas?.[col.key] ?? getCellValue(row, col);
    },
    [sheet, stable, state.visibleRows, state.visibleColumns]
  );

  const getEvaluatedValue = useCallback(
    (rowIndex: number, colIndex: number): unknown => {
      if (stable) {
        const row = state.visibleRows[rowIndex];
        const col = state.visibleColumns[colIndex];
        if (!row || !col) return undefined;
        if (!formulaEngine) {
          return sheet.boundFormula(row, col) === undefined ? sheet.display(row, col) : pendingValue();
        }
        const out = sheet.evaluate(row, col);
        if (!formulaSeenRef.current && sheet.boundFormula(row, col) !== undefined) formulaSeenRef.current = true;
        return isFormulaError(out) ? out.code : out;
      }
      const col = state.visibleColumns[colIndex];
      const raw = getRawFormulaOrValue(rowIndex, colIndex);
      if (isColumnFormulaEnabled(col, options.enableFormulas !== false) && typeof raw === 'string' && raw.startsWith('=')) {
        if (!formulaEngine) return pendingValue();
        formulaSeenRef.current = true;
        const result = formulaEngine.evaluate(raw, provider, { row: rowIndex, col: colIndex });
        return isFormulaError(result) ? result.code : result;
      }
      return raw;
    },
    [formulaEngine, getRawFormulaOrValue, options.enableFormulas, pendingValue, provider, sheet, stable, state.visibleRows, state.visibleColumns]
  );

  // Cells that were edited or pasted and hold text a number or date column could not read. Only these
  // are checked, so a large grid pays nothing for the others.
  const unreadableCells = useRef(new Map<string, { rowId: RowId; colKey: ColumnKey }>());
  const unreadableMessageRef = useRef(options.unreadableMessage);
  unreadableMessageRef.current = options.unreadableMessage;

  const trackUnreadable = useCallback(
    (mutations: CellMutation[], side: 'before' | 'after') => {
      const cols = new Map(engine.getState().columns.map((c) => [c.key, c]));
      for (const m of mutations) {
        const col = cols.get(m.colKey);
        const key = validationCellKey(m.rowId, m.colKey);
        if (col && isUnreadableEntry(m[side], col)) unreadableCells.current.set(key, { rowId: m.rowId, colKey: m.colKey });
        else unreadableCells.current.delete(key);
      }
    },
    [engine]
  );

  // With rowIds, only those rows are re-validated and merged into the current errors.
  // Without, every row is validated. Validators only receive their own row, so a
  // changed row is the unit of invalidation.
  const runValidation = useCallback((rowIds?: RowId[]) => {
    const s = engine.getState();
    const hasValidators = s.columns.some((c) => c.validators && c.validators.length > 0);
    let errors: Record<string, ValidationResult> = {};
    if (hasValidators && rowIds) {
      const changed: GridRow<T>[] = [];
      for (const id of new Set(rowIds)) {
        const row = engine.getRowById(id);
        if (row) changed.push(row);
      }
      errors = revalidateGridRows(s.validationErrors, changed, s.columns, (row, col) => getCellValue(row, col));
    } else if (hasValidators) {
      errors = validateGridRows(s.rawRows, s.columns, (row, col) => getCellValue(row, col));
    }
    if (unreadableCells.current.size > 0) {
      const cols = new Map(s.columns.map((c) => [c.key, c]));
      const text = createTranslator();
      let merged = errors;
      for (const [key, cell] of unreadableCells.current) {
        const row = engine.getRowById(cell.rowId);
        const col = cols.get(cell.colKey);
        const value = row && col ? (row.formulas?.[col.key] ?? getCellValue(row, col)) : undefined;
        if (!col || !isUnreadableEntry(value, col)) {
          unreadableCells.current.delete(key);
          continue;
        }
        // A validator's own verdict stands
        if (merged[key]) continue;
        if (merged === errors) merged = { ...errors };
        merged[key] = {
          valid: false,
          severity: 'warning',
          message:
            unreadableMessageRef.current?.(col) ??
            text(unreadableKey(col)),
        };
      }
      errors = merged;
    }
    if (!hasValidators && Object.keys(errors).length === 0 && Object.keys(s.validationErrors).length === 0) return;
    engine.setValidationErrors(errors);
  }, [engine]);

  // Validate data that arrives through props, not only data the user edits
  useEffect(() => {
    runValidation();
  }, [runValidation, options.rows, options.columns]);

  // Record a step and note its cells, so undo can tell if someone else changed one since.
  const recordHistory = useCallback(
    (label: string, mutations: CellMutation[]) => {
      if (inHistoryAction.current) return;
      const entry = history.push(label, mutations);
      if (entry) entry.stamp = engine.trackExternalChanges(mutations);
    },
    [engine, history]
  );

  const beforeChangeRef = useRef(options.onBeforeCellChange);
  beforeChangeRef.current = options.onBeforeCellChange;
  const invalidEditsRef = useRef(options.invalidEdits);
  invalidEditsRef.current = options.invalidEdits;

  // Reading and working out typed formulas lives in the formula help part. Without it a formula is not read, and the check is only `validateFormula`.
  const entryRef = useRef<FormulaEntryContext<T>>(null as unknown as FormulaEntryContext<T>);
  entryRef.current = { formulaEngine, engine, sheet, provider, stable, options };
  const formulaProblem = useCallback(
    (text: string, row: GridRow<T>, col: ColumnDef<T>) => formulaAssistPart.get()?.entryProblem(entryRef.current, text, row, col) ?? null,
    []
  );
  const previewFormula = useCallback(
    (text: string, at: CellAddress | null) => formulaAssistPart.get()?.entryPreview(entryRef.current, text, at) ?? null,
    []
  );
  const checksFormulas = options.invalidEdits && options.invalidEdits !== 'keep';
  useEffect(() => {
    if (checksFormulas) formulaAssistPart.request();
  }, [checksFormulas]);

  /**
   * THE GATE. Every change a user makes goes through here before it is written: the editor, formula
   * bar, toggle, paste, cut, clear, fill, undo, redo and row edit. It runs `onBeforeCellChange`, then
   * the `invalidEdits` mode, and says which cells may be written, which were refused and which were
   * held back as invalid.
   */
  const flowGate = flow.gate;
  const gateCellChanges = useCallback(
    <E extends PendingCellEdit<T>>(edits: E[], source: CellChangeSource, send = true, override?: { mode?: InvalidEdits; unchecked?: boolean }) => {
      const shown = (row: GridRow<T>, col: ColumnDef<T>, stored: unknown) => (stable ? sheet.display(row, col) : stored);
      return flowGate(
        override?.unchecked
          ? { accepted: edits, refused: [], invalid: [] }
          : applyChangeGate<T, E>(edits, source, {
              before: beforeChangeRef.current,
              mode: override?.mode ?? invalidEditsRef.current,
              readOnly: engine.getState().readOnly,
              unreadable: (col) => unreadableMessageRef.current?.(col) ?? createTranslator()(unreadableKey(col)),
              formula: formulaProblem,
              shown,
            }),
        source,
        edits,
        shown,
        send
      );
    },
    [engine, flowGate, formulaProblem, sheet, stable]
  );

  /**
   * The other cells that edits of columns with `onEditCascade` change. Cells already in `edits`, and
   * cells that hold the value already, are left out.
   */
  const cascadeEdits = useCallback(
    (edits: PendingCellEdit<T>[]): PendingCellEdit<T>[] => {
      const s = engine.getState();
      const at = (rowId: RowId, colKey: ColumnKey) => `${String(rowId)}\u0000${colKey}`;
      const taken = new Set(edits.map((e) => at(e.row.id, e.col.key)));
      const out: PendingCellEdit<T>[] = [];
      for (const e of edits) {
        if (!e.col.onEditCascade) continue;
        let changes: ReturnType<NonNullable<ColumnDef<T>['onEditCascade']>>;
        try {
          changes = e.col.onEditCascade({ row: e.row, column: e.col, before: e.before, after: bindEntry(e.value, e.col), context: engine.getContext() });
        } catch {
          // A callback that throws adds nothing
          continue;
        }
        for (const c of changes ?? []) {
          const row = engine.getRowById(c.rowId ?? e.row.id);
          const col = s.columns.find((k) => k.key === c.colKey);
          if (!row || !col || taken.has(at(row.id, col.key))) continue;
          taken.add(at(row.id, col.key));
          const before = row.formulas?.[col.key] ?? getCellValue(row, col);
          if (before === bindEntry(c.value, col)) continue;
          out.push({ row, col, before, value: c.value });
        }
      }
      return out;
    },
    [bindEntry, engine]
  );

  /**
   * Writes several cells as one step. This is `commitCellEdits`, and `applyEdits` is the `partial` case:
   * cells that are refused or invalid are left out and the rest are written. Without `partial` one
   * invalid cell stops the write.
   */
  const commitCellEdits = useCallback(
    (
      edits: { rowId: RowId; colKey: ColumnKey; value: unknown }[],
      label: string,
      confirm: ((mutations: CellMutation[]) => boolean) | undefined,
      source: CellChangeSource = 'rowEdit',
      extra?: { partial?: boolean; validate?: boolean }
    ): CellEditsResult => {
      const s = engine.getState();
      const pending: PendingCellEdit<T>[] = [];
      for (const e of edits) {
        const row = engine.getRowById(e.rowId);
        const col = s.columns.find((c) => c.key === e.colKey);
        if (!row || !col) continue;
        const before = row.formulas?.[col.key] ?? getCellValue(row, col);
        if (before === bindEntry(e.value, col)) continue;
        pending.push({ row, col, before, value: e.value });
      }
      // In request mode the app is asked only once the whole edit is known to go ahead
      const gated = gateCellChanges(pending, source, false, extra?.partial ? { mode: 'block', unchecked: extra.validate === false } : undefined);
      const result: CellEditsResult = {
        ok: false,
        mutations: [],
        invalid: gated.invalid.map((i) => ({ rowId: i.edit.row.id, colKey: i.edit.col.key, message: i.message })),
        refused: gated.refused.length,
      };
      const mode = extra?.partial ? 'block' : invalidEditsRef.current;
      if (gated.invalid.length > 0 && mode !== 'revert' && !extra?.partial) return result;
      const base = gated.requested ?? gated.accepted;
      // A column that cascades adds the cells its edit changes, checked the same way
      let more: ReturnType<typeof gateCellChanges<PendingCellEdit<T>>> | null = null;
      if (!extra?.partial && base.some((e) => e.col.onEditCascade)) {
        const others = cascadeEdits(base);
        if (others.length > 0) {
          more = gateCellChanges(others, 'cascade', false);
          result.refused += more.refused.length;
          result.invalid.push(...more.invalid.map((i) => ({ rowId: i.edit.row.id, colKey: i.edit.col.key, message: i.message })));
          if (more.refused.length > 0 || more.invalid.length > 0) return result;
        }
      }
      const updates: CellUpdate[] = [];
      const wanted: CellMutation[] = [];
      for (const e of [...base, ...(more?.requested ?? more?.accepted ?? [])]) {
        const value = bindEntry(e.value, e.col);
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
      trackUnreadable(result.mutations, 'after');
      recordHistory(label, result.mutations);
      audit.record({
        actor: 'user',
        action: 'batch-edit',
        summary: `${label}: ${result.mutations.length} cells`,
        changes: result.mutations,
      });
      runValidation(result.mutations.map((m) => m.rowId));
      notifyChanged(result.mutations, source);
      return result;
    },
    [audit, bindEntry, cascadeEdits, engine, gateCellChanges, notifyChanged, recordHistory, runValidation, trackUnreadable]
  );

  const commitCellEdit = useCallback(
    (rowId: RowId, colKey: ColumnKey, typedValue: unknown, label = 'Cell Edit', source: CellChangeSource = 'edit'): EditOutcome => {
      const s = engine.getState();
      const row = engine.getRowById(rowId);
      const col = s.columns.find((c) => c.key === colKey);
      if (!row || !col) return { status: 'unchanged' };

      let nextValue = bindEntry(typedValue, col);
      const before = row.formulas?.[col.key] ?? getCellValue(row, col);
      if (before === nextValue) return { status: 'unchanged' };
      // An unchanged formula shown as A1 text binds to what is already stored
      if (stable && col.formulas !== false && typeof nextValue === 'string' && nextValue.startsWith('=')) {
        sheet.setData(s.rawRows, s.columns);
        if (sheet.stored(row, col) === nextValue) return { status: 'unchanged' };
      }

      // An edit that cascades is written with the cells it changes, as one step
      if (col.onEditCascade) {
        const r = commitCellEdits([{ rowId, colKey, value: typedValue }], label, undefined, source);
        if (r.refused > 0) return { status: 'refused' };
        if (r.invalid.length > 0) return { status: invalidEditsRef.current === 'revert' ? 'reverted' : 'blocked', message: r.invalid[0].message };
        return { status: r.mutations.length > 0 ? 'applied' : 'unchanged' };
      }
      const gated = gateCellChanges([{ row, col, before, value: typedValue }], source);
      if (gated.refused.length > 0) return { status: 'refused' };
      if (gated.invalid.length > 0) {
        return { status: invalidEditsRef.current === 'revert' ? 'reverted' : 'blocked', message: gated.invalid[0].message };
      }
      // Request mode: the app was told, and nothing is written here
      if (gated.accepted.length === 0) return { status: 'unchanged' };
      if (gated.accepted[0].value !== typedValue) {
        nextValue = bindEntry(gated.accepted[0].value, col);
        if (before === nextValue) return { status: 'unchanged' };
      }

      // A server-side source that takes no edits changes nothing
      if (!engine.updateCell(rowId, colKey, nextValue)) return { status: 'unchanged' };
      const mutation: CellMutation = { rowId, colKey, before, after: nextValue };
      trackUnreadable([mutation], 'after');
      recordHistory(label, [mutation]);
      audit.record({
        actor: 'user',
        action: isColumnFormulaEnabled(col, options.enableFormulas !== false) && typeof nextValue === 'string' && nextValue.startsWith('=') ? 'formula-edit' : 'cell-edit',
        summary: `${label} (${String(rowId)}.${colKey})`,
        changes: [mutation],
      });
      runValidation([rowId]);
      notifyChanged([mutation], source);
      return { status: 'applied' };
    },
    [audit, bindEntry, engine, gateCellChanges, notifyChanged, options.enableFormulas, recordHistory, runValidation, sheet, stable, trackUnreadable, commitCellEdits]
  );

  const applyEdits = useCallback(
    (changes: { rowId: RowId; colKey: ColumnKey; value: unknown }[], opts: ApplyEditsOptions = {}): CellEditsResult =>
      commitCellEdits(changes, opts.undoLabel ?? 'Bulk Edit', undefined, 'api', { partial: true, validate: opts.validate }),
    [commitCellEdits]
  );

  const flowRevert = flow.revertEdits;
  const revertEdits = useCallback(() => {
    const edits = flowRevert();
    if (edits.length > 0) commitCellEdits(edits, 'Revert Edits', undefined, 'revert');
  }, [commitCellEdits, flowRevert]);

  const fillNow = useCallback(
    (computeSmartFill: NonNullable<ReturnType<typeof fillPart.get>>['computeSmartFill'], sourceRange: CellRange, targetRange: CellRange, preview?: (changes: PreviewChange[]) => void): PasteResult => {
      const s = engine.getState();
      const operation = fillOperationRef.current;
      const rule: FillRule | undefined = operation
        ? (c) => {
            const row = s.visibleRows[c.rowIndex];
            const column = s.visibleColumns[c.colIndex];
            return row && column ? operation({ ...c, row, column }) : undefined;
          }
        : undefined;
      // Source values and targets come from the same live snapshot
      const readRaw = (rowIndex: number, colIndex: number): unknown => {
        const row = s.visibleRows[rowIndex];
        const col = s.visibleColumns[colIndex];
        if (!row || !col) return undefined;
        if (stable) return sheet.display(row, col);
        return row.formulas?.[col.key] ?? getCellValue(row, col);
      };
      const filled = computeSmartFill(sourceRange, targetRange, readRaw, rule, {
        isFormulaColumn: (c) => isColumnFormulaEnabled(s.visibleColumns[c], options.enableFormulas !== false),
      });
      const mutations: CellMutation[] = [];
      const result: PasteResult = { applied: 0, skipped: 0, unparsed: 0 };

      const pending: (PendingCellEdit<T> & { rowIndex: number; colIndex: number })[] = [];
      for (const item of filled) {
        const row = s.visibleRows[item.rowIndex];
        const col = s.visibleColumns[item.colIndex];
        if (!row || !col || row.kind === 'group' || row.kind === 'detail') continue;
        if (col.fillable === false || !isEditable(col, row, s)) continue;
        const before = row.formulas?.[col.key] ?? getCellValue(row, col);
        if (before === bindEntry(item.value, col)) continue;
        pending.push({ row, col, before, value: item.value, rowIndex: item.rowIndex, colIndex: item.colIndex });
      }
      if (preview) {
        preview(pending.map(previewOf));
        return result;
      }
      const gated = gateCellChanges(pending, 'fill');
      result.skipped = gated.refused.length + gated.invalid.length;
      const updates: CellUpdate[] = [];
      for (const e of gated.accepted) {
        const value = bindEntry(e.value, e.col);
        updates.push({ rowId: e.row.id, colKey: e.col.key, value });
        mutations.push({ rowId: e.row.id, colKey: e.col.key, before: e.before, after: value });
      }
      result.applied = updates.length;
      engine.updateCells(updates);
      trackUnreadable(mutations, 'after');

      if (mutations.length > 0) {
        recordHistory('Smart Fill', mutations);
        audit.record({
          actor: 'user',
          action: 'fill',
          summary: `Smart filled ${mutations.length} cells`,
          changes: mutations,
        });
        runValidation(mutations.map((m) => m.rowId));
        notifyChanged(mutations, 'fill');
      }
      return result;
    },
    [audit, bindEntry, engine, gateCellChanges, notifyChanged, options.enableFormulas, recordHistory, runValidation, sheet, stable, trackUnreadable]
  );

  // The smart fill is a part that loads on its own. Called before it has arrived, this waits for it
  // and then fills once, and returns nothing applied. The grid's own fills wait for the part first.
  const applySmartFill = useCallback(
    (sourceRange: CellRange, targetRange: CellRange, preview?: (changes: PreviewChange[]) => void): PasteResult => {
      const part = fillPart.get();
      if (part) return fillNow(part.computeSmartFill, sourceRange, targetRange, preview);
      fillPart.load().then((p) => fillNow(p.computeSmartFill, sourceRange, targetRange, preview), () => undefined);
      return { applied: 0, skipped: 0, unparsed: 0 };
    },
    [fillNow]
  );
  // Start the load when the grid is made, so a call from code rarely arrives before the part
  useEffect(() => fillPart.request(), []);

  const getRangeValues = useCallback(
    (range: CellRange, rangeOptions: RangeValuesOptions<T> = {}): unknown[][] => {
      // Bounds, headers, rows and values all come from the rendered state, so none is read from a newer engine state
      const rows = state.visibleRows;
      const cols = state.visibleColumns;
      const resolve = rangeOptions.getValue
        ? rangeOptions.getValue
        : rangeOptions.raw
          ? (_row: GridRow<T>, _col: ColumnDef<T>, r: number, c: number) => getRawFormulaOrValue(r, c)
          : (_row: GridRow<T>, _col: ColumnDef<T>, r: number, c: number) => {
              const v = getEvaluatedValue(r, c);
              return v === FORMULA_LOADING && !formulaEngine ? getRawFormulaOrValue(r, c) : v;
            };
      return extractRangeValues(
        range,
        (r, c) => {
          const row = rows[r];
          const col = cols[c];
          if (!row || !col) return undefined;
          const val = resolve(row, col, r, c);
          return rangeOptions.formatted === true ? formatCellValue(val, row, col) : val;
        },
        { headers: rangeOptions.includeHeaders ? cols.map((c) => c.title) : undefined, rowCount: rows.length, colCount: cols.length }
      );
    },
    [state.visibleRows, state.visibleColumns, formulaEngine, getEvaluatedValue, getRawFormulaOrValue]
  );

  const copyRangeToTSV = useCallback(
    (range: CellRange, includeHeaders = false, guardFormulas = false): string => {
      const headers = includeHeaders ? state.visibleColumns.map((c) => c.title) : undefined;
      const cols = state.visibleColumns;
      const copied = (r: number, c: number): unknown => {
        // A totals row names itself in the first column that shows no total of its own
        const named = state.visibleRows[r];
        if (named?.total && c === Math.max(0, cols.findIndex((x) => x.aggFunc === undefined))) return named.groupValue;
        let v = getEvaluatedValue(r, c);
        // Not worked out yet, so the formula is copied and not the mark that stands for it
        if (v === FORMULA_LOADING && !formulaEngine) v = getRawFormulaOrValue(r, c);
        const process = processCopyRef.current;
        const sourceRow = state.visibleRows[r];
        if (process && sourceRow && cols[c]) {
          v = process({ value: v, row: sourceRow, column: cols[c], rowIndex: r, colIndex: c });
        }
        if (guardFormulas && typeof v === 'string' && FORMULA_LOOKALIKE.test(v)) {
          const type = cols[c]?.dataType;
          const raw = getRawFormulaOrValue(r, c);
          if ((type === undefined || type === 'text' || type === 'object') && !(isColumnFormulaEnabled(cols[c], options.enableFormulas !== false) && typeof raw === 'string' && raw.startsWith('='))) return `'${v}`;
        }
        const asText = cols[c] ? cellCopyText(v, cols[c]) : undefined;
        if (asText !== undefined) return asText;
        // In the form the column's locale reads back, so a paste gives the same number
        return typeof v === 'number' ? numberToEditText(v, cols[c]?.locale) : v;
      };
      return serializeRangeToTSV(range, copied, headers);
    },
    [formulaEngine, getEvaluatedValue, getRawFormulaOrValue, options.enableFormulas, state.visibleColumns, state.visibleRows]
  );

  const pasteMatrixAt = useCallback(
    (startRowIndex: number, startColIndex: number, matrix: string[][], paste: PasteOptions = {}): PasteResult => {
      const s = engine.getState();
      const mutations: CellMutation[] = [];
      const updates: CellUpdate[] = [];
      /** `draft` is the place of a row the paste adds */
      const pending: (PendingCellEdit<T> & { draft?: number; rowIndex: number; colIndex: number })[] = [];
      const result: PasteResult = { applied: 0, skipped: 0, unparsed: 0 };
      const process = processPasteRef.current;
      const { rowIndexes, preview } = paste;
      const adds = pasteAddsRef.current || paste.addRows;
      const mayAdd = !!adds && !s.readOnly && canPasteAddRows(s);
      // Rows the paste adds, as drafts that fill up cell by cell
      const drafts: GridRow<T>[] = [];

      // Before formulas are bound, so that `onBeforeCellChange` sees what was pasted
      const read = (pasted: string, row: GridRow<T>, col: ColumnDef<T>, rowIndex: number, colIndex: number): unknown => {
        const rawStr = GUARDED_LOOKALIKE.test(pasted) ? pasted.slice(1) : pasted;
        const out = process ? process({ value: rawStr, row, column: col, rowIndex, colIndex }) : rawStr;
        const value = out === undefined ? rawStr : out;
        if (typeof value !== 'string') return value;
        return parseEntryText(value, row, col, isColumnFormulaEnabled(col, options.enableFormulas !== false), (x) => coercePastedValue(x, col));
      };

      matrix.forEach((rowCells, dr) => {
        const at = rowIndexes ? rowIndexes[dr] : startRowIndex + dr;
        let row: GridRow<T> | undefined = s.visibleRows[at];
        const newIndex = at - s.visibleRows.length;
        if (!row && mayAdd && newIndex >= 0) {
          const record = typeof adds === 'function' ? adds({ index: newIndex, rowIndex: at }) : ({} as T);
          row = drafts[newIndex] ??= { id: '', data: record ?? ({} as T), kind: 'data' };
        }
        if (!row || row.kind === 'group' || row.kind === 'detail') {
          result.skipped += rowCells.length;
          return;
        }
        const draft = drafts[newIndex] === row ? newIndex : undefined;
        const target: GridRow<T> = row;
        rowCells.forEach((pasted, dc) => {
          const col = s.visibleColumns[startColIndex + dc];
          if (!col || col.pasteable === false || !isEditable(col, target, s)) {
            result.skipped++;
            return;
          }
          const typed = read(pasted, target, col, at, startColIndex + dc);
          const before = draft === undefined ? (target.formulas?.[col.key] ?? getCellValue(target, col)) : undefined;
          const coerced = bindEntry(typed, col);
          if (draft === undefined && before === coerced) {
            result.applied++;
            if (isUnreadableEntry(coerced, col)) result.unparsed++;
            return;
          }
          pending.push({ row: target, col, before, value: typed, draft, rowIndex: at, colIndex: startColIndex + dc });
        });
      });
      if (preview) {
        preview(pending.map(previewOf));
        return result;
      }
      const gated = gateCellChanges(pending, 'paste');
      result.skipped += gated.refused.length + gated.invalid.length;
      const filled = new Set<number>();
      for (const e of gated.accepted) {
        const coerced = bindEntry(e.value, e.col);
        result.applied++;
        if (isUnreadableEntry(coerced, e.col)) result.unparsed++;
        if (e.draft !== undefined) {
          drafts[e.draft] = writeDraftCell(drafts[e.draft], e.col, coerced);
          filled.add(e.draft);
          continue;
        }
        updates.push({ rowId: e.row.id, colKey: e.col.key, value: coerced });
        mutations.push({ rowId: e.row.id, colKey: e.col.key, before: e.before, after: coerced });
      }

      // Rows go in first, so a key that cannot be made refuses the whole paste before anything changes
      // A row that took no cell is not added
      const newRows = drafts.filter((_d, i) => filled.has(i));
      const addedIds: RowId[] = [];
      if (newRows.length > 0) {
        pasteStepRef.current = mutations;
        try {
          const done = engine.applyTransaction({ add: newRows.map((d) => d.data), source: 'paste' });
          for (const r of done.added) addedIds.push(r.id);
          const keys = [...filled].sort((x, y) => x - y);
          trackUnreadable(
            gated.accepted.flatMap((e) => (e.draft === undefined ? [] : [{ rowId: addedIds[keys.indexOf(e.draft)], colKey: e.col.key, before: undefined, after: bindEntry(e.value, e.col) }])),
            'after'
          );
          result.rowsAdded = done.added.length;
        } catch (err) {
          pasteStepRef.current = null;
          const total = matrix.reduce((n, cells) => n + cells.length, 0);
          return {
            applied: 0,
            skipped: total,
            unparsed: 0,
            refused: err instanceof Error ? err.message : String(err),
          };
        }
      }
      engine.updateCells(updates);
      trackUnreadable(mutations, 'after');
      const pastedStep = newRows.length > 0;

      if (mutations.length > 0) {
        if (!pastedStep) recordHistory('Paste', mutations);
        audit.record({
          actor: 'user',
          action: 'paste',
          summary: `Pasted ${mutations.length} cells`,
          changes: mutations,
        });
      }
      if (mutations.length > 0 || addedIds.length > 0) runValidation([...mutations.map((m) => m.rowId), ...addedIds]);
      if (mutations.length > 0) notifyChanged(mutations, 'paste');
      return result;
    },
    [audit, bindEntry, engine, gateCellChanges, notifyChanged, options.enableFormulas, recordHistory, runValidation, trackUnreadable]
  );

  const pasteTSVAt = useCallback(
    (startRowIndex: number, startColIndex: number, tsvText: string): PasteResult =>
      pasteMatrixAt(startRowIndex, startColIndex, parseClipboardMatrix(tsvText)),
    [pasteMatrixAt]
  );

  const clearRanges = useCallback(
    (ranges: CellRange[], label = 'Clear Cells', source: 'clear' | 'cut' = 'clear') => {
      const s = engine.getState();
      const mutations: CellMutation[] = [];
      const updates: CellUpdate[] = [];
      const pending: PendingCellEdit<T>[] = [];
      const seen = new Set<string>();
      for (const range of ranges) {
        const { r0, r1, c0, c1 } = normalizeRect(range);
        for (let r = r0; r <= r1; r++) {
          const row = s.visibleRows[r];
          if (!row || row.kind === 'group' || row.kind === 'detail') continue;
          for (let c = c0; c <= c1; c++) {
            const col = s.visibleColumns[c];
            if (!col || !isEditable(col, row, s)) continue;
            const key = `${String(row.id)}\u0000${col.key}`;
            if (seen.has(key)) continue;
            seen.add(key);
            const before = row.formulas?.[col.key] ?? getCellValue(row, col);
            if (before === null || before === undefined || before === '') continue;
            const after = col.dataType === 'boolean' ? false : null;
            if (before === after) continue;
            pending.push({ row, col, before, value: after });
          }
        }
      }
      for (const e of gateCellChanges(pending, source).accepted) {
        updates.push({ rowId: e.row.id, colKey: e.col.key, value: e.value });
        mutations.push({ rowId: e.row.id, colKey: e.col.key, before: e.before, after: e.value });
      }
      if (mutations.length === 0) return;
      engine.updateCells(updates);
      recordHistory(label, mutations);
      audit.record({
        actor: 'user',
        action: 'batch-edit',
        summary: `${label}: ${mutations.length} cells`,
        changes: mutations,
      });
      runValidation(mutations.map((m) => m.rowId));
      notifyChanged(mutations, source);
    },
    [audit, engine, gateCellChanges, notifyChanged, recordHistory, runValidation]
  );

  // A step's cell counts as stale when someone else changed it since the step was recorded.
  const isStale = useCallback(
    (m: CellMutation, entry: { stamp?: number }) =>
      entry.stamp !== undefined && engine.changedExternallySince(m.rowId, m.colKey, entry.stamp),
    [engine]
  );

  // Undo and redo ask `onBeforeCellChange` for each cell. A refused cell is left out of the step, as a
  // stale one is, and the rest of the step still runs. Refused cells are not reported as stale.
  const leaveOutRefused = useCallback(
    (source: 'undo' | 'redo', refused: Set<CellMutation>): StaleCheck =>
      (m, entry) => {
        if (isStale(m, entry)) return true;
        if (!beforeChangeRef.current) return false;
        const row = engine.getRowById(m.rowId);
        const col = engine.getState().columns.find((c) => c.key === m.colKey);
        if (!row || !col) return false;
        const from = source === 'undo' ? m.after : m.before;
        const to = source === 'undo' ? m.before : m.after;
        if (gateCellChanges([{ row, col, before: from, value: to }], source).refused.length === 0) return false;
        refused.add(m);
        return true;
      },
    [engine, gateCellChanges, isStale]
  );

  // Say a step cell was left out. The reason carries the code `undo_dropped`.
  const reportDropped = useCallback(
    (dropped: CellMutation[] | undefined) => {
      for (const m of dropped ?? []) {
        engine.rejectChange(
          { rowId: m.rowId, colKey: m.colKey },
          { code: 'undo_dropped', message: 'Not undone: this cell was changed by someone else' }
        );
      }
    },
    [engine]
  );

  const insertRow = useCallback(
    (index?: number): RowId | null => {
      if (engine.getState().readOnly) return null;
      try {
        return engine.addRow({} as T, index, 'ui').id;
      } catch {
        return null;
      }
    },
    [engine]
  );

  // Put the selection somewhere sensible after rows came back or went away
  const reselect = useCallback(
    (focusIds: RowId[]) => {
      const s = engine.getState();
      const col = Math.min(s.activeCell?.colIndex ?? 0, Math.max(0, s.visibleColumns.length - 1));
      const idx = focusIds.length > 0 ? s.visibleRows.findIndex((r) => r.id === focusIds[0]) : -1;
      if (idx >= 0) {
        engine.setSelectedRowIds(focusIds);
        engine.setActiveCell({ rowIndex: idx, colIndex: col });
        return;
      }
      const active = s.activeCell;
      if (!active) return;
      if (s.visibleRows.length === 0) engine.setActiveCell(null);
      else if (active.rowIndex >= s.visibleRows.length) {
        engine.setActiveCell({ rowIndex: s.visibleRows.length - 1, colIndex: active.colIndex });
      }
    },
    [engine]
  );

  const deleteRows = useCallback(
    (rowIds: RowId[]) => {
      if (rowIds.length === 0 || engine.getState().readOnly) return;
      engine.removeRows(rowIds, 'ui');
      reselect([]);
    },
    [engine, reselect]
  );

  // Apply the row side of a history step. `forward` is redo.
  const applyRowChanges = useCallback(
    (changes: RowChange[], forward: boolean, source: 'undo' | 'redo') => {
      const adds = changes.filter((c): c is Extract<RowChange, { kind: 'add' }> => c.kind === 'add');
      const removes = changes.filter((c): c is Extract<RowChange, { kind: 'remove' }> => c.kind === 'remove');
      const moves = changes.filter((c): c is Extract<RowChange, { kind: 'move' }> => c.kind === 'move');
      const toRemove = forward ? removes : adds;
      const toInsert = forward ? adds : removes;
      const focus: RowId[] = [];

      const ids = toRemove.map((c) => c.row.id).filter((id) => engine.getRowById(id));
      if (ids.length > 0) engine.removeRows(ids, source);
      const entries = placeRows(
        engine.getState().rawRows,
        toInsert.filter((c) => !engine.getRowById(c.row.id))
      );
      if (entries.length > 0) {
        engine.insertRows(entries, source);
        focus.push(...entries.map((e) => e.row.id));
      }
      for (const m of forward ? moves : moves.slice().reverse()) {
        const raw = engine.getState().rawRows;
        const at = forward ? m.toIndex : m.fromIndex;
        const target = raw[Math.min(at, raw.length - 1)];
        if (target && engine.moveRow(m.rowId, target.id, source)) focus.push(m.rowId);
      }
      reselect(focus);
    },
    [engine, reselect]
  );

  const prepareRowsForExport = useCallback(
    (rows: GridRow<T>[], columns: ColumnDef<T>[]): GridRow<T>[] => {
      if (!stable) return rows;
      const s = engine.getState();
      sheet.setData(s.rawRows, s.columns);
      return sheet.forExport(rows, columns);
    },
    [engine, sheet, stable]
  );

  const valuesForExport = useCallback(
    (rows: GridRow<T>[], columns: ColumnDef<T>[]): GridRow<T>[] => {
      if (options.enableFormulas === false) return rows;
      const s = engine.getState();
      if (stable) sheet.setData(s.rawRows, s.columns);
      const fe = takeEngine();
      const colIndex = new Map(s.visibleColumns.map((c, i) => [c.key, i]));
      let rowIndex: Map<RowId, number> | undefined;
      return rows.map((row) => {
        if (row.kind === 'detail' || row.kind === 'loading' || row.data == null) return row;
        const own = row.data as Record<string, unknown>;
        let data: Record<string, unknown> | undefined;
        for (const col of columns) {
          if (col.valueGetter || col.formulas === false) continue;
          const field = col.field ?? col.key;
          const held = row.formulas?.[col.key];
          const inData = own[field];
          const isFormula =
            typeof held === 'string' ? held.length > 0 : typeof inData === 'string' && inData.length > 1 && inData.startsWith('=');
          if (!isFormula) continue;
          let value: unknown;
          if (stable) {
            const out = sheet.evaluate(row, col);
            if (out === FORMULA_PENDING) continue;
            value = isFormulaError(out) ? out.code : out;
          } else {
            rowIndex ??= new Map(s.visibleRows.map((r, i) => [r.id, i]));
            const ri = rowIndex.get(row.id);
            const ci = colIndex.get(col.key);
            if (ri === undefined || ci === undefined) continue;
            if (!fe) continue;
            value = getEvaluatedValue(ri, ci);
          }
          data ??= { ...own };
          data[field] = value;
        }
        return data ? { ...row, data: data as T } : row;
      });
    },
    [engine, getEvaluatedValue, options.enableFormulas, sheet, stable, takeEngine]
  );

  // A transposed view has no steps of its own. Its edits are steps of its source, which it undoes and redoes.
  const shared = engine.historySource;

  const undo = useCallback(() => {
    if (shared) {
      shared.undo((m, entry) => entry.stamp !== undefined && shared.changedExternallySince(m.rowId, m.colKey, entry.stamp));
      return;
    }
    const refused = new Set<CellMutation>();
    const entry = history.undo(leaveOutRefused('undo', refused), true);
    if (!entry) return;
    reportDropped(entry.dropped?.filter((m) => !refused.has(m)));
    if (entry.mutations.length === 0 && !entry.rowChanges && !entry.action) return;
    try {
      if (entry.action) {
        inHistoryAction.current = true;
        try {
          entry.action.undo();
        } finally {
          inHistoryAction.current = false;
        }
      }
      if (entry.rowChanges) applyRowChanges(entry.rowChanges, false, 'undo');
      const updates: CellUpdate[] = [];
      for (let i = entry.mutations.length - 1; i >= 0; i--) {
        const m = entry.mutations[i];
        updates.push({ rowId: m.rowId, colKey: m.colKey, value: m.before });
      }
      engine.updateCells(updates);
      entry.stamp = engine.trackExternalChanges(entry.mutations);
    } catch (err) {
      history.cancelUndo(entry);
      throw err;
    }
    audit.record({
      actor: 'user',
      action: 'undo',
      summary: `Undo: ${entry.label}`,
      changes: entry.mutations,
    });
    trackUnreadable(entry.mutations, 'before');
    runValidation(entry.mutations.map((m) => m.rowId));
    if (entry.mutations.length > 0) notifyChanged(entry.mutations, 'undo');
    history.emitApplied('undo', entry);
    engine.notifyHistoryEvent('undo', entry);
  }, [applyRowChanges, audit, engine, history, leaveOutRefused, notifyChanged, reportDropped, runValidation, shared, trackUnreadable]);

  const redo = useCallback(() => {
    if (shared) {
      shared.redo((m, entry) => entry.stamp !== undefined && shared.changedExternallySince(m.rowId, m.colKey, entry.stamp));
      return;
    }
    const refused = new Set<CellMutation>();
    const entry = history.redo(leaveOutRefused('redo', refused), true);
    if (!entry) return;
    reportDropped(entry.dropped?.filter((m) => !refused.has(m)));
    if (entry.mutations.length === 0 && !entry.rowChanges && !entry.action) return;
    try {
      if (entry.action) {
        inHistoryAction.current = true;
        try {
          entry.action.redo();
        } finally {
          inHistoryAction.current = false;
        }
      }
      if (entry.rowChanges) applyRowChanges(entry.rowChanges, true, 'redo');
      engine.updateCells(
        entry.mutations.map((m) => ({ rowId: m.rowId, colKey: m.colKey, value: m.after }))
      );
      entry.stamp = engine.trackExternalChanges(entry.mutations);
    } catch (err) {
      history.cancelRedo(entry);
      throw err;
    }
    audit.record({
      actor: 'user',
      action: 'redo',
      summary: `Redo: ${entry.label}`,
      changes: entry.mutations,
    });
    trackUnreadable(entry.mutations, 'after');
    runValidation(entry.mutations.map((m) => m.rowId));
    if (entry.mutations.length > 0) notifyChanged(entry.mutations, 'redo');
    history.emitApplied('redo', entry);
    engine.notifyHistoryEvent('redo', entry);
  }, [applyRowChanges, audit, engine, history, leaveOutRefused, notifyChanged, reportDropped, runValidation, shared, trackUnreadable]);

  const pushUndoAction = useCallback(
    (label: string, action: HistoryAction): HistoryEntry => engine.pushUndoAction(label, action),
    [engine]
  );

  return {
    engine,
    state,
    formulaEngine,
    loadFormulas,
    formulaStatus,
    history,
    audit,
    getEvaluatedValue,
    previewFormula,
    getRawFormulaOrValue,
    prepareRowsForExport,
    valuesForExport,
    commitCellEdit,
    commitCellEdits,
    applyEdits,
    heldEdits: flow.state,
    getHeldEdits: flow.list,
    isEditHeld: flow.isHeld,
    saveEdits: flow.save,
    revertEdits,
    runCheck: flow.check,
    requestAdd: flow.requestAdd,
    bindEntry,
    applySmartFill,
    getRangeValues,
    copyRangeToTSV,
    pasteTSVAt,
    pasteMatrixAt,
    clearRanges,
    insertRow,
    deleteRows,
    undo,
    redo,
    pushUndoAction,
    canUndo: (shared ?? engine).canUndo(),
    canRedo: (shared ?? engine).canRedo(),
    formulaSeen: formulaSeenRef,
    rowDataTick: (row) => (stable ? sheet.rowVersion(row.id) : formulaEngine ? state.dataVersion : -1),
  };
}
