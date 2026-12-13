/**
 * Text level tools for sheet-qualified references such as `Sheet1!A1` and
 * `'My Sheet'!A1:B2`. They work on formula text only, so the workbook can rewrite
 * and analyse formulas without depending on the formula parser.
 */

export interface SheetReference {
  /** Index of the first character of the whole reference */
  start: number;
  /** Index after the last character of the whole reference */
  end: number;
  /** Sheet name as written (unquoted), or undefined for a reference on the same sheet */
  sheet: string | undefined;
  /** Index after the `!` that ends the sheet prefix. Equal to `start` with no prefix. */
  prefixEnd: number;
  /** First cell, for example `$A$1`. A column (`A`) or row (`1`) for a whole column or row. */
  from: string;
  /** Second cell of a range, if any */
  to: string | undefined;
}

// A string literal is matched first so that text inside quotes is never read as a reference.
const REF_RE =
  /"(?:[^"]|"")*"|(?<![A-Za-z0-9_.$'])(?:(?:'((?:[^']|'')+)'|([A-Za-z_][A-Za-z0-9_.]*))!(?!=))?(?:(\$?[A-Za-z]{1,3}):(\$?[A-Za-z]{1,3})|(\$?\d+):(\$?\d+)|(\$?[A-Za-z]{1,3}\$?\d+)(?::(\$?[A-Za-z]{1,3}\$?\d+))?)(?![A-Za-z0-9_.]|\s*\()|(?<![A-Za-z0-9_.$'])(?:'((?:[^']|'')+)'|([A-Za-z_][A-Za-z0-9_.]*))!(\[\$?[^|\]]*\|\$?[^\]]*\])(?::(\[\$?[^|\]]*\|\$?[^\]]*\]))?/g;

/** Every cell or range reference in a formula, with or without a sheet prefix */
export function scanReferences(formula: string): SheetReference[] {
  const out: SheetReference[] = [];
  if (typeof formula !== 'string' || !formula.startsWith('=')) return out;
  const re = new RegExp(REF_RE.source, 'g');
  let m: RegExpExecArray | null;
  while ((m = re.exec(formula)) !== null) {
    const from = m[3] ?? m[5] ?? m[7] ?? m[11];
    if (from === undefined) continue; // a string literal
    // A reference bound to row and column keys carries its sheet in groups 9 and 10
    const quoted = m[1] ?? m[9];
    const bare = m[2] ?? m[10];
    const sheet = quoted !== undefined ? quoted.replace(/''/g, "'") : bare;
    const prefixLen = quoted !== undefined ? quoted.length + 3 : bare !== undefined ? bare.length + 1 : 0;
    out.push({
      start: m.index,
      end: m.index + m[0].length,
      sheet,
      prefixEnd: m.index + prefixLen,
      from,
      to: m[4] ?? m[6] ?? m[8] ?? m[12],
    });
  }
  return out;
}

/** Key used to compare sheet names. Excel ignores case. */
export function sheetNameKey(name: string): string {
  return name.toLowerCase();
}

/** Names of the sheets a formula refers to by prefix, as written */
export function referencedSheetNames(formula: string): string[] {
  if (typeof formula !== 'string' || formula.length < 4 || !formula.startsWith('=') || !formula.includes('!')) {
    return [];
  }
  const names = new Set<string>();
  for (const r of scanReferences(formula)) if (r.sheet !== undefined) names.add(r.sheet);
  return Array.from(names);
}

const BARE_NAME_RE = /^[A-Za-z_][A-Za-z0-9_.]*$/;
const CELL_LIKE_RE = /^[A-Za-z]{1,3}\d+$/;

/** Writes a sheet name the way a formula needs it: bare when safe, otherwise in single quotes */
export function quoteSheetName(name: string): string {
  const upper = name.toUpperCase();
  if (BARE_NAME_RE.test(name) && !CELL_LIKE_RE.test(name) && upper !== 'TRUE' && upper !== 'FALSE') {
    return name;
  }
  return `'${name.replace(/'/g, "''")}'`;
}

/**
 * Rewrites the sheet prefix of every reference. `fn` gets the sheet name as written and
 * returns a new name, `null` to turn the whole reference into `#REF!`, or `undefined`
 * to leave it alone.
 */
export function rewriteSheetReferences(
  formula: string,
  fn: (sheet: string) => string | null | undefined
): string {
  if (typeof formula !== 'string' || !formula.includes('!') || !formula.startsWith('=')) return formula;
  let out = '';
  let last = 0;
  for (const ref of scanReferences(formula)) {
    if (ref.sheet === undefined) continue;
    const next = fn(ref.sheet);
    if (next === undefined) continue;
    out += formula.slice(last, ref.start);
    out += next === null ? '#REF!' : quoteSheetName(next) + '!' + formula.slice(ref.prefixEnd, ref.end);
    last = ref.end;
  }
  return last === 0 ? formula : out + formula.slice(last);
}
