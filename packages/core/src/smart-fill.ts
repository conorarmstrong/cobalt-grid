import { toWallClockMs } from './dates.js';
import { shiftFormulaReferences } from './formula-ref-shift.js';
import { roundFloat } from './internal/round.js';
import { normalizeRange } from './spreadsheet-engine.js';
import type { CellRange } from './types.js';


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

function buildSeries(values: unknown[], formulas = true): SeriesFn {
  if (!formulas && values.some((v) => typeof v === 'string' && v.startsWith('='))) return cyclic(values);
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
  rule?: (pos: number, index: number) => unknown,
  formulas: (pos: number) => boolean = () => true,
  sourceFormulas = true
): Array<{ pos: number; value: unknown }> {
  const series = buildSeries(values, sourceFormulas);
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
    if (formulas(pos) && typeof base === 'string' && base.startsWith('=')) {
      out.push({ pos, value: shift(base, pos - (srcStart + idx)) });
    } else {
      out.push({ pos, value: series(k) });
    }
  }
  return out;
}

export interface SmartFillOptions {
  /**
   * Whether formulas are on for a column index. A string starting with `=` in a column where this
   * returns false is literal text: it is copied, never shifted. Defaults to true for every column.
   */
  isFormulaColumn?: (colIndex: number) => boolean;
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
  rule?: FillRule,
  options?: SmartFillOptions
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
        shiftFormulaReferences(f, d, 0), byRule, () => options?.isFormulaColumn?.(col) ?? true, options?.isFormulaColumn?.(col) ?? true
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
    let srcFormulas = true;
    for (let c = src.minCol; c <= src.maxCol; c++) {
      if (options?.isFormulaColumn && !options.isFormulaColumn(c)) srcFormulas = false;
    }
    for (let row = src.minRow; row <= src.maxRow; row++) {
      const series: unknown[] = [];
      for (let c = src.minCol; c <= src.maxCol; c++) series.push(getValue(row, c));
      const byRule = rule
        ? (pos: number, index: number) => rule({ rowIndex: row, colIndex: pos, direction: pos < src.minCol ? 'left' : 'right', index, values: series })
        : undefined;
      for (const { pos, value } of fillLine(series, src.minCol, targets, (f, d) =>
        shiftFormulaReferences(f, 0, d), byRule, (c) => options?.isFormulaColumn?.(c) ?? true,
        srcFormulas
      )) {
        results.push({ rowIndex: row, colIndex: pos, value });
      }
    }
  }

  return results;
}

