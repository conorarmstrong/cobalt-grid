import { isDayFirst, toISODate, toWallClockMs } from './dates.js';
import { normalizeNumberText } from './number-format.js';
import { parseTagsText } from './cell-content.js';
import { readBigInt, readDateTime, readTime, timeToText } from './rich-types.js';
import { shiftFormulaReferences } from './formula-refs.js';
import type {
  CellAddress,
  CellRange,
  ColumnDef,
  ColumnKey,
  GridRow,
  RowId,
  ValidationResult,
} from './types.js';

// ==================== UNDO / REDO HISTORY MANAGER ====================

export interface CellMutation {
  rowId: RowId;
  colKey: ColumnKey;
  before: unknown;
  after: unknown;
}

/**
 * One row lifecycle change inside a history step. `index` is a position in
 * `rawRows`: for adds it is after the change, for removes it is before it.
 */
export type RowChange =
  // Rows keep the grid's own row type; history does not know it
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  | { kind: 'add'; row: GridRow<any>; index: number }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  | { kind: 'remove'; row: GridRow<any>; index: number }
  | { kind: 'move'; rowId: RowId; fromIndex: number; toIndex: number };

export interface HistoryEntry {
  id: string;
  label: string;
  timestamp: number;
  mutations: CellMutation[];
  /** Row adds, removes and moves in this step. Absent for a plain cell edit. */
  rowChanges?: RowChange[];
  /** Taken from `GridEngine.trackExternalChanges` when the step was recorded or last run. */
  stamp?: number;
  /** Set by `undo` and `redo` on the mutations they left out because a cell was stale. */
  dropped?: CellMutation[];
}

/**
 * True for a `RowsChangedEvent.source` that marks a change as coming from
 * elsewhere, such as `@cobalt-grid/sync` (`'cobalt-sync'`) or a source that
 * starts with `remote`. Such changes must never enter the undo stack.
 */
export function isRemoteRowSource(source: string): boolean {
  return source === 'cobalt-sync' || source === 'remote' || source.startsWith('remote:');
}

/** Says whether a step's cell was changed by someone else since the step was recorded. */
export type StaleCheck = (mutation: CellMutation, entry: HistoryEntry) => boolean;

export class HistoryManager {
  private undoStack: HistoryEntry[] = [];
  private redoStack: HistoryEntry[] = [];
  private maxDepth: number;

  private seq = 0;

  constructor(maxDepth = 100) {
    this.maxDepth = Number.isFinite(maxDepth) ? Math.max(1, Math.floor(maxDepth)) : 100;
  }

  public push(label: string, mutations: CellMutation[]): HistoryEntry | null {
    if (mutations.length === 0) return null;
    const entry: HistoryEntry = {
      id: `hist-${Date.now()}-${++this.seq}-${Math.random().toString(36).slice(2, 7)}`,
      label,
      timestamp: Date.now(),
      // Copied so later edits to the caller's array cannot corrupt undo history.
      mutations: mutations.map((m) => ({ ...m })),
    };
    this.undoStack.push(entry);
    if (this.undoStack.length > this.maxDepth) {
      this.undoStack.shift();
    }
    this.redoStack = [];
    return entry;
  }

  /** Push a step that holds row adds, removes or moves, with any cell edits that go with them. */
  public pushRows(
    label: string,
    rowChanges: RowChange[],
    mutations: CellMutation[] = []
  ): HistoryEntry | null {
    if (rowChanges.length === 0) return null;
    const entry: HistoryEntry = {
      id: `hist-${Date.now()}-${++this.seq}-${Math.random().toString(36).slice(2, 7)}`,
      label,
      timestamp: Date.now(),
      mutations: mutations.map((m) => ({ ...m })),
      rowChanges: rowChanges.map((c) => ({ ...c })),
    };
    this.undoStack.push(entry);
    if (this.undoStack.length > this.maxDepth) {
      this.undoStack.shift();
    }
    this.redoStack = [];
    return entry;
  }

