import { isFormulaError } from '../formula-error.js';
import { colIndexToLetter, colLetterToIndex } from '../formula-refs.js';

// Reading a formula while it is typed: which cells it names, whether a click may add one, and what
// the caret is inside. Text only. It never loads the evaluator.

/** How many colours the references of a formula cycle through */
export const FORMULA_REF_COLOURS = 6;

/** A cell or range named in a formula being edited. Rows and columns are zero based, in the current view. */
export interface EditRef {
  start: number;
  end: number;
  r0: number;
  c0: number;
  r1: number;
  c1: number;
  /** 0 to 5. The same cells always get the same colour. */
  colour: number;
}

const WHOLE = 9007199254740991;
const CELL = '\\$?[A-Za-z]{1,3}\\$?\\d+';
// Made on first use, so a page that never edits a formula does not run it
let editRe: RegExp | undefined;
const editRegex = (): RegExp =>
  (editRe ??= new RegExp(
  [
    String.raw`"(?:[^"]|"")*"`,
    String.raw`#[A-Za-z0-9/!?]+`,
    // another sheet: skipped whole
    String.raw`(?:'(?:[^']|'')+'|[A-Za-z_][A-Za-z0-9_.]*)!(?!=)(?:${CELL}(?::${CELL})?|\$?[A-Za-z]{1,3}:\$?[A-Za-z]{1,3})`,
    String.raw`\[[^\]]*\]`,
    // groups 1 and 2: whole columns
    String.raw`\$?([A-Za-z]{1,3}):\$?([A-Za-z]{1,3})(?![A-Za-z0-9_.(])`,
    String.raw`\d+(?:\.\d*)?(?:[eE][+-]?\d+)?`,
    // groups 3 to 6: a cell, then an optional second one
    String.raw`\$?([A-Za-z]{1,3})\$?(\d+)(?![A-Za-z0-9_.(]|!(?!=))(?::\$?([A-Za-z]{1,3})\$?(\d+)(?![A-Za-z0-9_.(]))?`,
    String.raw`[A-Za-z_][A-Za-z0-9_.]*`,
  ].join('|'),
  'g'
  ));

/** The cells a formula names, in the order they appear. Text that does not start with `=` names none. */
export function findEditRefs(text: string): EditRef[] {
  const out: EditRef[] = [];
  if (!text.startsWith('=')) return out;
  const seen = new Map<string, number>();
  for (const m of text.matchAll(editRegex())) {
    let r0: number, c0: number, r1: number, c1: number;
    if (m[1] !== undefined) {
      r0 = 0;
      r1 = WHOLE;
      c0 = colLetterToIndex(m[1]);
      c1 = colLetterToIndex(m[2]);
    } else if (m[3] !== undefined) {
      r0 = parseInt(m[4], 10) - 1;
      c0 = colLetterToIndex(m[3]);
      r1 = m[6] !== undefined ? parseInt(m[6], 10) - 1 : r0;
      c1 = m[5] !== undefined ? colLetterToIndex(m[5]) : c0;
      if (r0 < 0 || r1 < 0) continue;
    } else continue;
    const a = { r0: Math.min(r0, r1), r1: Math.max(r0, r1), c0: Math.min(c0, c1), c1: Math.max(c0, c1) };
    const id = `${a.r0}:${a.c0}:${a.r1}:${a.c1}`;
    let colour = seen.get(id);
    if (colour === undefined) {
      colour = seen.size % FORMULA_REF_COLOURS;
      seen.set(id, colour);
    }
    const start = m.index ?? 0;
    out.push({ start, end: start + m[0].length, ...a, colour });
  }
  return out;
}

/** The text of a cell or range in A1 form. Corners can come in any order. */
export function editRefText(r0: number, c0: number, r1 = r0, c1 = c0): string {
  const a = `${colIndexToLetter(Math.min(c0, c1))}${Math.min(r0, r1) + 1}`;
  if (r0 === r1 && c0 === c1) return a;
  return `${a}:${colIndexToLetter(Math.max(c0, c1))}${Math.max(r0, r1) + 1}`;
}

