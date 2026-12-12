/**
 * A regex filter runs on every row on the main thread, so a pattern that backtracks without
 * limit freezes the page. This is a conservative check made before a pattern is compiled.
 * It is not a proof of safety. It refuses a pattern that:
 *
 * - is longer than MAX_REGEX_LENGTH characters;
 * - repeats a group (with `*`, `+` or `{n,m}` where m is above 1) that itself holds a quantifier
 *   (`*`, `+`, `?` or `{...}`) or a quantified group, as in `(a+)+`, `(a*)*` or `(a?){30}`;
 * - repeats a group with alternatives unless every alternative starts with a different plain
 *   literal character, as in `(a|aa)+`. A first atom that is a class, escape, dot, group, anchor,
 *   empty or quantified counts as overlapping, so `(\d|a)*` is refused;
 * - has more than MAX_UNBOUNDED_QUANTIFIERS open-ended quantifiers (`*`, `+`, `{n,}`) in all,
 *   because `a*a*a*a*b` takes polynomial time of a high degree.
 *
 * It does not look at back references or at how classes overlap, so a slow pattern such as
 * `\w*\d*x` may still pass. The text each row is tested on is also cut to MAX_REGEX_TEXT.
 */
export const MAX_REGEX_LENGTH = 200;
export const MAX_REGEX_TEXT = 500;
const MAX_UNBOUNDED_QUANTIFIERS = 3;

export type RegexRefusal = 'regexTooLong' | 'regexUnsafe';

interface Frame {
  /** A quantifier sits inside this group */
  quant: boolean;
  hasAlt: boolean;
  /** This group, or one nested in it, has alternatives that can overlap */
  overlap: boolean;
  /** The next atom opens an alternative */
  altStart: boolean;
  /** First atom of each alternative: a lower-cased literal, or null when it is not a plain literal */
  firsts: Array<string | null>;
}

const frame = (): Frame => ({ quant: false, hasAlt: false, overlap: false, altStart: true, firsts: [] });

interface Quant {
  /** Length of the quantifier text, with a lazy `?` */
  length: number;
  /** Can repeat more than once */
  repeats: boolean;
  unbounded: boolean;
  /** Can match zero times */
  optional: boolean;
}

function readQuantifier(p: string, i: number): Quant | null {
  const c = p[i];
  let q: Quant | null = null;
  if (c === '*') q = { length: 1, repeats: true, unbounded: true, optional: true };
  else if (c === '+') q = { length: 1, repeats: true, unbounded: true, optional: false };
  else if (c === '?') q = { length: 1, repeats: false, unbounded: false, optional: true };
  else if (c === '{') {
    const m = /^\{(\d+)(?:(,)(\d*))?\}/.exec(p.slice(i, i + 24));
    if (m) {
      const min = Number(m[1]);
      const max = m[2] ? (m[3] === '' ? Infinity : Number(m[3])) : min;
      q = { length: m[0].length, repeats: max > 1, unbounded: max === Infinity, optional: min === 0 };
    }
  }
  if (q && p[i + q.length] === '?') q.length++;
  return q;
}

/** Why a pattern is refused, or null when it may run. A pattern that is not valid is not looked at. */
export function regexRefusal(pattern: string): RegexRefusal | null {
  if (pattern.length > MAX_REGEX_LENGTH) return 'regexTooLong';
  const stack: Frame[] = [frame()];
  let unbounded = 0;
  let i = 0;

  /** An atom was read at `i`, ending at `end`. Applies what follows it. Returns where to go on. */
  const atom = (end: number, literal: string | null, group: Frame | null): number | null => {
    const top = stack[stack.length - 1];
    const q = readQuantifier(pattern, end);
    if (group?.hasAlt) {
      const keys = group.firsts;
      if (keys.some((k) => k === null) || new Set(keys).size !== keys.length) group.overlap = true;
    }
    if (top.altStart) {
      top.firsts.push(q || literal === null ? null : literal.toLowerCase());
      top.altStart = false;
    }
    if (q) {
      top.quant = true;
      if (q.unbounded && ++unbounded > MAX_UNBOUNDED_QUANTIFIERS) return null;
      if (group && q.repeats && (group.quant || group.overlap)) return null;
    }
    if (group?.overlap) top.overlap = true;
    if (group?.quant) top.quant = true;
    return end + (q ? q.length : 0);
  };

  while (i < pattern.length) {
    const c = pattern[i];
    let next: number | null;
    if (c === '\\') {
      next = atom(i + 2, null, null);
    } else if (c === '[') {
      let j = i + 1;
      while (j < pattern.length && pattern[j] !== ']') j += pattern[j] === '\\' ? 2 : 1;
      next = atom(j + 1, null, null);
    } else if (c === '(') {
      let j = i + 1;
      if (pattern[j] === '?') {
        j++;
        if (pattern[j] === '<' && pattern[j + 1] !== '=' && pattern[j + 1] !== '!') {
          while (j < pattern.length && pattern[j] !== '>') j++;
          j++;
        } else if (pattern[j] === '<') j += 2;
        else j++;
      }
      stack.push(frame());
      i = j;
      continue;
    } else if (c === ')' && stack.length > 1) {
      const g = stack.pop() as Frame;
      if (g.altStart && g.hasAlt) g.firsts.push(null);
      next = atom(i + 1, null, g);
    } else if (c === '|') {
      const top = stack[stack.length - 1];
      if (top.altStart) top.firsts.push(null);
      top.hasAlt = true;
      top.altStart = true;
      i++;
      continue;
    } else if (c === '.' || c === '^' || c === '$') {
      next = atom(i + 1, null, null);
    } else if (c === '*' || c === '+' || c === '?') {
      // A quantifier with nothing before it is not valid, and the compiler reports it
      i++;
      continue;
    } else {
      next = atom(i + 1, c, null);
    }
    if (next === null) return 'regexUnsafe';
    i = next;
  }
  return null;
}
