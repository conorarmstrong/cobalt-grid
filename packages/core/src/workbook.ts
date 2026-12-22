import { GridEngine } from './grid-engine.js';
import { createEnterprisePipelineHook } from './enterprise-rows.js';
import {
  exportWorkbookToXlsxBytes,
  importFromXlsx,
  type XlsxImportOptions,
  type XlsxSheet,
  type XlsxWorkbookOptions,
} from './io-engine.js';
import { colIndexToLetter } from './formula-engine.js';
import { StableFormulaSheet } from './stable-refs.js';
import { findCrossSheetCycles, syncSheet } from './workbook-cycles.js';
import { referencedSheetNames, rewriteSheetReferences, sheetNameKey } from './workbook-references.js';
import type { ColourScale } from './colour-scale.js';
import type { CellMerge, ConditionalFormat } from './sheet-tools.js';
import { sheetToGrid } from './xlsx-sheet-grid.js';
import type { ColumnDef, GridRow, GridState } from './types.js';

type Rec = Record<string, unknown>;

/** Excel allows at most 31 characters in a sheet name */
export const MAX_SHEET_NAME_LENGTH = 31;

export type SheetNameError = 'empty' | 'too-long' | 'invalid-characters' | 'apostrophe' | 'duplicate';

/** Thrown when a sheet name or sheet id is refused. `code` says why. */
export class WorkbookError extends Error {
  constructor(public readonly code: SheetNameError | 'unknown-sheet' | 'last-sheet', message: string) {
    super(message);
    this.name = 'WorkbookError';
  }
}

export interface WorkbookSheet {
  /** Stable for the life of the sheet. Survives rename and reorder. */
  readonly id: string;
  readonly name: string;
  readonly columns: ColumnDef<Rec>[];
  /** Holds the rows, sort, filters and selection for this sheet */
  readonly engine: GridEngine<Rec>;
  /**
   * Holds the formulas of this sheet bound to row and column keys, and evaluates them. The grid
   * that shows the sheet shares it (see the `formulaSheet` option of `useCobaltGrid`). Other
   * sheets read this one through it.
   */
  readonly formulas: StableFormulaSheet<Rec>;
  /** Rows kept in view while scrolling. Stored with the sheet, not applied by the engine. */
  readonly frozenRows: number;
  /** Columns kept in view while scrolling. Stored with the sheet, not applied by the engine. */
  readonly frozenColumns: number;
  /** Cells merged by hand. Stored with the sheet, not applied by the engine, as the two below are. */
  readonly merges: readonly CellMerge[];
  readonly conditionalFormats: readonly ConditionalFormat[];
  readonly colourScales: readonly ColourScale[];
}

export interface WorkbookSheetInit {
  id?: string;
  name?: string;
  columns?: ColumnDef<Rec>[];
  rows?: Array<Rec | GridRow<Rec>>;
  frozenRows?: number;
  frozenColumns?: number;
  merges?: readonly CellMerge[];
  conditionalFormats?: readonly ConditionalFormat[];
  colourScales?: readonly ColourScale[];
}

export interface WorkbookOptions {
  sheets?: WorkbookSheetInit[];
  /** Id of the sheet to show first. Defaults to the first sheet. */
  activeSheetId?: string;
}

export type WorkbookEventType = 'add' | 'remove' | 'rename' | 'move' | 'activate' | 'update' | 'restore';

export interface WorkbookEvent {
  type: WorkbookEventType;
  sheetId?: string;
}

export type WorkbookListener = (event: WorkbookEvent) => void;

/** Everything `serialize` writes. Columns lose their function properties. */
export interface WorkbookSnapshot {
  version: 1;
  activeSheetId: string;
  sheets: Array<{
    id: string;
    name: string;
    columns: Array<Record<string, unknown>>;
    rows: Array<GridRow<Rec>>;
    frozenRows: number;
    frozenColumns: number;
    merges?: CellMerge[];
    conditionalFormats?: ConditionalFormat[];
    colourScales?: ColourScale[];
  }>;
}

