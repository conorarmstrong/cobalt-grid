import type { ColumnDef, IsBlankFn, QuickSearchOptions, RelativeDate } from './types.js';

/** What a filter reads from the grid besides its own settings. */
export interface FilterEnv {
  /** Treat `e` and `é` as the same letter. */
  ignoreAccents?: boolean;
  /** The moment `relative` conditions count from. Default is the time the filter is built. */
  now?: Date;
  /** Decides whether a cell value counts as blank. Default treats `null`, `undefined` and `''` as blank. */
  isBlank?: IsBlankFn;
}

/** Default blank check: `null`, `undefined` and `''` count as blank. */
export function defaultIsBlank(value: unknown): boolean {
  return value === null || value === undefined || value === '';
}

/** Resolves the blank predicate for a column: column `isBlank`, then `filterParams.isBlank`, then `env.isBlank`, then default. */
export function resolveIsBlank<T>(column: ColumnDef<T> | undefined, env?: FilterEnv): IsBlankFn {
  return column?.isBlank ?? column?.filterParams?.isBlank ?? env?.isBlank ?? defaultIsBlank;
}

const PLAIN_INTEGER = /^[+-]?\d+$/;

/**
 * Parses a `bigint`, a finite integer `number`, or a plain integer string (`+`/`-` and digits) as an exact `bigint`.
 * Returns `null` for non-integers, fractional strings, or non-numeric values.
 */
export function parseExactBigInt(value: unknown): bigint | null {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number') return Number.isInteger(value) ? BigInt(value) : null;
  if (typeof value !== 'string') return null;
  const s = value.trim();
  return PLAIN_INTEGER.test(s) ? BigInt(s) : null;
}

const MAX_SAFE_BIGINT = BigInt(Number.MAX_SAFE_INTEGER);
const MIN_SAFE_BIGINT = BigInt(Number.MIN_SAFE_INTEGER);

/** True when a `bigint` is within IEEE-754 safe integer bounds (`[-2^53 + 1, 2^53 - 1]`). */
export function isSafeIntegerBigInt(value: bigint): boolean {
  return value >= MIN_SAFE_BIGINT && value <= MAX_SAFE_BIGINT;
}

/**
 * Exact ordering of a `bigint` against a `number`, without rounding the `bigint`.
 * Returns `-1` if `a < b`, `0` if `a === b`, `1` if `a > b`, or `null` if `b` is `NaN`.
 */
export function compareBigIntToNumber(a: bigint, b: number): -1 | 0 | 1 | null {
  if (Number.isNaN(b)) return null;
  if (!Number.isFinite(b)) return b > 0 ? -1 : 1;
  if (Number.isInteger(b)) {
    const bb = BigInt(b);
    return a < bb ? -1 : a > bb ? 1 : 0;
  }
  const floor = BigInt(Math.floor(b));
  return a <= floor ? -1 : 1;
}

/**
 * Exact ordering of two numeric values (`bigint` or `number`).
 * Returns `-1`, `0`, `1`, or `null` if either value is `NaN`.
 */
export function compareNumericValues(a: bigint | number, b: bigint | number): -1 | 0 | 1 | null {
  if (typeof a === 'bigint') {
    if (typeof b === 'bigint') return a < b ? -1 : a > b ? 1 : 0;
    return compareBigIntToNumber(a, b);
  }
  if (typeof b === 'bigint') {
    const cmp = compareBigIntToNumber(b, a);
    return cmp === null ? null : (cmp === 0 ? 0 : cmp === -1 ? 1 : -1);
  }
  if (Number.isNaN(a) || Number.isNaN(b)) return null;
  return a < b ? -1 : a > b ? 1 : 0;
}

const MARKS = /[̀-ͯ]/g;

/** Removes accents: `é` becomes `e`. Letters with no accent, such as `ø` and `ß`, stay as they are. */
export function foldAccents(text: string): string {
  // ASCII has nothing to fold, and most cells are ASCII
  if (/^[\u0000-\u007f]*$/.test(text)) return text;
  return text.normalize('NFD').replace(MARKS, '');
}

