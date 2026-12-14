// Cell values: type checks, equality, case folding and text form.
// Rules come from "Column types and cell values" in docs/PROTOCOL.md.

export const MAX_INT = 9007199254740991;

export function isScalar(v) {
  return (
    v === null ||
    typeof v === 'string' ||
    typeof v === 'boolean' ||
    (typeof v === 'number' && Number.isFinite(v))
  );
}

export function isProtocolInt(v) {
  return Number.isSafeInteger(v) && v >= 0 && v <= MAX_INT;
}

export function isRealDate(v) {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const [y, m, d] = v.split('-').map(Number);
  if (m < 1 || m > 12 || d < 1) return false;
  const t = new Date(Date.UTC(y, m - 1, d));
  // Date.UTC maps years 0 to 99 onto 1900 to 1999, so set the year explicitly.
  t.setUTCFullYear(y);
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

/** Does a JSON value have the right JSON type for a column type. Null is not checked here. */
export function matchesType(type, v) {
  switch (type) {
    case 'text':
      return typeof v === 'string';
    case 'number':
      return typeof v === 'number' && Number.isFinite(v);
    case 'boolean':
      return typeof v === 'boolean';
    case 'date':
      return isRealDate(v);
    default:
      return false;
  }
}

/** Fold A to Z to a to z only. It matches SQLite's lower(), so SQL and JS agree. */
export function foldAscii(s) {
  return s.replace(/[A-Z]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 32));
}

/** A cell is empty when null, or an empty string in a text column. */
export function isEmpty(type, v) {
  return v === null || v === undefined || (type === 'text' && v === '');
}

/** Protocol equality: same JSON type and value, or both null. */
export function valuesEqual(a, b) {
  if (a === null || a === undefined) return b === null || b === undefined;
  if (b === null || b === undefined) return false;
  return typeof a === typeof b && a === b;
}

/** Shortest round-trip decimal form of a finite number, never with an exponent. */
export function numberText(n) {
  if (Object.is(n, -0)) return '0';
  const s = String(n);
  const m = /^(-?)(\d)(?:\.(\d+))?e([+-]\d+)$/.exec(s);
  if (!m) return s;
  const [, sign, lead, frac = '', expStr] = m;
  const exp = Number(expStr);
  const digits = lead + frac;
  if (exp >= 0) {
    const pointAt = 1 + exp;
    return sign + (digits.length <= pointAt ? digits + '0'.repeat(pointAt - digits.length) : digits.slice(0, pointAt) + '.' + digits.slice(pointAt));
  }
  return sign + '0.' + '0'.repeat(-exp - 1) + digits;
}

/** Number of Unicode code points. */
export function charLength(s) {
  let n = 0;
  for (const _ of s) n += 1;
  return n;
}

/** Order two strings by Unicode code point, as UTF-8 bytes in SQL do. A plain `<` compares UTF-16 code units. */
export function cmpCodePoints(a, b) {
  if (a === b) return 0;
  const n = Math.min(a.length, b.length);
  // A surrogate (a character above U+FFFF) sorts after U+E000 to U+FFFF
  const fix = (c) => (c >= 0xd800 && c <= 0xdfff ? c + 0x2000 : c >= 0xe000 ? c - 0x800 : c);
  for (let i = 0; i < n; i += 1) {
    const x = a.charCodeAt(i);
    const y = b.charCodeAt(i);
    if (x !== y) return fix(x) < fix(y) ? -1 : 1;
  }
  return a.length < b.length ? -1 : 1;
}
