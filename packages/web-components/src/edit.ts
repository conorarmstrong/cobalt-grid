import {
  HistoryManager,
  computeSmartFill,
  coercePastedValue,
  getCellValue,
  isRemoteRowSource,
  isUnreadableEntry,
  numberToEditText,
  parseClipboardMatrix,
  serializeRangeToTSV,
  type CellMutation,
  type CellRange,
  type CellUpdate,
  type ColumnDef,
  type GridEngine,
  type GridRow,
  type RowChange,
  type RowId,
  type RowsChangedEvent,
} from '@cobalt-grid/core';
import type { Translate } from './locale.js';
import { normalizeRect } from './selection.js';

// Text that starts like a formula runs as one when pasted into Excel, so a copy puts a quote in front
// of it. Text that already starts with quotes before such a character gets one more, so the grid's
// own paste can take exactly one off again. The same rule as the React grid.
const FORMULA_LOOKALIKE = /^'*=/;
const GUARDED_LOOKALIKE = /^'+=/;

/** What a paste did, in cells. `skipped` did not fit or could not be changed. `unparsed` was kept as text. */
export interface PasteResult {
  applied: number;
  skipped: number;
  unparsed: number;
}

/** What the controller needs from the element. */
export interface EditHost<T extends Record<string, unknown>> {
  engine: GridEngine<T>;
  t: Translate;
  /** Turns typed A1 text into the bound text that is stored. Other values come back as they were. */
  bind(value: unknown): unknown;
  /** The raw value of a cell by visible position, a formula as A1 text */
  rawAt(rowIndex: number, colIndex: number): unknown;
  /** The value a copy takes from a cell by visible position, with formulas worked out */
  copyAt(rowIndex: number, colIndex: number): unknown;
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
  public readonly history = new HistoryManager(100);

  constructor(private host: EditHost<T>) {}

  public get canUndo(): boolean {
    return this.history.canUndo();
  }

  public get canRedo(): boolean {
    return this.history.canRedo();
  }

  private editable(col: ColumnDef<T> | undefined, row: GridRow<T> | undefined): row is GridRow<T> {
    if (!col || !row || row.kind === 'group' || row.kind === 'detail' || row.kind === 'loading') return false;
    // Server-side rows are not the engine's to change, so an edit would be reported and then lost
    return !this.host.engine.getState().serverSide.enabled && this.host.isEditable(col, row);
  }

  private record(label: string, mutations: CellMutation[]): void {
    const entry = this.history.push(label, mutations);
    if (entry) entry.stamp = this.host.engine.trackExternalChanges(mutations);
    this.host.historyChanged();
  }

  private changed(mutations: CellMutation[], source: string): void {
    this.host.runValidation(mutations.map((m) => m.rowId));
    this.host.emit('cobalt-cells-changed', { changes: mutations, source });
  }

  /** Stores one value from the user. Does nothing when the cell already holds it. */
  public commit(row: GridRow<T>, col: ColumnDef<T>, typed: unknown, label = 'Cell Edit'): void {
    const { engine } = this.host;
    const value = this.host.bind(typed);
    const before = row.formulas?.[col.key] ?? getCellValue(row, col);
    if (before === value) return;
    engine.updateCell(row.id, col.key, value);
    const mutation: CellMutation = { rowId: row.id, colKey: col.key, before, after: value };
    this.record(label, [mutation]);
    this.host.runValidation([row.id]);
    this.host.emit('cobalt-cell-edit', { rowId: row.id, colKey: col.key, value });
    this.host.emit('cobalt-cells-changed', { changes: [mutation], source: 'edit' });
  }

  // ---------- Copy ----------

  /** A range as tab-separated text. With `guard`, text that looks like a formula gets a quote in front. */
  public copyText(range: CellRange, withHeaders: boolean, guard: boolean): string {
    const s = this.host.engine.getState();
    const cols = s.visibleColumns;
    const headers = withHeaders ? cols.map((c) => c.title) : undefined;
    const value = (r: number, c: number): unknown => {
      const v = this.host.copyAt(r, c);
      if (guard && typeof v === 'string' && FORMULA_LOOKALIKE.test(v)) {
        const type = cols[c]?.dataType;
        const raw = this.host.rawAt(r, c);
        if ((type === undefined || type === 'text') && !(typeof raw === 'string' && raw.startsWith('='))) return `'${v}`;
      }
      // In the form the column's locale reads back, so a paste gives the same number
      return typeof v === 'number' ? numberToEditText(v, cols[c]?.locale) : v;
    };
    return serializeRangeToTSV(range, value, headers);
  }

  // ---------- Paste ----------

