import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AuditGovernanceManager,
  FormulaEngine,
  GridEngine,
  HistoryManager,
  StableFormulaSheet,
  computeSmartFill,
  createEnterprisePipelineHook,
  getCellValue,
  isFormulaError,
  parseClipboardMatrix,
  coercePastedValue,
  serializeRangeToTSV,
  validateGridRows,
  revalidateGridRows,
  type CellMutation,
  type CellRange,
  type CellUpdate,
  type ColumnDef,
  type ColumnKey,
  type GridOptions,
  type GridRow,
  type GridState,
  type RowId,
  type RowsChangedEvent,
} from '@cobalt-grid/core';

export interface UseCobaltGridResult<T = Record<string, unknown>> {
  engine: GridEngine<T>;
  state: GridState<T>;
  formulaEngine: FormulaEngine;
  history: HistoryManager;
  audit: AuditGovernanceManager;
  getEvaluatedValue: (rowIndex: number, colIndex: number) => unknown;
  getRawFormulaOrValue: (rowIndex: number, colIndex: number) => unknown;
  /** Writes formulas as A1 text for the layout of an export. Rows pass through in positional mode. */
  prepareRowsForExport: (rows: GridRow<T>[], columns: ColumnDef<T>[]) => GridRow<T>[];
  commitCellEdit: (rowId: RowId, colKey: ColumnKey, nextValue: unknown, label?: string) => void;
  applySmartFill: (sourceRange: CellRange, targetRange: CellRange) => void;
  copyRangeToTSV: (range: CellRange, includeHeaders?: boolean) => string;
  pasteTSVAt: (startRowIndex: number, startColIndex: number, tsvText: string) => void;
  /** Blank every editable cell in the given ranges as one undoable step */
  clearRanges: (ranges: CellRange[], label?: string) => void;
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  /** Becomes true once any formula cell has been evaluated */
  formulaSeen: { current: boolean };
  /** Changes when a formula result in this row may have changed, so a row can skip drawing again */
  rowDataTick: (row: GridRow<T>) => number;
}

export interface UseCobaltGridOptions<T = Record<string, unknown>> extends GridOptions<T> {
  /** Fired after any committed edit, paste, fill, clear, undo or redo */
  onCellValueChanged?: (changes: CellMutation[], source: string) => void;
  /** Fired after rows are added, removed, moved or re-keyed. Cell edits are not reported. */
  onRowsChanged?: (event: RowsChangedEvent<T>) => void;
}

function isEditable<T>(col: ColumnDef<T>, row: GridRow<T>): boolean {
  return typeof col.editable === 'function' ? col.editable(row) : Boolean(col.editable);
}