export interface WorkbookRestoreOptions {
  /** Columns by sheet id, for functions that cannot be serialised */
  columns?: Record<string, ColumnDef<Rec>[]>;
}

const DEFAULT_COLUMN_COUNT = 8;
const DEFAULT_ROW_COUNT = 30;

function defaultColumns(): ColumnDef<Rec>[] {
  return Array.from({ length: DEFAULT_COLUMN_COUNT }, (_, i) => ({
    key: colIndexToLetter(i),
    title: colIndexToLetter(i),
    dataType: 'text' as const,
    editable: true,
  }));
}

function defaultRows(): Rec[] {
  return Array.from({ length: DEFAULT_ROW_COUNT }, () => ({}));
}

/** Why a sheet name is not allowed, or null when it is fine. Ignores case when checking duplicates. */
export function checkSheetName(
  name: string,
  existing: ReadonlyArray<{ id: string; name: string }>,
  ignoreId?: string
): SheetNameError | null {
  if (name.trim().length === 0) return 'empty';
  if (name.length > MAX_SHEET_NAME_LENGTH) return 'too-long';
  if (/[\\/?*[\]:]/.test(name)) return 'invalid-characters';
  if (name.startsWith("'") || name.endsWith("'")) return 'apostrophe';
  const key = sheetNameKey(name);
  if (existing.some((s) => s.id !== ignoreId && sheetNameKey(s.name) === key)) return 'duplicate';
  return null;
}

function stripFunctions(col: ColumnDef<Rec>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(col)) if (typeof v !== 'function') out[k] = v;
  return out;
}

function cloneRow(row: GridRow<Rec>): GridRow<Rec> {
  const copy: GridRow<Rec> = { ...row, data: { ...row.data } };
  if (row.formulas) copy.formulas = { ...row.formulas };
  if (row.formats) copy.formats = { ...row.formats };
  return copy;
}

/**
 * An ordered set of sheets, each with its own `GridEngine`. Headless: no DOM, no React.
 * Renaming a sheet rewrites references to it in every formula. Removing a sheet turns
 * those references into `#REF!`. Editing a cell refreshes sheets whose formulas read it.
 *
 * Formulas on a sheet are bound to row and column keys when the sheet is made and when rows
 * are added, so a reference follows its records. `serialize`, `duplicateSheet` and the
 * `.xlsx` export write plain `A1` text in data order, never the bound form.
 */
export class Workbook {
  #list: WorkbookSheet[] = [];
  #activeId = '';
  #listeners = new Set<WorkbookListener>();
  #unsubs = new Map<string, () => void>();
  #seenVersion = new Map<string, number>();
  #nextId = 1;
  #suspend = 0;
  #revision = 0;
  #refsCache = new WeakMap<GridRow<Rec>, string[]>();
  #cycleCache: { signature: string; cells: Set<string> } | null = null;

  constructor(options: WorkbookOptions = {}) {
    const inits = options.sheets && options.sheets.length > 0 ? options.sheets : [{}];
    for (const init of inits) this.#list.push(this.#createSheet(init, this.#list));
    this.#rebindForeign();
    const wanted = options.activeSheetId;
    this.#activeId = wanted && this.#list.some((s) => s.id === wanted) ? wanted : this.#list[0].id;
  }

  // ==================== READING ====================

  get sheets(): readonly WorkbookSheet[] {
    return this.#list;
  }

  get activeSheetId(): string {
    return this.#activeId;
  }

  get activeSheet(): WorkbookSheet {
    return this.#list.find((s) => s.id === this.#activeId) as WorkbookSheet;
  }

  /** Changes on every structural change. Use it as a snapshot key. */
  getRevision(): number {
    return this.#revision;
  }

  getSheet(id: string): WorkbookSheet | undefined {
    return this.#list.find((s) => s.id === id);
  }

