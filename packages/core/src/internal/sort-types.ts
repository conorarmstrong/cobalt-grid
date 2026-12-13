import type { GridRow } from '../types.js';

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

/** The runs of an alphanumeric key: digit runs as numbers, text in lower case */
type Chunk = number | string;

const alphanumericChunks = (v: unknown): Chunk[] => (str(v).match(CHUNK) ?? []).map((p) => (p.charCodeAt(0) >= 48 && p.charCodeAt(0) <= 57 ? Number(p) : p.toLowerCase()));

/** The order `alphanumeric` gives two keys made by `alphanumericChunks`. */
function compareChunks(x: Chunk[], y: Chunk[]): number {
  const n = Math.min(x.length, y.length);
  for (let i = 0; i < n; i++) {
    const p = x[i];
    const q = y[i];
    if (p === q) continue;
    const pd = typeof p === 'number';
    if (pd !== (typeof q === 'number')) return pd ? -1 : 1;
    return p < q ? -1 : 1;
  }
  return x.length === y.length ? 0 : x.length < y.length ? -1 : 1;
}

/**
 * The rank of each value in the `alphanumeric` order, equal values sharing a rank. Splits each value once, so sorting
 * a large list does not split it again at every comparison.
 */
export function alphanumericRanks(values: unknown[]): Float64Array {
  const keys = values.map(alphanumericChunks);
  const order = values.map((_, i) => i).sort((a, b) => compareChunks(keys[a], keys[b]));
  const ranks = new Float64Array(values.length);
  let rank = 0;
  for (let i = 0; i < order.length; i++) {
    if (i > 0 && compareChunks(keys[order[i - 1]], keys[order[i]]) !== 0) rank++;
    ranks[order[i]] = rank;
  }
  return ranks;
}

/** Whether a comparator is the built-in `alphanumeric`, which `alphanumericRanks` can stand in for. */
export const isAlphanumeric = (c: unknown): boolean => c === alphanumeric;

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
