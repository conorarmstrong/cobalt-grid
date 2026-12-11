import type { FormulaCellProvider, FormulaEngine } from './formula-engine.js';
import { colIndexToLetter, colLetterToIndex } from './formula-refs.js';
import { getCellValue } from './data-pipeline.js';
import { CELL_SPAN, RecalcCache, diffCells } from './recalc-cache.js';
import type { ColumnDef, ColumnKey, GridRow, RowId } from './types.js';

/**
 * How formula references are resolved.
 * `stable` binds a reference to a row key and a column key when the formula is entered.
 * `positional` reads `A1` as the first visible row and column at the moment of evaluation.
 */
export type FormulaReferenceMode = 'stable' | 'positional';

// A stored formula holds references in two forms. `A1` text is a position in data order and
// is bound on first sight. A bound reference is `[row|column]` with each key percent encoded,
// and a leading `$` on either half marks it absolute. A whole column is `[*|column]:[*|column]`
// and a whole row is `[row|*]:[row|*]`. A reference on another sheet stays text, because it
// reads that sheet in its data order. Scanning skips strings, numbers, error literals and
// function names, as `shiftFormulaReferences` does.
const SHEET_PREFIX = String.raw`(?:'(?:[^']|'')+'|[A-Za-z_][A-Za-z0-9_.]*)!(?!=)`;
const CELL_TEXT = String.raw`\$?[A-Za-z]{1,3}\$?\d+`;
const SCAN_RE = new RegExp(
  [
    String.raw`"(?:[^"]|"")*"`,
    String.raw`#[A-Za-z0-9/!?]+`,
    // another sheet: skipped whole, so the cell inside it is not read as one of ours
    `${SHEET_PREFIX}(?:${CELL_TEXT}(?::${CELL_TEXT})?|\\$?[A-Za-z]{1,3}:\\$?[A-Za-z]{1,3}|\\$?\\d+:\\$?\\d+)`,
    // groups 1 to 4: a bound reference
    String.raw`\[(\$?)([^|\]]*)\|(\$?)([^\]]*)\]`,
    // groups 5 to 8: a whole column in A1 text
    String.raw`(\$?)([A-Za-z]{1,3}):(\$?)([A-Za-z]{1,3})(?![A-Za-z0-9_.(])`,
    // groups 9 to 12: a whole row in A1 text
    String.raw`(\$?)(\d+):(\$?)(\d+)(?![\d.])`,
    String.raw`\d+(?:\.\d*)?(?:[eE][+-]?\d+)?`,
    // groups 13 to 16: a cell in A1 text
    String.raw`(\$?)([A-Za-z]+)(\$?)(\d+)(?![A-Za-z0-9_.]|!(?!=)|\s*\()`,
    String.raw`[A-Za-z_][A-Za-z0-9_.]*`,
  ].join('|'),
  'g'
);

interface Ref {
  start: number;
  end: number;
  absRow: boolean;
  absCol: boolean;
  /** Zero based position, for `A1` text */
  row?: number;
  col?: number;
  /** Keys, for a bound reference */
  rowKey?: string;
  colKey?: string;
  /** A bound whole column has `wildRow`, and a bound whole row has `wildCol` */
  wildRow?: boolean;
  wildCol?: boolean;
  /** A whole column or row in A1 text, as one unit. `a` and `b` are zero based. */
  whole?: 'col' | 'row';
  a?: number;
  b?: number;
  absA?: boolean;
  absB?: boolean;
}

