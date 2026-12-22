import {
  applyChangeGate,
  canPasteAddRows,
  cellFormatsPart,
  commitCellEdit,
  commitCellEdits,
  writeDraftCell,
  type CellEditsResult,
  type EditSessionDeps,
} from '@cobalt-grid/core/internal';
import type { PasteOptions, PreviewChange } from '@cobalt-grid/dom/selection-tools';
import {
  AuditGovernanceManager,
  HistoryManager,
  placeRows,
  rowChangesFromEvent,
  computeSmartFill,
  coercePastedValue,
  getCellValue,
  isRemoteRowSource,
  isUnreadableEntry,
  parseClipboardMatrix,
  type CellMutation,
  type CellRange,
  type CellUpdate,
  type ColumnDef,
  type GridEngine,
  type SharedHistory,
  type GridRow,
  type RowChange,
  type AuditEntry,
  type RowId,
  type RowsChangedEvent,
  validationCellKey,
  type ValidationResult,
  type CellChangeSource,
} from '@cobalt-grid/core';
import type { LocaleKey, Translate } from './locale.js';
import { normalizeRect } from './selection-util.js';

// A copy puts a quote in front of text that looks like a formula, and a paste takes exactly one off
const GUARDED_LOOKALIKE = /^'+=/;

/** The text of the warning on a cell whose text its column could not read */
function unreadableKey(col: Pick<ColumnDef, 'dataType'>): LocaleKey {
  switch (col.dataType) {
    case 'date':
      return 'cannotReadDate';
    case 'datetime':
      return 'cannotReadDateTime';
    case 'time':
      return 'cannotReadTime';
    case 'bigint':
      return 'cannotReadBigInt';
    case 'object':
      return 'cannotReadObject';
    default:
      return 'cannotReadNumber';
  }
}

/** What a paste did, in cells. `skipped` did not fit or could not be changed. `unparsed` was kept as text. */
export interface PasteResult {
  applied: number;
  skipped: number;
  unparsed: number;
  /** Rows the paste added. Absent when it added none. */
  rowsAdded?: number;
  /** Why a paste that needed new rows was refused. Nothing was pasted. */
  refused?: string;
}

/** What a part of the element may hook into: a paste it takes over, and a fill it holds for the user to confirm. */
export interface EditHooks {
  /** Gets the pasted text and where it lands. Returns true when the part pasted it. */
  paste?: (text: string, rect: { r0: number; c0: number; r1: number; c1: number }) => boolean;
  /** Gets the cells a fill would change and a function that writes them. Returns true when it keeps the fill. */
  fill?: (changes: PreviewChange[], apply: () => void) => boolean;
  /** Checks typed formula text. Returns why it is refused, or null. A refused formula is not stored and the reason is shown. */
  validate?: (text: string, row: GridRow<Record<string, unknown>>, col: ColumnDef<Record<string, unknown>>) => string | null;
}

/** What the controller needs from the element. */
export interface EditHost<T extends Record<string, unknown>> {
  engine: GridEngine<T>;
  t: Translate;
  /** Turns typed A1 text into the bound text that is stored. Other values come back as they were. */
  bind(value: unknown): unknown;
  /** The raw value of a cell by visible position, a formula as A1 text */
  rawAt(rowIndex: number, colIndex: number): unknown;
  isEditable(col: ColumnDef<T>, row: GridRow<T>): boolean;
  runValidation(rowIds: Array<GridRow<T>['id']>): void;
  emit(name: string, detail: Record<string, unknown>): void;
  /** Shows a short notice and announces it */
  notify(text: string): void;
  /** True when rows can be selected with checkboxes */
  rowSelection(): boolean;
  /** What can be undone or redone has changed */
  historyChanged(): void;
}

/**
 * Editing that the user does, with undo and redo: edits, paste, cut, clear, fill and row changes.
 * It follows the React grid's `useCobaltGrid`: the same coercion, formula binding, read-only rules
 * and result counts.
 */