function insideString(text: string, at: number): boolean {
  let open = false;
  for (let i = 0; i < at && i < text.length; i++) if (text[i] === '"') open = !open;
  return open;
}

const OPENERS = '=(,;+-*/^&<>%';

/**
 * Where a clicked cell may go in the formula. It goes in when the caret follows an operator, an
 * opening bracket or a comma, or when the selection is a reference already put there by a click.
 * Returns the span to replace, or null when a click should leave the editor.
 */
export function pointSlot(text: string, start: number, end: number): { start: number; end: number } | null {
  if (!text.startsWith('=') || insideString(text, start)) return null;
  if (start !== end) {
    const hit = findEditRefs(text).find((r) => r.start === start && r.end === end);
    return hit ? { start, end } : null;
  }
  let i = start - 1;
  while (i >= 1 && text[i] === ' ') i--;
  if (i < 0) return null;
  if (OPENERS.includes(text[i])) return { start, end };
  const hit = findEditRefs(text).find((r) => r.end === start);
  return hit ? { start: hit.start, end: hit.end } : null;
}

/** Puts `ref` where `pointSlot` said, and leaves it selected so the next click or drag replaces it. */
export function pointInto(text: string, slot: { start: number; end: number }, ref: string): { text: string; start: number; end: number } {
  return { text: text.slice(0, slot.start) + ref + text.slice(slot.end), start: slot.start, end: slot.start + ref.length };
}

/** What the caret is inside: the name being typed, and the function it sits in with the argument it is on. */
export interface CallContext {
  /** The letters just before the caret that could begin a function name, or '' */
  prefix: string;
  /** Where that name starts */
  prefixStart: number;
  /** The innermost function the caret is inside, upper case, or null */
  fn: string | null;
  /** Zero based position of the argument the caret is in */
  arg: number;
}