function encodeKey(v: unknown): string {
  return String(v).replace(/[%|[\]$"*!']/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0'));
}

function decodeKey(v: string): string {
  try {
    return decodeURIComponent(v);
  } catch {
    return v;
  }
}

function boundRef(rowId: unknown, colKey: unknown, absRow: boolean, absCol: boolean): string {
  return `[${absRow ? '$' : ''}${encodeKey(rowId)}|${absCol ? '$' : ''}${encodeKey(colKey)}]`;
}

function boundWholeCol(colKey: unknown, abs: boolean): string {
  return `[*|${abs ? '$' : ''}${encodeKey(colKey)}]`;
}

function boundWholeRow(rowId: unknown, abs: boolean): string {
  return `[${abs ? '$' : ''}${encodeKey(rowId)}|*]`;
}

function a1Text(row: number, col: number, absRow: boolean, absCol: boolean): string {
  return `${absCol ? '$' : ''}${colIndexToLetter(col)}${absRow ? '$' : ''}${row + 1}`;
}

function scanRefs(text: string): Ref[] {
  const out: Ref[] = [];
  for (const m of text.matchAll(SCAN_RE)) {
    const start = m.index ?? 0;
    const end = start + m[0].length;
    if (m[2] !== undefined) {
      const wildRow = m[2] === '*';
      const wildCol = m[4] === '*';
      out.push({
        start,
        end,
        absRow: m[1] === '$',
        absCol: m[3] === '$',
        rowKey: wildRow ? '' : decodeKey(m[2]),
        colKey: wildCol ? '' : decodeKey(m[4]),
        wildRow,
        wildCol,
      });
    } else if (m[6] !== undefined) {
      out.push({
        start,
        end,
        absRow: false,
        absCol: false,
        whole: 'col',
        a: colLetterToIndex(m[6]),
        b: colLetterToIndex(m[8]),
        absA: m[5] === '$',
        absB: m[7] === '$',
      });
    } else if (m[10] !== undefined) {
      const a = parseInt(m[10], 10) - 1;
      const b = parseInt(m[12], 10) - 1;
      if (a < 0 || b < 0) continue;
      out.push({ start, end, absRow: false, absCol: false, whole: 'row', a, b, absA: m[9] === '$', absB: m[11] === '$' });
    } else if (m[14] !== undefined) {
      const row = parseInt(m[16], 10) - 1;
      if (row < 0) continue;
      out.push({ start, end, absRow: m[15] === '$', absCol: m[13] === '$', row, col: colLetterToIndex(m[14]) });
    }
  }
  return out;
}

const RANGE_GAP = /^\s*:\s*$/;

/** Rewrites each reference. A range is offered to `pair` as one unit. Null becomes `#REF!`. */
function rewrite(
  text: string,
  one: (r: Ref) => string | null,
  pair?: (a: Ref, b: Ref) => string | null,
  whole?: (r: Ref) => string | null
): string {
  const refs = scanRefs(text);
  if (refs.length === 0) return text;
  let out = '';
  let at = 0;
  for (let i = 0; i < refs.length; i++) {
    const a = refs[i];
    const b = refs[i + 1];
    out += text.slice(at, a.start);
    if (a.whole) {
      out += (whole ? whole(a) : text.slice(a.start, a.end)) ?? '#REF!';
      at = a.end;
    } else if (b && !b.whole && RANGE_GAP.test(text.slice(a.end, b.start))) {
      let piece: string | null;
      if (pair) piece = pair(a, b);
      else {
        const x = one(a);
        const y = one(b);
        piece = x === null || y === null ? null : x + text.slice(a.end, b.start) + y;
      }
      out += piece ?? '#REF!';
      at = b.end;
      i++;
    } else {
      out += one(a) ?? '#REF!';
      at = a.end;
    }
  }
  return out + text.slice(at);
}

/** Turns `A1` text read against an ordered list of rows and columns into bound references. */
export function bindFormulaReferences(
  text: string,
  rows: ReadonlyArray<{ id: RowId }>,
  columns: ReadonlyArray<{ key: ColumnKey }>
): string {
  if (!text.startsWith('=')) return text;
  const one = (r: Ref): string | null => {
    if (r.rowKey !== undefined) return text.slice(r.start, r.end);
    const row = rows[r.row as number];
    const col = columns[r.col as number];
    return row && col ? boundRef(row.id, col.key, r.absRow, r.absCol) : null;
  };
  const pair = (a: Ref, b: Ref): string | null => {
    if (a.rowKey !== undefined || b.rowKey !== undefined) {
      const x = one(a);
      const y = one(b);
      return x === null || y === null ? null : `${x}:${y}`;
    }
    // A corner past the end of the data is clamped to the last row or column, so a
    // habit such as B1:B1000 binds to the rows that exist. A start past the end is a #REF!.
    const rLast = rows.length - 1;
    const cLast = columns.length - 1;
    if (Math.min(a.row as number, b.row as number) > rLast) return null;
    if (Math.min(a.col as number, b.col as number) > cLast) return null;
    const ra = rows[Math.min(a.row as number, rLast)];
    const rb = rows[Math.min(b.row as number, rLast)];
    const ca = columns[Math.min(a.col as number, cLast)];
    const cb = columns[Math.min(b.col as number, cLast)];
    return `${boundRef(ra.id, ca.key, a.absRow, a.absCol)}:${boundRef(rb.id, cb.key, b.absRow, b.absCol)}`;
  };
  const whole = (r: Ref): string | null => {
    const list: ReadonlyArray<unknown> = r.whole === 'col' ? columns : rows;
    const last = list.length - 1;
    const lo = Math.min(r.a as number, r.b as number);
    // A start past the end is a #REF!, and an end past the end is clamped, as for a range
    if (lo > last) return null;
    const at = (i: number): { id?: RowId; key?: ColumnKey } => list[Math.min(i, last)] as { id?: RowId; key?: ColumnKey };
    if (r.whole === 'col') {
      return `${boundWholeCol(at(r.a as number).key, r.absA === true)}:${boundWholeCol(at(r.b as number).key, r.absB === true)}`;
    }
    return `${boundWholeRow(at(r.a as number).id, r.absA === true)}:${boundWholeRow(at(r.b as number).id, r.absB === true)}`;
  };
  return rewrite(text, one, pair, whole);
}

/** True when a formula holds `A1` text that is not yet bound. */
function hasPlainRef(text: string): boolean {
  return scanRefs(text).some((r) => r.rowKey === undefined);
}

interface DataFrame {
  rowIndex: Map<string, number>;
  colIndex: Map<string, number>;
  text: Map<string, string>;
}

interface ViewMaps {
  rowIndex: Map<string, number>;
  colIndex: Map<string, number>;
}

function indexMaps<T>(rows: ReadonlyArray<GridRow<T>>, cols: ReadonlyArray<ColumnDef<T>>): ViewMaps {
  const rowIndex = new Map<string, number>();
  for (let i = 0; i < rows.length; i++) rowIndex.set(String(rows[i].id), i);
  const colIndex = new Map<string, number>();
  for (let i = 0; i < cols.length; i++) colIndex.set(cols[i].key, i);
  return { rowIndex, colIndex };
}

function ownerKey(rowId: RowId, colKey: ColumnKey): string {
  return `${String(rowId)}\u0000${colKey}`;
}

/** Turns bound references into `A1` text for the given positions. A missing key gives `#REF!` when `strict`. */
function bindingToText(text: string, maps: ViewMaps, strict: boolean, data?: ViewMaps): string {
  return rewrite(text, (r) => {
    if (r.rowKey === undefined) return text.slice(r.start, r.end);
    const ri = r.wildRow ? 0 : maps.rowIndex.get(r.rowKey);
    const ci = r.wildCol ? 0 : maps.colIndex.get(r.colKey as string);
    if (ri === undefined || ci === undefined) {
      if (strict) return null;
      // Hidden from the view is not the same as gone from the data
      if (
        data &&
        ((!r.wildRow && !data.rowIndex.has(r.rowKey)) || (!r.wildCol && !data.colIndex.has(r.colKey as string)))
      ) {
        return null;
      }
      return text.slice(r.start, r.end);
    }
    // Half a whole range: the letters of a column or the number of a row
    if (r.wildRow) return `${r.absCol ? '$' : ''}${colIndexToLetter(ci)}`;
    if (r.wildCol) return `${r.absRow ? '$' : ''}${ri + 1}`;
    return a1Text(ri, ci, r.absRow, r.absCol);
  });
}

const NAME_OK = /^[A-Za-z_][A-Za-z0-9_.]*$/;
// A name that reads as a cell, such as Q1 or Sales2024, would be taken for one
const NAME_LOOKS_LIKE_CELL = /^\$?[A-Za-z]+\$?\d+$/;
const NAME_RANGE = /^\s*(?:\$?[A-Za-z]{1,3}\$?\d+(?::\$?[A-Za-z]{1,3}\$?\d+)?|\$?[A-Za-z]{1,3}:\$?[A-Za-z]{1,3}|\$?\d+:\$?\d+)\s*$/;

/** True when `name` can name a range: letters, digits, underscores and dots, not starting with a digit, and not a cell address or TRUE or FALSE. */
export function isValidRangeName(name: string): boolean {
  return NAME_OK.test(name) && name.length <= 255 && !NAME_LOOKS_LIKE_CELL.test(name) && !/^(?:TRUE|FALSE)$/i.test(name);
}

/** What `FormulaSheet.evaluate` gives for a formula while there is no engine to work it out. */
export const FORMULA_PENDING: unique symbol = Symbol('formula pending');

/**
 * Evaluates formulas whose references follow records. A formula is evaluated against rows in
 * data order (`rawRows`) and columns in definition order, so the view cannot change a result.
 * The view (sorted, filtered, paged rows and visible columns) only decides how `A1` text is
 * read when a formula is typed and how it is shown.
 *
 * Results are cached by cell and invalidated through a dependency graph, so after an edit only
 * the formulas that read the edited cells, directly or through a range, are evaluated again.
 * `rowVersion` tells a renderer which rows to draw again. A formula that reaches NOW, TODAY, RAND
 * or another volatile function is never cached. Pass `incremental: false` to evaluate every
 * cell from scratch and report every row as changed on each edit.
 *
 * The evaluator is large and loads on its own, so `engine` may be null at first. Formulas are bound,
 * edited and exported without it. `evaluate` gives `FORMULA_PENDING` until `attachEngine` is called.
 * `StableFormulaSheet` is the same sheet with its engine built in.
 */
export class FormulaSheet<T = Record<string, unknown>> {
  engine: FormulaEngine | null = null;
  private rows: GridRow<T>[] = [];
  private cols: ColumnDef<T>[] = [];
  private viewInput: GridRow<T>[] = [];
  private viewRows: GridRow<T>[] = [];
  private viewCols: ColumnDef<T>[] = [];
  private frame: DataFrame | null = null;
  private provider: FormulaCellProvider | null = null;
  private viewMaps: ViewMaps | null = null;
  private loaded = new Map<string, { source: string; bound: string }>();
  private plain = new Map<string, boolean>();
  private aliases = new Map<string, RowId>();
  private cache = new RecalcCache();
  private readonly incremental: boolean;
  private functionsVersion = 0;
  private extend: ((base: FormulaCellProvider) => FormulaCellProvider) | undefined;
  private extended: FormulaCellProvider | null = null;
  private positional = false;
  private epoch = 0;
  private names = new Map<string, { name: string; bound: string }>();
  private namesInput = '';

  constructor(engine: FormulaEngine | null = null, options: { incremental?: boolean } = {}) {
    this.incremental = options.incremental !== false;
    if (engine) this.attachEngine(engine);
  }

  /** Gives the sheet its evaluator, and reports every row as changed. */
  attachEngine(engine: FormulaEngine): void {
    this.engine = engine;
    this.functionsVersion = engine.stats.functionsVersion;
    if (this.locale !== undefined) engine.setLocale(this.locale);
    this.cache.reset();
  }

  /**
   * Wraps the provider formulas are evaluated with, for example to reach other sheets. The
   * wrapper is built once per change of data and must give the same object for the same sheet.
   * Pass undefined to remove it.
   */
  wrapProvider(wrap: ((base: FormulaCellProvider) => FormulaCellProvider) | undefined): void {
    if (wrap === this.extend) return;
    this.extend = wrap;
    this.extended = null;
  }

  /**
   * In positional mode the sheet binds nothing. `A1` text is read as a position in data order each
   * time, which is how another sheet reads this one.
   */
  setPositional(on: boolean): void {
    if (this.positional === on) return;
    this.positional = on;
    this.loaded.clear();
    this.cache.reset();
  }

  private locale: string | undefined;

  /** The locale that decides how numeric dates in formulas are read. See `FormulaEngine.setLocale`. */
  setLocale(locale: string | undefined): void {
    if (this.locale === locale) return;
    this.locale = locale;
    this.engine?.setLocale(locale);
    this.cache.reset();
  }

  /** A number for a row that changes when a formula result in it may have changed. */
  rowVersion(rowId: RowId): number {
    return this.cache.rowVersion(rowId);
  }

  /** Sets the underlying data. Cheap when nothing changed. */
  setData(rows: GridRow<T>[], columns: ColumnDef<T>[]): void {
    if (rows === this.rows && columns === this.cols) return;
    const prevRows = this.rows;
    const sameColumns = columns === this.cols;
    this.rows = rows;
    this.cols = columns;
    this.provider = null;
    this.extended = null;
    const changed = this.incremental && sameColumns ? diffCells(prevRows, rows, columns) : null;
    if (changed === null) {
      this.frame = null;
      this.cache.reset();
    } else {
      // Same rows in the same places, so the index maps and bound text still hold
      this.cache.invalidate(changed, (i) => rows[i]?.id);
    }
  }

  /** Sets what the user sees: the visible rows in order and the visible columns in order. */
  setView(rows: GridRow<T>[], columns: ColumnDef<T>[]): void {
    if (rows === this.viewInput && columns === this.viewCols) return;
    this.viewInput = rows;
    const isRecord = (r: GridRow<T>): boolean => r.kind !== 'group' && r.kind !== 'detail' && r.kind !== 'loading';
    // A1 counts records, so group headers, detail panels and loading rows take no number
    this.viewRows = rows.every(isRecord) ? rows : rows.filter(isRecord);
    this.viewCols = columns;
    this.viewMaps = null;
  }

  /** Keeps references working when a row key is swapped for another. */
  alias(oldId: RowId, newId: RowId): void {
    for (const [k, v] of this.aliases) if (String(v) === String(oldId)) this.aliases.set(k, newId);
    this.aliases.set(String(oldId), newId);
    this.frame = null;
    this.viewMaps = null;
    this.provider = null;
    this.extended = null;
    this.cache.reset();
  }

  /**
   * Tells the sheet the count of `GridEngine.cacheVersion`. When it moves, the engine was told that
   * something outside the rows changed, so every cached result goes.
   */
  setEpoch(version: number): void {
    if (version === this.epoch) return;
    this.epoch = version;
    this.cache.reset();
  }

  /**
   * Drops every cached result and reports every row as changed. Call it when something the sheet
   * cannot see has changed, such as another sheet or a value getter that reads outside the rows.
   */
  invalidateAll(): void {
    this.cache.reset();
  }

  /** Lets a replaced row key find the row that now holds it */
  private withAliases(maps: ViewMaps): ViewMaps {
    for (const [oldId, newId] of this.aliases) {
      const at = maps.rowIndex.get(String(newId));
      if (at !== undefined && !maps.rowIndex.has(oldId)) maps.rowIndex.set(oldId, at);
    }
    return maps;
  }

  private getFrame(): DataFrame {
    if (!this.frame) {
      const maps = this.withAliases(indexMaps(this.rows, this.cols));
      this.frame = { ...maps, text: new Map() };
    }
    return this.frame;
  }

  private getViewMaps(): ViewMaps {
    if (!this.viewMaps) this.viewMaps = this.withAliases(indexMaps(this.viewRows, this.viewCols));
    return this.viewMaps;
  }

  private rawFormulaText(row: GridRow<T>, col: ColumnDef<T>): string | undefined {
    const mapped = row.formulas?.[col.key];
    const raw = mapped ?? getCellValue(row, col);
    return typeof raw === 'string' && raw.charCodeAt(0) === 61 ? raw : undefined;
  }

  /** The formula in a cell with every reference bound, or undefined when the cell holds none. */
  boundFormula(row: GridRow<T>, col: ColumnDef<T>): string | undefined {
    const stored = this.rawFormulaText(row, col);
    if (stored === undefined || this.positional) return stored;
    let clean = this.plain.get(stored);
    if (clean === undefined) {
      clean = !hasPlainRef(stored);
      if (this.plain.size >= 20_000) this.plain.clear();
      this.plain.set(stored, clean);
    }
    if (clean) return stored;
    const key = ownerKey(row.id, col.key);
    const hit = this.loaded.get(key);
    if (hit && hit.source === stored) return hit.bound;
    // Loaded or API written text counts positions in data order and columns in definition order.
    const bound = bindFormulaReferences(stored, this.rows, this.cols);
    this.loaded.set(key, { source: stored, bound });
    return bound;
  }

  /** Binds every formula in these rows now. Call after rows arrive so later inserts cannot shift them. */
  bindLoaded(rows: ReadonlyArray<GridRow<T>>): void {
    for (const row of rows) {
      if (row.kind === 'group' || row.kind === 'detail') continue;
      for (const col of this.cols) this.boundFormula(row, col);
    }
  }

  /** Reads typed `A1` text against the current view and returns the text to store. */
  bind(typed: string): string {
    return bindFormulaReferences(typed, this.viewRows, this.viewCols);
  }

  /** The text to store for a cell that already holds a formula, for comparing with a new entry. */
  stored(row: GridRow<T>, col: ColumnDef<T>): string | undefined {
    return this.boundFormula(row, col);
  }

  /** What the user sees and edits: `A1` text for the current view, or the plain value. */
  display(row: GridRow<T>, col: ColumnDef<T>): unknown {
    const bound = this.boundFormula(row, col);
    if (bound === undefined) return row.formulas?.[col.key] ?? getCellValue(row, col);
    return bindingToText(bound, this.getViewMaps(), false, this.getFrame());
  }

  private dataText(bound: string): string {
    const frame = this.getFrame();
    let text = frame.text.get(bound);
    if (text === undefined) {
      text = bindingToText(bound, frame, true);
      if (this.names.size > 0) text = this.expandNames(text, frame);
      frame.text.set(bound, text);
    }
    return text;
  }

  /** Replaces each defined name outside strings and function calls with the range it stands for */
  private expandNames(text: string, maps: ViewMaps): string {
    let out = '';
    let at = 0;
    for (const m of text.matchAll(SCAN_RE)) {
      if (m[0].length === 0 || !/^[A-Za-z_]/.test(m[0]) || m[1] !== undefined || m[5] !== undefined || m[9] !== undefined || m[13] !== undefined) continue;
      const hit = this.names.get(m[0].toUpperCase());
      if (!hit) continue;
      const start = m.index ?? 0;
      const end = start + m[0].length;
      if (/^\s*\(/.test(text.slice(end))) continue;
      out += text.slice(at, start) + bindingToText('=' + hit.bound, maps, true).slice(1);
      at = end;
    }
    return at === 0 ? text : out + text.slice(at);
  }

  /**
   * Gives a range a name, so a formula can say `=SUM(Sales)`. `range` is `A1` text read against the current
   * view, such as `B2:B10`, `$A$1`, `C:C` or `2:4`, and is bound to row and column keys now, so the name keeps
   * its cells when rows move. Returns false, and changes nothing, when the name or the range cannot be used.
   * A name reads in any case. Results that use it are worked out again.
   */
  defineName(name: string, range: string): boolean {
    if (!isValidRangeName(name) || !NAME_RANGE.test(range)) return false;
    const bound = this.positional ? range.trim() : this.bind('=' + range.trim()).slice(1);
    if (bound.includes('#REF!')) return false;
    this.names.set(name.toUpperCase(), { name, bound });
    this.namesChanged();
    return true;
  }

  /** Removes a name. Formulas that used it give `#NAME?`. Returns false when there was none. */
  removeName(name: string): boolean {
    const had = this.names.delete(name.toUpperCase());
    if (had) this.namesChanged();
    return had;
  }

  /** The names and the ranges they hold, as `A1` text for the current view */
  getNames(): Record<string, string> {
    const out: Record<string, string> = {};
    const maps = this.getViewMaps();
    for (const { name, bound } of this.names.values()) out[name] = bindingToText('=' + bound, maps, false).slice(1);
    return out;
  }

  /**
   * Replaces every name with `names`, read against the current view. Does nothing when `names` holds what it
   * held last time, so it can be called on every draw. A name that cannot be used is left out.
   */
  setNames(names: Record<string, string> | undefined): void {
    const key = names ? JSON.stringify(names) : '';
    if (key === this.namesInput) return;
    this.namesInput = key;
    this.names.clear();
    for (const [name, range] of Object.entries(names ?? {})) {
      if (!isValidRangeName(name) || !NAME_RANGE.test(range)) continue;
      const bound = this.positional ? range.trim() : this.bind('=' + range.trim()).slice(1);
      if (!bound.includes('#REF!')) this.names.set(name.toUpperCase(), { name, bound });
    }
    this.namesChanged();
  }

  private namesChanged(): void {
    this.frame = null;
    this.provider = null;
    this.extended = null;
    this.cache.reset();
  }

  /**
   * The formula at a position in data order as `A1` text in data order, or undefined when the cell
   * holds no formula. This is the text the engine evaluates and what another sheet reads.
   */
  formulaTextAt(rowIndex: number, colIndex: number): string | undefined {
    const row = this.rows[rowIndex];
    const col = this.cols[colIndex];
    if (!row || !col) return undefined;
    const bound = this.boundFormula(row, col);
    return bound === undefined ? undefined : this.dataText(bound);
  }

  /**
   * Reads cells by position in data order. A cached result stands in for a formula. Other sheets
   * use it to read this one. Give the sheet its current data with `setData` first.
   */
  dataProvider(): FormulaCellProvider {
    return this.getBaseProvider();
  }

  private getProvider(): FormulaCellProvider {
    if (!this.extend) return this.getBaseProvider();
    return (this.extended ??= this.extend(this.getBaseProvider()));
  }

  private getBaseProvider(): FormulaCellProvider {
    if (!this.provider) {
      const rows = this.rows;
      const cols = this.cols;
      this.provider = {
        getRawCellValue: (r, c) => {
          if (this.incremental && this.cache.servable(r * CELL_SPAN + c)) return this.cache.values.get(r * CELL_SPAN + c);
          const row = rows[r];
          const col = cols[c];
          return row && col ? getCellValue(row, col) : undefined;
        },
        getFormula: (r, c) => {
          const row = rows[r];
          const col = cols[c];
          if (!row || !col) return undefined;
          // A cached result stands in for the formula, so a dependent reads it as a plain value
          if (this.incremental && this.cache.servable(r * CELL_SPAN + c)) return undefined;
          const bound = this.boundFormula(row, col);
          return bound === undefined ? undefined : this.dataText(bound);
        },
        getUsedRange: () => ({ rows: rows.length, cols: cols.length }),
      };
    }
    return this.provider;
  }

  /** The value of a cell. A formula is evaluated, and a failure comes back as a `FormulaError`. */
  evaluate(row: GridRow<T>, col: ColumnDef<T>): unknown {
    const bound = this.boundFormula(row, col);
    if (bound === undefined) return row.formulas?.[col.key] ?? getCellValue(row, col);
    const engine = this.engine;
    if (!engine) return FORMULA_PENDING;
    if (engine.stats.functionsVersion !== this.functionsVersion) {
      this.functionsVersion = engine.stats.functionsVersion;
      this.cache.reset();
    }
    const frame = this.getFrame();
    const origin = {
      row: frame.rowIndex.get(String(row.id)) ?? -1,
      col: frame.colIndex.get(col.key) ?? -1,
    };
    // A view can hold copies of the data rows, as tree data does. Read the data row they stand for,
    // so the result is cached and its precedents are known.
    const rawRow = origin.row >= 0 ? this.rows[origin.row] : undefined;
    if (!this.incremental || origin.col < 0 || !rawRow || rawRow.id !== row.id) {
      return engine.evaluate(this.dataText(bound), this.getProvider(), origin);
    }
    if (rawRow !== row && this.boundFormula(rawRow, col) !== bound) {
      return engine.evaluate(this.dataText(bound), this.getProvider(), origin);
    }
    const key = origin.row * CELL_SPAN + origin.col;
    if (this.cache.values.has(key)) return this.cache.values.get(key);
    const stats = engine.stats;
    const volatile = stats.volatile;
    const unsafe = stats.unsafe;
    const results = new Map<number, unknown>();
    const value = engine.evaluate(this.dataText(bound), this.getProvider(), origin, new Set(), results);
    // A cell that returned an array was collected as its first element only. Do not keep that
    // as its value, since reading the cell directly gives the whole array.
    const arrays = engine.arrayCells;
    if (Array.isArray(value)) results.set(key, value);
    const sawVolatile = stats.volatile !== volatile;
    const sawUnsafe = stats.unsafe !== unsafe;
    if (!sawVolatile && !sawUnsafe) this.recordPrecedents(engine, results.keys());
    for (const k of arrays) if (k !== key) results.delete(k);
    this.cache.store(results, sawVolatile, sawUnsafe);
    return value;
  }

  /** Tells the graph what each newly evaluated formula reads. */
  private recordPrecedents(engine: FormulaEngine, keys: Iterable<number>): void {
    for (const k of keys) {
      const r = Math.floor(k / CELL_SPAN);
      const c = k - r * CELL_SPAN;
      const row = this.rows[r];
      const col = this.cols[c];
      const bound = row && col ? this.boundFormula(row, col) : undefined;
      if (bound === undefined) continue;
      try {
        const refs = engine.extractReferences(this.dataText(bound));
        this.cache.setPrecedents(k, refs.cells, refs.ranges);
      } catch {
        // A formula that does not parse has no cells to read
        this.cache.setPrecedents(k, [], []);
      }
    }
  }

  /**
   * Returns the rows with every formula written as `A1` text for the export layout: rows in the
   * order given, skipping detail and loading rows, and columns in the order given. A reference to
   * a row or column that is not in the export becomes `#REF!`.
   */
  forExport(rows: GridRow<T>[], columns: ColumnDef<T>[]): GridRow<T>[] {
    const laid = rows.filter((r) => r.kind !== 'detail' && r.kind !== 'loading');
    const maps = this.withAliases(indexMaps(laid, columns));
    return rows.map((row) => {
      if (row.kind === 'detail' || row.kind === 'loading' || row.data == null) return row;
      let formulas: Record<string, string> | undefined;
      let data: Record<string, unknown> | undefined;
      for (const col of columns) {
        const bound = this.boundFormula(row, col);
        if (bound === undefined) continue;
        let text = bindingToText(bound, maps, true);
        // A file has no names of ours, so they go out as the ranges they stand for
        if (this.names.size > 0) text = this.expandNames(text, maps);
        const field = col.field ?? col.key;
        const own = row.data as Record<string, unknown>;
        formulas ??= { ...row.formulas };
        formulas[col.key] = text;
        // A formula typed in the grid also sits in the data. Write it back there too, so an
        // export that reads values sees `A1` text and not the bound form.
        if (typeof row.formulas?.[col.key] !== 'string' && !col.valueGetter && !col.valueSetter && field in own) {
          data ??= { ...own };
          data[field] = text;
        }
      }
      if (!formulas && !data) return row;
      return { ...row, ...(data ? { data: data as T } : {}), ...(formulas ? { formulas } : {}) };
    });
  }
}
