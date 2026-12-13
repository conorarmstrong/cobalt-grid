import type { GridRow } from '../types.js';
import { createLazyPart, type LazyPart } from './lazy-parts.js';

/** A named way to compare two cell values. Blank values are placed before it is called. */
export type SortTypeComparator<T = Record<string, unknown>> = (
  a: unknown,
  b: unknown,
  rowA: GridRow<T>,
  rowB: GridRow<T>,
  context?: unknown
) => number;

const str = (v: unknown): string => (v instanceof Date ? String(v.getTime()) : String(v));

const caseInsensitive: SortTypeComparator = (a, b) => {
  const x = str(a).toLowerCase();
  const y = str(b).toLowerCase();
  return x < y ? -1 : x > y ? 1 : 0;
};

const CHUNK = /(\d+)|(\D+)/g;

/** Splits into runs of digits and runs of other text. Digit runs compare as numbers, text compares without case. */
const alphanumeric: SortTypeComparator = (a, b) => {
  const x = str(a).match(CHUNK) ?? [];
  const y = str(b).match(CHUNK) ?? [];
  const n = Math.min(x.length, y.length);
  for (let i = 0; i < n; i++) {
    const p = x[i];
    const q = y[i];
    const pd = p.charCodeAt(0) >= 48 && p.charCodeAt(0) <= 57;
    const qd = q.charCodeAt(0) >= 48 && q.charCodeAt(0) <= 57;
    if (pd && qd) {
      const d = Number(p) - Number(q);
      if (d) return d < 0 ? -1 : 1;
    } else if (pd !== qd) {
      return pd ? -1 : 1;
    } else {
      const pl = p.toLowerCase();
      const ql = q.toLowerCase();
      if (pl !== ql) return pl < ql ? -1 : 1;
    }
  }
  return x.length === y.length ? 0 : x.length < y.length ? -1 : 1;
};

/** The faster way to sort `alphanumeric`: ranks over the distinct values. It loads on first use, and until then the comparator above sorts. */
export interface AlphanumericRankPart {
  alphanumericRanks(values: unknown[]): Float64Array;
}
const rankPart: LazyPart<AlphanumericRankPart> = createLazyPart('alphanumericRanks', () => import('../alphanumeric-ranks.js'));
(alphanumeric as { rankPart?: LazyPart<AlphanumericRankPart> }).rankPart = rankPart;

const BUILT_IN: Readonly<Record<string, SortTypeComparator | null>> = { natural: null, caseInsensitive, alphanumeric };

/** The comparator of a built-in sort type, null for the default order and undefined for a name that is not built in. */
export function builtInSortType(name: string): SortTypeComparator | null | undefined {
  return Object.prototype.hasOwnProperty.call(BUILT_IN, name) ? BUILT_IN[name] : undefined;
}

/** The comparator a column's `sortType` names, looking at your own types first. Null means the default order. */
export function resolveSortType<T>(
  name: string | undefined,
  custom: Readonly<Record<string, SortTypeComparator<T>>> | undefined
): SortTypeComparator<T> | null {
  if (!name) return null;
  if (custom && Object.prototype.hasOwnProperty.call(custom, name) && typeof custom[name] === 'function') return custom[name];
  return (builtInSortType(name) as SortTypeComparator<T> | null | undefined) ?? null;
}

/** Looks a sort type up by name. Null or undefined sorts in the default order. */
export type SortTypeLookup<T> = (name: string) => SortTypeComparator<T> | null | undefined;