export function callContext(text: string, caret: number): CallContext {
  const none: CallContext = { prefix: '', prefixStart: caret, fn: null, arg: 0 };
  if (!text.startsWith('=') || insideString(text, caret)) return none;
  const before = text.slice(0, caret);
  const word = /([A-Za-z_][A-Za-z0-9_.]*)$/.exec(before);
  // Letters that follow a digit or a $ belong to a number or a reference
  let prefix = '';
  let prefixStart = caret;
  if (word) {
    const prior = before[word.index - 1];
    if ((!prior || !/[0-9$.!'\]]/.test(prior)) && !/^[A-Za-z]{1,3}\d+[A-Za-z]/.test(word[1])) {
      prefix = word[1];
      prefixStart = word.index;
    }
  }
  const stack: Array<{ fn: string | null; arg: number }> = [];
  let inString = false;
  for (let i = 0; i < before.length; i++) {
    const ch = before[i];
    if (ch === '"') inString = !inString;
    if (inString) continue;
    if (ch === '(') {
      const name = /([A-Za-z_][A-Za-z0-9_.]*)\s*$/.exec(before.slice(0, i));
      stack.push({ fn: name ? name[1].toUpperCase() : null, arg: 0 });
    } else if (ch === ')') stack.pop();
    else if ((ch === ',' || ch === ';') && stack.length) stack[stack.length - 1].arg++;
  }
  const top = stack[stack.length - 1];
  return { prefix, prefixStart, fn: top?.fn ?? null, arg: top?.arg ?? 0 };
}

/** Up to `limit` names that start with `prefix`, ignoring case, in order. Nothing for an empty prefix. */
export function suggestNames(prefix: string, names: readonly string[], limit = 8): string[] {
  if (!prefix) return [];
  const p = prefix.toUpperCase();
  const out: string[] = [];
  for (const n of names) {
    if (n.length > prefix.length && n.toUpperCase().startsWith(p)) {
      out.push(n);
      if (out.length >= limit) break;
    }
  }
  return out;
}

/** The arguments of the common functions. A name missing from here still completes, without a hint. */
export const FORMULA_SIGNATURES: Readonly<Record<string, readonly string[]>> = {
  SUM: ['number1', '[number2]', '...'],
  AVERAGE: ['number1', '[number2]', '...'],
  MIN: ['number1', '[number2]', '...'],
  MAX: ['number1', '[number2]', '...'],
  COUNT: ['value1', '[value2]', '...'],
  COUNTA: ['value1', '[value2]', '...'],
  COUNTIF: ['range', 'criterion'],
  COUNTIFS: ['range1', 'criterion1', '[range2]', '[criterion2]', '...'],
  SUMIF: ['range', 'criterion', '[sum_range]'],
  SUMIFS: ['sum_range', 'range1', 'criterion1', '[range2]', '[criterion2]', '...'],
  AVERAGEIF: ['range', 'criterion', '[average_range]'],
  IF: ['condition', 'value_if_true', '[value_if_false]'],
  IFS: ['condition1', 'value1', '[condition2]', '[value2]', '...'],
  IFERROR: ['value', 'value_if_error'],
  AND: ['logical1', '[logical2]', '...'],
  OR: ['logical1', '[logical2]', '...'],
  NOT: ['logical'],
  VLOOKUP: ['lookup_value', 'table', 'column_index', '[range_lookup]'],
  HLOOKUP: ['lookup_value', 'table', 'row_index', '[range_lookup]'],
  XLOOKUP: ['lookup_value', 'lookup_array', 'return_array', '[if_not_found]', '[match_mode]', '[search_mode]'],
  INDEX: ['array', 'row', '[column]'],
  MATCH: ['lookup_value', 'lookup_array', '[match_type]'],
  ROUND: ['number', 'digits'],
  ROUNDUP: ['number', 'digits'],
  ROUNDDOWN: ['number', 'digits'],
  ABS: ['number'],
  MOD: ['number', 'divisor'],
  POWER: ['number', 'power'],
  SQRT: ['number'],
  CONCAT: ['text1', '[text2]', '...'],
  CONCATENATE: ['text1', '[text2]', '...'],
  TEXTJOIN: ['delimiter', 'ignore_empty', 'text1', '[text2]', '...'],
  LEFT: ['text', '[count]'],
  RIGHT: ['text', '[count]'],
  MID: ['text', 'start', 'count'],
  LEN: ['text'],
  TRIM: ['text'],
  UPPER: ['text'],
  LOWER: ['text'],
  SUBSTITUTE: ['text', 'old_text', 'new_text', '[instance]'],
  TEXT: ['value', 'format'],
  DATE: ['year', 'month', 'day'],
  YEAR: ['date'],
  MONTH: ['date'],
  DAY: ['date'],
  TODAY: [],
  NOW: [],
  MEDIAN: ['number1', '[number2]', '...'],
  STDEV: ['number1', '[number2]', '...'],
  LARGE: ['array', 'k'],
  SMALL: ['array', 'k'],
  RANK: ['number', 'ref', '[order]'],
};

/** The signature of a function as `NAME(a, b)`, or null when it is not in the table */
export function signatureText(fn: string): string | null {
  const sig = FORMULA_SIGNATURES[fn.toUpperCase()];
  return sig ? `${fn.toUpperCase()}(${sig.join(', ')})` : null;
}

/** The index of the argument to mark for a call, folding extra arguments onto a trailing `...` */
export function signatureArg(fn: string, arg: number): number {
  const sig = FORMULA_SIGNATURES[fn.toUpperCase()];
  if (!sig || sig.length === 0) return -1;
  if (arg < sig.length) return arg;
  return sig[sig.length - 1] === '...' ? sig.length - 2 : -1;
}

/** A formula's result as short text. A list shows its first value and an ellipsis. */
export function previewValueText(v: unknown): string {
  if (isFormulaError(v)) return v.code;
  if (Array.isArray(v)) return `${previewValueText(Array.isArray(v[0]) ? v[0][0] : v[0])} \u2026`;
  if (v === undefined || v === null || typeof v === 'symbol') return '';
  if (typeof v === 'number') return String(Number(v.toPrecision(12)));
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? '' : v.toLocaleString();
  return String(v);
}