export function useCobaltGrid<T = Record<string, unknown>>(
  options: UseCobaltGridOptions<T>
): UseCobaltGridResult<T> {
  const engineRef = useRef<GridEngine<T> | null>(null);
  const formulaRef = useRef<FormulaEngine | null>(null);
  const sheetRef = useRef<StableFormulaSheet<T> | null>(null);
  const historyRef = useRef<HistoryManager | null>(null);
  const auditRef = useRef<AuditGovernanceManager | null>(null);

  if (!engineRef.current) {
    const eng = new GridEngine<T>(options);
    eng.registerPipelineHook(createEnterprisePipelineHook<T>());
    engineRef.current = eng;
  }
  if (!formulaRef.current) {
    formulaRef.current = new FormulaEngine();
  }
  if (!sheetRef.current) {
    sheetRef.current = new StableFormulaSheet<T>(formulaRef.current);
  }
  if (!historyRef.current) {
    historyRef.current = new HistoryManager(options.maxUndoHistory ?? 100);
  }
  if (!auditRef.current) {
    auditRef.current = new AuditGovernanceManager();
  }

  const engine = engineRef.current;
  const formulaEngine = formulaRef.current;
  const sheet = sheetRef.current;
  const history = historyRef.current;
  const audit = auditRef.current;

  const [state, setState] = useState<GridState<T>>(() => engine.getState());

  // Stable references bind formulas to row and column keys. Positional mode reads A1 as the visible grid.
  const stable = options.enableFormulas !== false && options.formulaReferences !== 'positional';
  sheet.setData(state.rawRows, state.columns);
  sheet.setView(state.visibleRows, state.visibleColumns);
  /** Turns typed A1 text into the bound text that is stored */
  const bindEntry = useCallback(
    (value: unknown): unknown => {
      if (!stable || typeof value !== 'string' || !value.startsWith('=')) return value;
      const s = engine.getState();
      sheet.setData(s.rawRows, s.columns);
      sheet.setView(s.visibleRows, s.visibleColumns);
      return sheet.bind(value);
    },
    [engine, sheet, stable]
  );

  // Release the engine's subscriptions on unmount. `attach` undoes `destroy`, so the
  // setup, cleanup, setup sequence React StrictMode runs in development is safe.
  useEffect(() => {
    engine.attach();
    return () => engine.destroy();
  }, [engine]);

  useEffect(() => {
    // Catch anything that changed between first render and subscription
    setState((prev) => (prev === engine.getState() ? prev : engine.getState()));
    const unsub = engine.subscribe((next) => setState(next));
    return unsub;
  }, [engine]);

  const onChangedRef = useRef(options.onCellValueChanged);
  onChangedRef.current = options.onCellValueChanged;
  const onRowsChangedRef = useRef(options.onRowsChanged);
  onRowsChangedRef.current = options.onRowsChanged;

  // Undo history and the audit log hold row keys. Keep them on the right row when a key is swapped.
  useEffect(() => {
    return engine.onRowsChanged((event) => {
      for (const { oldId, newId } of event.replaced) {
        history.replaceRowId(oldId, newId);
        audit.replaceRowId(oldId, newId);
        sheet.alias(oldId, newId);
      }
      if (stable && event.added.length > 0) {
        const s = engine.getState();
        sheet.setData(s.rawRows, s.columns);
        sheet.bindLoaded(event.added.map((a) => a.row));
      }
      onRowsChangedRef.current?.(event);
    });
  }, [audit, engine, history, sheet, stable]);

  // Bind formulas that arrive with the first rows
  useEffect(() => {
    if (!stable) return;
    const s = engine.getState();
    sheet.setData(s.rawRows, s.columns);
    sheet.bindLoaded(s.rawRows);
  }, [engine, sheet, stable]);

  const notifyChanged = useCallback((changes: CellMutation[], source: string) => {
    onChangedRef.current?.(changes, source);
  }, []);

  // Keep rows/columns/pinned rows synced when controlled props change identity
  const prevRowsRef = useRef(options.rows);
  const prevColsRef = useRef(options.columns);
  const prevPinnedTopRef = useRef(options.pinnedTopRows);
  const prevPinnedBottomRef = useRef(options.pinnedBottomRows);

  useEffect(() => {
    if (options.rows && options.rows !== prevRowsRef.current) {
      prevRowsRef.current = options.rows;
      engine.setRows(options.rows);
      if (stable) {
        const s = engine.getState();
        sheet.setData(s.rawRows, s.columns);
        sheet.bindLoaded(s.rawRows);
      }
    }
  }, [engine, options.rows, sheet, stable]);

  useEffect(() => {
    if (options.columns !== prevColsRef.current) {
      prevColsRef.current = options.columns;
      engine.setColumns(options.columns);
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

  const provider = useMemo(
    () => ({
      getRawCellValue: (r: number, c: number) => {
        const row = state.visibleRows[r];
        const col = state.visibleColumns[c];
        if (!row || !col) return undefined;
        return getCellValue(row, col);
      },
      getFormula: (r: number, c: number) => {
        const row = state.visibleRows[r];
        const col = state.visibleColumns[c];
        if (!row || !col) return undefined;
        const f = row.formulas?.[col.key];
        if (f) return f;
        const raw = getCellValue(row, col);
        return typeof raw === 'string' && raw.startsWith('=') ? raw : undefined;
      },
    }),
    [state.visibleRows, state.visibleColumns]
  );

  const formulaSeenRef = useRef(false);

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
        const out = sheet.evaluate(row, col);
        if (!formulaSeenRef.current && sheet.boundFormula(row, col) !== undefined) formulaSeenRef.current = true;
        return isFormulaError(out) ? out.code : out;
      }
      const raw = getRawFormulaOrValue(rowIndex, colIndex);
      if (options.enableFormulas !== false && typeof raw === 'string' && raw.startsWith('=')) {
        formulaSeenRef.current = true;
        const result = formulaEngine.evaluate(raw, provider, { row: rowIndex, col: colIndex });
        return isFormulaError(result) ? result.code : result;
      }
      return raw;
    },
    [formulaEngine, getRawFormulaOrValue, options.enableFormulas, provider, sheet, stable, state.visibleRows, state.visibleColumns]
  );

  // With rowIds, only those rows are re-validated and merged into the current errors.
  // Without, every row is validated. Validators only receive their own row, so a
  // changed row is the unit of invalidation.
  const runValidation = useCallback((rowIds?: RowId[]) => {
    const s = engine.getState();
    const hasValidators = s.columns.some((c) => c.validators && c.validators.length > 0);
    if (!hasValidators) {
      if (Object.keys(s.validationErrors).length > 0) engine.setValidationErrors({});
      return;
    }
    if (rowIds) {
      const changed: GridRow<T>[] = [];
      for (const id of new Set(rowIds)) {
        const row = engine.getRowById(id);
        if (row) changed.push(row);
      }
      engine.setValidationErrors(
        revalidateGridRows(s.validationErrors, changed, s.columns, (row, col) => getCellValue(row, col))
      );
      return;
    }
    const errors = validateGridRows(s.rawRows, s.columns, (row, col) => getCellValue(row, col));
    engine.setValidationErrors(errors);
  }, [engine]);

  // Validate data that arrives through props, not only data the user edits
  useEffect(() => {
    runValidation();
  }, [runValidation, options.rows, options.columns]);

  const commitCellEdit = useCallback(
    (rowId: RowId, colKey: ColumnKey, typedValue: unknown, label = 'Cell Edit') => {
      const s = engine.getState();
      const row = engine.getRowById(rowId);
      const col = s.columns.find((c) => c.key === colKey);
      if (!row || !col) return;

      const nextValue = bindEntry(typedValue);
      const before = row.formulas?.[col.key] ?? getCellValue(row, col);
      if (before === nextValue) return;
      // An unchanged formula shown as A1 text binds to what is already stored
      if (stable && typeof nextValue === 'string' && nextValue.startsWith('=')) {
        sheet.setData(s.rawRows, s.columns);
        if (sheet.stored(row, col) === nextValue) return;
      }

      engine.updateCell(rowId, colKey, nextValue);
      const mutation: CellMutation = { rowId, colKey, before, after: nextValue };
      history.push(label, [mutation]);
      audit.record({
        actor: 'user',
        action: typeof nextValue === 'string' && nextValue.startsWith('=') ? 'formula-edit' : 'cell-edit',
        summary: `${label} (${String(rowId)}.${colKey})`,
        changes: [mutation],
      });
      runValidation([rowId]);
      notifyChanged([mutation], 'edit');
    },
    [audit, bindEntry, engine, history, notifyChanged, runValidation, sheet, stable]
  );

  const applySmartFill = useCallback(
    (sourceRange: CellRange, targetRange: CellRange) => {
      const filled = computeSmartFill(sourceRange, targetRange, getRawFormulaOrValue);
      const mutations: CellMutation[] = [];
      const s = engine.getState();

      const updates: CellUpdate[] = [];
      for (const item of filled) {
        const row = s.visibleRows[item.rowIndex];
        const col = s.visibleColumns[item.colIndex];
        if (!row || !col || row.kind === 'group' || row.kind === 'detail') continue;
        if (!isEditable(col, row)) continue;
        const before = row.formulas?.[col.key] ?? getCellValue(row, col);
        const value = bindEntry(item.value);
        updates.push({ rowId: row.id, colKey: col.key, value });
        mutations.push({ rowId: row.id, colKey: col.key, before, after: value });
      }
      engine.updateCells(updates);

      if (mutations.length > 0) {
        history.push('Smart Fill', mutations);
        audit.record({
          actor: 'user',
          action: 'fill',
          summary: `Smart filled ${mutations.length} cells`,
          changes: mutations,
        });
        runValidation(mutations.map((m) => m.rowId));
        notifyChanged(mutations, 'fill');
      }
    },
    [audit, bindEntry, engine, getRawFormulaOrValue, history, notifyChanged, runValidation]
  );

  const copyRangeToTSV = useCallback(
    (range: CellRange, includeHeaders = false): string => {
      const headers = includeHeaders ? state.visibleColumns.map((c) => c.title) : undefined;
      return serializeRangeToTSV(range, getEvaluatedValue, headers);
    },
    [getEvaluatedValue, state.visibleColumns]
  );

  const pasteTSVAt = useCallback(
    (startRowIndex: number, startColIndex: number, tsvText: string) => {
      const matrix = parseClipboardMatrix(tsvText);
      const s = engine.getState();
      const mutations: CellMutation[] = [];
      const updates: CellUpdate[] = [];

      matrix.forEach((rowCells, dr) => {
        const row = s.visibleRows[startRowIndex + dr];
        if (!row || row.kind === 'group' || row.kind === 'detail') return;
        rowCells.forEach((rawStr, dc) => {
          const col = s.visibleColumns[startColIndex + dc];
          if (!col || !isEditable(col, row)) return;
          const coerced = bindEntry(coercePastedValue(rawStr, col));
          const before = row.formulas?.[col.key] ?? getCellValue(row, col);
          if (before === coerced) return;
          updates.push({ rowId: row.id, colKey: col.key, value: coerced });
          mutations.push({ rowId: row.id, colKey: col.key, before, after: coerced });
        });
      });
      engine.updateCells(updates);

      if (mutations.length > 0) {
        history.push('Paste', mutations);
        audit.record({
          actor: 'user',
          action: 'paste',
          summary: `Pasted ${mutations.length} cells`,
          changes: mutations,
        });
        runValidation(mutations.map((m) => m.rowId));
        notifyChanged(mutations, 'paste');
      }
    },
    [audit, bindEntry, engine, history, notifyChanged, runValidation]
  );

  const clearRanges = useCallback(
    (ranges: CellRange[], label = 'Clear Cells') => {
      const s = engine.getState();
      const mutations: CellMutation[] = [];
      const updates: CellUpdate[] = [];
      const seen = new Set<string>();
      for (const range of ranges) {
        const r0 = Math.min(range.start.rowIndex, range.end.rowIndex);
        const r1 = Math.max(range.start.rowIndex, range.end.rowIndex);
        const c0 = Math.min(range.start.colIndex, range.end.colIndex);
        const c1 = Math.max(range.start.colIndex, range.end.colIndex);
        for (let r = r0; r <= r1; r++) {
          const row = s.visibleRows[r];
          if (!row || row.kind === 'group' || row.kind === 'detail') continue;
          for (let c = c0; c <= c1; c++) {
            const col = s.visibleColumns[c];
            if (!col || !isEditable(col, row)) continue;
            const key = `${String(row.id)}\u0000${col.key}`;
            if (seen.has(key)) continue;
            seen.add(key);
            const before = row.formulas?.[col.key] ?? getCellValue(row, col);
            if (before === null || before === undefined || before === '') continue;
            const after = col.dataType === 'boolean' ? false : null;
            if (before === after) continue;
            updates.push({ rowId: row.id, colKey: col.key, value: after });
            mutations.push({ rowId: row.id, colKey: col.key, before, after });
          }
        }
      }
      if (mutations.length === 0) return;
      engine.updateCells(updates);
      history.push(label, mutations);
      audit.record({
        actor: 'user',
        action: 'batch-edit',
        summary: `${label}: ${mutations.length} cells`,
        changes: mutations,
      });
      runValidation(mutations.map((m) => m.rowId));
      notifyChanged(mutations, 'clear');
    },
    [audit, engine, history, notifyChanged, runValidation]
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

  const undo = useCallback(() => {
    const entry = history.undo();
    if (!entry) return;
    const updates: CellUpdate[] = [];
    for (let i = entry.mutations.length - 1; i >= 0; i--) {
      const m = entry.mutations[i];
      updates.push({ rowId: m.rowId, colKey: m.colKey, value: m.before });
    }
    engine.updateCells(updates);
    audit.record({
      actor: 'user',
      action: 'undo',
      summary: `Undo: ${entry.label}`,
      changes: entry.mutations,
    });
    runValidation(entry.mutations.map((m) => m.rowId));
    notifyChanged(entry.mutations, 'undo');
  }, [audit, engine, history, notifyChanged, runValidation]);

  const redo = useCallback(() => {
    const entry = history.redo();
    if (!entry) return;
    engine.updateCells(
      entry.mutations.map((m) => ({ rowId: m.rowId, colKey: m.colKey, value: m.after }))
    );
    audit.record({
      actor: 'user',
      action: 'redo',
      summary: `Redo: ${entry.label}`,
      changes: entry.mutations,
    });
    runValidation(entry.mutations.map((m) => m.rowId));
    notifyChanged(entry.mutations, 'redo');
  }, [audit, engine, history, notifyChanged, runValidation]);

  return {
    engine,
    state,
    formulaEngine,
    history,
    audit,
    getEvaluatedValue,
    getRawFormulaOrValue,
    prepareRowsForExport,
    commitCellEdit,
    applySmartFill,
    copyRangeToTSV,
    pasteTSVAt,
    clearRanges,
    undo,
    redo,
    canUndo: history.canUndo(),
    canRedo: history.canRedo(),
    formulaSeen: formulaSeenRef,
    rowDataTick: (row) => (stable ? sheet.rowVersion(row.id) : state.dataVersion),
  };
}