/** The search words of a quick search, as the options read them. */
export interface SearchTerms {
  include: string[];
  exclude: string[];
  any: boolean;
}

/**
 * Splits quick search text into words to find and words to leave out. `text` is already folded.
 * Without options it is every whitespace-separated word, all of which must match.
 */
export function parseSearchTerms(text: string, options?: QuickSearchOptions): SearchTerms {
  const include: string[] = [];
  const exclude: string[] = [];
  const phrases = options?.phrases === true;
  const minus = options?.exclude === true;
  for (let tok of text.match(phrases ? /-?"[^"]*"?|\S+/g : /\S+/g) ?? []) {
    const negated = minus && tok.length > 1 && tok.startsWith('-');
    if (negated) tok = tok.slice(1);
    if (phrases && tok.startsWith('"')) tok = tok.replace(/^"/, '').replace(/"$/, '');
    tok = tok.trim();
    if (tok) (negated ? exclude : include).push(tok);
  }
  return { include, exclude, any: options?.match === 'any' };
}

/** True when the row's folded text passes the terms. */
export function matchesTerms(text: string, terms: SearchTerms): boolean {
  for (const w of terms.exclude) if (text.includes(w)) return false;
  const inc = terms.include;
  if (inc.length === 0) return true;
  if (terms.any) {
    for (const w of inc) if (text.includes(w)) return true;
    return false;
  }
  for (const w of inc) if (!text.includes(w)) return false;
  return true;
}

const pad = (n: number) => (n < 10 ? `0${n}` : String(n));
const iso = (d: Date) => `${String(d.getFullYear()).padStart(4, '0')}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export const RELATIVE_DATES: readonly RelativeDate[] = [
  'today', 'yesterday', 'tomorrow',
  'thisWeek', 'lastWeek', 'nextWeek',
  'thisMonth', 'lastMonth', 'nextMonth',
  'thisQuarter', 'lastQuarter', 'nextQuarter',
  'thisYear', 'lastYear', 'nextYear',
  'last7Days', 'last30Days', 'next7Days', 'next30Days',
];

/** True for a name `relativeDateRange` knows. */
export function isRelativeDate(v: unknown): v is RelativeDate {
  return typeof v === 'string' && (RELATIVE_DATES as readonly string[]).includes(v);
}

/**
 * The first and last day, as `yyyy-mm-dd`, that a relative date names, counted from `now` in local
 * time. Null for a name it does not know. A week starts on `weekStartsOn`, 0 for Sunday. Default Monday.
 */
export function relativeDateRange(name: unknown, now: Date = new Date(), weekStartsOn = 1): [string, string] | null {
  if (!isRelativeDate(name)) return null;
  const y = now.getFullYear();
  const mo = now.getMonth();
  const d = now.getDate();
  const day = (offset: number) => new Date(y, mo, d + offset);
  const span = (a: Date, b: Date): [string, string] => [iso(a), iso(b)];
  switch (name) {
    case 'today': return span(day(0), day(0));
    case 'yesterday': return span(day(-1), day(-1));
    case 'tomorrow': return span(day(1), day(1));
    case 'last7Days': return span(day(-6), day(0));
    case 'last30Days': return span(day(-29), day(0));
    case 'next7Days': return span(day(0), day(6));
    case 'next30Days': return span(day(0), day(29));
    default:
  }
  const shift = name.startsWith('last') ? -1 : name.startsWith('next') ? 1 : 0;
  const unit = name.replace(/^(this|last|next)/, '');
  if (unit === 'Week') {
    const back = (now.getDay() - weekStartsOn + 7) % 7;
    return span(day(-back + shift * 7), day(-back + shift * 7 + 6));
  }
  if (unit === 'Month') return span(new Date(y, mo + shift, 1), new Date(y, mo + shift + 1, 0));
  if (unit === 'Quarter') {
    const q = Math.floor(mo / 3) + shift;
    return span(new Date(y, q * 3, 1), new Date(y, q * 3 + 3, 0));
  }
  return span(new Date(y + shift, 0, 1), new Date(y + shift, 11, 31));
}
