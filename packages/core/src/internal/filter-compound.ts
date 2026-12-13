import type { ColumnFilter } from '../types.js';
import { compoundText } from './floating-text.js';

/** Words that join conditions typed in one box. Capitals only, so `Tom and Jerry` stays one text. */
const JOINER = /\s+(AND|OR)\s+/;

/**
 * Lets a floating filter box take `>10 AND <20` and `red OR blue`, and show such a filter as the text that made it.
 * The menus call this when they load. Not in the first load.
 */
export function installCompoundText(): void {
  compoundText.parse = (text, one) => {
    // A trailing AND or OR is a word still being typed
    const raw = text.replace(/\s+(AND|OR)$/, '');
    const pieces = raw.split(JOINER);
    // `a AND b OR c` has no single reading on one column, so it is left as text
    if (pieces.length < 2 || new Set(pieces.filter((_, i) => i % 2)).size !== 1) return raw === text ? undefined : one(raw);
    const parts: ColumnFilter[] = [];
    for (let i = 0; i < pieces.length; i += 2) {
      const f = one(pieces[i]);
      if (f) parts.push(f);
    }
    const [first, ...more] = parts;
    if (!first || more.length === 0) return first;
    return {
      ...first,
      extraConditions: more.map(({ operator, value, valueTo }) => (valueTo === undefined ? { operator, value } : { operator, value, valueTo })),
      extraLogic: pieces[1] as 'AND' | 'OR',
    };
  };
  compoundText.write = (filter, one) => {
    const parts = [filter, ...(filter.extraConditions ?? [])].map(one);
    return parts.every(Boolean) ? parts.join(` ${filter.extraLogic ?? 'AND'} `) : '';
  };
}