export class EditController<T extends Record<string, unknown>> {
  /** The engine's own history, so steps of the engine, such as a column change, and steps of the element undo in one order */
  public readonly history: HistoryManager;
  /** The log of what the user did: edits, paste, fill, clear, undo, redo and row changes */
  public readonly audit = new AuditGovernanceManager();

  /** Cells that hold text a number or date column could not read. Only these are checked, so a large grid pays nothing for the others. */
  readonly #unreadable = new Map<string, { rowId: RowId; colKey: string }>();

  #host: EditHost<T>;

  /** Set by the parts that change how a paste or a fill is done */
  public readonly hooks: EditHooks = {};

  /** The edit commit path in core, with the element's own write steps */
  #session: EditSessionDeps<T>;

  constructor(host: EditHost<T>) {
    this.#host = host;
    this.history = host.engine.getHistory();
    this.#session = {
      engine: host.engine,
      bind: (value) => host.bind(value),
      gate: (edits, source) => {
        const gated = applyChangeGate<T, (typeof edits)[number]>(edits, source, {
          readOnly: host.engine.getState().readOnly,
          unreadable: () => '',
          shown: (_row, _col, stored) => stored,
        });
        const check = this.hooks.validate;
        if (!check || source === 'undo' || source === 'redo') return gated;
        // A formula that is refused is held back, and the reason is shown
        const accepted: typeof gated.accepted = [];
        for (const e of gated.accepted) {
          const message = typeof e.value === 'string' && e.value.startsWith('=') && e.col.formulas !== false ? check(e.value, e.row as never, e.col as never) : null;
          if (message === null) accepted.push(e);
          else {
            gated.invalid.push({ edit: e, message });
            host.notify(message);
          }
        }
        return { ...gated, accepted };
      },
      mode: () => undefined,
      formulas: true,
      wrote: ({ label, source, mutations, audit }) => {
        this.#record(label, mutations);
        this.#log(audit.action, audit.summary, mutations);
        host.runValidation(mutations.map((m) => m.rowId));
        for (const m of mutations) host.emit('cobalt-cell-edit', { rowId: m.rowId, colKey: m.colKey, value: m.after });
        host.emit('cobalt-cells-changed', { changes: mutations, source });
      },
    };
  }

  /** The commit path, for the shared editors */
  public get session(): EditSessionDeps<T> {
    return this.#session;
  }

  /** The engine whose steps these are, when this one shows a view of it, such as a transposed view */
  get #shared() {
    return this.#host.engine.historySource;
  }

  public get canUndo(): boolean {
    return (this.#shared ?? this.history).canUndo();
  }

  public get canRedo(): boolean {
    return (this.#shared ?? this.history).canRedo();
  }

  #editable(col: ColumnDef<T> | undefined, row: GridRow<T> | undefined): row is GridRow<T> {
    if (!col || !row || row.kind === 'group' || row.kind === 'detail' || row.kind === 'loading') return false;
    // A server-side source that takes no edits would have them reported and then lost
    const ss = this.#host.engine.getState().serverSide;
    return (!ss.enabled || Boolean(ss.editable)) && this.#host.isEditable(col, row);
  }

  /** Notes which of these cells hold text their column could not read, on the side `after` or `before` */
  #trackUnreadable(mutations: CellMutation[], side: 'before' | 'after'): void {
    const cols = new Map(this.#host.engine.getState().columns.map((c) => [c.key, c]));
    for (const m of mutations) {
      const col = cols.get(m.colKey);
      const key = validationCellKey(m.rowId, m.colKey);
      if (col && isUnreadableEntry(m[side], col)) this.#unreadable.set(key, { rowId: m.rowId, colKey: m.colKey });
      else this.#unreadable.delete(key);
    }
  }

  /** `errors` with a warning added for each noted cell that still holds text its column cannot read. A validator's own verdict stands. */
  public withUnreadable(errors: Record<string, ValidationResult>): Record<string, ValidationResult> {
    if (this.#unreadable.size === 0) return errors;
    const { engine, t } = this.#host;
    const cols = new Map(engine.getState().columns.map((c) => [c.key, c]));
    let merged = errors;
    for (const [key, cell] of this.#unreadable) {
      const row = engine.getRowById(cell.rowId);
      const col = cols.get(cell.colKey);
      const value = row && col ? (row.formulas?.[col.key] ?? getCellValue(row, col)) : undefined;
      if (!col || !isUnreadableEntry(value, col)) {
        this.#unreadable.delete(key);
        continue;
      }
      if (merged[key]) continue;
      if (merged === errors) merged = { ...errors };
      merged[key] = { valid: false, severity: 'warning', message: t(unreadableKey(col)) };
    }
    return merged;
  }

  #record(label: string, mutations: CellMutation[]): void {
    this.#trackUnreadable(mutations, 'after');
    const entry = this.history.push(label, mutations);
    if (entry) entry.stamp = this.#host.engine.trackExternalChanges(mutations);
    this.#host.historyChanged();
  }

  #log(action: AuditEntry['action'], summary: string, mutations: CellMutation[]): void {
    this.audit.record({ actor: 'user', action, summary, changes: mutations });
  }

  #changed(mutations: CellMutation[], source: CellChangeSource): void {
    this.#host.runValidation(mutations.map((m) => m.rowId));
    this.#host.emit('cobalt-cells-changed', { changes: mutations, source });
  }

  /** Stores several values from the user as one undo step */
  public commitMany(edits: { rowId: RowId; colKey: string; value: unknown }[], label = 'Cell Edit', source: CellChangeSource = 'toggle'): CellEditsResult {
    return commitCellEdits(this.#session, edits, label, undefined, source);
  }

  /** Stores one value from the user. Does nothing when the cell already holds it. */
  public commit(row: GridRow<T>, col: ColumnDef<T>, typed: unknown, label = 'Cell Edit', source: CellChangeSource = 'edit'): void {
    commitCellEdit(this.#session, row.id, col.key, typed, label, source);
  }

  // ---------- Paste ----------

  /** Pastes tab-separated text with its top left cell at a visible position. */
  public pasteAt(startRowIndex: number, startColIndex: number, text: string): PasteResult {
    return this.pasteMatrix(startRowIndex, startColIndex, parseClipboardMatrix(text));
  }

  /**
   * Pastes text already read into rows and cells. `rowIndexes` puts each pasted row on a row on show (-1 skips it), `addRows` adds rows
   * for the pasted rows past the last one, `skipBlanks` leaves a cell alone for a blank pasted cell, and `preview` is given the cells that
   * would change, with nothing written.
   */
  public pasteMatrix(startRowIndex: number, startColIndex: number, matrix: string[][], paste: PasteOptions = {}): PasteResult {
    const { engine } = this.#host;
    const s = engine.getState();
    const mutations: CellMutation[] = [];
    const updates: CellUpdate[] = [];
    const previews: PreviewChange[] = [];
    const result: PasteResult = { applied: 0, skipped: 0, unparsed: 0 };
    const mayAdd = !!paste.addRows && !s.readOnly && canPasteAddRows(s);
    // Rows the paste adds, as drafts that fill up cell by cell
    const drafts: GridRow<T>[] = [];
    const written: Array<{ rowId: RowId; colKey: string; r: number; c: number; draft?: GridRow<T> }> = [];
    matrix.forEach((cells, dr) => {
      const at = paste.rowIndexes ? paste.rowIndexes[dr] : startRowIndex + dr;
      let row: GridRow<T> | undefined = s.visibleRows[at];
      const newIndex = at - s.visibleRows.length;
      if (!row && mayAdd && newIndex >= 0) row = drafts[newIndex] ??= { id: '', data: {} as T, kind: 'data' };
      if (!row || row.kind === 'group' || row.kind === 'detail' || row.kind === 'loading') {
        result.skipped += cells.length;
        return;
      }
      const draft = drafts[newIndex] === row ? newIndex : undefined;
      cells.forEach((pasted, dc) => {
        if (paste.skipBlanks && pasted === '') return;
        const col = s.visibleColumns[startColIndex + dc];
        if (!this.#editable(col, row)) {
          result.skipped++;
          return;
        }
        const plain = GUARDED_LOOKALIKE.test(pasted) ? pasted.slice(1) : pasted;
        const coerced = this.#host.bind(coercePastedValue(plain, col));
        result.applied++;
        if (isUnreadableEntry(coerced, col)) result.unparsed++;
        if (draft !== undefined) {
          drafts[draft] = writeDraftCell(drafts[draft], col, coerced);
          written.push({ rowId: draft, colKey: col.key, r: dr, c: dc, draft: drafts[draft] });
          previews.push({ rowIndex: at, colIndex: startColIndex + dc, colKey: col.key, before: undefined, after: coerced });
          return;
        }
        written.push({ rowId: row.id, colKey: col.key, r: dr, c: dc });
        const before = row.formulas?.[col.key] ?? getCellValue(row, col);
        if (before === coerced) return;
        previews.push({ rowIndex: at, colIndex: startColIndex + dc, colKey: col.key, before, after: coerced });
        updates.push({ rowId: row.id, colKey: col.key, value: coerced });
        mutations.push({ rowId: row.id, colKey: col.key, before, after: coerced });
      });
    });
    if (paste.preview) {
      paste.preview(previews);
      return result;
    }
    // A row that took no cell is not added
    const added = drafts.filter((d) => d && d.data && Object.keys(d.data).length > 0);
    if (added.length > 0) {
      try {
        const done = engine.applyTransaction({ add: added.map((d) => d.data), source: 'paste' });
        result.rowsAdded = done.added.length;
        // A cell of a new row was noted by the place of its draft
        for (const w of written) if (w.draft) w.rowId = done.added[added.indexOf(drafts[w.rowId as number])]?.id;
      } catch (err) {
        const total = matrix.reduce((n, cells) => n + cells.length, 0);
        return { applied: 0, skipped: total, unparsed: 0, refused: err instanceof Error ? err.message : String(err) };
      }
    }
    engine.updateCells(updates);
    if (mutations.length > 0) this.#record('Paste', mutations);
    // Before anyone is told, so the undo step on top is this one
    paste.onWritten?.(written.filter((w) => w.rowId !== undefined));
    if (mutations.length > 0) {
      this.#log('paste', `Pasted ${mutations.length} cells`, mutations);
      this.#changed(mutations, 'paste');
    }
    return result;
  }

  /** Pastes at the last selected range. One value fills the whole range. */
  public pasteText(text: string): PasteResult | null {
    const s = this.#host.engine.getState();
    const target = s.selectionRanges.at(-1);
    if (!text || !target) return null;
    const rect = normalizeRect(target);
    if (this.hooks.paste?.(text, rect)) return null;
    let matrix = parseClipboardMatrix(text);
    if (matrix.length === 1 && matrix[0].length === 1 && (rect.r1 > rect.r0 || rect.c1 > rect.c0)) {
      matrix = new Array(Math.min(rect.r1 - rect.r0 + 1, 50_000)).fill(new Array(rect.c1 - rect.c0 + 1).fill(matrix[0][0]));
    }
    const result = this.pasteCopied(text, rect.r0, rect.c0, matrix);
    this.report(result);
    return result;
  }

  /** Pastes what was read from `text`, with the formats of its cells when it was copied from a grid */
  public pasteCopied(text: string, startRowIndex: number, startColIndex: number, matrix: string[][], paste: PasteOptions = {}, json = false): PasteResult {
    const top = this.history.peekUndo();
    return this.pasteMatrix(startRowIndex, startColIndex, matrix, { ...paste, onWritten: (cells) => cellFormatsPart.get()?.pasted(this.#host.engine, text, cells, top, json) });
  }

  /** Raises `cobalt-paste` for a paste and tells the user about cells that were skipped or kept as text */
  public report(result: PasteResult): void {
    this.#host.emit('cobalt-paste', { ...result });
    if (result.refused) this.#host.notify(this.#host.t('pasteRowsRefused', { reason: result.refused }));
    else if (result.skipped > 0 || result.unparsed > 0) {
      this.#host.notify(this.#host.t('pasteNotice', { ...result }));
    }
  }

  // ---------- Clear and fill ----------

  /** Blanks every editable cell in the ranges as one step. Cut uses this too. */
  public clear(ranges: CellRange[], label = 'Clear Cells', source: 'clear' | 'cut' = 'clear'): void {
    const s = this.#host.engine.getState();
    const mutations: CellMutation[] = [];
    const updates: CellUpdate[] = [];
    const seen = new Set<string>();
    for (const range of ranges) {
      const n = normalizeRect(range);
      for (let r = n.r0; r <= n.r1; r++) {
        const row = s.visibleRows[r];
        if (!row || row.kind === 'group' || row.kind === 'detail') continue;
        for (let c = n.c0; c <= n.c1; c++) {
          const col = s.visibleColumns[c];
          if (!this.#editable(col, row)) continue;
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
    this.#host.engine.updateCells(updates);
    this.#record(label, mutations);
    this.#log('batch-edit', `${label}: ${mutations.length} cells`, mutations);
    this.#changed(mutations, source);
  }

  /** Fills `target` from `source` the way a spreadsheet does: series continue, anything else repeats. */
  public smartFill(source: CellRange, target: CellRange): void {
    const { engine } = this.#host;
    const s = engine.getState();
    const filled = computeSmartFill(source, target, (r, c) => this.#host.rawAt(r, c), undefined, {
      isFormulaColumn: (c) => s.visibleColumns[c]?.formulas !== false,
    });
    const mutations: CellMutation[] = [];
    const updates: CellUpdate[] = [];
    const written: Array<{ rowId: RowId; colKey: string; r: number; c: number }> = [];
    for (const item of filled) {
      const row = s.visibleRows[item.rowIndex];
      const col = s.visibleColumns[item.colIndex];
      if (!this.#editable(col, row)) continue;
      written.push({ rowId: row.id, colKey: col.key, r: item.rowIndex, c: item.colIndex });
      const before = row.formulas?.[col.key] ?? getCellValue(row, col);
      const value = this.#host.bind(item.value);
      updates.push({ rowId: row.id, colKey: col.key, value });
      mutations.push({ rowId: row.id, colKey: col.key, before, after: value });
    }
    const apply = () => {
      const top = this.history.peekUndo();
      engine.updateCells(updates);
      if (mutations.length > 0) this.#record('Smart Fill', mutations);
      cellFormatsPart.get()?.filled(engine, s, source, written, top);
      if (mutations.length > 0) {
        this.#log('fill', `Smart filled ${mutations.length} cells`, mutations);
        this.#changed(mutations, 'fill');
      }
    };
    const shown = (): PreviewChange[] => mutations.map((m) => ({ rowIndex: s.visibleRows.findIndex((r) => r.id === m.rowId), colIndex: s.visibleColumns.findIndex((c) => c.key === m.colKey), colKey: m.colKey, before: m.before, after: m.after }));
    if (mutations.length > 0 && this.hooks.fill?.(shown(), apply)) return;
    apply();
  }

  /** Ctrl+D: the first row of the range goes down it. Returns false when the range is one row. */
  public fillDown(range: CellRange): boolean {
    const n = normalizeRect(range);
    if (n.r1 <= n.r0) return false;
    this.smartFill(
      { start: { rowIndex: n.r0, colIndex: n.c0 }, end: { rowIndex: n.r0, colIndex: n.c1 } },
      { start: { rowIndex: n.r0, colIndex: n.c0 }, end: { rowIndex: n.r1, colIndex: n.c1 } }
    );
    return true;
  }

  // ---------- Rows ----------

  /** Adds a blank row at a position in `rawRows`, as one step. Returns its key. */
  public insertRow(index?: number): RowId | null {
    try {
      return this.#host.engine.addRow({} as T, index, 'ui').id;
    } catch {
      return null;
    }
  }

  /** Removes rows by key as one step. */
  public deleteRows(rowIds: RowId[]): void {
    if (rowIds.length === 0) return;
    this.#host.engine.removeRows(rowIds, 'ui');
    this.#reselect([]);
  }

  /** Row adds, removes and moves made here become steps. Undo, redo and remote changes do not. */
  public onRowsChanged(event: RowsChangedEvent<T>): void {
    if (event.replaced.length > 0) {
      // A parent key held in row data follows the swap too, under the engine's own rule
      const tree = this.#host.engine.getState().treeData;
      const parentField = tree.enabled && !tree.getDataPath && !tree.idField ? tree.parentIdField : undefined;
      for (const { oldId, newId } of event.replaced) {
        this.history.replaceRowId(oldId, newId, parentField);
        this.audit.replaceRowId(oldId, newId);
      }
    }
    const { source } = event;
    if (source === 'undo' || source === 'redo' || source === 'transaction' || isRemoteRowSource(source)) return;
    const changes = rowChangesFromEvent(event, this.#host.engine.getState().rawRows);
    if (changes.length === 0) return;
    const adds = event.added.length;
    const removes = event.removed.length;
    const kind = event.moved.length > 0 && adds + removes === 0 ? 'move' : removes === 0 ? 'add' : adds === 0 ? 'remove' : 'mixed';
    const label = kind === 'move' ? 'Move Row' : kind === 'add' ? 'Add Rows' : kind === 'remove' ? 'Delete Rows' : 'Change Rows';
    this.history.pushRows(label, changes);
    this.audit.record({
      actor: 'user',
      action: kind === 'move' ? 'row-move' : kind === 'remove' ? 'row-delete' : 'row-add',
      summary: `${label}: ${changes.length} ${changes.length === 1 ? 'row' : 'rows'}`,
      changes: [],
    });
    this.#host.historyChanged();
  }

  /** Puts the selection somewhere sensible after rows came back or went away */
  #reselect(focusIds: RowId[]): void {
    const { engine } = this.#host;
    const s = engine.getState();
    const col = Math.min(s.activeCell?.colIndex ?? 0, Math.max(0, s.visibleColumns.length - 1));
    const idx = focusIds.length > 0 ? s.visibleRows.findIndex((r) => r.id === focusIds[0]) : -1;
    if (idx >= 0) {
      if (this.#host.rowSelection()) engine.setSelectedRowIds(focusIds);
      engine.setActiveCell({ rowIndex: idx, colIndex: col });
      return;
    }
    const active = s.activeCell;
    if (!active) return;
    if (s.visibleRows.length === 0) engine.setActiveCell(null);
    else if (active.rowIndex >= s.visibleRows.length) {
      engine.setActiveCell({ rowIndex: s.visibleRows.length - 1, colIndex: active.colIndex });
    }
  }

  // ---------- Undo and redo ----------

  #applyRowChanges(changes: RowChange[], forward: boolean, source: 'undo' | 'redo'): void {
    const { engine } = this.#host;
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
      const target = raw[Math.min(forward ? m.toIndex : m.fromIndex, raw.length - 1)];
      if (target && engine.moveRow(m.rowId, target.id, source)) focus.push(m.rowId);
    }
    this.#reselect(focus);
  }

  /** A step's cell counts as stale when someone else changed it since the step was recorded. */
  #stale = (m: CellMutation, entry: { stamp?: number }): boolean =>
    entry.stamp !== undefined && this.#host.engine.changedExternallySince(m.rowId, m.colKey, entry.stamp);

  #reportDropped(dropped: CellMutation[] | undefined): void {
    for (const m of dropped ?? []) {
      this.#host.engine.rejectChange({ rowId: m.rowId, colKey: m.colKey }, { code: 'undo_dropped', message: this.#host.t('undoDropped') });
    }
  }

  #sharedStale = (shared: SharedHistory) => (m: CellMutation, entry: { stamp?: number }): boolean =>
    entry.stamp !== undefined && shared.changedExternallySince(m.rowId, m.colKey, entry.stamp);

  /** The step is the source engine's own: it applies it, and the grids that show the source and this view draw it */
  #shareStep(run: () => unknown): void {
    run();
    this.#host.historyChanged();
  }

  /** Reverses the last step. Does nothing when there is none. */
  public undo(): void {
    const shared = this.#shared;
    if (shared) return this.#shareStep(() => shared.undo(this.#sharedStale(shared)));
    const { engine } = this.#host;
    const entry = this.history.undo(this.#stale, true);
    this.#host.historyChanged();
    if (!entry) return;
    this.#reportDropped(entry.dropped);
    if (entry.action) {
      entry.action.undo();
      // A paste or fill that brought formats has its values to put back as well
      if (entry.mutations.length === 0 && !entry.rowChanges) {
        this.history.emitApplied('undo', entry);
        return;
      }
    }
    if (entry.mutations.length === 0 && !entry.rowChanges) return;
    try {
      if (entry.rowChanges) this.#applyRowChanges(entry.rowChanges, false, 'undo');
      const updates: CellUpdate[] = [];
      for (let i = entry.mutations.length - 1; i >= 0; i--) {
        const m = entry.mutations[i];
        updates.push({ rowId: m.rowId, colKey: m.colKey, value: m.before });
      }
      engine.updateCells(updates);
      entry.stamp = engine.trackExternalChanges(entry.mutations);
    } catch (err) {
      this.history.cancelUndo(entry);
      this.#host.historyChanged();
      throw err;
    }
    this.history.emitApplied('undo', entry);
    this.#log('undo', `Undo: ${entry.label}`, entry.mutations);
    this.#trackUnreadable(entry.mutations, 'before');
    if (entry.mutations.length > 0) this.#changed(entry.mutations, 'undo');
  }

  /** Does the last undone step again. Does nothing when there is none. */
  public redo(): void {
    const shared = this.#shared;
    if (shared) return this.#shareStep(() => shared.redo(this.#sharedStale(shared)));
    const { engine } = this.#host;
    const entry = this.history.redo(this.#stale, true);
    this.#host.historyChanged();
    if (!entry) return;
    this.#reportDropped(entry.dropped);
    if (entry.action && entry.mutations.length === 0 && !entry.rowChanges) {
      entry.action.redo();
      this.history.emitApplied('redo', entry);
      return;
    }
    if (entry.mutations.length === 0 && !entry.rowChanges) return;
    try {
      if (entry.rowChanges) this.#applyRowChanges(entry.rowChanges, true, 'redo');
      engine.updateCells(entry.mutations.map((m) => ({ rowId: m.rowId, colKey: m.colKey, value: m.after })));
      entry.stamp = engine.trackExternalChanges(entry.mutations);
      // Last, since the formats of a paste go on rows it added
      entry.action?.redo();
    } catch (err) {
      this.history.cancelRedo(entry);
      this.#host.historyChanged();
      throw err;
    }
    this.history.emitApplied('redo', entry);
    this.#log('redo', `Redo: ${entry.label}`, entry.mutations);
    this.#trackUnreadable(entry.mutations, 'after');
    if (entry.mutations.length > 0) this.#changed(entry.mutations, 'redo');
  }
}