  public canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  public canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  /**
   * Take the latest step. With `isStale`, mutations it flags are left out of the step and
   * listed in `dropped`. A step left with nothing to do is dropped and not offered for redo.
   */
  public undo(isStale?: StaleCheck): HistoryEntry | null {
    const entry = this.undoStack.pop();
    if (!entry) return null;
    if (this.dropStale(entry, isStale)) return entry;
    this.redoStack.push(entry);
    return entry;
  }

  /** As `undo`, in the other direction. */
  public redo(isStale?: StaleCheck): HistoryEntry | null {
    const entry = this.redoStack.pop();
    if (!entry) return null;
    if (this.dropStale(entry, isStale)) return entry;
    this.undoStack.push(entry);
    return entry;
  }

  /** Returns true when nothing is left in the step. */
  private dropStale(entry: HistoryEntry, isStale?: StaleCheck): boolean {
    entry.dropped = undefined;
    if (!isStale) return false;
    const dropped = entry.mutations.filter((m) => isStale(m, entry));
    if (dropped.length === 0) return false;
    entry.dropped = dropped;
    entry.mutations = entry.mutations.filter((m) => !dropped.includes(m));
    return entry.mutations.length === 0 && !entry.rowChanges?.length;
  }

  /**
   * Point every undo and redo step at a new row key, so history survives
   * `GridEngine.replaceRowId`. Returns how many mutations were rewritten.
   */
  public replaceRowId(oldId: RowId, newId: RowId): number {
    let count = 0;
    for (const entry of [...this.undoStack, ...this.redoStack]) {
      for (const m of entry.mutations) {
        if (m.rowId === oldId) {
          m.rowId = newId;
          count++;
        }
      }
      for (const c of entry.rowChanges ?? []) {
        if (c.kind === 'move') {
          if (c.rowId === oldId) {
            c.rowId = newId;
            count++;
          }
        } else if (c.row.id === oldId) {
          c.row = { ...c.row, id: newId };
          count++;
        }
      }
    }
    return count;
  }

  public clear(): void {
    this.undoStack = [];
    this.redoStack = [];
  }

  public getUndoCount(): number {
    return this.undoStack.length;
  }

  public getRedoCount(): number {
    return this.redoStack.length;
  }
}

// ==================== RANGE SELECTION & LIVE AGGREGATIONS ====================

export interface NormalizedRange {
  minRow: number;
  maxRow: number;
  minCol: number;
  maxCol: number;
}

export interface SelectionStats {
  count: number;
  numericCount: number;
  sum: number;
  avg: number | null;
  min: number | null;
  max: number | null;
}

export function normalizeRange(range: CellRange): NormalizedRange {
  return {
    minRow: Math.min(range.start.rowIndex, range.end.rowIndex),
    maxRow: Math.max(range.start.rowIndex, range.end.rowIndex),
    minCol: Math.min(range.start.colIndex, range.end.colIndex),
    maxCol: Math.max(range.start.colIndex, range.end.colIndex),
  };
}

export function isCellInRanges(rowIndex: number, colIndex: number, ranges: CellRange[]): boolean {
  for (const r of ranges) {
    const n = normalizeRange(r);
    if (
      rowIndex >= n.minRow &&
      rowIndex <= n.maxRow &&
      colIndex >= n.minCol &&
      colIndex <= n.maxCol
    ) {
      return true;
    }
  }
  return false;
}