  /** Pastes tab-separated text with its top left cell at a visible position. */
  public pasteAt(startRowIndex: number, startColIndex: number, text: string): PasteResult {
    const { engine } = this.host;
    const matrix = parseClipboardMatrix(text);
    const s = engine.getState();
    const mutations: CellMutation[] = [];
    const updates: CellUpdate[] = [];
    const result: PasteResult = { applied: 0, skipped: 0, unparsed: 0 };
    matrix.forEach((cells, dr) => {
      const row = s.visibleRows[startRowIndex + dr];
      if (!row || row.kind === 'group' || row.kind === 'detail') {
        result.skipped += cells.length;
        return;
      }
      cells.forEach((pasted, dc) => {
        const col = s.visibleColumns[startColIndex + dc];
        if (!this.editable(col, row)) {
          result.skipped++;
          return;
        }
        const plain = GUARDED_LOOKALIKE.test(pasted) ? pasted.slice(1) : pasted;
        const coerced = this.host.bind(coercePastedValue(plain, col));
        result.applied++;
        if (isUnreadableEntry(coerced, col)) result.unparsed++;
        const before = row.formulas?.[col.key] ?? getCellValue(row, col);
        if (before === coerced) return;
        updates.push({ rowId: row.id, colKey: col.key, value: coerced });
        mutations.push({ rowId: row.id, colKey: col.key, before, after: coerced });
      });
    });
    engine.updateCells(updates);
    if (mutations.length > 0) {
      this.record('Paste', mutations);
      this.changed(mutations, 'paste');
    }
    return result;
  }

  /** Pastes at the last selected range. One value fills the whole range. */
  public pasteText(text: string): PasteResult | null {
    const s = this.host.engine.getState();
    const target = s.selectionRanges.at(-1);
    if (!text || !target) return null;
    const rect = normalizeRect(target);
    const matrix = parseClipboardMatrix(text);
    let result: PasteResult;
    if (matrix.length === 1 && matrix[0].length === 1 && (rect.r1 > rect.r0 || rect.c1 > rect.c0)) {
      const line = new Array(rect.c1 - rect.c0 + 1).fill(this.single(matrix[0][0])).join('\t');
      result = this.pasteAt(rect.r0, rect.c0, new Array(Math.min(rect.r1 - rect.r0 + 1, 50_000)).fill(line).join('\n'));
    } else {
      result = this.pasteAt(rect.r0, rect.c0, text);
    }
    this.host.emit('cobalt-paste', { ...result });
    if (result.skipped > 0 || result.unparsed > 0) {
      this.host.notify(this.host.t('pasteNotice', { ...result }));
    }
    return result;
  }

