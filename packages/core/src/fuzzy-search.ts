// What `fuzzyPart` in `internal/lazy-parts.ts` loads: quick search that tolerates typos.
// A word matches where the row text holds it with a few letters wrong, missing or added (edit distance),
// found with the bit-parallel Wu-Manber search, which takes one pass over the text whatever the word.
import type { SearchTerms } from './filter-match.js';

/** Longest word the bit-parallel search takes. A longer one has to match exactly. */
const MAX_WORD = 30;

/** How many typos a word of this length may hold, when the options do not say. */
export function defaultTypos(length: number): number {
  return length < 4 ? 0 : length < 8 ? 1 : 2;
}

/** A test of one word: true when the text holds it with at most `typos` letters wrong, missing or added. */
function wordTest(word: string, typos: number): (text: string) => boolean {
  const m = word.length;
  if (typos <= 0 || m > MAX_WORD) return (text) => text.includes(word);
  const k = Math.min(typos, m - 1);
  const masks = new Map<number, number>();
  for (let i = 0; i < m; i++) masks.set(word.charCodeAt(i), (masks.get(word.charCodeAt(i)) ?? 0) | (1 << i));
  const hit = 1 << (m - 1);
  const state = new Int32Array(k + 1);
  return (text) => {
    // The common case, and quick
    if (text.includes(word)) return true;
    for (let d = 0; d <= k; d++) state[d] = (1 << d) - 1;
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i);
      // The mark between two cells: a word does not run across it
      if (c === 1) {
        for (let d = 0; d <= k; d++) state[d] = (1 << d) - 1;
        continue;
      }
      const mask = masks.get(c) ?? 0;
      let before = state[0];
      let now = ((before << 1) | 1) & mask;
      state[0] = now;
      for (let d = 1; d <= k; d++) {
        const old = state[d];
        // Same letter, or a wrong one, or an extra one in the text, or one missing from it
        now = (((old << 1) | 1) & mask) | ((before << 1) | 1) | before | ((now << 1) | 1);
        before = old;
        state[d] = now;
      }
      if (now & hit) return true;
    }
    return false;
  };
}

/**
 * A test of a row's folded text against quick search words, where each word may hold typos.
 * Words to leave out still have to be there exactly. `typos` fixes the most a word may hold. Without it a word of
 * under 4 letters holds none, under 8 holds 1 and longer holds 2.
 */
export function fuzzyMatcher(terms: SearchTerms, typos?: number): (text: string) => boolean {
  const include = terms.include.map((w) => wordTest(w, typos ?? defaultTypos(w.length)));
  const exclude = terms.exclude;
  return (text) => {
    for (const w of exclude) if (text.includes(w)) return false;
    if (include.length === 0) return true;
    if (terms.any) {
      for (const t of include) if (t(text)) return true;
      return false;
    }
    for (const t of include) if (!t(text)) return false;
    return true;
  };
}