function toStatNumber(val: unknown): number | null {
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  if (typeof val === 'string') {
    if (val.trim() === '') return null;
    const n = Number(val);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

export function computeSelectionStats(
  ranges: CellRange[],
  getValue: (rowIndex: number, colIndex: number) => unknown
): SelectionStats {
  // Overlap tracking is only needed with several ranges; skipping it keeps
  // select-all style selections from allocating millions of keys.
  const visited = ranges.length > 1 ? new Set<number>() : null;
  let count = 0;
  let numericCount = 0;
  let sum = 0;
  let min: number | null = null;
  let max: number | null = null;

  for (const r of ranges) {
    const n = normalizeRange(r);
    for (let row = n.minRow; row <= n.maxRow; row++) {
      for (let col = n.minCol; col <= n.maxCol; col++) {
        if (visited) {
          const key = row * 1048576 + col;
          if (visited.has(key)) continue;
          visited.add(key);
        }

        const val = getValue(row, col);
        if (val === null || val === undefined || val === '') continue;
        count++;
        const num = toStatNumber(val);
        if (num !== null) {
          numericCount++;
          sum += num;
          min = min === null ? num : Math.min(min, num);
          max = max === null ? num : Math.max(max, num);
        }
      }
    }
  }

  return {
    count,
    numericCount,
    sum,
    avg: numericCount > 0 ? sum / numericCount : null,
    min,
    max,
  };
}

// ==================== SMART FILL HANDLE ENGINE ====================

export interface FillCellResult {
  rowIndex: number;
  colIndex: number;
  value: unknown;
}

export type FillDirection = 'up' | 'down' | 'left' | 'right';

/** What a fill rule is told about one cell it may fill. `index` is how far the cell is from the first source cell along the fill axis, negative before it. */
export interface FillRuleCell {
  rowIndex: number;
  colIndex: number;
  direction: FillDirection;
  index: number;
  /** The raw values of the source cells in the line of this cell, from the first to the last */
  values: unknown[];
}

/** Returns the value for a cell, or `undefined` to leave it to the built-in fill. */
export type FillRule = (cell: FillRuleCell) => unknown;

const WEEKDAYS_LONG = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const WEEKDAYS_SHORT = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const MONTHS_LONG = [
  'january', 'february', 'march', 'april', 'may', 'june',
  'july', 'august', 'september', 'october', 'november', 'december',
];
const MONTHS_SHORT = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const NAME_LISTS = [WEEKDAYS_LONG, WEEKDAYS_SHORT, MONTHS_LONG, MONTHS_SHORT];
const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86400000;

type SeriesFn = (k: number) => unknown;

function roundFloat(n: number): number {
  return Number.isInteger(n) ? n : Number(n.toPrecision(12));
}

/** Constant step of a numeric list, or null when the list is not an arithmetic progression. */
function constantStep(nums: number[]): number | null {
  if (nums.length < 2) return null;
  const step = nums[1] - nums[0];
  for (let i = 2; i < nums.length; i++) {
    if (Math.abs(nums[i] - nums[i - 1] - step) > 1e-9) return null;
  }
  return step;
}

function cyclic(values: unknown[]): SeriesFn {
  const n = values.length;
  return (k) => values[((k % n) + n) % n];
}

/** Linear continuation: k >= len extends from the last value, k < 0 extends backwards from the first. */
function linear(len: number, first: number, last: number, step: number, make: (n: number) => unknown): SeriesFn {
  return (k) => (k >= len ? make(last + (k - len + 1) * step) : make(first + k * step));
}

function toUtcDays(v: unknown): number | null {
  if (v instanceof Date) {
    const t = toWallClockMs(v);
    return t === null ? null : Math.floor(t / MS_PER_DAY);
  }
  if (typeof v === 'string') {
    const m = ISO_DATE_RE.exec(v);
    if (!m) return null;
    const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return Number.isNaN(t) || new Date(t).getUTCMonth() !== Number(m[2]) - 1 ? null : t / MS_PER_DAY;
  }
  return null;
}

function dateSeries(values: unknown[]): SeriesFn | null {
  const asDate = values.every((v) => v instanceof Date);
  const asIso = values.every((v) => typeof v === 'string' && toUtcDays(v) !== null);
  if (!asDate && !asIso) return null;
  const days = values.map((v) => toUtcDays(v) as number);
  const render = (d: number): unknown => {
    const dt = new Date(d * MS_PER_DAY);
    return asIso ? dt.toISOString().slice(0, 10) : dt;
  };
  const parts = days.map((d) => {
    const dt = new Date(d * MS_PER_DAY);
    return { y: dt.getUTCFullYear(), m: dt.getUTCMonth(), d: dt.getUTCDate() };
  });
  // Same day of month with a constant, non-zero month distance is a monthly series
  // (checked first: Nov 15 and Dec 15 are 30 days apart but mean "monthly", not "every 30 days").
  const monthIdx = parts.map((p) => p.y * 12 + p.m);
  const mStep = constantStep(monthIdx);
  if (mStep !== null && mStep !== 0 && parts.every((p) => p.d === parts[0].d)) {
    const day = parts[0].d;
    const renderMonth = (mi: number): unknown => {
      const y = Math.floor(mi / 12);
      const m = ((mi % 12) + 12) % 12;
      const clamped = Math.min(day, new Date(Date.UTC(y, m + 1, 0)).getUTCDate());
      return render(Date.UTC(y, m, clamped) / MS_PER_DAY);
    };
    return linear(values.length, monthIdx[0], monthIdx[monthIdx.length - 1], mStep, renderMonth);
  }
  const step = values.length === 1 ? 1 : constantStep(days);
  if (step !== null) {
    return linear(values.length, days[0], days[days.length - 1], step, render);
  }
  return null;
}

function nameSeries(values: unknown[]): SeriesFn | null {
  if (!values.every((v) => typeof v === 'string')) return null;
  const strs = values as string[];
  for (const list of NAME_LISTS) {
    const idx = strs.map((s) => list.indexOf(s.trim().toLowerCase()));
    if (idx.some((i) => i < 0)) continue;
    const size = list.length;
    // Unroll to a monotonic index so a constant step works across the wrap-around.
    const unrolled: number[] = [idx[0]];
    for (let i = 1; i < idx.length; i++) {
      let next = idx[i];
      while (next < unrolled[i - 1]) next += size;
      unrolled.push(next);
    }
    const step = strs.length === 1 ? 1 : constantStep(unrolled);
    if (step === null) return null;
    const sample = strs[0].trim();
    const render = (n: number): unknown => {
      const word = list[((Math.round(n) % size) + size) % size];
      if (sample === sample.toUpperCase() && sample.length > 1) return word.toUpperCase();
      if (sample === sample.toLowerCase()) return word;
      return word.charAt(0).toUpperCase() + word.slice(1);
    };
    return linear(strs.length, unrolled[0], unrolled[unrolled.length - 1], step, render);
  }
  return null;
}

function trailingNumberSeries(values: unknown[]): SeriesFn | null {
  if (!values.every((v) => typeof v === 'string')) return null;
  const re = /^(.*?)(\d+)$/;
  const matches = (values as string[]).map((s) => re.exec(s));
  if (matches.some((m) => m === null)) return null;
  let prefix = matches[0]![1];
  if (matches.some((m) => m![1] !== prefix)) return null;
  // A bare leading minus is a sign, not text: '-3' is the number -3.
  const sign = prefix === '-' ? -1 : 1;
  if (sign < 0) prefix = '';
  const nums = matches.map((m) => sign * Number(m![2]));
  // Digit runs past 2^53 lose precision as numbers, so leave them to plain repetition.
  if (nums.some((n) => !Number.isSafeInteger(n))) return null;
  const digits = matches[0]![2];
  const width = digits.length > 1 && digits.startsWith('0') ? digits.length : 0;
  const step = nums.length === 1 ? 1 : constantStep(nums);
  if (step === null) return null;
  const render = (n: number): unknown => {
    const body = n < 0 ? `-${String(Math.abs(n)).padStart(width, '0')}` : String(n).padStart(width, '0');
    return `${prefix}${body}`;
  };
  return linear(nums.length, nums[0], nums[nums.length - 1], step, render);
}

function buildSeries(values: unknown[]): SeriesFn {
  if (values.every((v) => typeof v === 'number' && Number.isFinite(v))) {
    const nums = values as number[];
    const step = constantStep(nums);
    if (step !== null) {
      return linear(nums.length, nums[0], nums[nums.length - 1], step, roundFloat);
    }
    return cyclic(values);
  }
  const plain = values.filter((v) => !(typeof v === 'string' && v.startsWith('=')));
  if (plain.length === values.length) {
    return dateSeries(values) ?? nameSeries(values) ?? trailingNumberSeries(values) ?? cyclic(values);
  }
  return cyclic(values);
}

/**
 * Fills one line of cells along one axis. `srcStart` is the axis index of the first
 * source cell, `targets` the axis indexes to produce (source cells are skipped).
 */
function fillLine(
  values: unknown[],
  srcStart: number,
  targets: number[],
  shift: (formula: string, delta: number) => string,
  rule?: (pos: number, index: number) => unknown
): Array<{ pos: number; value: unknown }> {
  const series = buildSeries(values);
  const n = values.length;
  const out: Array<{ pos: number; value: unknown }> = [];
  for (const pos of targets) {
    const k = pos - srcStart;
    const own = rule?.(pos, k);
    if (own !== undefined) {
      out.push({ pos, value: own });
      continue;
    }
    const idx = ((k % n) + n) % n;
    const base = values[idx];
    if (typeof base === 'string' && base.startsWith('=')) {
      out.push({ pos, value: shift(base, pos - (srcStart + idx)) });
    } else {
      out.push({ pos, value: series(k) });
    }
  }
  return out;
}

/**
 * Generates smart fill values when dragging a selection's fill handle:
 * - Numeric arithmetic progressions in any direction (1,2,3 -> 4,5; 10,20 filled upward -> 0,-10)
 * - ISO date / Date series (day or month steps), weekday and month names, text with a
 *   trailing number ("Item 1" -> "Item 2")
 * - Formula relative reference shifting (=SUM(A1:B1) -> =SUM(A2:B2))
 * - Cyclic copy of the source pattern for everything else
 * Source cells inside the target range are never rewritten.
 */
export function computeSmartFill(
  sourceRange: CellRange,
  targetRange: CellRange,
  getValue: (rowIndex: number, colIndex: number) => unknown,
  rule?: FillRule
): FillCellResult[] {
  const src = normalizeRange(sourceRange);
  const dst = normalizeRange(targetRange);
  const results: FillCellResult[] = [];

  // Vertical fill
  if (dst.maxRow > src.maxRow || dst.minRow < src.minRow) {
    const targets: number[] = [];
    for (let r = dst.minRow; r <= dst.maxRow; r++) {
      if (r < src.minRow || r > src.maxRow) targets.push(r);
    }
    for (let col = src.minCol; col <= src.maxCol; col++) {
      const series: unknown[] = [];
      for (let r = src.minRow; r <= src.maxRow; r++) series.push(getValue(r, col));
      const byRule = rule
        ? (pos: number, index: number) => rule({ rowIndex: pos, colIndex: col, direction: pos < src.minRow ? 'up' : 'down', index, values: series })
        : undefined;
      for (const { pos, value } of fillLine(series, src.minRow, targets, (f, d) =>
        shiftFormulaReferences(f, d, 0), byRule
      )) {
        results.push({ rowIndex: pos, colIndex: col, value });
      }
    }
  }

  // Horizontal fill
  if (dst.maxCol > src.maxCol || dst.minCol < src.minCol) {
    const targets: number[] = [];
    for (let c = dst.minCol; c <= dst.maxCol; c++) {
      if (c < src.minCol || c > src.maxCol) targets.push(c);
    }
    for (let row = src.minRow; row <= src.maxRow; row++) {
      const series: unknown[] = [];
      for (let c = src.minCol; c <= src.maxCol; c++) series.push(getValue(row, c));
      const byRule = rule
        ? (pos: number, index: number) => rule({ rowIndex: row, colIndex: pos, direction: pos < src.minCol ? 'left' : 'right', index, values: series })
        : undefined;
      for (const { pos, value } of fillLine(series, src.minCol, targets, (f, d) =>
        shiftFormulaReferences(f, 0, d), byRule
      )) {
        results.push({ rowIndex: row, colIndex: pos, value });
      }
    }
  }

  return results;
}

// ==================== CLIPBOARD ENGINE (TSV / CSV / HTML) ====================

function clipboardCell(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (val instanceof Date) {
    return toISODate(val) ?? '';
  }
  const s = String(val);
  // Excel style: cells holding tabs, line breaks or quotes are wrapped in quotes with "" escaping.
  return /[\t\r\n"]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function serializeRangeToTSV(
  range: CellRange,
  getValue: (rowIndex: number, colIndex: number) => unknown,
  headers?: string[]
): string {
  const n = normalizeRange(range);
  const lines: string[] = [];
  if (headers) {
    lines.push(headers.slice(n.minCol, n.maxCol + 1).map(clipboardCell).join('\t'));
  }
  for (let r = n.minRow; r <= n.maxRow; r++) {
    const cells: string[] = [];
    for (let c = n.minCol; c <= n.maxCol; c++) {
      cells.push(clipboardCell(getValue(r, c)));
    }
    lines.push(cells.join('\t'));
  }
  return lines.join('\n');
}

/**
 * Parses clipboard text into a matrix. Handles Excel style quoted cells (tabs and
 * line breaks inside quotes, "" as an escaped quote), CRLF/CR/LF endings and drops
 * exactly one trailing line break.
 */
export function parseClipboardMatrix(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let i = 0;
  const len = text.length;
  let sawAnything = false;

  const endRow = () => {
    row.push(cell);
    rows.push(row);
    row = [];
    cell = '';
  };

  while (i < len) {
    const ch = text[i];
    sawAnything = true;
    if (ch === '"' && cell === '') {
      // Quoted field
      i++;
      let closed = false;
      while (i < len) {
        if (text[i] === '"') {
          if (text[i + 1] === '"') {
            cell += '"';
            i += 2;
            continue;
          }
          i++;
          closed = true;
          break;
        }
        cell += text[i++];
      }
      if (!closed) break; // unterminated quote: keep what we read
      continue;
    }
    if (ch === '\t') {
      row.push(cell);
      cell = '';
      i++;
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      i++;
      endRow();
      if (i >= len) {
        sawAnything = false; // single trailing line break
        break;
      }
    } else {
      cell += ch;
      i++;
    }
  }
  if (sawAnything || rows.length === 0) endRow();
  return rows;
}

const CURRENCY_SYMBOLS = /[$€£¥₹]/g;

const MONTH_NAME = /\b(jan(uary)?|feb(ruary)?|mar(ch)?|apr(il)?|may|june?|july?|aug(ust)?|sep(t(ember)?)?|oct(ober)?|nov(ember)?|dec(ember)?)\b/i;

function parseDateInput(raw: string, locale?: string): string | null {
  const s = raw.trim();
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s) ?? /^(\d{4})\/(\d{1,2})\/(\d{1,2})$/.exec(s);
  const dayFirst = isDayFirst(locale);
  // Dots and dashes are only read as a date in a locale that writes them
  const us = (dayFirst ? /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/ : /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/).exec(s);
  let y: number;
  let m: number;
  let d: number;
  if (iso) {
    [y, m, d] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  } else if (us) {
    [m, d, y] = [Number(us[dayFirst ? 2 : 1]), Number(us[dayFirst ? 1 : 2]), Number(us[3])];
  } else if (/^\d{4}-\d{2}-\d{2}[T ]/.test(s)) {
    return toISODate(s);
  } else {
    const t = new Date(s);
    if (Number.isNaN(t.getTime()) || !MONTH_NAME.test(s)) return null;
    [y, m, d] = [t.getFullYear(), t.getMonth() + 1, t.getDate()];
  }
  const check = new Date(Date.UTC(y, m - 1, d));
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) return null;
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

const DATE_AND_TIME = /^(.*?)[T\s]+(\d{1,2}):(\d{2})(?::(\d{2})(\.\d+)?)?\s*(am|pm)?\s*(Z|[+-]\d{2}:?\d{2})?$/i;

/**
 * Reads typed or pasted date and time text into `yyyy-mm-ddThh:mm`, with seconds and a zone when
 * the text had them. The date is read as `coercePastedValue` reads a date. Null when it cannot be read.
 */
function parseDateTimeInput(raw: string, locale?: string): string | null {
  const s = raw.trim();
  const m = DATE_AND_TIME.exec(s);
  if (!m) return parseDateInput(s, locale);
  const day = parseDateInput(m[1], locale);
  if (day === null) return null;
  let h = Number(m[2]);
  const min = Number(m[3]);
  const sec = m[4] === undefined ? undefined : Number(m[4]);
  const ampm = m[6]?.toLowerCase();
  if (min > 59 || (sec ?? 0) > 59) return null;
  if (ampm) {
    if (h < 1 || h > 12) return null;
    h = (h % 12) + (ampm === 'pm' ? 12 : 0);
  } else if (h > 23) {
    return null;
  }
  const two = (n: number) => String(n).padStart(2, '0');
  const text = `${day}T${two(h)}:${two(min)}${sec === undefined ? '' : `:${two(sec)}${m[5] ?? ''}`}${m[7] ?? ''}`;
  return readDateTime(text) === null ? null : text;
}

/** An object or array read from JSON text, or undefined when the text is not one. */
function parseObjectInput(raw: string): object | undefined {
  try {
    const v: unknown = JSON.parse(raw);
    return typeof v === 'object' && v !== null ? v : undefined;
  } catch {
    return undefined;
  }
}

export function coercePastedValue<T = Record<string, unknown>>(
  raw: string,
  column: ColumnDef<T>
): unknown {
  if (raw.startsWith('=')) return raw;
  switch (column.dataType) {
    case 'number':
    case 'currency':
    case 'percent':
    case 'progress':
    case 'rating': {
      let s = raw.trim();
      let negative = false;
      // Accounting negatives: (1,234.50)
      const paren = /^\((.*)\)$/.exec(s);
      if (paren) {
        negative = true;
        s = paren[1];
      }
      const hasPercent = s.includes('%');
      s = normalizeNumberText(s.replace(CURRENCY_SYMBOLS, '').replace(/[%\s]/g, ''), column.locale);
      s = s.replace(/,/g, '').replace(/−/g, '-');
      const n = Number(s);
      if (s === '' || !Number.isFinite(n)) return raw;
      const signed = negative ? -n : n;
      const isRatioType = column.dataType !== 'progress' && column.dataType !== 'rating';
      return hasPercent && isRatioType ? roundFloat(signed / 100) : signed;
    }
    case 'boolean': {
      const lower = raw.trim().toLowerCase();
      if (['true', '1', 'yes', 'y', 'on'].includes(lower)) return true;
      if (['false', '0', 'no', 'n', 'off'].includes(lower)) return false;
      return raw;
    }
    case 'date':
      return parseDateInput(raw, column.locale) ?? raw;
    case 'datetime':
      return parseDateTimeInput(raw, column.locale) ?? raw;
    case 'time': {
      const seconds = readTime(raw);
      return seconds === null ? raw : timeToText(seconds);
    }
    case 'bigint':
      return readBigInt(raw, column.locale) ?? raw;
    case 'object':
      return parseObjectInput(raw) ?? raw;
    case 'tags':
      return parseTagsText(raw, column);
    default:
      return raw;
  }
}

/**
 * True when a number or date column holds text that could not be read as one. Such text is kept,
 * since throwing away what someone typed is worse, so this is how a caller can tell it from a value.
 * A formula, an empty string and a value that is not text are never unreadable.
 */
export function isUnreadableEntry<T = Record<string, unknown>>(value: unknown, column: ColumnDef<T>): boolean {
  if (typeof value !== 'string' || value.trim() === '' || value.startsWith('=')) return false;
  switch (column.dataType) {
    case 'number':
    case 'currency':
    case 'percent':
    case 'progress':
    case 'rating':
      return typeof coercePastedValue(value, column) === 'string';
    case 'date':
      return parseDateInput(value, column.locale) === null;
    case 'datetime':
      return parseDateTimeInput(value, column.locale) === null;
    case 'time':
      return readTime(value) === null;
    case 'bigint':
      return readBigInt(value, column.locale) === null;
    case 'object':
      return parseObjectInput(value) === undefined;
    default:
      return false;
  }
}

// ==================== CELL VALIDATION ENGINE ====================

export function validationCellKey(rowId: RowId, colKey: ColumnKey): string {
  return `${String(rowId)}::${colKey}`;
}

export function validateCellValue<T = Record<string, unknown>>(
  value: unknown,
  row: GridRow<T>,
  column: ColumnDef<T>
): ValidationResult {
  if (!column.validators || column.validators.length === 0) {
    return { valid: true };
  }

  const fallback = `Invalid value for ${column.title}`;
  for (const validator of column.validators) {
    let res: ReturnType<typeof validator>;
    try {
      res = validator(value, row, column);
    } catch (err) {
      // A throwing validator must not take the grid down; surface it as an error on the cell.
      return { valid: false, message: err instanceof Error && err.message ? err.message : fallback, severity: 'error' };
    }
    if (res === true || res === undefined || res === null) continue;
    if (res === false) {
      return { valid: false, message: fallback, severity: 'error' };
    }
    if (typeof res === 'string') {
      return { valid: false, message: res || fallback, severity: 'error' };
    }
    if (!res.valid) {
      return {
        valid: false,
        message: res.message || fallback,
        severity: res.severity ?? 'error',
      };
    }
  }

  return { valid: true };
}

export function validateGridRows<T = Record<string, unknown>>(
  rows: GridRow<T>[],
  columns: ColumnDef<T>[],
  getValue: (row: GridRow<T>, col: ColumnDef<T>) => unknown
): Record<string, ValidationResult> {
  const errors: Record<string, ValidationResult> = {};
  for (const row of rows) {
    if (row.kind && row.kind !== 'data') continue;
    for (const col of columns) {
      if (!col.validators || col.validators.length === 0) continue;
      const val = getValue(row, col);
      const res = validateCellValue(val, row, col);
      if (!res.valid) {
        errors[validationCellKey(row.id, col.key)] = res;
      }
    }
  }
  return errors;
}

/**
 * Re-validates only the given rows and merges the result into a previous error map.
 * Every column of each changed row is re-run, so validators that read other fields of
 * the same row stay correct. The result equals a full `validateGridRows` run as long as
 * the other rows are unchanged and validators only look at their own row.
 */
export function revalidateGridRows<T = Record<string, unknown>>(
  previous: Record<string, ValidationResult>,
  changedRows: GridRow<T>[],
  columns: ColumnDef<T>[],
  getValue: (row: GridRow<T>, col: ColumnDef<T>) => unknown
): Record<string, ValidationResult> {
  const next = { ...previous };
  for (const row of changedRows) {
    for (const col of columns) delete next[validationCellKey(row.id, col.key)];
  }
  return Object.assign(next, validateGridRows(changedRows, columns, getValue));
}

export function moveAddress(
  current: CellAddress,
  dRow: number,
  dCol: number,
  rowCount: number,
  colCount: number
): CellAddress {
  const clamp = (v: number, count: number) => Math.max(0, Math.min(Math.max(0, count - 1), v));
  return {
    rowIndex: clamp(current.rowIndex + dRow, rowCount),
    colIndex: clamp(current.colIndex + dCol, colCount),
  };
}
