// The ranked form of the `alphanumeric` sort type. It loads the first time that sort type is used.

const CHUNK = /(\d+)|(\D+)/g;

/** The runs of an alphanumeric key: digit runs as numbers, text in lower case */
type Chunk = number | string;

const alphanumericChunks = (v: unknown): Chunk[] =>
  (String(v instanceof Date ? v.getTime() : v).match(CHUNK) ?? []).map((p) =>
    p.charCodeAt(0) >= 48 && p.charCodeAt(0) <= 57 ? Number(p) : p.toLowerCase()
  );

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