  private single(value: string): string {
    return serializeRangeToTSV({ start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: 0, colIndex: 0 } }, () => value);
  }

  // ---------- Clear and fill ----------

  /** Blanks every editable cell in the ranges as one step. Cut uses this too. */
  public clear(ranges: CellRange[], label = 'Clear Cells'): void {
    const s = this.host.engine.getState();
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
          if (!this.editable(col, row)) continue;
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
    this.host.engine.updateCells(updates);
    this.record(label, mutations);
    this.changed(mutations, 'clear');
  }

  /** Fills `target` from `source` the way a spreadsheet does: series continue, anything else repeats. */
  public smartFill(source: CellRange, target: CellRange): void {
    const { engine } = this.host;
    const s = engine.getState();
    const filled = computeSmartFill(source, target, (r, c) => this.host.rawAt(r, c));
    const mutations: CellMutation[] = [];
    const updates: CellUpdate[] = [];
    for (const item of filled) {
      const row = s.visibleRows[item.rowIndex];
      const col = s.visibleColumns[item.colIndex];
      if (!this.editable(col, row)) continue;
      const before = row.formulas?.[col.key] ?? getCellValue(row, col);
      const value = this.host.bind(item.value);
      updates.push({ rowId: row.id, colKey: col.key, value });
      mutations.push({ rowId: row.id, colKey: col.key, before, after: value });
    }
    engine.updateCells(updates);
    if (mutations.length > 0) {
      this.record('Smart Fill', mutations);
      this.changed(mutations, 'fill');
    }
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
      return this.host.engine.addRow({} as T, index, 'ui').id;
    } catch {
      return null;
    }
  }

  /** Removes rows by key as one step. */
  public deleteRows(rowIds: RowId[]): void {
    if (rowIds.length === 0) return;
    this.host.engine.removeRows(rowIds, 'ui');
    this.reselect([]);
  }

  /** Row adds, removes and moves made here become steps. Undo, redo and remote changes do not. */
  public onRowsChanged(event: RowsChangedEvent<T>): void {
    for (const { oldId, newId } of event.replaced) this.history.replaceRowId(oldId, newId);
    const { source } = event;
    if (source === 'undo' || source === 'redo' || source === 'transaction' || isRemoteRowSource(source)) return;
    const changes: RowChange[] = [
      ...event.removed.map((r) => ({ kind: 'remove' as const, row: r.row, index: r.index })),
      ...event.added.map((r) => ({ kind: 'add' as const, row: r.row, index: r.index })),
      ...event.moved.map((m) => ({ kind: 'move' as const, ...m })),
    ];
    if (changes.length === 0) return;
    const adds = event.added.length;
    const removes = event.removed.length;
    const kind = event.moved.length > 0 && adds + removes === 0 ? 'move' : removes === 0 ? 'add' : adds === 0 ? 'remove' : 'mixed';
    this.history.pushRows(kind === 'move' ? 'Move Row' : kind === 'add' ? 'Add Rows' : kind === 'remove' ? 'Delete Rows' : 'Change Rows', changes);
    this.host.historyChanged();
  }

  /** Puts the selection somewhere sensible after rows came back or went away */
  private reselect(focusIds: RowId[]): void {
    const { engine } = this.host;
    const s = engine.getState();
    const col = Math.min(s.activeCell?.colIndex ?? 0, Math.max(0, s.visibleColumns.length - 1));
    const idx = focusIds.length > 0 ? s.visibleRows.findIndex((r) => r.id === focusIds[0]) : -1;
    if (idx >= 0) {
      if (this.host.rowSelection()) engine.setSelectedRowIds(focusIds);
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

  private applyRowChanges(changes: RowChange[], forward: boolean, source: 'undo' | 'redo'): void {
    const { engine } = this.host;
    const adds = changes.filter((c): c is Extract<RowChange, { kind: 'add' }> => c.kind === 'add');
    const removes = changes.filter((c): c is Extract<RowChange, { kind: 'remove' }> => c.kind === 'remove');
    const moves = changes.filter((c): c is Extract<RowChange, { kind: 'move' }> => c.kind === 'move');
    const toRemove = forward ? removes : adds;
    const toInsert = forward ? adds : removes;
    const focus: RowId[] = [];
    const ids = toRemove.map((c) => c.row.id).filter((id) => engine.getRowById(id));
    if (ids.length > 0) engine.removeRows(ids, source);
    const entries = toInsert.filter((c) => !engine.getRowById(c.row.id)).map((c) => ({ row: c.row as GridRow<T>, index: c.index }));
    if (entries.length > 0) {
      engine.insertRows(entries, source);
      focus.push(...entries.map((e) => e.row.id));
    }
    for (const m of forward ? moves : moves.slice().reverse()) {
      const raw = engine.getState().rawRows;
      const target = raw[Math.min(forward ? m.toIndex : m.fromIndex, raw.length - 1)];
      if (target && engine.moveRow(m.rowId, target.id, source)) focus.push(m.rowId);
    }
    this.reselect(focus);
  }

  /** A step's cell counts as stale when someone else changed it since the step was recorded. */
  private stale = (m: CellMutation, entry: { stamp?: number }): boolean =>
    entry.stamp !== undefined && this.host.engine.changedExternallySince(m.rowId, m.colKey, entry.stamp);

  private reportDropped(dropped: CellMutation[] | undefined): void {
    for (const m of dropped ?? []) {
      this.host.engine.rejectChange({ rowId: m.rowId, colKey: m.colKey }, { code: 'undo_dropped', message: this.host.t('undoDropped') });
    }
  }

  /** Reverses the last step. Does nothing when there is none. */
  public undo(): void {
    const { engine } = this.host;
    const entry = this.history.undo(this.stale);
    this.host.historyChanged();
    if (!entry) return;
    this.reportDropped(entry.dropped);
    if (entry.mutations.length === 0 && !entry.rowChanges) return;
    if (entry.rowChanges) this.applyRowChanges(entry.rowChanges, false, 'undo');
    const updates: CellUpdate[] = [];
    for (let i = entry.mutations.length - 1; i >= 0; i--) {
      const m = entry.mutations[i];
      updates.push({ rowId: m.rowId, colKey: m.colKey, value: m.before });
    }
    engine.updateCells(updates);
    entry.stamp = engine.trackExternalChanges(entry.mutations);
    if (entry.mutations.length > 0) this.changed(entry.mutations, 'undo');
  }

  /** Does the last undone step again. Does nothing when there is none. */
  public redo(): void {
    const { engine } = this.host;
    const entry = this.history.redo(this.stale);
    this.host.historyChanged();
    if (!entry) return;
    this.reportDropped(entry.dropped);
    if (entry.mutations.length === 0 && !entry.rowChanges) return;
    if (entry.rowChanges) this.applyRowChanges(entry.rowChanges, true, 'redo');
    engine.updateCells(entry.mutations.map((m) => ({ rowId: m.rowId, colKey: m.colKey, value: m.after })));
    entry.stamp = engine.trackExternalChanges(entry.mutations);
    if (entry.mutations.length > 0) this.changed(entry.mutations, 'redo');
  }
}