  getSheetByName(name: string): WorkbookSheet | undefined {
    const key = sheetNameKey(name);
    return this.#list.find((s) => sheetNameKey(s.name) === key);
  }

  indexOf(id: string): number {
    return this.#list.findIndex((s) => s.id === id);
  }

  /** Why `name` is refused for a sheet, or null. Pass `ignoreId` when renaming. */
  validateSheetName(name: string, ignoreId?: string): SheetNameError | null {
    return checkSheetName(name, this.#list, ignoreId);
  }

  /** The first free name starting from `base`, such as `Data (2)`. Always valid. */
  uniqueSheetName(base: string, ignoreId?: string): string {
    return this.#nameAmong(base, this.#list, ignoreId);
  }

  subscribe(listener: WorkbookListener): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  // ==================== STRUCTURE ====================

  /** Adds a sheet after `index` (default: at the end). Throws on a refused name. */
  addSheet(init: WorkbookSheetInit = {}, index = this.#list.length): WorkbookSheet {
    if (init.name !== undefined) this.#assertName(init.name);
    const sheet = this.#createSheet(init, this.#list);
    const at = Math.max(0, Math.min(index, this.#list.length));
    this.#list = [...this.#list.slice(0, at), sheet, ...this.#list.slice(at)];
    this.#rebindForeign();
    this.#activeId = sheet.id;
    this.#emit({ type: 'add', sheetId: sheet.id });
    return sheet;
  }

  /** Removes a sheet. References to it in other sheets become `#REF!`. The last sheet cannot go. */
  removeSheet(id: string): void {
    const at = this.#requireIndex(id);
    if (this.#list.length === 1) throw new WorkbookError('last-sheet', 'A workbook needs at least one sheet');
    const removed = this.#list[at];
    const key = sheetNameKey(removed.name);
    this.#list = this.#list.filter((s) => s.id !== id);
    this.#unsubs.get(id)?.();
    this.#unsubs.delete(id);
    this.#seenVersion.delete(id);
    if (this.#activeId === id) this.#activeId = (this.#list[at] ?? this.#list[at - 1]).id;
    this.#rewriteFormulas((name) => (sheetNameKey(name) === key ? null : undefined));
    this.#rebindForeign();
    this.#emit({ type: 'remove', sheetId: id });
  }

  /** Renames a sheet and rewrites references to it. Throws on a refused name. */
  renameSheet(id: string, name: string): void {
    const at = this.#requireIndex(id);
    const old = this.#list[at];
    if (old.name === name) return;
    this.#assertName(name, id);
    const oldKey = sheetNameKey(old.name);
    this.#list = this.#list.map((s) => (s.id === id ? { ...s, name } : s));
    this.#rewriteFormulas((ref) => (sheetNameKey(ref) === oldKey ? name : undefined));
    this.#rebindForeign();
    this.#emit({ type: 'rename', sheetId: id });
  }

  /** Copies a sheet, rows and columns included, next to the original. Returns the copy. */
  duplicateSheet(id: string, name?: string): WorkbookSheet {
    const at = this.#requireIndex(id);
    const src = this.#list[at];
    const chosen = name !== undefined ? (this.#assertName(name), name) : this.uniqueSheetName(src.name);
    const copy = this.#createSheet(
      {
        name: chosen,
        columns: src.columns.map((c) => ({ ...c })),
        rows: this.rowsAsText(src).map(cloneRow),
        frozenRows: src.frozenRows,
        frozenColumns: src.frozenColumns,
        merges: src.merges,
        conditionalFormats: src.conditionalFormats,
        colourScales: src.colourScales,
      },
      this.#list
    );
    this.#list = [...this.#list.slice(0, at + 1), copy, ...this.#list.slice(at + 1)];
    this.#rebindForeign();
    this.#activeId = copy.id;
    this.#emit({ type: 'add', sheetId: copy.id });
    return copy;
  }

  /** Moves a sheet to a zero based position */
  moveSheet(id: string, toIndex: number): void {
    const from = this.#requireIndex(id);
    const to = Math.max(0, Math.min(toIndex, this.#list.length - 1));
    if (from === to) return;
    const next = this.#list.slice();
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    this.#list = next;
    this.#emit({ type: 'move', sheetId: id });
  }

  setActiveSheet(id: string): void {
    this.#requireIndex(id);
    if (this.#activeId === id) return;
    this.#activeId = id;
    this.#emit({ type: 'activate', sheetId: id });
  }

  /** Sets the stored frozen row and column counts for a sheet */
  setFrozen(id: string, frozen: { rows?: number; columns?: number }): void {
    this.#requireIndex(id);
    this.#list = this.#list.map((s) =>
      s.id === id
        ? {
            ...s,
            frozenRows: Math.max(0, Math.floor(frozen.rows ?? s.frozenRows)),
            frozenColumns: Math.max(0, Math.floor(frozen.columns ?? s.frozenColumns)),
          }
        : s
    );
    this.#emit({ type: 'update', sheetId: id });
  }

  /** Sets the merged cells, conditional formats or colour scales stored with a sheet */
  setSheetTools(id: string, tools: Partial<Pick<WorkbookSheet, 'merges' | 'conditionalFormats' | 'colourScales'>>): void {
    this.#requireIndex(id);
    this.#list = this.#list.map((s) => (s.id === id ? { ...s, ...tools } : s));
    this.#emit({ type: 'update', sheetId: id });
  }

  // ==================== CROSS-SHEET ====================

  /**
   * Cells that sit on a reference loop spanning two or more sheets, as `sheetId|row|col`
   * keys with zero based positions. A loop inside one sheet is left to the formula engine.
   */
  getCircularCells(): ReadonlySet<string> {
    const signature = this.#list.map((s) => `${s.id}:${s.engine.getState().dataVersion}`).join(',') + `#${this.#revision}`;
    if (this.#cycleCache?.signature === signature) return this.#cycleCache.cells;
    const cells = this.#list.length > 1 && this.#hasCrossSheetFormulas() ? findCrossSheetCycles(this) : new Set<string>();
    this.#cycleCache = { signature, cells };
    return cells;
  }

  /** Names of sheets that a formula in `id` refers to, as written */
  getReferencedSheetNames(id: string): string[] {
    const sheet = this.getSheet(id);
    if (!sheet) return [];
    const out = new Set<string>();
    for (const row of sheet.engine.getState().rawRows) for (const n of this.#rowSheetRefs(row)) out.add(n);
    return Array.from(out);
  }

  // ==================== SERIALISE ====================

  serialize(): WorkbookSnapshot {
    return {
      version: 1,
      activeSheetId: this.#activeId,
      sheets: this.#list.map((s) => ({
        id: s.id,
        name: s.name,
        columns: s.columns.map(stripFunctions),
        rows: this.rowsAsText(s).map(cloneRow),
        frozenRows: s.frozenRows,
        frozenColumns: s.frozenColumns,
        ...(s.merges.length > 0 ? { merges: s.merges.map((m) => ({ ...m })) } : {}),
        ...(s.conditionalFormats.length > 0 ? { conditionalFormats: s.conditionalFormats.map((f) => ({ ...f })) } : {}),
        ...(s.colourScales.length > 0 ? { colourScales: s.colourScales.map((c) => ({ ...c })) } : {}),
      })),
    };
  }

  /** The rows of a sheet with every formula written as `A1` text in data order. Row keys play no part in it. */
  rowsAsText(sheet: WorkbookSheet): GridRow<Rec>[] {
    syncSheet(sheet);
    const state = sheet.engine.getState();
    return sheet.formulas.forExport(state.rawRows, state.columns);
  }

  static restore(snapshot: WorkbookSnapshot, options: WorkbookRestoreOptions = {}): Workbook {
    if (!snapshot || snapshot.version !== 1 || !Array.isArray(snapshot.sheets)) {
      throw new Error('Unsupported workbook snapshot');
    }
    const wb = new Workbook({
      sheets: snapshot.sheets.map((s) => ({
        id: s.id,
        name: s.name,
        columns: options.columns?.[s.id] ?? (s.columns as unknown as ColumnDef<Rec>[]),
        rows: s.rows.map(cloneRow),
        frozenRows: s.frozenRows,
        frozenColumns: s.frozenColumns,
        merges: s.merges,
        conditionalFormats: s.conditionalFormats,
        colourScales: s.colourScales,
      })),
      activeSheetId: snapshot.activeSheetId,
    });
    return wb;
  }

  /** Stops listening to every sheet engine. Call when the workbook is thrown away. */
  dispose(): void {
    for (const u of this.#unsubs.values()) u();
    this.#unsubs.clear();
    this.#listeners.clear();
  }

  // ==================== INTERNALS ====================

  #assertName(name: string, ignoreId?: string): void {
    const err = checkSheetName(name, this.#list, ignoreId);
    if (err) throw new WorkbookError(err, `Sheet name refused: ${err}`);
  }

  #requireIndex(id: string): number {
    const at = this.indexOf(id);
    if (at < 0) throw new WorkbookError('unknown-sheet', `No sheet with id ${id}`);
    return at;
  }

  #emit(event: WorkbookEvent): void {
    this.#revision++;
    for (const l of Array.from(this.#listeners)) l(event);
  }

  #freshId(): string {
    let id: string;
    do {
      id = `sheet-${this.#nextId++}`;
    } while (this.#list.some((s) => s.id === id));
    return id;
  }

  #createSheet(init: WorkbookSheetInit, existing: readonly WorkbookSheet[]): WorkbookSheet {
    const id = init.id ?? this.#freshId();
    if (init.id) {
      const m = /^sheet-(\d+)$/.exec(init.id);
      if (m) this.#nextId = Math.max(this.#nextId, Number(m[1]) + 1);
    }
    let name: string;
    if (init.name !== undefined) {
      name = checkSheetName(init.name, existing) === null ? init.name : this.#nameAmong(init.name, existing);
    } else {
      let n = existing.length + 1;
      while (checkSheetName(`Sheet${n}`, existing) !== null) n++;
      name = `Sheet${n}`;
    }
    const columns = init.columns ?? defaultColumns();
    const rows = init.rows ?? (init.columns ? [] : defaultRows());
    const engine = new GridEngine<Rec>({ columns, rows });
    engine.registerPipelineHook(createEnterprisePipelineHook<Rec>());
    // Bind the formulas now, so a row added above them later cannot shift what they read
    const formulas = new StableFormulaSheet<Rec>();
    formulas.setForeignResolver((name) => {
      const target = this.getSheetByName(name);
      if (!target || target.id === id) return undefined;
      const now = target.engine.getState();
      target.formulas.setData(now.rawRows, now.columns);
      return target.formulas.dataLayout();
    });
    const first = engine.getState();
    formulas.setData(first.rawRows, first.columns);
    formulas.bindLoaded(first.rawRows);
    this.#seenVersion.set(id, first.dataVersion);
    const offState = engine.subscribe((state) => this.#onSheetState(id, state));
    const offRows = engine.onRowsChanged((event) => {
      for (const { oldId, newId } of event.replaced) formulas.alias(oldId, newId);
      if (event.added.length > 0) {
        const now = engine.getState();
        formulas.setData(now.rawRows, now.columns);
        formulas.bindLoaded(event.added.map((a) => a.row));
      }
    });
    this.#unsubs.set(id, () => {
      offState();
      offRows();
    });
    return {
      id,
      name,
      columns,
      engine,
      formulas,
      frozenRows: Math.max(0, Math.floor(init.frozenRows ?? 0)),
      frozenColumns: Math.max(0, Math.floor(init.frozenColumns ?? 0)),
      merges: init.merges ?? [],
      conditionalFormats: init.conditionalFormats ?? [],
      colourScales: init.colourScales ?? [],
    };
  }

  /**
   * Binds every reference to another sheet to that sheet's row and column keys, now that the sheets
   * it names are known. A reference that names no sheet stays text until a sheet takes the name.
   */
  #rebindForeign(): void {
    for (const sheet of this.#list) {
      sheet.formulas.refreshForeign();
      const rows = sheet.engine.getState().rawRows.filter((r) => this.#rowSheetRefs(r).length > 0);
      if (rows.length > 0) sheet.formulas.bindLoaded(rows);
    }
  }

  #nameAmong(base: string, existing: readonly WorkbookSheet[], ignoreId?: string): string {
    let clean = base.replace(/[\\/?*[\]:]/g, '_').replace(/^'+|'+$/g, '').trim() || 'Sheet';
    clean = clean.slice(0, MAX_SHEET_NAME_LENGTH);
    if (checkSheetName(clean, existing, ignoreId) === null) return clean;
    for (let n = 2; ; n++) {
      const suffix = ` (${n})`;
      const candidate = clean.slice(0, MAX_SHEET_NAME_LENGTH - suffix.length).trimEnd() + suffix;
      if (checkSheetName(candidate, existing, ignoreId) === null) return candidate;
    }
  }

  #rowSheetRefs(row: GridRow<Rec>): string[] {
    const hit = this.#refsCache.get(row);
    if (hit) return hit;
    const names: string[] = [];
    const take = (v: unknown): void => {
      if (typeof v === 'string' && v.charCodeAt(0) === 61 && v.includes('!')) {
        for (const n of referencedSheetNames(v)) names.push(n);
      }
    };
    if (row.formulas) for (const v of Object.values(row.formulas)) take(v);
    for (const v of Object.values(row.data)) take(v);
    this.#refsCache.set(row, names);
    return names;
  }

  #hasCrossSheetFormulas(): boolean {
    for (const s of this.#list) {
      for (const row of s.engine.getState().rawRows) if (this.#rowSheetRefs(row).length > 0) return true;
    }
    return false;
  }

  /** A sheet changed its data. Refresh sheets whose formulas read it, directly or through others. */
  #onSheetState(id: string, state: GridState<Rec>): void {
    if (this.#suspend > 0) return;
    if (this.#seenVersion.get(id) === state.dataVersion) return;
    this.#seenVersion.set(id, state.dataVersion);
    if (this.#list.length < 2) return;
    const stale = this.#dependentSheets(id);
    if (stale.length === 0) return;
    this.#suspend++;
    try {
      for (const s of stale) {
        s.engine.invalidateCaches();
        s.formulas.setEpoch(s.engine.cacheVersion);
        this.#seenVersion.set(s.id, s.engine.getState().dataVersion);
      }
    } finally {
      this.#suspend--;
    }
  }

  #dependentSheets(changedId: string): WorkbookSheet[] {
    // reverse edges: sheet id -> ids of sheets that read it
    const readers = new Map<string, Set<string>>();
    for (const s of this.#list) {
      for (const n of this.getReferencedSheetNames(s.id)) {
        const target = this.getSheetByName(n);
        if (!target || target.id === s.id) continue;
        let set = readers.get(target.id);
        if (!set) readers.set(target.id, (set = new Set()));
        set.add(s.id);
      }
    }
    const seen = new Set<string>([changedId]);
    const queue = [changedId];
    while (queue.length > 0) {
      const next = readers.get(queue.shift() as string);
      if (!next) continue;
      for (const r of next) {
        if (!seen.has(r)) {
          seen.add(r);
          queue.push(r);
        }
      }
    }
    seen.delete(changedId);
    return this.#list.filter((s) => seen.has(s.id));
  }

  /**
   * Applies `fn` to the sheet name in every reference of every formula, in all sheets. A formula
   * that changes is written back in its bound form, so its references keep their records.
   */
  #rewriteFormulas(fn: (sheet: string) => string | null | undefined): void {
    this.#suspend++;
    try {
      for (const sheet of this.#list) {
        syncSheet(sheet);
        const { rawRows: rows, columns } = sheet.engine.getState();
        const colAt = (key: string, byField: boolean): ColumnDef<Rec> | undefined =>
          columns.find((c) => (byField ? (c.field ?? c.key) === key : c.key === key));
        let changed = false;
        const next = rows.map((row) => {
          if (this.#rowSheetRefs(row).length === 0) return row;
          let formulas = row.formulas;
          let data = row.data;
          let touched = false;
          const rewrite = (v: string, col: ColumnDef<Rec> | undefined): string => {
            const bound = col ? sheet.formulas.boundFormula(row, col) : undefined;
            return rewriteSheetReferences(bound !== undefined && bound !== v ? bound : v, fn);
          };
          if (formulas) {
            for (const [k, v] of Object.entries(formulas)) {
              const nv = typeof v === 'string' ? rewrite(v, colAt(k, false)) : v;
              if (nv !== v) {
                if (formulas === row.formulas) formulas = { ...formulas };
                formulas[k] = nv;
                touched = true;
              }
            }
          }
          for (const [k, v] of Object.entries(data)) {
            const nv = typeof v === 'string' ? rewrite(v, colAt(k, true)) : v;
            if (nv !== v) {
              if (data === row.data) data = { ...data };
              data[k] = nv;
              touched = true;
            }
          }
          if (!touched) return row;
          changed = true;
          return { ...row, data, ...(formulas ? { formulas } : {}) };
        });
        if (changed) {
          sheet.engine.setRows(next);
          this.#seenVersion.set(sheet.id, sheet.engine.getState().dataVersion);
        }
      }
      // Sheets that read a changed sheet need a fresh evaluation too
      for (const sheet of this.#list) {
        sheet.engine.invalidateCaches();
        sheet.formulas.setEpoch(sheet.engine.cacheVersion);
        this.#seenVersion.set(sheet.id, sheet.engine.getState().dataVersion);
      }
    } finally {
      this.#suspend--;
    }
  }
}

// ==================== XLSX ====================

/**
 * Reads an `.xlsx` file into a workbook. Sheet order and names are kept. Formulas stay
 * formulas. Column types are inferred from the values: number, boolean, date or text.
 * Colours, fonts, borders, number formats, merged cells and sizes come in as the file has them (see `sheetToGrid`). Rows frozen under the header by a frozen pane become `frozenRows`, and columns frozen at the left become `frozenColumns`.
 */
export async function workbookFromXlsx(
  input: Uint8Array | ArrayBuffer,
  options: Pick<XlsxImportOptions, 'headerRow'> = {}
): Promise<Workbook> {
  const { sheets } = await importFromXlsx(input, { headerRow: options.headerRow ?? true, formulas: 'text' });
  if (sheets.length === 0) return new Workbook();
  return new Workbook({
    sheets: sheets.map((s) => ({
      name: s.name,
      ...sheetToGrid(s),
      frozenRows: s.frozenRows,
      frozenColumns: s.frozenColumns,
    })),
  });
}

/** Writes every sheet to an `.xlsx` file, in tab order, with formulas and column formats */
export function workbookToXlsxBytes(
  workbook: Workbook,
  options: XlsxWorkbookOptions & Pick<XlsxSheet, 'formulas'> = {}
): Uint8Array {
  const sheets: XlsxSheet<Rec>[] = workbook.sheets.map((s) => {
    // A1 text in data order, never the bound form a sheet keeps
    return { name: s.name, rows: workbook.rowsAsText(s), columns: s.engine.getState().columns, formulas: options.formulas, freezeRows: s.frozenRows, freezeColumns: s.frozenColumns, merges: s.merges };
  });
  return exportWorkbookToXlsxBytes(sheets, options);
}
