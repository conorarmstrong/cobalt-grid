/**
 * Cobalt Grid - Built-in Excel-Compatible Formula Engine
 *
 * Zero-dependency tokenizer, recursive-descent AST parser, evaluator,
 * DAG dependency tracker, circular reference detector, memoised evaluation
 * passes, lazy (short-circuit) functions and a library of Excel-compatible
 * built-in functions across Math, Statistical, Logical, Text, Date, Lookup,
 * Information and Financial categories.
 *
 * Dates are Excel serial numbers (1900 date system, including the historic
 * 1900-02-29 quirk). ISO date strings and JS Date objects are accepted as
 * inputs wherever a date is expected. Date objects are read as the calendar day they show.
 */
import { toWallClockMs } from './dates.js';
import { isDayFirst } from './day-first.js';
import { colLetterToIndex } from './formula-refs.js';
import { parseCellRef, formatCellRef, cellKey, type CellCoord } from './formula-cells.js';
import { FormulaError, isFormulaError, type FormulaErrorCode } from './formula-error.js';
import { roundTo } from './internal/round-half.js';
import { numberMarks } from './number-format.js';
import { createSheetEvaluator } from './formula-sheet-eval.js';
import { provideSheetEvaluator } from './formula-sheet-slot.js';

export * from './formula-refs.js';
export * from './formula-cells.js';
export * from './formula-error.js';
export * from './formula-ref-shift.js';

// ==================== TOKENIZER ====================

type TokenType =
  | 'NUMBER'
  | 'STRING'
  | 'BOOLEAN'
  | 'CELL'
  | 'SHEET'
  | 'IDENT'
  | 'ERRLIT'
  | 'OP'
  | 'LPAREN'
  | 'RPAREN'
  | 'LBRACE'
  | 'RBRACE'
  | 'SEMI'
  | 'COMMA'
  | 'COLON'
  | 'EOF';

interface Token {
  type: TokenType;
  value: string;
}

const ERROR_LITERAL_RE = /^#(?:DIV\/0!|VALUE!|REF!|NAME\?|N\/A|NUM!|NULL!|CIRC!|ERROR!)/i;

function isDigit(ch: string | undefined): boolean {
  return ch !== undefined && ch >= '0' && ch <= '9';
}

function tokenize(input: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const len = input.length;

  while (i < len) {
    const ch = input[i];
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || /\s/.test(ch)) {
      i++;
      continue;
    }

    // String literal ("" is an escaped quote)
    if (ch === '"') {
      let str = '';
      i++;
      let closed = false;
      while (i < len) {
        if (input[i] === '"' && input[i + 1] === '"') {
          str += '"';
          i += 2;
        } else if (input[i] === '"') {
          i++;
          closed = true;
          break;
        } else {
          str += input[i++];
        }
      }
      if (!closed) throw new FormulaError('#ERROR!', 'Unterminated string literal');
      tokens.push({ type: 'STRING', value: str });
      continue;
    }

    // Number literal, including 1e3, 1.5E-2 and .5
    if (isDigit(ch) || (ch === '.' && isDigit(input[i + 1]))) {
      let j = i;
      while (isDigit(input[j])) j++;
      if (input[j] === '.') {
        j++;
        while (isDigit(input[j])) j++;
      }
      if (input[j] === 'e' || input[j] === 'E') {
        let k = j + 1;
        if (input[k] === '+' || input[k] === '-') k++;
        if (isDigit(input[k])) {
          while (isDigit(input[k])) k++;
          j = k;
        }
      }
      tokens.push({ type: 'NUMBER', value: input.slice(i, j) });
      i = j;
      continue;
    }

    // Error literals such as #N/A
    if (ch === '#') {
      const m = ERROR_LITERAL_RE.exec(input.slice(i));
      if (!m) throw new FormulaError('#ERROR!', 'Unexpected character: #');
      tokens.push({ type: 'ERRLIT', value: m[0].toUpperCase() });
      i += m[0].length;
      continue;
    }

    // Quoted sheet name: 'My Sheet'!A1 ('' is an escaped quote)
    if (ch === "'") {
      let name = '';
      let j = i + 1;
      let closed = false;
      while (j < len) {
        if (input[j] === "'" && input[j + 1] === "'") {
          name += "'";
          j += 2;
        } else if (input[j] === "'") {
          j++;
          closed = true;
          break;
        } else {
          name += input[j++];
        }
      }
      if (!closed || input[j] !== '!' || name === '') throw new FormulaError('#ERROR!', 'Malformed sheet name');
      tokens.push({ type: 'SHEET', value: name });
      i = j + 1;
      continue;
    }

    // Multi-char operators
    const two = input.slice(i, i + 2);
    if (two === '<=' || two === '>=' || two === '<>' || two === '!=') {
      tokens.push({ type: 'OP', value: two });
      i += 2;
      continue;
    }

    if ('+-*/^&=<>%'.includes(ch)) {
      tokens.push({ type: 'OP', value: ch });
      i++;
      continue;
    }

    if (ch === '(') {
      tokens.push({ type: 'LPAREN', value: '(' });
      i++;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'RPAREN', value: ')' });
      i++;
      continue;
    }
    if (ch === '{') {
      tokens.push({ type: 'LBRACE', value: '{' });
      i++;
      continue;
    }
    if (ch === '}') {
      tokens.push({ type: 'RBRACE', value: '}' });
      i++;
      continue;
    }
    if (ch === ';') {
      tokens.push({ type: 'SEMI', value: ';' });
      i++;
      continue;
    }
    if (ch === ',') {
      tokens.push({ type: 'COMMA', value: ',' });
      i++;
      continue;
    }
    if (ch === ':') {
      tokens.push({ type: 'COLON', value: ':' });
      i++;
      continue;
    }

    // Identifiers & Cell references ($A$1, SUM, TRUE, STDEV.S, etc.)
    if (/[A-Za-z_$]/.test(ch)) {
      let ident = '';
      while (i < len && /[A-Za-z0-9_$.]/.test(input[i])) {
        ident += input[i++];
      }
      if (input[i] === '!' && input[i + 1] !== '=') {
        tokens.push({ type: 'SHEET', value: ident });
        i++;
        continue;
      }
      const upper = ident.toUpperCase();
      let k = i;
      while (k < len && (input[k] === ' ' || input[k] === '\t')) k++;
      const followedByParen = input[k] === '(';
      if ((upper === 'TRUE' || upper === 'FALSE') && !(followedByParen && input[k + 1] !== ')')) {
        tokens.push({ type: 'BOOLEAN', value: upper });
      } else if (!followedByParen && parseCellRef(ident)) {
        tokens.push({ type: 'CELL', value: ident });
      } else {
        tokens.push({ type: 'IDENT', value: upper });
      }
      continue;
    }

    throw new FormulaError('#ERROR!', `Unexpected character: ${ch}`);
  }

  tokens.push({ type: 'EOF', value: '' });
  return tokens;
}

// ==================== AST & PARSER ====================

/** Bounds of a reference argument, 0-based and inclusive. */
export interface FormulaRefInfo {
  row1: number;
  col1: number;
  row2: number;
  col2: number;
}

type ASTNode =
  | { type: 'Number'; value: number }
  | { type: 'String'; value: string }
  | { type: 'Boolean'; value: boolean }
  | { type: 'Error'; code: FormulaErrorCode }
  | { type: 'Empty' }
  | { type: 'Cell'; ref: CellCoord; sheet?: string }
  | { type: 'Range'; start: CellCoord; end: CellCoord; sheet?: string; whole?: boolean }
  | { type: 'Array'; rows: ASTNode[][] }
  | { type: 'Unary'; op: string; expr: ASTNode }
  | { type: 'Percent'; expr: ASTNode }
  | { type: 'Binary'; op: string; left: ASTNode; right: ASTNode }
  | { type: 'Call'; name: string; args: ASTNode[]; refs: Array<FormulaRefInfo | null> | null };

/** Last row and column of the grid, used as the open end of whole row and whole column references. */
const MAX_ROW = 1_048_575;
const MAX_COL = 16_383;

const COMPARISON_OPS = ['=', '<>', '!=', '<', '<=', '>', '>='];

function refInfoOf(node: ASTNode): FormulaRefInfo | null {
  if (node.type === 'Cell') {
    return { row1: node.ref.row, col1: node.ref.col, row2: node.ref.row, col2: node.ref.col };
  }
  if (node.type === 'Range') {
    return {
      row1: Math.min(node.start.row, node.end.row),
      col1: Math.min(node.start.col, node.end.col),
      row2: Math.max(node.start.row, node.end.row),
      col2: Math.max(node.start.col, node.end.col),
    };
  }
  return null;
}

/**
 * SUMIF and AVERAGEIF take the sum range's top-left cell and read a block the shape of the criteria
 * range, as Excel does. Doing it here keeps the dependency lists in step with what is read.
 */
function resizeSumRange(name: string, args: ASTNode[]): void {
  if ((name !== 'SUMIF' && name !== 'AVERAGEIF') || args.length !== 3) return;
  const crit = args[0];
  const sum = args[2];
  if ((crit.type !== 'Cell' && crit.type !== 'Range') || (sum.type !== 'Cell' && sum.type !== 'Range')) return;
  if ((crit.type === 'Range' && crit.whole) || (sum.type === 'Range' && sum.whole)) return;
  const c = refInfoOf(crit) as FormulaRefInfo;
  const t = refInfoOf(sum) as FormulaRefInfo;
  const rows = c.row2 - c.row1;
  const cols = c.col2 - c.col1;
  if (rows === t.row2 - t.row1 && cols === t.col2 - t.col1) return;
  if (t.row1 + rows > MAX_ROW || t.col1 + cols > MAX_COL) return;
  args[2] = {
    type: 'Range',
    start: { ...(sum.type === 'Cell' ? sum.ref : sum.start), row: t.row1, col: t.col1 },
    end: { ...(sum.type === 'Cell' ? sum.ref : sum.end), row: t.row1 + rows, col: t.col1 + cols },
    sheet: sum.sheet,
  };
}

class Parser {
  #pos = 0;
  readonly #tokens: Token[];

  constructor(tokens: Token[]) {
    this.#tokens = tokens;}

  #peek(): Token {
    return this.#tokens[this.#pos] ?? { type: 'EOF', value: '' };
  }

  #consume(): Token {
    return this.#tokens[this.#pos++] ?? { type: 'EOF', value: '' };
  }

  public parse(): ASTNode {
    const expr = this.#parseComparison();
    if (this.#peek().type !== 'EOF') {
      throw new FormulaError('#ERROR!', `Unexpected token: ${this.#peek().value}`);
    }
    return expr;
  }

  #parseComparison(): ASTNode {
    let left = this.#parseConcat();
    while (this.#peek().type === 'OP' && COMPARISON_OPS.includes(this.#peek().value)) {
      const op = this.#consume().value;
      const right = this.#parseConcat();
      left = { type: 'Binary', op, left, right };
    }
    return left;
  }

  #parseConcat(): ASTNode {
    let left = this.#parseAdditive();
    while (this.#peek().type === 'OP' && this.#peek().value === '&') {
      const op = this.#consume().value;
      const right = this.#parseAdditive();
      left = { type: 'Binary', op, left, right };
    }
    return left;
  }

  #parseAdditive(): ASTNode {
    let left = this.#parseMultiplicative();
    while (this.#peek().type === 'OP' && (this.#peek().value === '+' || this.#peek().value === '-')) {
      const op = this.#consume().value;
      const right = this.#parseMultiplicative();
      left = { type: 'Binary', op, left, right };
    }
    return left;
  }

  #parseMultiplicative(): ASTNode {
    let left = this.#parsePower();
    while (this.#peek().type === 'OP' && (this.#peek().value === '*' || this.#peek().value === '/')) {
      const op = this.#consume().value;
      const right = this.#parsePower();
      left = { type: 'Binary', op, left, right };
    }
    return left;
  }

  /** Excel binds unary minus tighter than ^ (so -2^2 = 4) and ^ is left associative. */
  #parsePower(): ASTNode {
    let left = this.#parseUnary();
    while (this.#peek().type === 'OP' && this.#peek().value === '^') {
      const op = this.#consume().value;
      const right = this.#parseUnary();
      left = { type: 'Binary', op, left, right };
    }
    return left;
  }

  #parseUnary(): ASTNode {
    if (this.#peek().type === 'OP' && (this.#peek().value === '+' || this.#peek().value === '-')) {
      const op = this.#consume().value;
      return { type: 'Unary', op, expr: this.#parseUnary() };
    }
    return this.#parsePostfix();
  }

  #parsePostfix(): ASTNode {
    let node = this.#parsePrimary();
    while (this.#peek().type === 'OP' && this.#peek().value === '%') {
      this.#consume();
      node = { type: 'Percent', expr: node };
    }
    return node;
  }

  #parseArgs(): ASTNode[] {
    const args: ASTNode[] = [];
    const empty = (): boolean => this.#peek().type === 'COMMA' || this.#peek().type === 'RPAREN';
    if (this.#peek().type === 'RPAREN') return args;
    args.push(empty() ? { type: 'Empty' } : this.#parseComparison());
    while (this.#peek().type === 'COMMA') {
      this.#consume();
      args.push(empty() ? { type: 'Empty' } : this.#parseComparison());
    }
    return args;
  }

  #isWholeRowAt(p: number): boolean {
    const a = this.#tokens[p];
    const b = this.#tokens[p + 2];
    const rowTok = (t: Token | undefined): boolean => t !== undefined && ((t.type === 'NUMBER' && /^\d+$/.test(t.value)) || (t.type === 'IDENT' && /^\$\d+$/.test(t.value)));
    return this.#tokens[p + 1]?.type === 'COLON' && rowTok(a) && rowTok(b);
  }

  /** Parses a cell, range, whole column or whole row reference at the cursor, or returns null and consumes nothing. */
  #tryParseRef(sheet: string | undefined): ASTNode | null {
    const tok = this.#peek();
    const withSheet = <T extends ASTNode>(n: T): T => (sheet === undefined ? n : { ...n, sheet });
    if (tok.type === 'CELL') {
      this.#consume();
      const start = parseCellRef(tok.value) as CellCoord;
      if (this.#peek().type === 'COLON') {
        this.#consume();
        const endTok = this.#consume();
        const end = endTok.type === 'CELL' ? parseCellRef(endTok.value) : null;
        if (!end) throw new FormulaError('#REF!', `Invalid range end: ${endTok.value}`);
        return withSheet({ type: 'Range', start, end });
      }
      return withSheet({ type: 'Cell', ref: start });
    }
    if (tok.type === 'IDENT' && this.#tokens[this.#pos + 1]?.type === 'COLON') {
      const endTok = this.#tokens[this.#pos + 2];
      const colRe = /^\$?[A-Z]+$/;
      if (colRe.test(tok.value) && endTok?.type === 'IDENT' && colRe.test(endTok.value)) {
        const c1 = colLetterToIndex(tok.value.replace('$', ''));
        const c2 = colLetterToIndex(endTok.value.replace('$', ''));
        if (c1 > MAX_COL || c2 > MAX_COL) throw new FormulaError('#REF!', 'Column out of range');
        this.#pos += 3;
        return withSheet({
          type: 'Range',
          start: { col: c1, row: 0, absCol: tok.value[0] === '$', absRow: true },
          end: { col: c2, row: MAX_ROW, absCol: endTok.value[0] === '$', absRow: true },
          whole: true,
        });
      }
    }
    if ((tok.type === 'NUMBER' || tok.type === 'IDENT') && this.#isWholeRowAt(this.#pos)) {
      const endTok = this.#tokens[this.#pos + 2];
      const r1 = parseInt(tok.value.replace('$', ''), 10) - 1;
      const r2 = parseInt(endTok.value.replace('$', ''), 10) - 1;
      if (r1 < 0 || r2 < 0 || r1 > MAX_ROW || r2 > MAX_ROW) throw new FormulaError('#REF!', 'Row out of range');
      this.#pos += 3;
      return withSheet({
        type: 'Range',
        start: { col: 0, row: r1, absCol: true, absRow: tok.value[0] === '$' },
        end: { col: MAX_COL, row: r2, absCol: true, absRow: endTok.value[0] === '$' },
        whole: true,
      });
    }
    return null;
  }

  #parsePrimary(): ASTNode {
    const tok = this.#peek();

    if (tok.type === 'NUMBER' && !this.#isWholeRowAt(this.#pos)) {
      this.#consume();
      return { type: 'Number', value: parseFloat(tok.value) };
    }
    if (tok.type === 'STRING') {
      this.#consume();
      return { type: 'String', value: tok.value };
    }
    if (tok.type === 'ERRLIT') {
      this.#consume();
      return { type: 'Error', code: tok.value as FormulaErrorCode };
    }
    if (tok.type === 'BOOLEAN') {
      this.#consume();
      // TRUE() and FALSE() are valid function forms
      if (this.#peek().type === 'LPAREN' && this.#tokens[this.#pos + 1]?.type === 'RPAREN') {
        this.#pos += 2;
      }
      return { type: 'Boolean', value: tok.value === 'TRUE' };
    }
    if (tok.type === 'SHEET') {
      this.#consume();
      const ref = this.#tryParseRef(tok.value);
      if (!ref) throw new FormulaError('#REF!', `Invalid reference after sheet name: ${tok.value}`);
      return ref;
    }
    {
      const ref = this.#tryParseRef(undefined);
      if (ref) return ref;
    }
    if (tok.type === 'IDENT') {
      this.#consume();
      if (this.#peek().type === 'LPAREN') {
        this.#consume();
        const args = this.#parseArgs();
        if (this.#peek().type !== 'RPAREN') {
          throw new FormulaError('#ERROR!', 'Expected closing parenthesis');
        }
        this.#consume();
        resizeSumRange(tok.value, args);
        let refs: Array<FormulaRefInfo | null> | null = null;
        for (let i = 0; i < args.length; i++) {
          const info = refInfoOf(args[i]);
          if (info) {
            if (!refs) refs = new Array<FormulaRefInfo | null>(args.length).fill(null);
            refs[i] = info;
          }
        }
        return { type: 'Call', name: tok.value, args, refs };
      }
      throw new FormulaError('#NAME?', `Unknown identifier: ${tok.value}`);
    }
    if (tok.type === 'LPAREN') {
      this.#consume();
      const expr = this.#parseComparison();
      if (this.#peek().type !== 'RPAREN') {
        throw new FormulaError('#ERROR!', 'Unmatched parenthesis');
      }
      this.#consume();
      return expr;
    }
    if (tok.type === 'LBRACE') {
      this.#consume();
      const rows: ASTNode[][] = [[]];
      for (;;) {
        rows[rows.length - 1].push(this.#parseComparison());
        const next = this.#peek();
        if (next.type === 'COMMA') {
          this.#consume();
        } else if (next.type === 'SEMI') {
          this.#consume();
          rows.push([]);
        } else if (next.type === 'RBRACE') {
          this.#consume();
          break;
        } else {
          throw new FormulaError('#ERROR!', 'Malformed array constant');
        }
      }
      const width = rows[0].length;
      if (rows.some((r) => r.length !== width)) {
        throw new FormulaError('#ERROR!', 'Array constant rows must have equal length');
      }
      return { type: 'Array', rows };
    }

    throw new FormulaError('#ERROR!', `Unexpected token: ${tok.value || tok.type}`);
  }
}

// ==================== VALUE HELPERS ====================

/** Extra information handed to built-in functions as an optional second argument. */
export interface FormulaCallContext {
  /** Per-argument reference bounds, null for arguments that are not cell references. */
  refs: ReadonlyArray<FormulaRefInfo | null> | null;
  /** Cell being evaluated, when the caller supplied an origin. */
  origin?: { row: number; col: number };
}

export type FormulaFunction = (args: unknown[], ctx?: FormulaCallContext) => unknown;

const MS_DAY = 86_400_000;
const EXCEL_EPOCH_OFFSET = 25569; // serial of 1970-01-01

const VALUE_ERR = (detail?: string): FormulaError => new FormulaError('#VALUE!', detail);
const NUM_ERR = (detail?: string): FormulaError => new FormulaError('#NUM!', detail);
const DIV0_ERR = (): FormulaError => new FormulaError('#DIV/0!');
const NA_ERR = (): FormulaError => new FormulaError('#N/A');
const REF_ERR = (detail?: string): FormulaError => new FormulaError('#REF!', detail);

function isBlank(v: unknown): boolean {
  return v === null || v === undefined || v === '';
}

function numToStr(n: number): string {
  if (Number.isInteger(n) && Math.abs(n) < 1e15) return String(n);
  if (!Number.isFinite(n)) return String(n);
  return String(Number(n.toPrecision(15))).replace('e+', 'E+').replace('e-', 'E-');
}

const NUM_RE = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;
const GROUPED_RE = /^[+-]?\$?\d{1,3}(?:,\d{3})+(?:\.\d+)?$/;
const CURRENCY_RE = /^[+-]?\$\d+(?:\.\d+)?$/;

/** Moves the decimal point of a number down by `places`, so 1.1 shifted by 2 is 0.011 and not 0.011000000000000001. */
function shiftDown(n: number, places: number): number {
  const m = /^(-?(?:\d+\.?\d*|\.\d+))(?:e([+-]?\d+))?$/i.exec(String(n));
  return m ? Number(`${m[1]}e${(m[2] ? Number(m[2]) : 0) - places}`) : n / Math.pow(10, places);
}

function parseNumberText(s: string): number | null {
  const t = s.trim();
  if (t === '') return null;
  if (NUM_RE.test(t)) return Number(t);
  if (t.endsWith('%')) {
    const n = parseNumberText(t.slice(0, -1));
    return n === null ? null : shiftDown(n, 2);
  }
  if (GROUPED_RE.test(t)) return Number(t.replace(/[$,]/g, ''));
  if (CURRENCY_RE.test(t)) return Number(t.replace('$', ''));
  return null;
}

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function isLeapYear(y: number): boolean {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

function daysInMonth(y: number, m: number): number {
  // Excel counts a phantom 29 Feb 1900
  if (m === 2) return isLeapYear(y) || y === 1900 ? 29 : 28;
  return m === 4 || m === 6 || m === 9 || m === 11 ? 30 : 31;
}

function ymdToSerial(yIn: number, mIn: number, dIn: number): number {
  const y = Math.trunc(yIn);
  const m = Math.trunc(mIn);
  const d = Math.trunc(dIn);
  if (y < 0 || y > 9999) throw NUM_ERR('Year out of range');
  if (y === 1900 && m === 2 && d === 29) return 60; // Excel's phantom leap day
  const t = new Date(0);
  t.setUTCFullYear(y, m - 1, d);
  let s = Math.floor(t.getTime() / MS_DAY) + EXCEL_EPOCH_OFFSET;
  if (s <= 60) s -= 1;
  if (s < 0) throw NUM_ERR('Date out of range');
  return s;
}

function serialToYMD(serial: number): { y: number; m: number; d: number } {
  const n = Math.floor(serial);
  if (n < 0) throw NUM_ERR('Date out of range');
  if (n === 0) return { y: 1900, m: 1, d: 0 };
  if (n === 60) return { y: 1900, m: 2, d: 29 };
  const days = n < 60 ? n + 1 - EXCEL_EPOCH_OFFSET : n - EXCEL_EPOCH_OFFSET;
  const dt = new Date(days * MS_DAY);
  return { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate() };
}

/** 1 = Sunday ... 7 = Saturday, matching Excel (including its serial 1 = Sunday quirk). */
function serialWeekday(serial: number): number {
  const n = Math.floor(serial);
  return ((((n - 1) % 7) + 7) % 7) + 1;
}

function validYMD(y: number, m: number, d: number): boolean {
  return m >= 1 && m <= 12 && d >= 1 && d <= daysInMonth(y, m);
}

function monthFromName(name: string): number {
  const p = name.slice(0, 3).toLowerCase();
  return MONTH_NAMES.findIndex((n) => n.slice(0, 3).toLowerCase() === p) + 1;
}

function timeFraction(h: number, mi: number, s: number): number {
  return (h * 3600 + mi * 60 + s) / 86400;
}

const ISO_DATE_RE =
  /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?)?\s*(?:Z|[+-]\d{2}:?\d{2})?$/i;
const US_DATE_RE = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/;
/** Day-first locales also write dates with dots and dashes, with a four-digit year. */
const DAY_FIRST_DATE_RE = /^(\d{1,2})([/.-])(\d{1,2})\2(\d{2,4})$/;
/** True while a FormulaEngine with a day-first locale is evaluating. Set by evalFormula. */
let dayFirstActive = false;
const TIME_ONLY_RE = /^(\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?\s*(AM|PM)?$/i;
const DMY_NAME_RE = /^(\d{1,2})[\s-]([A-Za-z]{3,9})\.?,?[\s-]+(\d{4})$/;
const MDY_NAME_RE = /^([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})$/;

/** Parses ISO, m/d/y, "Jan 5, 2024", "5 Jan 2024" and h:mm[:ss] [AM|PM] text into a serial, or null. */
function parseDateText(s: string): number | null {
  const t = s.trim();
  if (t === '') return null;
  let m = ISO_DATE_RE.exec(t);
  if (m) {
    const y = +m[1];
    const mo = +m[2];
    const d = +m[3];
    if (y < 1900 || !validYMD(y, mo, d)) return null;
    const frac = m[4] !== undefined ? timeFraction(+m[4], +m[5], m[6] ? +m[6] : 0) : 0;
    return ymdToSerial(y, mo, d) + frac;
  }
  m = dayFirstActive ? DAY_FIRST_DATE_RE.exec(t) : US_DATE_RE.exec(t);
  if (m && dayFirstActive && m[2] !== '/' && m[4].length !== 4) m = null;
  if (m) {
    const a = +m[1];
    const b = +(dayFirstActive ? m[3] : m[2]);
    const ys = dayFirstActive ? m[4] : m[3];
    let y = +ys;
    if (ys.length <= 2) y += y < 30 ? 2000 : 1900;
    const [mo, d] = dayFirstActive ? [b, a] : [a, b];
    if (y < 1900 || !validYMD(y, mo, d)) return null;
    return ymdToSerial(y, mo, d);
  }
  m = TIME_ONLY_RE.exec(t);
  if (m) {
    let h = +m[1];
    if (m[4]) {
      if (h < 1 || h > 12) return null;
      h = (h % 12) + (m[4].toUpperCase() === 'PM' ? 12 : 0);
    }
    if (h > 23 || +m[2] > 59) return null;
    return timeFraction(h, +m[2], m[3] ? +m[3] : 0);
  }
  m = DMY_NAME_RE.exec(t);
  if (m) {
    const mo = monthFromName(m[2]);
    if (mo === 0 || +m[3] < 1900 || !validYMD(+m[3], mo, +m[1])) return null;
    return ymdToSerial(+m[3], mo, +m[1]);
  }
  m = MDY_NAME_RE.exec(t);
  if (m) {
    const mo = monthFromName(m[1]);
    if (mo === 0 || +m[3] < 1900 || !validYMD(+m[3], mo, +m[2])) return null;
    return ymdToSerial(+m[3], mo, +m[2]);
  }
  return null;
}

function dateObjToSerial(d: Date): number {
  const t = d.getTime();
  if (Number.isNaN(t)) throw VALUE_ERR('Invalid date');
  const s = (toWallClockMs(d) as number) / MS_DAY + EXCEL_EPOCH_OFFSET;
  // Excel counts a phantom 29 Feb 1900, so serials before 1 Mar 1900 are one lower, as ymdToSerial has them
  return s < 61 ? s - 1 : s;
}

function firstOf(v: unknown): unknown {
  let cur = v;
  while (Array.isArray(cur)) cur = cur[0];
  return cur;
}

function toNum(v: unknown): number {
  if (typeof v === 'number') return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (v === null || v === undefined || v === '') return 0;
  if (typeof v === 'string') {
    const n = parseNumberText(v);
    if (n !== null) return n;
    const d = parseDateText(v);
    if (d !== null) return d;
    throw VALUE_ERR(`Cannot convert "${v}" to number`);
  }
  if (v instanceof FormulaError) throw v;
  if (v instanceof Date) return dateObjToSerial(v);
  if (Array.isArray(v)) return toNum(firstOf(v));
  throw VALUE_ERR('Cannot convert value to number');
}

function toStr(v: unknown): string {
  if (typeof v === 'string') return v;
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') return numToStr(v);
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  if (v instanceof FormulaError) throw v;
  if (v instanceof Date) return numToStr(dateObjToSerial(v));
  if (Array.isArray(v)) return toStr(firstOf(v));
  return String(v);
}

function toBool(v: unknown): boolean {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v !== 0;
  if (v === null || v === undefined || v === '') return false;
  if (typeof v === 'string') {
    const u = v.trim().toUpperCase();
    if (u === 'TRUE') return true;
    if (u === 'FALSE') return false;
    throw VALUE_ERR(`Cannot convert "${v}" to a logical value`);
  }
  if (v instanceof FormulaError) throw v;
  if (Array.isArray(v)) return toBool(firstOf(v));
  throw VALUE_ERR('Cannot convert value to a logical value');
}

function toSerial(v: unknown): number {
  if (typeof v === 'number') return v;
  if (v instanceof Date) return dateObjToSerial(v);
  if (typeof v === 'string') {
    const n = parseNumberText(v) ?? parseDateText(v);
    if (n === null) throw VALUE_ERR(`Cannot convert "${v}" to a date`);
    return n;
  }
  if (Array.isArray(v)) return toSerial(firstOf(v));
  return toNum(v);
}

/** Serial for the current local date and time. */
function nowSerial(): number {
  const d = new Date();
  return (d.getTime() - d.getTimezoneOffset() * 60000) / MS_DAY + EXCEL_EPOCH_OFFSET;
}

function chk(n: number): number {
  if (!Number.isFinite(n)) throw NUM_ERR();
  return n;
}

// ---- array helpers ----

function toMatrix(v: unknown): unknown[][] {
  if (!Array.isArray(v)) return [[v]];
  if (v.length === 0) return [[]];
  if (Array.isArray(v[0])) return v as unknown[][];
  return [v];
}

function flattenInto(item: unknown, out: unknown[]): void {
  if (Array.isArray(item)) {
    for (let i = 0; i < item.length; i++) flattenInto(item[i], out);
  } else {
    out.push(item);
  }
}

function flattenValues(args: unknown[]): unknown[] {
  const out: unknown[] = [];
  for (let i = 0; i < args.length; i++) flattenInto(args[i], out);
  return out;
}

function pushArrayNumbers(arr: unknown[], out: number[]): void {
  for (let i = 0; i < arr.length; i++) {
    const item = arr[i];
    if (typeof item === 'number') out.push(item);
    else if (Array.isArray(item)) pushArrayNumbers(item, out);
    else if (item instanceof Date) out.push(dateObjToSerial(item));
  }
}

/**
 * Collects numbers using Excel's rules. Inside ranges and arrays only real numbers count.
 * Direct scalar arguments are coerced (TRUE = 1, "5" = 5) and bad text raises #VALUE!.
 * Single cell references behave like ranges.
 */
function collectNumbers(args: unknown[], ctx?: FormulaCallContext): number[] {
  const out: number[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (Array.isArray(a)) pushArrayNumbers(a, out);
    else if (typeof a === 'number') out.push(a);
    else if (a === null || a === undefined || a === '') continue;
    else if (ctx?.refs?.[i]) {
      if (a instanceof Date) out.push(dateObjToSerial(a));
    } else if (a instanceof FormulaError) throw a;
    else out.push(toNum(a));
  }
  return out;
}

/** Numbers where text counts as 0 and TRUE as 1 (AVERAGEA, MINA, MAXA). */
function collectNumbersA(args: unknown[]): number[] {
  const out: number[] = [];
  for (const v of flattenValues(args)) {
    if (typeof v === 'number') out.push(v);
    else if (typeof v === 'boolean') out.push(v ? 1 : 0);
    else if (typeof v === 'string' && v !== '') out.push(0);
    else if (v instanceof Date) out.push(dateObjToSerial(v));
  }
  return out;
}

function sum(nums: number[]): number {
  let t = 0;
  for (let i = 0; i < nums.length; i++) t += nums[i];
  return t;
}

// ---- comparison ----

function typeRank(v: unknown): number {
  if (typeof v === 'number') return 0;
  if (typeof v === 'string') return 1;
  if (typeof v === 'boolean') return 2;
  return 3;
}

/** Excel ordering: numbers < text < logicals; text compares case-insensitively; blanks adapt. */
/** Excel compares numbers after rounding them to 15 significant digits. */
function sig15(n: number): number {
  // A whole number below 1e15 has no more than 15 digits, and toPrecision is slow
  if (!Number.isFinite(n) || (Number.isInteger(n) && Math.abs(n) < 1e15)) return n;
  return Number(n.toPrecision(15));
}

/**
 * `fuzzy` applies the 15 digit rule. It is on for the comparison operators and exact
 * match lookups only. Sorting style comparisons (approximate lookups, SWITCH) stay exact.
 */
function compareValues(aIn: unknown, bIn: unknown, fuzzy = false): number {
  let a = aIn instanceof Date ? dateObjToSerial(aIn) : aIn;
  let b = bIn instanceof Date ? dateObjToSerial(bIn) : bIn;
  const ab = isBlank(a);
  const bb = isBlank(b);
  if (ab && bb) return 0;
  if (ab) a = typeof b === 'string' ? '' : typeof b === 'boolean' ? false : 0;
  else if (bb) b = typeof a === 'string' ? '' : typeof a === 'boolean' ? false : 0;
  const ra = typeRank(a);
  const rb = typeRank(b);
  if (ra !== rb) return ra < rb ? -1 : 1;
  if (typeof a === 'string' && typeof b === 'string') {
    const la = a.toLowerCase();
    const lb = b.toLowerCase();
    return la < lb ? -1 : la > lb ? 1 : 0;
  }
  if (typeof a === 'boolean' && typeof b === 'boolean') return a === b ? 0 : a ? 1 : -1;
  const na = fuzzy ? sig15(a as number) : (a as number);
  const nb = fuzzy ? sig15(b as number) : (b as number);
  return na < nb ? -1 : na > nb ? 1 : 0;
}

function compareOp(op: string, l: unknown, r: unknown): boolean {
  const c = compareValues(l, r, true);
  switch (op) {
    case '=': return c === 0;
    case '<>':
    case '!=': return c !== 0;
    case '<': return c < 0;
    case '<=': return c <= 0;
    case '>': return c > 0;
    default: return c >= 0;
  }
}

// ---- wildcard and criteria matching ----

function escapeRegex(c: string): string {
  return /[.*+?^${}()|[\]\\]/.test(c) ? `\\${c}` : c;
}

function hasWildcard(p: string): boolean {
  return p.includes('*') || p.includes('?') || p.includes('~');
}

function wildcardToRegex(p: string): RegExp {
  const parts = [''];
  for (let i = 0; i < p.length; i++) {
    const c = p[i];
    if (c === '~' && i + 1 < p.length && '*?~'.includes(p[i + 1])) {
      parts[parts.length - 1] += escapeRegex(p[i + 1]);
      i++;
    } else if (c === '*') parts.push('');
    else parts[parts.length - 1] += c === '?' ? '[\\s\\S]' : escapeRegex(c);
  }
  // Between stars the nearest match is always good enough, so each is locked in by a lookahead.
  // Without that, a pattern such as *a*a*a*a* retries every combination.
  let re = parts[0];
  for (let i = 1; i < parts.length - 1; i++) {
    if (parts[i] !== '') re += `(?=([\\s\\S]*?${parts[i]}))\\${re.split('(?=(').length}`;
  }
  if (parts.length > 1) re += `[\\s\\S]*${parts[parts.length - 1]}`;
  return new RegExp(`^${re}$`, 'i');
}

function criteriaNumber(s: string): number | null {
  const n = parseNumberText(s);
  if (n !== null) return n;
  if (/^\d/.test(s.trim())) return parseDateText(s);
  return null;
}

type Matcher = (v: unknown) => boolean;

/** Compiles an Excel criteria value (">=5", "<>x", "a*", 5, TRUE) into a predicate. */
function compileCriteria(crit: unknown): Matcher {
  if (crit instanceof FormulaError) throw crit;
  if (Array.isArray(crit)) return compileCriteria(firstOf(crit));
  if (crit instanceof Date) return compileCriteria(dateObjToSerial(crit));
  if (typeof crit === 'boolean') return (v) => v === crit;
  if (crit === null || crit === undefined) return (v) => typeof v === 'number' && v === 0;
  if (typeof crit === 'number') {
    return (v) => {
      if (typeof v === 'number') return v === crit;
      if (v instanceof Date) return dateObjToSerial(v) === crit;
      if (typeof v === 'string') return criteriaNumber(v) === crit;
      return false;
    };
  }
  const text = String(crit);
  const m = /^(<=|>=|<>|!=|<|>|=)?([\s\S]*)$/.exec(text) as RegExpExecArray;
  const op = m[1] === '!=' ? '<>' : m[1] ?? '=';
  const rhs = m[2];
  const negate = op === '<>';
  const rhsNum = rhs === '' ? null : criteriaNumber(rhs);

  if (rhsNum !== null) {
    return (v) => {
      let n: number | null = null;
      if (typeof v === 'number') n = v;
      else if (v instanceof Date) n = dateObjToSerial(v);
      else if (typeof v === 'string' && (op === '=' || op === '<>')) n = criteriaNumber(v);
      if (n === null) return negate;
      switch (op) {
        case '=': return n === rhsNum;
        case '<>': return n !== rhsNum;
        case '<': return n < rhsNum;
        case '<=': return n <= rhsNum;
        case '>': return n > rhsNum;
        default: return n >= rhsNum;
      }
    };
  }
  if (rhs === '') {
    if (op === '=') return (v) => isBlank(v);
    if (op === '<>') return (v) => !isBlank(v);
    return () => false;
  }
  const up = rhs.toUpperCase();
  if ((op === '=' || op === '<>') && (up === 'TRUE' || up === 'FALSE')) {
    const want = up === 'TRUE';
    return (v) => (typeof v === 'boolean' ? (v === want) !== negate : negate);
  }
  if (op === '=' || op === '<>') {
    if (hasWildcard(rhs)) {
      const re = wildcardToRegex(rhs);
      return (v) => (typeof v === 'string' ? re.test(v) !== negate : negate);
    }
    const lower = rhs.toLowerCase();
    return (v) => (typeof v === 'string' ? (v.toLowerCase() === lower) !== negate : negate);
  }
  const lower = rhs.toLowerCase();
  return (v) => {
    if (typeof v !== 'string') return false;
    const s = v.toLowerCase();
    switch (op) {
      case '<': return s < lower;
      case '<=': return s <= lower;
      case '>': return s > lower;
      default: return s >= lower;
    }
  };
}

// ---- lookup matching ----

/** True when a lookup value equals a candidate by Excel rules (no cross-type coercion). */
function sameValue(needle: unknown, v: unknown, wild: RegExp | null): boolean {
  const a = needle instanceof Date ? dateObjToSerial(needle) : needle;
  const b = v instanceof Date ? dateObjToSerial(v) : v;
  if (isBlank(a) || isBlank(b)) return isBlank(a) && isBlank(b);
  if (typeof a === 'string' && typeof b === 'string') {
    return wild ? wild.test(b) : a.toLowerCase() === b.toLowerCase();
  }
  if (typeRank(a) !== typeRank(b)) return false;
  return a === b || (typeof a === 'number' && typeof b === 'number' && sig15(a) === sig15(b));
}

interface FindOptions {
  /** 0 exact, 2 exact with wildcards, -1 exact or next smaller, 1 exact or next larger */
  mode: number;
  /** scan from the end */
  reverse?: boolean;
  /** with approximate modes, prefer the later of equal candidates */
  lastTie?: boolean;
}

/** Returns the index of needle in vals, or -1. */
function findIndex(needle: unknown, vals: unknown[], opts: FindOptions): number {
  const n = vals.length;
  const { mode, reverse, lastTie } = opts;
  if (mode === 0 || mode === 2) {
    const wild = mode === 2 && typeof needle === 'string' && hasWildcard(needle) ? wildcardToRegex(needle) : null;
    if (reverse) {
      for (let i = n - 1; i >= 0; i--) if (sameValue(needle, vals[i], wild)) return i;
    } else {
      for (let i = 0; i < n; i++) if (sameValue(needle, vals[i], wild)) return i;
    }
    return -1;
  }
  const rank = typeRank(needle instanceof Date ? dateObjToSerial(needle) : needle);
  let best = -1;
  let bestExact = false;
  for (let k = 0; k < n; k++) {
    const i = reverse ? n - 1 - k : k;
    const v = vals[i];
    if (isBlank(v)) continue;
    const vv = v instanceof Date ? dateObjToSerial(v) : v;
    if (typeRank(vv) !== rank) continue;
    const c = compareValues(vv, needle);
    if (c === 0) {
      if (!lastTie) return i;
      best = i;
      bestExact = true;
      continue;
    }
    if (bestExact) continue;
    if (mode < 0 ? c < 0 : c > 0) {
      if (best === -1) {
        best = i;
      } else {
        const cb = compareValues(vv, vals[best]);
        const better = mode < 0 ? cb > 0 : cb < 0;
        if (better || (cb === 0 && lastTie)) best = i;
      }
    }
  }
  return best;
}

// ---- text number formatting (TEXT, FIXED, DOLLAR) ----

function groupThousands(intStr: string): string {
  return intStr.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function toFixedText(n: number, decimals: number, commas: boolean): string {
  const d = Math.trunc(decimals);
  const r = roundTo(n, d, 'half');
  let s = Math.abs(r).toFixed(Math.max(0, d));
  if (commas) {
    const [i, f] = s.split('.');
    s = groupThousands(i) + (f !== undefined ? `.${f}` : '');
  }
  return r < 0 ? `-${s}` : s;
}

type FmtToken =
  | { k: 'lit'; s: string }
  | { k: 'ph'; c: string }
  | { k: 'dot' }
  | { k: 'comma' }
  | { k: 'pct' }
  | { k: 'exp'; sign: string }
  | { k: 'at' }
  | { k: 'y'; n: number }
  | { k: 'm'; n: number }
  | { k: 'd'; n: number }
  | { k: 'h'; n: number }
  | { k: 's'; n: number }
  | { k: 'ampm'; s: string }
  | { k: 'elapsed'; unit: string; n: number };

function splitFormatSections(fmt: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuote = false;
  for (let i = 0; i < fmt.length; i++) {
    const c = fmt[i];
    if (c === '"') {
      inQuote = !inQuote;
      cur += c;
    } else if (c === '\\' && !inQuote) {
      cur += c + (fmt[i + 1] ?? '');
      i++;
    } else if (c === ';' && !inQuote) {
      out.push(cur);
      cur = '';
    } else cur += c;
  }
  out.push(cur);
  return out;
}

function tokenizeFormat(sec: string): FmtToken[] {
  const toks: FmtToken[] = [];
  let i = 0;
  while (i < sec.length) {
    const c = sec[i];
    const lc = c.toLowerCase();
    if (c === '"') {
      const end = sec.indexOf('"', i + 1);
      const stop = end === -1 ? sec.length : end;
      toks.push({ k: 'lit', s: sec.slice(i + 1, stop) });
      i = stop + 1;
    } else if (c === '\\') {
      toks.push({ k: 'lit', s: sec[i + 1] ?? '' });
      i += 2;
    } else if (c === '_') {
      toks.push({ k: 'lit', s: ' ' });
      i += 2;
    } else if (c === '*') {
      i += 2;
    } else if (c === '[') {
      const end = sec.indexOf(']', i);
      const body = end === -1 ? '' : sec.slice(i + 1, end);
      const em = /^(h+|m+|s+)$/i.exec(body);
      const cur = /^\$([^-]*)(?:-.*)?$/.exec(body);
      if (em) toks.push({ k: 'elapsed', unit: body[0].toLowerCase(), n: body.length });
      else if (cur && cur[1] !== '') toks.push({ k: 'lit', s: cur[1] });
      i = end === -1 ? sec.length : end + 1;
    } else if ((lc === 'a' && /^a\/p/i.test(sec.slice(i))) || (lc === 'a' && /^am\/pm/i.test(sec.slice(i)))) {
      const long = /^am\/pm/i.test(sec.slice(i));
      const s = sec.slice(i, i + (long ? 5 : 3));
      toks.push({ k: 'ampm', s });
      i += s.length;
    } else if (lc === 'e' && (sec[i + 1] === '+' || sec[i + 1] === '-')) {
      toks.push({ k: 'exp', sign: sec[i + 1] });
      i += 2;
    } else if (lc === 'y' || lc === 'm' || lc === 'd' || lc === 'h' || lc === 's') {
      let j = i;
      while (sec[j] !== undefined && sec[j].toLowerCase() === lc) j++;
      toks.push({ k: lc as 'y' | 'm' | 'd' | 'h' | 's', n: j - i });
      i = j;
    } else if (c === '0' || c === '#' || c === '?') {
      toks.push({ k: 'ph', c });
      i++;
    } else if (c === '.') {
      toks.push({ k: 'dot' });
      i++;
    } else if (c === ',') {
      toks.push({ k: 'comma' });
      i++;
    } else if (c === '%') {
      toks.push({ k: 'pct' });
      i++;
    } else if (c === '@') {
      toks.push({ k: 'at' });
      i++;
    } else {
      toks.push({ k: 'lit', s: c });
      i++;
    }
  }
  return toks;
}

function formatDateTokens(serial: number, toks: FmtToken[]): string {
  // digits after a seconds token followed by a dot, such as ss.000
  let fracDigits = 0;
  toks.forEach((t, i) => {
    if (t.k !== 'dot' || i === 0 || (toks[i - 1].k !== 's' && !(toks[i - 1].k === 'elapsed' && (toks[i - 1] as { unit: string }).unit === 's'))) return;
    let n = 0;
    while (toks[i + 1 + n]?.k === 'ph') n++;
    fracDigits = Math.max(fracDigits, n);
  });
  const pow = Math.pow(10, fracDigits);
  let ticks = Math.round((serial - Math.floor(serial)) * 86400 * pow);
  let day = serial;
  // a time that rounds up to 24:00:00 belongs to the next day
  if (ticks >= 86400 * pow) {
    ticks -= 86400 * pow;
    day = Math.floor(serial) + 1;
  }
  const ymd = serialToYMD(day);
  const fracStr = String(ticks % pow).padStart(fracDigits, '0');
  const total = Math.floor(ticks / pow);
  const secs = total % 60;
  const mins = Math.floor(total / 60) % 60;
  const hours = Math.floor(total / 3600) % 24;
  const hasAmPm = toks.some((t) => t.k === 'ampm');
  const wd = serialWeekday(day) - 1;
  const sig = (idx: number, dir: number): FmtToken | undefined => {
    for (let i = idx + dir; i >= 0 && i < toks.length; i += dir) {
      if (toks[i].k !== 'lit') return toks[i];
    }
    return undefined;
  };
  let out = '';
  toks.forEach((t, idx) => {
    switch (t.k) {
      case 'lit': out += t.s; break;
      case 'y': out += t.n <= 2 ? String(ymd.y % 100).padStart(2, '0') : String(ymd.y).padStart(4, '0'); break;
      case 'm': {
        const prev = sig(idx, -1);
        const next = sig(idx, 1);
        if ((prev && prev.k === 'h') || (next && next.k === 's') || (prev && prev.k === 'elapsed' && prev.unit === 'h')) {
          out += t.n >= 2 ? String(mins).padStart(2, '0') : String(mins);
        } else if (t.n === 1) out += String(ymd.m);
        else if (t.n === 2) out += String(ymd.m).padStart(2, '0');
        else if (t.n === 3) out += MONTH_NAMES[ymd.m - 1].slice(0, 3);
        else if (t.n === 4) out += MONTH_NAMES[ymd.m - 1];
        else out += MONTH_NAMES[ymd.m - 1][0];
        break;
      }
      case 'd':
        if (t.n === 1) out += String(ymd.d);
        else if (t.n === 2) out += String(ymd.d).padStart(2, '0');
        else if (t.n === 3) out += DAY_NAMES[wd].slice(0, 3);
        else out += DAY_NAMES[wd];
        break;
      case 'h': {
        const h = hasAmPm ? ((hours + 11) % 12) + 1 : hours;
        out += t.n >= 2 ? String(h).padStart(2, '0') : String(h);
        break;
      }
      case 's': out += t.n >= 2 ? String(secs).padStart(2, '0') : String(secs); break;
      case 'ampm': {
        const pm = hours >= 12;
        const upper = t.s === t.s.toUpperCase();
        const word = t.s.length > 3 ? (pm ? 'PM' : 'AM') : pm ? 'P' : 'A';
        out += upper ? word : word.toLowerCase();
        break;
      }
      case 'elapsed': {
        const whole = Math.round(serial * 86400);
        const v = t.unit === 'h' ? Math.floor(whole / 3600) : t.unit === 'm' ? Math.floor(whole / 60) : whole;
        out += String(v).padStart(t.n, '0');
        break;
      }
      case 'dot': out += '.'; break;
      case 'comma': out += ','; break;
      case 'pct': out += '%'; break;
      case 'ph': {
        let k = idx;
        while (k > 0 && toks[k - 1].k === 'ph') k--;
        out += k > 0 && toks[k - 1].k === 'dot' && fracDigits > 0 ? (fracStr[idx - k] ?? '0') : t.c;
        break;
      }
      default: break;
    }
  });
  return out;
}

function formatNumberTokens(valueIn: number, toks: FmtToken[], addMinus: boolean, locale?: string): string {
  const marks = locale ? numberMarks(locale) : { group: ',', decimal: '.' };
  const firstPh = toks.findIndex((t) => t.k === 'ph');
  let lastPh = -1;
  toks.forEach((t, i) => {
    if (t.k === 'ph') lastPh = i;
  });
  const litOut = (arr: FmtToken[]): string =>
    arr.map((t) => (t.k === 'lit' ? t.s : t.k === 'pct' ? '%' : t.k === 'at' ? '' : '')).join('');
  const pctCount = toks.filter((t) => t.k === 'pct').length;
  let value = Math.abs(valueIn) * Math.pow(100, pctCount);
  if (firstPh === -1) {
    if (toks.some((t) => t.k === 'at')) {
      return toks.map((t) => (t.k === 'at' ? numToStr(valueIn) : litOut([t]))).join('');
    }
    return (addMinus ? '-' : '') + litOut(toks);
  }
  const prefix = litOut(toks.slice(0, firstPh));
  let suffixToks = toks.slice(lastPh + 1);
  const body = toks.slice(firstPh, lastPh + 1);
  // trailing commas right after the last placeholder scale by 1000
  let scale = 0;
  while (suffixToks.length > 0 && suffixToks[0].k === 'comma') {
    scale++;
    suffixToks = suffixToks.slice(1);
  }
  const expIdx = body.findIndex((t) => t.k === 'exp');
  const mainBody = expIdx === -1 ? body : body.slice(0, expIdx);
  const dotIdx = mainBody.findIndex((t) => t.k === 'dot');
  const intTokens = (dotIdx === -1 ? mainBody : mainBody.slice(0, dotIdx));
  const decTokens = dotIdx === -1 ? [] : mainBody.slice(dotIdx + 1);
  const decPh = decTokens.filter((t): t is { k: 'ph'; c: string } => t.k === 'ph').map((t) => t.c);
  const thousands = intTokens.some((t, i) => t.k === 'comma' && i > 0);
  const intPhs = intTokens.filter((t) => t.k !== 'comma');
  value /= Math.pow(1000, scale);
  const sign = addMinus ? '-' : '';
  const suffix = litOut(suffixToks);

  if (expIdx !== -1) {
    const expTok = body[expIdx] as { k: 'exp'; sign: string };
    const expDigits = body.slice(expIdx + 1).filter((t) => t.k === 'ph').length;
    const intCount = Math.max(1, intPhs.filter((t) => t.k === 'ph').length);
    let e = value === 0 ? 0 : Math.floor(Math.log10(value)) - (intCount - 1);
    let mant = value === 0 ? 0 : value / Math.pow(10, e);
    let mantStr = roundTo(mant, decPh.length, 'half').toFixed(decPh.length);
    if (Number(mantStr) >= Math.pow(10, intCount)) {
      e += 1;
      mant = value / Math.pow(10, e);
      mantStr = roundTo(mant, decPh.length, 'half').toFixed(decPh.length);
    }
    const eSign = e < 0 ? '-' : expTok.sign === '+' ? '+' : '';
    return `${sign}${prefix}${mantStr.replace('.', marks.decimal)}E${eSign}${String(Math.abs(e)).padStart(expDigits, '0')}${suffix}`;
  }

  const rounded = roundTo(value, decPh.length, 'half');
  const fixed = rounded.toFixed(decPh.length);
  let [intStr, decStr = ''] = fixed.split('.');
  // drop optional trailing decimal digits
  const decChars = decStr.split('');
  for (let k = decChars.length - 1; k >= 0; k--) {
    if (decChars[k] === '0' && decPh[k] === '#') decChars[k] = '';
    else if (decChars[k] === '0' && decPh[k] === '?') decChars[k] = ' ';
    else break;
  }
  decStr = decChars.join('');
  const intPlaceholders = intPhs.filter((t) => t.k === 'ph').map((t) => (t as { k: 'ph'; c: string }).c);
  if (intStr === '0' && !intPlaceholders.includes('0')) intStr = '';
  // fill integer placeholders from the right so literals such as "-" land between digits
  let digits = intStr;
  let intOut = '';
  if (thousands) {
    const minLen = intPlaceholders.filter((c) => c === '0').length;
    digits = digits.padStart(minLen, '0');
    intOut = groupThousands(digits).replace(/,/g, marks.group);
  } else {
    for (let k = intPhs.length - 1; k >= 0; k--) {
      const t = intPhs[k];
      if (t.k === 'ph') {
        if (digits.length > 0) {
          intOut = digits[digits.length - 1] + intOut;
          digits = digits.slice(0, -1);
        } else if (t.c === '0') intOut = `0${intOut}`;
        else if (t.c === '?') intOut = ` ${intOut}`;
      } else if (t.k === 'lit') {
        intOut = t.s + intOut;
      }
    }
    intOut = digits + intOut;
  }
  const dot = dotIdx !== -1 && (decStr !== '' || decPh.length > 0) ? marks.decimal : '';
  return `${sign}${prefix}${intOut}${dot}${decStr}${suffix}`;
}

function isDateFormat(sec: string): boolean {
  let s = sec.replace(/"[^"]*"/g, '').replace(/\\./g, '').replace(/\[[^\]]*\]/g, (m) => (/^\[(h+|m+|s+)\]$/i.test(m) ? 'h' : ''));
  s = s.replace(/General/gi, '');
  return /[ymdhs]|a\/p|am\/pm/i.test(s);
}

function formatText(value: unknown, fmtIn: string, locale?: string): string {
  if (value instanceof FormulaError) throw value;
  const fmt = fmtIn;
  if (fmt.trim() === '' || fmt.trim().toLowerCase() === 'general') return toStr(value);
  const sections = splitFormatSections(fmt);
  if (typeof value === 'string') {
    const n = parseNumberText(value) ?? parseDateText(value);
    if (n === null) {
      const textSec = sections.length >= 4 ? sections[3] : sections.find((s) => s.includes('@'));
      if (textSec === undefined) return value;
      return tokenizeFormat(textSec).map((t) => (t.k === 'at' ? value : t.k === 'lit' ? t.s : '')).join('');
    }
    return formatText(n, fmt);
  }
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  const num = value instanceof Date ? dateObjToSerial(value) : toNum(value);
  let sec: string;
  let addMinus = false;
  const condOf = (s: string): ((n: number) => boolean) | undefined => {
    const m = /\[(>=|<=|<>|>|<|=)\s*(-?[\d.]+(?:e[+-]?\d+)?)\]/i.exec(s);
    if (!m) return undefined;
    const lim = Number(m[2]);
    return m[1] === '>' ? (n) => n > lim : m[1] === '<' ? (n) => n < lim : m[1] === '>=' ? (n) => n >= lim : m[1] === '<=' ? (n) => n <= lim : m[1] === '=' ? (n) => n === lim : (n) => n !== lim;
  };
  const cond0 = condOf(sections[0]);
  const cond1 = sections.length > 1 ? condOf(sections[1]) : undefined;
  if (cond0 || cond1) {
    // conditional sections: the first match wins, an unconditioned section is the fallback
    const first = cond0 ? cond0(num) : sections.length > 2 ? num > 0 : num >= 0;
    if (first) {
      sec = sections[0];
      addMinus = num < 0;
    } else if (sections.length < 2) {
      sec = sections[0];
    } else if (!cond1 || cond1(num)) {
      sec = sections[1];
      addMinus = !!cond1 && num < 0;
    } else {
      sec = sections.length > 2 ? sections[2] : sections[1];
    }
  } else if (sections.length === 1) {
    sec = sections[0];
    addMinus = num < 0;
  } else if (sections.length === 2) {
    if (num < 0) sec = sections[1];
    else sec = sections[0];
  } else {
    sec = num > 0 ? sections[0] : num < 0 ? sections[1] : sections[2];
  }
  sec = sec.replace(/\[(?:>|<|=)[^\]]*\]/g, '');
  const toks = tokenizeFormat(sec);
  if (isDateFormat(sec)) {
    if (num < 0) throw VALUE_ERR('Negative date');
    return formatDateTokens(num, toks);
  }
  if (sec.trim().toLowerCase() === 'general') return numToStr(num);
  return formatNumberTokens(num, toks, addMinus, locale);
}

/**
 * A cell value shown with an Excel number format code, such as `#,##0.00` or `dd/mm/yyyy`. Text stays text, unless it is an ISO
 * date or time and the code is a date code, or `dataType` says the column holds numbers. Undefined when the code says nothing
 * about the value, so the caller shows it as it otherwise would. `locale` gives the marks between thousands and before the fraction.
 */
export function formatNumberCode(value: unknown, code: string, dataType?: string, locale?: string): string | undefined {
  if (value === null || value === undefined || value === '') return '';
  if (/^\s*(?:general)?\s*$/i.test(code)) return undefined;
  let v = value;
  if (typeof v === 'string') {
    if (v.startsWith('#')) return undefined;
    const sections = splitFormatSections(code);
    const n = dataType === 'number' || dataType === 'currency' || dataType === 'percent' ? parseNumberText(v) : null;
    if (n !== null) v = n;
    else if (isDateFormat(sections[0]) && /^(?:\d{4}-\d{2}-\d{2}|\d{2}:\d{2})/.test(v)) v = parseDateText(v) ?? v;
    if (typeof v === 'string') {
      const section = sections.length >= 4 ? sections[3] : sections.find((s) => s.includes('@'));
      return section === undefined ? v : tokenizeFormat(section).map((t) => (t.k === 'at' ? (v as string) : t.k === 'lit' ? t.s : '')).join('');
    }
  }
  if (typeof v !== 'number' && !(v instanceof Date)) return undefined;
  if (code.trim() === '@') return undefined;
  try {
    return formatText(v, code, locale);
  } catch {
    // Excel fills the cell with these when a date is before its calendar
    return '#####';
  }
}

// ==================== BUILT-IN FUNCTIONS ====================

const F: Record<string, FormulaFunction> = {};

/** Registers a builtin under one or more names with argument count validation. */
function def(names: string | string[], min: number, max: number, impl: FormulaFunction): void {
  const wrapped: FormulaFunction = (args, ctx) => {
    if (args.length < min || args.length > max) {
      throw VALUE_ERR(`Wrong number of arguments (${args.length})`);
    }
    return impl(args, ctx);
  };
  for (const n of Array.isArray(names) ? names : [names]) F[n] = wrapped;
}

const opt = (v: unknown, dflt: number): number => (v === undefined || v === null || v === '' ? dflt : toNum(v));
const clean = (x: number): number => Number(x.toPrecision(15));

function mapUnary(v: unknown, f: (x: unknown) => unknown): unknown {
  if (Array.isArray(v)) return toMatrix(v).map((row) => row.map(f));
  return f(v);
}

// ---- MATH ----

def('SUM', 1, 255, (a, ctx) => sum(collectNumbers(a, ctx)));
def('PRODUCT', 1, 255, (a, ctx) => {
  const n = collectNumbers(a, ctx);
  return n.length === 0 ? 0 : n.reduce((x, y) => x * y, 1);
});
def('SUMSQ', 1, 255, (a, ctx) => collectNumbers(a, ctx).reduce((t, x) => t + x * x, 0));
def('SUMPRODUCT', 1, 255, (a) => {
  const mats = a.map(toMatrix);
  const rows = mats[0].length;
  const cols = mats[0][0]?.length ?? 0;
  for (const m of mats) {
    if (m.length !== rows || (m[0]?.length ?? 0) !== cols) throw VALUE_ERR('SUMPRODUCT arrays must have the same dimensions');
  }
  let total = 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      let p = 1;
      for (const m of mats) {
        const v = m[r][c];
        p *= typeof v === 'number' ? v : v instanceof Date ? dateObjToSerial(v) : 0;
      }
      total += p;
    }
  }
  return total;
});
def('ABS', 1, 1, (a) => Math.abs(toNum(a[0])));
def('ROUND', 1, 2, (a) => roundTo(toNum(a[0]), opt(a[1], 0), 'half'));
def('ROUNDUP', 1, 2, (a) => roundTo(toNum(a[0]), opt(a[1], 0), 'up'));
def('ROUNDDOWN', 1, 2, (a) => roundTo(toNum(a[0]), opt(a[1], 0), 'down'));
def('TRUNC', 1, 2, (a) => roundTo(toNum(a[0]), opt(a[1], 0), 'down'));
def('MROUND', 2, 2, (a) => {
  const n = toNum(a[0]);
  const m = toNum(a[1]);
  if (m === 0) return 0;
  if (n * m < 0) throw NUM_ERR('MROUND arguments must share a sign');
  return clean(roundTo(n / m, 0, 'half') * m);
});
def(['CEILING', 'CEIL'], 1, 2, (a) => {
  const n = toNum(a[0]);
  const s = opt(a[1], 1);
  if (s === 0) return 0;
  if (n > 0 && s < 0) throw NUM_ERR();
  return clean(Math.ceil(clean(n / s)) * s);
});
def('FLOOR', 1, 2, (a) => {
  const n = toNum(a[0]);
  const s = opt(a[1], 1);
  if (s === 0) throw DIV0_ERR();
  if (n > 0 && s < 0) throw NUM_ERR();
  return clean(Math.floor(clean(n / s)) * s);
});
def('INT', 1, 1, (a) => Math.floor(toNum(a[0])));
def('MOD', 2, 2, (a) => {
  const n = toNum(a[0]);
  const d = toNum(a[1]);
  if (d === 0) throw DIV0_ERR();
  const r = n % d;
  return r !== 0 && r < 0 !== d < 0 ? r + d : r;
});
def('POWER', 2, 2, (a) => {
  const x = toNum(a[0]);
  const y = toNum(a[1]);
  if (x === 0 && y === 0) throw NUM_ERR();
  if (x === 0 && y < 0) throw DIV0_ERR();
  return chk(Math.pow(x, y));
});
def('SQRT', 1, 1, (a) => {
  const n = toNum(a[0]);
  if (n < 0) throw NUM_ERR('SQRT of negative');
  return Math.sqrt(n);
});
def('SQRTPI', 1, 1, (a) => {
  const n = toNum(a[0]);
  if (n < 0) throw NUM_ERR();
  return Math.sqrt(n * Math.PI);
});
def('EXP', 1, 1, (a) => chk(Math.exp(toNum(a[0]))));
def('LN', 1, 1, (a) => {
  const n = toNum(a[0]);
  if (n <= 0) throw NUM_ERR();
  return Math.log(n);
});
def('LOG', 1, 2, (a) => {
  const n = toNum(a[0]);
  const b = opt(a[1], 10);
  if (n <= 0 || b <= 0) throw NUM_ERR();
  if (b === 1) throw DIV0_ERR();
  return Math.log(n) / Math.log(b);
});
def('LOG10', 1, 1, (a) => {
  const n = toNum(a[0]);
  if (n <= 0) throw NUM_ERR();
  return Math.log10(n);
});
def('PI', 0, 0, () => Math.PI);
def('RAND', 0, 0, () => Math.random());
def('RANDBETWEEN', 2, 2, (a) => {
  const lo = Math.ceil(toNum(a[0]));
  const hi = Math.floor(toNum(a[1]));
  if (lo > hi) throw NUM_ERR();
  return Math.floor(Math.random() * (hi - lo + 1)) + lo;
});
def('SIGN', 1, 1, (a) => Math.sign(toNum(a[0])));
function gcd2(x: number, y: number): number {
  let a = x;
  let b = y;
  while (b) [a, b] = [b, a % b];
  return a;
}
def('GCD', 1, 255, (a, ctx) => {
  const nums = collectNumbers(a, ctx).map(Math.trunc);
  if (nums.some((n) => n < 0)) throw NUM_ERR();
  return nums.reduce(gcd2, 0);
});
def('LCM', 1, 255, (a, ctx) => {
  const nums = collectNumbers(a, ctx).map(Math.trunc);
  if (nums.some((n) => n < 0)) throw NUM_ERR();
  return nums.reduce((l, n) => (l === 0 || n === 0 ? 0 : (l / gcd2(l, n)) * n), 1);
});
def('FACT', 1, 1, (a) => {
  const n = Math.trunc(toNum(a[0]));
  if (n < 0 || n > 170) throw NUM_ERR();
  let r = 1;
  for (let i = 2; i <= n; i++) r *= i;
  return r;
});
def('FACTDOUBLE', 1, 1, (a) => {
  const n = Math.trunc(toNum(a[0]));
  if (n < -1 || n > 300) throw NUM_ERR();
  let r = 1;
  for (let i = n; i > 1; i -= 2) r *= i;
  return chk(r);
});
def('COMBIN', 2, 2, (a) => {
  const n = Math.trunc(toNum(a[0]));
  const k = Math.trunc(toNum(a[1]));
  if (n < 0 || k < 0 || k > n) throw NUM_ERR();
  const kk = Math.min(k, n - k);
  let r = 1;
  for (let i = 1; i <= kk; i++) r = (r * (n - kk + i)) / i;
  return Math.round(r);
});
def('PERMUT', 2, 2, (a) => {
  const n = Math.trunc(toNum(a[0]));
  const k = Math.trunc(toNum(a[1]));
  if (n < 0 || k < 0 || k > n) throw NUM_ERR();
  let r = 1;
  for (let i = 0; i < k; i++) r *= n - i;
  return chk(r);
});
def('QUOTIENT', 2, 2, (a) => {
  const d = toNum(a[1]);
  if (d === 0) throw DIV0_ERR();
  return Math.trunc(clean(toNum(a[0]) / d));
});
def('EVEN', 1, 1, (a) => {
  const n = toNum(a[0]);
  let r = Math.ceil(clean(Math.abs(n)));
  if (r % 2 !== 0) r += 1;
  return n < 0 ? -r : r;
});
def('ODD', 1, 1, (a) => {
  const n = toNum(a[0]);
  let r = Math.ceil(clean(Math.abs(n)));
  if (r % 2 === 0) r += 1;
  return n < 0 ? -r : r;
});
def('SIN', 1, 1, (a) => Math.sin(toNum(a[0])));
def('COS', 1, 1, (a) => Math.cos(toNum(a[0])));
def('TAN', 1, 1, (a) => Math.tan(toNum(a[0])));
def('ASIN', 1, 1, (a) => {
  const n = toNum(a[0]);
  if (n < -1 || n > 1) throw NUM_ERR();
  return Math.asin(n);
});
def('ACOS', 1, 1, (a) => {
  const n = toNum(a[0]);
  if (n < -1 || n > 1) throw NUM_ERR();
  return Math.acos(n);
});
def('ATAN', 1, 1, (a) => Math.atan(toNum(a[0])));
def('ATAN2', 2, 2, (a) => {
  const x = toNum(a[0]);
  const y = toNum(a[1]);
  if (x === 0 && y === 0) throw DIV0_ERR();
  return Math.atan2(y, x);
});
def('SINH', 1, 1, (a) => chk(Math.sinh(toNum(a[0]))));
def('COSH', 1, 1, (a) => chk(Math.cosh(toNum(a[0]))));
def('TANH', 1, 1, (a) => Math.tanh(toNum(a[0])));
def('ASINH', 1, 1, (a) => Math.asinh(toNum(a[0])));
def('ACOSH', 1, 1, (a) => {
  const n = toNum(a[0]);
  if (n < 1) throw NUM_ERR();
  return Math.acosh(n);
});
def('ATANH', 1, 1, (a) => {
  const n = toNum(a[0]);
  if (n <= -1 || n >= 1) throw NUM_ERR();
  return Math.atanh(n);
});
def('DEGREES', 1, 1, (a) => (toNum(a[0]) * 180) / Math.PI);
def('RADIANS', 1, 1, (a) => (toNum(a[0]) * Math.PI) / 180);

// ---- CRITERIA AGGREGATES ----

function criteriaMask(args: unknown[]): { mask: boolean[]; rows: number; cols: number } {
  const first = toMatrix(args[0]);
  const rows = first.length;
  const cols = first[0]?.length ?? 0;
  const mask = new Array<boolean>(rows * cols).fill(true);
  for (let p = 0; p < args.length; p += 2) {
    const mat = toMatrix(args[p]);
    if (mat.length !== rows || (mat[0]?.length ?? 0) !== cols) {
      throw VALUE_ERR('Criteria ranges must have the same dimensions');
    }
    const match = compileCriteria(args[p + 1]);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        if (mask[i] && !match(mat[r][c])) mask[i] = false;
      }
    }
  }
  return { mask, rows, cols };
}

function pickNumbers(
  target: unknown,
  m: { mask: boolean[]; rows: number; cols: number },
  strict = false
): number[] {
  const mat = toMatrix(target);
  if (strict && (mat.length !== m.rows || (mat[0]?.length ?? 0) !== m.cols)) {
    throw VALUE_ERR('Ranges must have the same dimensions');
  }
  const out: number[] = [];
  for (let r = 0; r < m.rows; r++) {
    for (let c = 0; c < m.cols; c++) {
      if (!m.mask[r * m.cols + c]) continue;
      const v = mat[r]?.[c];
      if (typeof v === 'number') out.push(v);
      else if (v instanceof Date) out.push(dateObjToSerial(v));
    }
  }
  return out;
}

def('COUNTIF', 2, 2, (a) => {
  const match = compileCriteria(a[1]);
  let n = 0;
  for (const v of flattenValues([a[0]])) if (match(v)) n++;
  return n;
});
def('COUNTIFS', 2, 254, (a) => {
  if (a.length % 2 !== 0) throw VALUE_ERR();
  return criteriaMask(a).mask.filter(Boolean).length;
});
def('SUMIF', 2, 3, (a) => {
  const m = criteriaMask([a[0], a[1]]);
  return sum(pickNumbers(a[2] === undefined ? a[0] : a[2], m));
});
def('SUMIFS', 3, 255, (a) => {
  if (a.length % 2 === 0) throw VALUE_ERR();
  return sum(pickNumbers(a[0], criteriaMask(a.slice(1)), true));
});
def('AVERAGEIF', 2, 3, (a) => {
  const nums = pickNumbers(a[2] === undefined ? a[0] : a[2], criteriaMask([a[0], a[1]]));
  if (nums.length === 0) throw DIV0_ERR();
  return sum(nums) / nums.length;
});
def('AVERAGEIFS', 3, 255, (a) => {
  if (a.length % 2 === 0) throw VALUE_ERR();
  const nums = pickNumbers(a[0], criteriaMask(a.slice(1)), true);
  if (nums.length === 0) throw DIV0_ERR();
  return sum(nums) / nums.length;
});
def('MINIFS', 3, 255, (a) => {
  if (a.length % 2 === 0) throw VALUE_ERR();
  const nums = pickNumbers(a[0], criteriaMask(a.slice(1)), true);
  return nums.length === 0 ? 0 : nums.reduce((x, y) => (y < x ? y : x));
});
def('MAXIFS', 3, 255, (a) => {
  if (a.length % 2 === 0) throw VALUE_ERR();
  const nums = pickNumbers(a[0], criteriaMask(a.slice(1)), true);
  return nums.length === 0 ? 0 : nums.reduce((x, y) => (y > x ? y : x));
});

// ---- STATISTICAL ----

function variance(nums: number[], sample: boolean): number {
  const n = nums.length;
  if (sample ? n < 2 : n < 1) throw DIV0_ERR();
  const mean = sum(nums) / n;
  let ss = 0;
  for (const x of nums) ss += (x - mean) * (x - mean);
  return ss / (sample ? n - 1 : n);
}

function numPairs(a: unknown, b: unknown): [number[], number[]] {
  const fa = flattenValues([a]);
  const fb = flattenValues([b]);
  if (fa.length !== fb.length) throw NA_ERR();
  const xs: number[] = [];
  const ys: number[] = [];
  for (let i = 0; i < fa.length; i++) {
    if (typeof fa[i] === 'number' && typeof fb[i] === 'number') {
      xs.push(fa[i] as number);
      ys.push(fb[i] as number);
    }
  }
  return [xs, ys];
}

function sortedNumbers(v: unknown): number[] {
  return collectNumbers([v]).sort((x, y) => x - y);
}

function percentile(sorted: number[], k: number): number {
  if (sorted.length === 0 || k < 0 || k > 1) throw NUM_ERR();
  const pos = k * (sorted.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

function regression(ys: number[], xs: number[]): { slope: number; intercept: number; r: number } {
  const n = xs.length;
  if (n < 2) throw DIV0_ERR();
  const mx = sum(xs) / n;
  const my = sum(ys) / n;
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    sxy += (xs[i] - mx) * (ys[i] - my);
    sxx += (xs[i] - mx) ** 2;
    syy += (ys[i] - my) ** 2;
  }
  if (sxx === 0) throw DIV0_ERR();
  return { slope: sxy / sxx, intercept: my - (sxy / sxx) * mx, r: syy === 0 ? NaN : sxy / Math.sqrt(sxx * syy) };
}

def(['AVERAGE', 'AVG'], 1, 255, (a, ctx) => {
  const nums = collectNumbers(a, ctx);
  if (nums.length === 0) throw DIV0_ERR();
  return sum(nums) / nums.length;
});
def('AVERAGEA', 1, 255, (a) => {
  const nums = collectNumbersA(a);
  if (nums.length === 0) throw DIV0_ERR();
  return sum(nums) / nums.length;
});
def('COUNT', 1, 255, (a, ctx) => {
  let n = 0;
  for (let i = 0; i < a.length; i++) {
    const v = a[i];
    if (Array.isArray(v)) {
      const tmp: number[] = [];
      pushArrayNumbers(v, tmp);
      n += tmp.length;
    } else if (typeof v === 'number' || v instanceof Date) n++;
    else if (ctx?.refs?.[i] || v === null || v === undefined || v instanceof FormulaError) continue;
    else if (typeof v === 'boolean') n++;
    else if (typeof v === 'string' && (parseNumberText(v) !== null || parseDateText(v) !== null)) n++;
  }
  return n;
});
def('COUNTA', 1, 255, (a) => flattenValues(a).filter((v) => !isBlank(v)).length);
def('COUNTBLANK', 1, 255, (a) => flattenValues(a).filter(isBlank).length);
def('MIN', 1, 255, (a, ctx) => {
  const n = collectNumbers(a, ctx);
  return n.length === 0 ? 0 : n.reduce((x, y) => (y < x ? y : x));
});
def('MAX', 1, 255, (a, ctx) => {
  const n = collectNumbers(a, ctx);
  return n.length === 0 ? 0 : n.reduce((x, y) => (y > x ? y : x));
});
def('MINA', 1, 255, (a) => {
  const n = collectNumbersA(a);
  return n.length === 0 ? 0 : n.reduce((x, y) => (y < x ? y : x));
});
def('MAXA', 1, 255, (a) => {
  const n = collectNumbersA(a);
  return n.length === 0 ? 0 : n.reduce((x, y) => (y > x ? y : x));
});
def('MEDIAN', 1, 255, (a, ctx) => {
  const nums = collectNumbers(a, ctx).sort((x, y) => x - y);
  if (nums.length === 0) throw NUM_ERR();
  const mid = Math.floor(nums.length / 2);
  return nums.length % 2 === 0 ? (nums[mid - 1] + nums[mid]) / 2 : nums[mid];
});
def(['MODE', 'MODE.SNGL'], 1, 255, (a, ctx) => {
  const nums = collectNumbers(a, ctx);
  const counts = new Map<number, number>();
  for (const n of nums) counts.set(n, (counts.get(n) ?? 0) + 1);
  let best: number | undefined;
  let bestCount = 1;
  for (const n of nums) {
    const c = counts.get(n) as number;
    if (c > bestCount) {
      best = n;
      bestCount = c;
    }
  }
  if (best === undefined) throw NA_ERR();
  return best;
});
def(['STDEV', 'STDEV.S'], 1, 255, (a, ctx) => Math.sqrt(variance(collectNumbers(a, ctx), true)));
def(['STDEV.P', 'STDEVP'], 1, 255, (a, ctx) => Math.sqrt(variance(collectNumbers(a, ctx), false)));
def(['VAR', 'VAR.S'], 1, 255, (a, ctx) => variance(collectNumbers(a, ctx), true));
def(['VAR.P', 'VARP'], 1, 255, (a, ctx) => variance(collectNumbers(a, ctx), false));
def('DEVSQ', 1, 255, (a, ctx) => {
  const nums = collectNumbers(a, ctx);
  if (nums.length === 0) throw NUM_ERR();
  const mean = sum(nums) / nums.length;
  return nums.reduce((t, x) => t + (x - mean) ** 2, 0);
});
def('AVEDEV', 1, 255, (a, ctx) => {
  const nums = collectNumbers(a, ctx);
  if (nums.length === 0) throw NUM_ERR();
  const mean = sum(nums) / nums.length;
  return nums.reduce((t, x) => t + Math.abs(x - mean), 0) / nums.length;
});
def('LARGE', 2, 2, (a) => {
  const nums = sortedNumbers(a[0]);
  const k = Math.trunc(toNum(a[1]));
  if (k < 1 || k > nums.length) throw NUM_ERR();
  return nums[nums.length - k];
});
def('SMALL', 2, 2, (a) => {
  const nums = sortedNumbers(a[0]);
  const k = Math.trunc(toNum(a[1]));
  if (k < 1 || k > nums.length) throw NUM_ERR();
  return nums[k - 1];
});
def(['RANK', 'RANK.EQ'], 2, 3, (a) => {
  const x = toNum(a[0]);
  const nums = collectNumbers([a[1]]);
  if (!nums.includes(x)) throw NA_ERR();
  const asc = opt(a[2], 0) !== 0;
  return 1 + nums.filter((n) => (asc ? n < x : n > x)).length;
});
def(['PERCENTILE', 'PERCENTILE.INC'], 2, 2, (a) => percentile(sortedNumbers(a[0]), toNum(a[1])));
def(['QUARTILE', 'QUARTILE.INC'], 2, 2, (a) => {
  const q = Math.trunc(toNum(a[1]));
  if (q < 0 || q > 4) throw NUM_ERR();
  return percentile(sortedNumbers(a[0]), q / 4);
});
def('CORREL', 2, 2, (a) => {
  const [xs, ys] = numPairs(a[0], a[1]);
  const { r } = regression(ys, xs);
  if (Number.isNaN(r)) throw DIV0_ERR();
  return r;
});
def('RSQ', 2, 2, (a) => {
  const [xs, ys] = numPairs(a[1], a[0]);
  const { r } = regression(ys, xs);
  if (Number.isNaN(r)) throw DIV0_ERR();
  return r * r;
});
function covariance(a: unknown[], sample: boolean): number {
  const [xs, ys] = numPairs(a[0], a[1]);
  const n = xs.length;
  if (sample ? n < 2 : n < 1) throw DIV0_ERR();
  const mx = sum(xs) / n;
  const my = sum(ys) / n;
  let t = 0;
  for (let i = 0; i < n; i++) t += (xs[i] - mx) * (ys[i] - my);
  return t / (sample ? n - 1 : n);
}
def(['COVAR', 'COVARIANCE.P'], 2, 2, (a) => covariance(a, false));
def('COVARIANCE.S', 2, 2, (a) => covariance(a, true));
def('SLOPE', 2, 2, (a) => {
  const [ys, xs] = numPairs(a[0], a[1]);
  return regression(ys, xs).slope;
});
def('INTERCEPT', 2, 2, (a) => {
  const [ys, xs] = numPairs(a[0], a[1]);
  return regression(ys, xs).intercept;
});
def(['FORECAST', 'FORECAST.LINEAR'], 3, 3, (a) => {
  const [ys, xs] = numPairs(a[1], a[2]);
  const { slope, intercept } = regression(ys, xs);
  return intercept + slope * toNum(a[0]);
});
def('GEOMEAN', 1, 255, (a, ctx) => {
  const nums = collectNumbers(a, ctx);
  if (nums.length === 0 || nums.some((n) => n <= 0)) throw NUM_ERR();
  return Math.exp(nums.reduce((t, x) => t + Math.log(x), 0) / nums.length);
});
def('HARMEAN', 1, 255, (a, ctx) => {
  const nums = collectNumbers(a, ctx);
  if (nums.length === 0 || nums.some((n) => n <= 0)) throw NUM_ERR();
  return nums.length / nums.reduce((t, x) => t + 1 / x, 0);
});

// ---- LOGICAL ----

function logicalValues(a: unknown[], ctx?: FormulaCallContext): boolean[] {
  const out: boolean[] = [];
  const fromCell = (v: unknown): void => {
    if (typeof v === 'boolean') out.push(v);
    else if (typeof v === 'number') out.push(v !== 0);
  };
  for (let i = 0; i < a.length; i++) {
    const v = a[i];
    if (Array.isArray(v)) flattenValues([v]).forEach(fromCell);
    else if (ctx?.refs?.[i]) fromCell(v);
    else if (v === null || v === undefined || v === '') continue;
    else out.push(toBool(v));
  }
  if (out.length === 0) throw VALUE_ERR('No logical values');
  return out;
}

def('IF', 2, 3, (a) => {
  const c = a[0];
  if (Array.isArray(c)) {
    return toMatrix(c).map((row, r) =>
      row.map((cv, k) => {
        const pick = toBool(cv) ? a[1] : a[2] === undefined ? false : a[2];
        return Array.isArray(pick) ? toMatrix(pick)[r % toMatrix(pick).length][k % toMatrix(pick)[0].length] : pick;
      })
    );
  }
  return toBool(c) ? (a[1] === undefined ? 0 : a[1]) : a.length > 2 ? (a[2] === undefined ? 0 : a[2]) : false;
});
def('IFS', 2, 254, (a) => {
  if (a.length % 2 !== 0) throw NA_ERR();
  for (let i = 0; i < a.length; i += 2) if (toBool(a[i])) return a[i + 1];
  throw NA_ERR();
});
def('IFERROR', 2, 2, (a) => (a[0] instanceof FormulaError ? a[1] : a[0]));
def('IFNA', 2, 2, (a) => (a[0] instanceof FormulaError && a[0].code === '#N/A' ? a[1] : a[0]));
def('AND', 1, 255, (a, ctx) => logicalValues(a, ctx).every(Boolean));
def('OR', 1, 255, (a, ctx) => logicalValues(a, ctx).some(Boolean));
def('XOR', 1, 255, (a, ctx) => logicalValues(a, ctx).filter(Boolean).length % 2 === 1);
def('NOT', 1, 1, (a) => mapUnary(a[0], (x) => !toBool(x)));
def('TRUE', 0, 0, () => true);
def('FALSE', 0, 0, () => false);
def('SWITCH', 3, 255, (a) => {
  const rest = a.length - 1;
  for (let i = 1; i + 1 < a.length; i += 2) {
    if (compareValues(a[0], a[i]) === 0 && typeRank(firstOf(a[0])) === typeRank(firstOf(a[i]))) return a[i + 1];
  }
  if (rest % 2 === 1) return a[a.length - 1];
  throw NA_ERR();
});
def('CHOOSE', 2, 255, (a) => {
  const i = Math.trunc(toNum(a[0]));
  if (i < 1 || i >= a.length) throw VALUE_ERR('CHOOSE index out of range');
  return a[i];
});

// ---- TEXT ----

def(['CONCAT', 'CONCATENATE'], 1, 255, (a) => flattenValues(a).map(toStr).join(''));
def('TEXTJOIN', 3, 255, (a) => {
  const delim = toStr(firstOf(a[0]));
  const skip = toBool(a[1]);
  const parts = flattenValues(a.slice(2)).map(toStr);
  return (skip ? parts.filter((p) => p !== '') : parts).join(delim);
});
def('LEFT', 1, 2, (a) => {
  const n = opt(a[1], 1);
  if (n < 0) throw VALUE_ERR();
  return toStr(a[0]).slice(0, Math.trunc(n));
});
def('RIGHT', 1, 2, (a) => {
  const n = Math.trunc(opt(a[1], 1));
  if (n < 0) throw VALUE_ERR();
  const s = toStr(a[0]);
  return n === 0 ? '' : s.slice(-n);
});
def('MID', 3, 3, (a) => {
  const start = Math.trunc(toNum(a[1]));
  const len = Math.trunc(toNum(a[2]));
  if (start < 1 || len < 0) throw VALUE_ERR();
  return toStr(a[0]).slice(start - 1, start - 1 + len);
});
def('LEN', 1, 1, (a) => toStr(a[0]).length);
def('UPPER', 1, 1, (a) => toStr(a[0]).toUpperCase());
def('LOWER', 1, 1, (a) => toStr(a[0]).toLowerCase());
def('PROPER', 1, 1, (a) =>
  toStr(a[0])
    .toLowerCase()
    .replace(/(^|[^A-Za-zÀ-ɏ])([A-Za-zÀ-ɏ])/g, (_m, p: string, c: string) => p + c.toUpperCase())
);
def('TRIM', 1, 1, (a) => toStr(a[0]).replace(/ +/g, ' ').replace(/^ | $/g, ''));
def('CLEAN', 1, 1, (a) => toStr(a[0]).replace(/[\u0000-\u001f]/g, ''));
def('SUBSTITUTE', 3, 4, (a) => {
  const text = toStr(a[0]);
  const oldT = toStr(a[1]);
  const newT = toStr(a[2]);
  if (oldT === '') return text;
  if (a[3] === undefined) return text.split(oldT).join(newT);
  const inst = Math.trunc(toNum(a[3]));
  if (inst < 1) throw VALUE_ERR();
  let pos = -1;
  for (let i = 0; i < inst; i++) {
    pos = text.indexOf(oldT, pos + (i === 0 ? 1 : oldT.length));
    if (pos === -1) return text;
  }
  return text.slice(0, pos) + newT + text.slice(pos + oldT.length);
});
def('REPLACE', 4, 4, (a) => {
  const text = toStr(a[0]);
  const start = Math.trunc(toNum(a[1]));
  const n = Math.trunc(toNum(a[2]));
  if (start < 1 || n < 0) throw VALUE_ERR();
  return text.slice(0, start - 1) + toStr(a[3]) + text.slice(start - 1 + n);
});
def('REPT', 2, 2, (a) => {
  const n = Math.trunc(toNum(a[1]));
  const s = toStr(a[0]);
  if (n < 0 || s.length * n > 32767) throw VALUE_ERR();
  return s.repeat(n);
});
def('FIND', 2, 3, (a) => {
  const find = toStr(a[0]);
  const within = toStr(a[1]);
  const start = Math.trunc(opt(a[2], 1));
  if (start < 1 || start > within.length + 1) throw VALUE_ERR();
  const idx = within.indexOf(find, start - 1);
  if (idx === -1) throw VALUE_ERR('Text not found');
  return idx + 1;
});
def('SEARCH', 2, 3, (a) => {
  const find = toStr(a[0]);
  const within = toStr(a[1]);
  const start = Math.trunc(opt(a[2], 1));
  if (start < 1 || start > within.length + 1) throw VALUE_ERR();
  if (!hasWildcard(find)) {
    const idx = within.toLowerCase().indexOf(find.toLowerCase(), start - 1);
    if (idx === -1) throw VALUE_ERR('Text not found');
    return idx + 1;
  }
  const re = new RegExp(wildcardToRegex(find).source.slice(1, -1), 'gi');
  re.lastIndex = start - 1;
  const m = re.exec(within);
  if (!m) throw VALUE_ERR('Text not found');
  return m.index + 1;
});
def('EXACT', 2, 2, (a) => toStr(a[0]) === toStr(a[1]));
def('TEXT', 2, 2, (a) => formatText(a[0] === null || a[0] === undefined ? 0 : a[0], toStr(a[1])));
def('VALUE', 1, 1, (a) => {
  const v = firstOf(a[0]);
  if (typeof v === 'number') return v;
  if (isBlank(v)) return 0;
  if (typeof v === 'boolean') throw VALUE_ERR();
  return toSerial(v);
});
def('FIXED', 1, 3, (a) => toFixedText(toNum(a[0]), opt(a[1], 2), !(a[2] !== undefined && toBool(a[2]))));
def('DOLLAR', 1, 2, (a) => {
  const n = toNum(a[0]);
  const s = toFixedText(Math.abs(n), opt(a[1], 2), true);
  return n < 0 && roundTo(n, opt(a[1], 2), 'half') !== 0 ? `($${s})` : `$${s}`;
});
// Windows-1252 for 128 to 159, as Excel on Windows has it. 129, 141, 143, 144 and 157 are unassigned and stay as C1 controls.
const CP1252_HIGH = '\u20ac\u0081\u201a\u0192\u201e\u2026\u2020\u2021\u02c6\u2030\u0160\u2039\u0152\u008d\u017d\u008f\u0090\u2018\u2019\u201c\u201d\u2022\u2013\u2014\u02dc\u2122\u0161\u203a\u0153\u009d\u017e\u0178';
def('CHAR', 1, 1, (a) => {
  const n = Math.trunc(toNum(a[0]));
  if (n < 1 || n > 255) throw VALUE_ERR();
  return n >= 128 && n <= 159 ? CP1252_HIGH[n - 128] : String.fromCharCode(n);
});
def('CODE', 1, 1, (a) => {
  const s = toStr(a[0]);
  if (s === '') throw VALUE_ERR();
  const i = CP1252_HIGH.indexOf(s[0]);
  return i >= 0 ? 128 + i : s.charCodeAt(0);
});
def('UNICHAR', 1, 1, (a) => {
  const n = Math.trunc(toNum(a[0]));
  if (n < 1 || n > 0x10ffff || (n >= 0xd800 && n <= 0xdfff)) throw VALUE_ERR();
  return String.fromCodePoint(n);
});
def('UNICODE', 1, 1, (a) => {
  const s = toStr(a[0]);
  if (s === '') throw VALUE_ERR();
  return s.codePointAt(0);
});
def('T', 1, 1, (a) => {
  const v = firstOf(a[0]);
  if (v instanceof FormulaError) throw v;
  return typeof v === 'string' ? v : '';
});
def('N', 1, 1, (a) => {
  const v = firstOf(a[0]);
  if (v instanceof FormulaError) throw v;
  if (typeof v === 'number') return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (v instanceof Date) return dateObjToSerial(v);
  return 0;
});
def('NUMBERVALUE', 1, 3, (a) => {
  const dec = a[1] === undefined ? '.' : toStr(a[1]);
  const grp = a[2] === undefined ? ',' : toStr(a[2]);
  let s = toStr(a[0]).replace(/\s/g, '');
  if (s === '') return 0;
  let pct = 0;
  while (s.endsWith('%')) {
    pct++;
    s = s.slice(0, -1);
  }
  if (grp !== '') s = s.split(grp).join('');
  if (dec !== '.') s = s.split(dec).join('.');
  if (!NUM_RE.test(s)) throw VALUE_ERR();
  return shiftDown(Number(s), 2 * pct);
});

function splitAround(a: unknown[], before: boolean): unknown {
  const text = toStr(a[0]);
  const delim = toStr(a[1]);
  const inst = Math.trunc(opt(a[2], 1));
  const ci = opt(a[3], 0) === 1;
  const matchEnd = opt(a[4], 0) === 1;
  if (delim === '') return before ? '' : text;
  if (inst === 0 || Math.abs(inst) > text.length) throw VALUE_ERR();
  const hay = ci ? text.toLowerCase() : text;
  const d = ci ? delim.toLowerCase() : delim;
  const occ: number[] = [];
  for (let p = hay.indexOf(d); p !== -1; p = hay.indexOf(d, p + d.length)) occ.push(p);
  const idx = inst > 0 ? inst - 1 : occ.length + inst;
  let pos: number;
  let len = d.length;
  if (idx >= 0 && idx < occ.length) pos = occ[idx];
  else if (matchEnd && inst > 0 && idx === occ.length) {
    pos = text.length;
    len = 0;
  } else if (matchEnd && inst < 0 && idx === -1) {
    pos = 0;
    len = 0;
  } else {
    if (a[5] !== undefined) return a[5];
    throw NA_ERR();
  }
  return before ? text.slice(0, pos) : text.slice(pos + len);
}
def('TEXTBEFORE', 2, 6, (a) => splitAround(a, true));
def('TEXTAFTER', 2, 6, (a) => splitAround(a, false));

// ---- DATE AND TIME ----

function dateArg(v: unknown): number {
  const s = toSerial(v);
  if (s < 0) throw NUM_ERR();
  return s;
}

function addMonths(serial: number, months: number): { y: number; m: number; d: number } {
  const { y, m, d } = serialToYMD(Math.floor(serial));
  const total = y * 12 + (m - 1) + months;
  const ny = Math.floor(total / 12);
  const nm = (total % 12 + 12) % 12 + 1;
  return { y: ny, m: nm, d: Math.min(d, daysInMonth(ny, nm)) };
}

def('TODAY', 0, 0, () => Math.floor(nowSerial()));
def('NOW', 0, 0, () => nowSerial());
def('DATE', 3, 3, (a) => {
  const y = Math.trunc(toNum(a[0]));
  const mo = Math.trunc(toNum(a[1]));
  const d = Math.trunc(toNum(a[2]));
  // Excel reads a year argument below 1900 as an offset from 1900, for DATE only
  return ymdToSerial(y >= 0 && y < 1900 ? y + 1900 : y, mo, d);
});
def('TIME', 3, 3, (a) => {
  const total = Math.trunc(toNum(a[0])) * 3600 + Math.trunc(toNum(a[1])) * 60 + Math.trunc(toNum(a[2]));
  if (total < 0) throw NUM_ERR();
  return (total / 86400) % 1;
});
def('YEAR', 1, 1, (a) => serialToYMD(dateArg(a[0])).y);
def('MONTH', 1, 1, (a) => serialToYMD(dateArg(a[0])).m);
def('DAY', 1, 1, (a) => serialToYMD(dateArg(a[0])).d);
function secondsOfDay(v: unknown): number {
  const s = dateArg(v);
  return Math.round((s - Math.floor(s)) * 86400) % 86400;
}
def('HOUR', 1, 1, (a) => Math.floor(secondsOfDay(a[0]) / 3600));
def('MINUTE', 1, 1, (a) => Math.floor(secondsOfDay(a[0]) / 60) % 60);
def('SECOND', 1, 1, (a) => secondsOfDay(a[0]) % 60);
def('WEEKDAY', 1, 2, (a) => {
  const wd = serialWeekday(dateArg(a[0]));
  const type = Math.trunc(opt(a[1], 1));
  if (type === 3) return (wd + 5) % 7;
  const start = type === 1 ? 1 : type === 2 ? 2 : type >= 11 && type <= 16 ? type - 9 : type === 17 ? 1 : 0;
  if (start === 0) throw NUM_ERR();
  return ((wd - start + 7) % 7) + 1;
});
function isoWeekNum(n: number): number {
  const isoWd = ((serialWeekday(n) + 5) % 7) + 1;
  const thursday = n + (4 - isoWd);
  const ty = serialToYMD(thursday).y;
  return Math.floor((thursday - ymdToSerial(ty, 1, 1)) / 7) + 1;
}
def('ISOWEEKNUM', 1, 1, (a) => isoWeekNum(Math.floor(dateArg(a[0]))));
def('WEEKNUM', 1, 2, (a) => {
  const n = Math.floor(dateArg(a[0]));
  const type = Math.trunc(opt(a[1], 1));
  if (type === 21) return isoWeekNum(n);
  const start = type === 1 ? 1 : type === 2 ? 2 : type >= 11 && type <= 16 ? type - 9 : type === 17 ? 1 : 0;
  if (start === 0) throw NUM_ERR();
  const jan1 = ymdToSerial(serialToYMD(n).y, 1, 1);
  const offset = (serialWeekday(jan1) - start + 7) % 7;
  return Math.floor((n - jan1 + offset) / 7) + 1;
});
def('EDATE', 2, 2, (a) => {
  const r = addMonths(dateArg(a[0]), Math.trunc(toNum(a[1])));
  const s = ymdToSerial(r.y, r.m, r.d);
  if (s < 1) throw NUM_ERR('Date out of range');
  return s;
});
def('EOMONTH', 2, 2, (a) => {
  const r = addMonths(dateArg(a[0]), Math.trunc(toNum(a[1])));
  const s = ymdToSerial(r.y, r.m, daysInMonth(r.y, r.m));
  if (s < 1) throw NUM_ERR('Date out of range');
  return s;
});
def('DATEDIF', 2, 3, (a) => {
  const s = Math.floor(dateArg(a[0]));
  const e = Math.floor(dateArg(a[1]));
  if (s > e) throw NUM_ERR();
  const u = a[2] === undefined ? 'D' : toStr(a[2]).toUpperCase();
  const p = serialToYMD(s);
  const q = serialToYMD(e);
  const months = (q.y - p.y) * 12 + (q.m - p.m) - (q.d < p.d ? 1 : 0);
  switch (u) {
    case 'Y': return Math.floor(months / 12);
    case 'M': return months;
    case 'D': return e - s;
    case 'YM': return months % 12;
    case 'MD': {
      if (q.d >= p.d) return q.d - p.d;
      const pm = q.m === 1 ? 12 : q.m - 1;
      const py = q.m === 1 ? q.y - 1 : q.y;
      return Math.max(0, daysInMonth(py, pm) - p.d + q.d);
    }
    case 'YD': {
      let anchor = ymdToSerial(q.y, p.m, Math.min(p.d, daysInMonth(q.y, p.m)));
      if (anchor > e) anchor = ymdToSerial(q.y - 1, p.m, Math.min(p.d, daysInMonth(q.y - 1, p.m)));
      return e - anchor;
    }
    default: throw NUM_ERR();
  }
});
def('DAYS', 2, 2, (a) => Math.floor(dateArg(a[0])) - Math.floor(dateArg(a[1])));

function days360(s: number, e: number, european: boolean): number {
  const p = serialToYMD(s);
  const q = serialToYMD(e);
  let d1 = p.d;
  let d2 = q.d;
  if (european) {
    if (d1 === 31) d1 = 30;
    if (d2 === 31) d2 = 30;
  } else {
    if (p.m === 2 && p.d === daysInMonth(p.y, 2)) {
      if (q.m === 2 && q.d === daysInMonth(q.y, 2)) d2 = 30;
      d1 = 30;
    }
    if (d2 === 31 && d1 >= 30) d2 = 30;
    if (d1 === 31) d1 = 30;
  }
  return (q.y - p.y) * 360 + (q.m - p.m) * 30 + (d2 - d1);
}
def('DAYS360', 2, 3, (a) => {
  const s = Math.floor(dateArg(a[0]));
  const e = Math.floor(dateArg(a[1]));
  const euro = a[2] !== undefined && toBool(a[2]);
  return s <= e ? days360(s, e, euro) : -days360(e, s, euro);
});
def('YEARFRAC', 2, 3, (a) => {
  let s = Math.floor(dateArg(a[0]));
  let e = Math.floor(dateArg(a[1]));
  const basis = Math.trunc(opt(a[2], 0));
  if (basis < 0 || basis > 4) throw NUM_ERR();
  if (s > e) [s, e] = [e, s];
  const days = e - s;
  switch (basis) {
    case 0: return days360(s, e, false) / 360;
    case 4: return days360(s, e, true) / 360;
    case 2: return days / 360;
    case 3: return days / 365;
    default: {
      const p = serialToYMD(s);
      const q = serialToYMD(e);
      if (p.y === q.y) return days / (isLeapYear(p.y) ? 366 : 365);
      const oneYearOn = ymdToSerial(p.y + 1, p.m, Math.min(p.d, daysInMonth(p.y + 1, p.m)));
      if (q.y === p.y + 1 && e <= oneYearOn) {
        const feb29a = isLeapYear(p.y) && s <= ymdToSerial(p.y, 2, 29);
        const feb29b = isLeapYear(q.y) && e >= ymdToSerial(q.y, 2, 29);
        return days / (feb29a || feb29b ? 366 : 365);
      }
      const avg = (ymdToSerial(q.y + 1, 1, 1) - ymdToSerial(p.y, 1, 1)) / (q.y - p.y + 1);
      return days / avg;
    }
  }
});

function holidaySet(v: unknown): Set<number> {
  const set = new Set<number>();
  if (v === undefined) return set;
  for (const h of flattenValues([v])) if (!isBlank(h)) set.add(Math.floor(toSerial(h)));
  return set;
}
const MAX_SERIAL = 2958465;
const checkSerial = (n: number): number => {
  if (n < 0 || n > MAX_SERIAL) throw NUM_ERR();
  return n;
};
const isWeekend = (n: number): boolean => {
  const wd = serialWeekday(n);
  return wd === 1 || wd === 7;
};
def('NETWORKDAYS', 2, 3, (a) => {
  const s = checkSerial(Math.floor(dateArg(a[0])));
  const e = checkSerial(Math.floor(dateArg(a[1])));
  const hol = holidaySet(a[2]);
  const lo = Math.min(s, e);
  const hi = Math.max(s, e);
  let count = 0;
  for (let n = lo; n <= hi; n++) if (!isWeekend(n) && !hol.has(n)) count++;
  return s <= e ? count : -count;
});
def('WORKDAY', 2, 3, (a) => {
  let n = checkSerial(Math.floor(dateArg(a[0])));
  let left = Math.trunc(toNum(a[1]));
  if (Math.abs(left) > MAX_SERIAL) throw NUM_ERR();
  const hol = holidaySet(a[2]);
  const step = left < 0 ? -1 : 1;
  left = Math.abs(left);
  while (left > 0) {
    n += step;
    if (!isWeekend(n) && !hol.has(n)) left--;
  }
  return checkSerial(n);
});
def('DATEVALUE', 1, 1, (a) => {
  const v = firstOf(a[0]);
  if (typeof v !== 'string') throw VALUE_ERR();
  const n = parseDateText(v);
  if (n === null) throw VALUE_ERR();
  return Math.floor(n);
});
def('TIMEVALUE', 1, 1, (a) => {
  const v = firstOf(a[0]);
  if (typeof v !== 'string') throw VALUE_ERR();
  const n = parseDateText(v);
  if (n === null) throw VALUE_ERR();
  return n - Math.floor(n);
});

// ---- LOOKUP AND REFERENCE ----

const blankToZero = (v: unknown): unknown => (v === null || v === undefined ? 0 : v);

function approxFlag(v: unknown): boolean {
  return v === undefined ? true : toBool(v);
}

def('VLOOKUP', 3, 4, (a) => {
  const tbl = toMatrix(a[1]);
  const col = Math.trunc(toNum(a[2]));
  if (col < 1) throw VALUE_ERR();
  if (col > (tbl[0]?.length ?? 0)) throw REF_ERR();
  const approx = approxFlag(a[3]);
  const idx = findIndex(a[0], tbl.map((r) => r[0]), approx ? { mode: -1, lastTie: true } : { mode: 2 });
  if (idx < 0) throw NA_ERR();
  return blankToZero(tbl[idx][col - 1]);
});
def('HLOOKUP', 3, 4, (a) => {
  const tbl = toMatrix(a[1]);
  const row = Math.trunc(toNum(a[2]));
  if (row < 1) throw VALUE_ERR();
  if (row > tbl.length) throw REF_ERR();
  const approx = approxFlag(a[3]);
  const idx = findIndex(a[0], tbl[0], approx ? { mode: -1, lastTie: true } : { mode: 2 });
  if (idx < 0) throw NA_ERR();
  return blankToZero(tbl[row - 1][idx]);
});
def('LOOKUP', 2, 3, (a) => {
  const look = toMatrix(a[1]);
  let vec: unknown[];
  let res: unknown[];
  if (a[2] !== undefined) {
    vec = flattenValues([a[1]]);
    res = flattenValues([a[2]]);
  } else if (look[0].length > look.length) {
    vec = look[0];
    res = look[look.length - 1];
  } else {
    vec = look.map((r) => r[0]);
    res = look.map((r) => r[r.length - 1]);
  }
  const idx = findIndex(a[0], vec, { mode: -1, lastTie: true });
  if (idx < 0 || idx >= res.length) throw NA_ERR();
  return blankToZero(res[idx]);
});
def('MATCH', 2, 3, (a) => {
  const type = Math.trunc(opt(a[2], 1));
  const vals = flattenValues([a[1]]);
  const idx = findIndex(a[0], vals, type === 0 ? { mode: 2 } : { mode: type > 0 ? -1 : 1, lastTie: true });
  if (idx < 0) throw NA_ERR();
  return idx + 1;
});
function xOptions(matchMode: unknown, searchMode: unknown): FindOptions {
  const mm = Math.trunc(opt(matchMode, 0));
  const sm = Math.trunc(opt(searchMode, 1));
  if (![0, 1, -1, 2].includes(mm) || ![1, -1, 2, -2].includes(sm)) throw VALUE_ERR();
  return { mode: mm, reverse: sm < 0 };
}
def('XMATCH', 2, 4, (a) => {
  const idx = findIndex(a[0], flattenValues([a[1]]), xOptions(a[2], a[3]));
  if (idx < 0) throw NA_ERR();
  return idx + 1;
});
def('XLOOKUP', 3, 6, (a) => {
  const look = toMatrix(a[1]);
  const vals = flattenValues([a[1]]);
  const idx = findIndex(a[0], vals, xOptions(a[4], a[5]));
  if (idx < 0) {
    if (a[3] !== undefined) return a[3];
    throw NA_ERR();
  }
  const ret = toMatrix(a[2]);
  if (look[0].length === 1) {
    const row = ret[idx];
    if (!row) throw NA_ERR();
    return row.length === 1 ? blankToZero(row[0]) : [row];
  }
  if (ret.some((r) => r[idx] === undefined && idx >= r.length)) throw NA_ERR();
  const col = ret.map((r) => r[idx]);
  return col.length === 1 ? blankToZero(col[0]) : col.map((v) => [v]);
});
def('INDEX', 2, 3, (a) => {
  const m = toMatrix(a[0]);
  let r = Math.trunc(toNum(a[1]));
  let c = a[2] === undefined ? undefined : Math.trunc(toNum(a[2]));
  if (c === undefined && m.length === 1 && m[0].length > 1) {
    c = r;
    r = 1;
  }
  if (r < 0 || (c !== undefined && c < 0)) throw VALUE_ERR();
  if (r > m.length || (c ?? 0) > m[0].length) throw REF_ERR();
  if (c === undefined) c = m[0].length === 1 ? 1 : 0;
  if (r === 0 && c === 0) return m;
  if (r === 0) return m.map((row) => [row[c as number - 1]]);
  if (c === 0) return [m[r - 1]];
  return blankToZero(m[r - 1][c - 1]);
});
def('ROW', 0, 1, (a, ctx) => {
  const ref = ctx?.refs?.[0];
  if (a.length === 0) {
    if (!ctx?.origin) throw VALUE_ERR('ROW() needs a cell context');
    return ctx.origin.row + 1;
  }
  if (!ref) throw VALUE_ERR('ROW needs a reference');
  if (ref.row1 === ref.row2) return ref.row1 + 1;
  const out: unknown[][] = [];
  for (let r = ref.row1; r <= ref.row2; r++) out.push([r + 1]);
  return out;
});
def('COLUMN', 0, 1, (a, ctx) => {
  const ref = ctx?.refs?.[0];
  if (a.length === 0) {
    if (!ctx?.origin) throw VALUE_ERR('COLUMN() needs a cell context');
    return ctx.origin.col + 1;
  }
  if (!ref) throw VALUE_ERR('COLUMN needs a reference');
  if (ref.col1 === ref.col2) return ref.col1 + 1;
  const row: unknown[] = [];
  for (let c = ref.col1; c <= ref.col2; c++) row.push(c + 1);
  return [row];
});
def('ROWS', 1, 1, (a) => toMatrix(a[0]).length);
def('COLUMNS', 1, 1, (a) => toMatrix(a[0])[0]?.length ?? 0);
def('ADDRESS', 2, 4, (a) => {
  const r = Math.trunc(toNum(a[0]));
  const c = Math.trunc(toNum(a[1]));
  const abs = Math.trunc(opt(a[2], 1));
  if (r < 1 || c < 1 || abs < 1 || abs > 4) throw VALUE_ERR();
  return formatCellRef({ row: r - 1, col: c - 1, absRow: abs === 1 || abs === 2, absCol: abs === 1 || abs === 3 });
});

// ---- INFORMATION ----

def('ISBLANK', 1, 1, (a) => mapUnary(a[0], isBlank));
def('ISNUMBER', 1, 1, (a) => mapUnary(a[0], (v) => (typeof v === 'number' && !Number.isNaN(v)) || v instanceof Date));
def('ISTEXT', 1, 1, (a) => mapUnary(a[0], (v) => typeof v === 'string' && v !== ''));
def('ISNONTEXT', 1, 1, (a) => mapUnary(a[0], (v) => !(typeof v === 'string' && v !== '')));
def('ISLOGICAL', 1, 1, (a) => mapUnary(a[0], (v) => typeof v === 'boolean'));
def('ISERROR', 1, 1, (a) => mapUnary(a[0], (v) => v instanceof FormulaError));
def('ISERR', 1, 1, (a) => mapUnary(a[0], (v) => v instanceof FormulaError && v.code !== '#N/A'));
def('ISNA', 1, 1, (a) => mapUnary(a[0], (v) => v instanceof FormulaError && v.code === '#N/A'));
def('ISEVEN', 1, 1, (a) => Math.trunc(toNum(a[0])) % 2 === 0);
def('ISODD', 1, 1, (a) => Math.abs(Math.trunc(toNum(a[0]))) % 2 === 1);
def('NA', 0, 0, () => {
  throw NA_ERR();
});
def('TYPE', 1, 1, (a) => {
  const v = a[0];
  if (Array.isArray(v)) return 64;
  if (v instanceof FormulaError) return 16;
  if (typeof v === 'string' && v !== '') return 2;
  if (typeof v === 'boolean') return 4;
  return 1;
});
const ERROR_TYPE_CODES: Record<string, number> = {
  '#NULL!': 1,
  '#DIV/0!': 2,
  '#VALUE!': 3,
  '#REF!': 4,
  '#NAME?': 5,
  '#NUM!': 6,
  '#N/A': 7,
};
def('ERROR.TYPE', 1, 1, (a) => {
  const v = a[0];
  const code = v instanceof FormulaError ? ERROR_TYPE_CODES[v.code] : undefined;
  if (code === undefined) throw NA_ERR();
  return code;
});

// ---- FINANCIAL ----

function fvCalc(rate: number, nper: number, pmt: number, pv: number, type: number): number {
  if (rate === 0) return -(pv + pmt * nper);
  const p = Math.pow(1 + rate, nper);
  return -(pv * p + (pmt * (1 + rate * type) * (p - 1)) / rate);
}
function pmtCalc(rate: number, nper: number, pv: number, fv: number, type: number): number {
  if (nper === 0) throw NUM_ERR();
  if (rate === 0) return -(pv + fv) / nper;
  const p = Math.pow(1 + rate, nper);
  return -(rate * (fv + pv * p)) / ((1 + rate * type) * (p - 1));
}
function ipmtCalc(rate: number, per: number, nper: number, pv: number, fv: number, type: number): number {
  if (per < 1 || per > nper) throw NUM_ERR();
  const pmt = pmtCalc(rate, nper, pv, fv, type);
  if (type === 1) {
    if (per === 1) return 0;
    return (fvCalc(rate, per - 2, pmt, pv, 1) - pmt) * rate;
  }
  return fvCalc(rate, per - 1, pmt, pv, 0) * rate;
}

def('PMT', 3, 5, (a) => pmtCalc(toNum(a[0]), toNum(a[1]), toNum(a[2]), opt(a[3], 0), opt(a[4], 0)));
def('FV', 3, 5, (a) => fvCalc(toNum(a[0]), toNum(a[1]), toNum(a[2]), opt(a[3], 0), opt(a[4], 0)));
def('PV', 3, 5, (a) => {
  const rate = toNum(a[0]);
  const nper = toNum(a[1]);
  const pmt = toNum(a[2]);
  const fv = opt(a[3], 0);
  const type = opt(a[4], 0);
  if (rate === 0) return -(fv + pmt * nper);
  const p = Math.pow(1 + rate, nper);
  return -(fv + (pmt * (1 + rate * type) * (p - 1)) / rate) / p;
});
def('NPER', 3, 5, (a) => {
  const rate = toNum(a[0]);
  const pmt = toNum(a[1]);
  const pv = toNum(a[2]);
  const fv = opt(a[3], 0);
  const type = opt(a[4], 0);
  if (rate === 0) {
    if (pmt === 0) throw NUM_ERR();
    return -(pv + fv) / pmt;
  }
  const z = (pmt * (1 + rate * type)) / rate;
  const ratio = (z - fv) / (pv + z);
  if (ratio <= 0) throw NUM_ERR();
  return Math.log(ratio) / Math.log(1 + rate);
});
def('RATE', 3, 6, (a) => {
  const nper = toNum(a[0]);
  const pmt = toNum(a[1]);
  const pv = toNum(a[2]);
  const fv = opt(a[3], 0);
  const type = opt(a[4], 0);
  let r = opt(a[5], 0.1);
  for (let i = 0; i < 100; i++) {
    const f = fvCalc(r, nper, pmt, pv, type) - fv;
    const h = 1e-7;
    const f2 = fvCalc(r + h, nper, pmt, pv, type) - fv;
    const d = (f2 - f) / h;
    if (d === 0 || !Number.isFinite(d)) break;
    const next = r - f / d;
    if (Math.abs(next - r) < 1e-10) return next;
    r = next;
  }
  throw NUM_ERR('RATE did not converge');
});
def('NPV', 2, 255, (a, ctx) => {
  const rate = toNum(a[0]);
  const flows = collectNumbers(a.slice(1), ctx ? { refs: ctx.refs?.slice(1) ?? null } : undefined);
  if (rate === -1) throw DIV0_ERR();
  return flows.reduce((t, v, i) => t + v / Math.pow(1 + rate, i + 1), 0);
});
def('IRR', 1, 2, (a) => {
  const flows = collectNumbers([a[0]]);
  if (!flows.some((v) => v > 0) || !flows.some((v) => v < 0)) throw NUM_ERR();
  const npv = (r: number): number => flows.reduce((t, v, i) => t + v / Math.pow(1 + r, i), 0);
  let r = opt(a[1], 0.1);
  for (let i = 0; i < 100; i++) {
    const f = npv(r);
    const h = 1e-7;
    const d = (npv(r + h) - f) / h;
    if (d === 0 || !Number.isFinite(d)) break;
    const next = r - f / d;
    if (next <= -1) break;
    if (Math.abs(next - r) < 1e-10) return next;
    r = next;
  }
  // bisection fallback
  let lo = -0.9999;
  let hi = 10;
  let flo = npv(lo);
  if (flo * npv(hi) > 0) throw NUM_ERR('IRR did not converge');
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    const fm = npv(mid);
    if (Math.abs(fm) < 1e-10) return mid;
    if (flo * fm < 0) hi = mid;
    else {
      lo = mid;
      flo = fm;
    }
  }
  return (lo + hi) / 2;
});
def('SLN', 3, 3, (a) => {
  const life = toNum(a[2]);
  if (life === 0) throw DIV0_ERR();
  return (toNum(a[0]) - toNum(a[1])) / life;
});
def('SYD', 4, 4, (a) => {
  const cost = toNum(a[0]);
  const salvage = toNum(a[1]);
  const life = toNum(a[2]);
  const per = toNum(a[3]);
  if (life <= 0 || per <= 0 || per > life) throw NUM_ERR();
  return ((cost - salvage) * (life - per + 1) * 2) / (life * (life + 1));
});
def('IPMT', 4, 6, (a) =>
  ipmtCalc(toNum(a[0]), toNum(a[1]), toNum(a[2]), toNum(a[3]), opt(a[4], 0), opt(a[5], 0))
);
def('PPMT', 4, 6, (a) => {
  const rate = toNum(a[0]);
  const per = toNum(a[1]);
  const nper = toNum(a[2]);
  const pv = toNum(a[3]);
  const fv = opt(a[4], 0);
  const type = opt(a[5], 0);
  return pmtCalc(rate, nper, pv, fv, type) - ipmtCalc(rate, per, nper, pv, fv, type);
});
function cumulative(a: unknown[], principal: boolean): number {
  const rate = toNum(a[0]);
  const nper = toNum(a[1]);
  const pv = toNum(a[2]);
  const start = Math.trunc(toNum(a[3]));
  const end = Math.trunc(toNum(a[4]));
  const type = toNum(a[5]);
  if (rate <= 0 || nper <= 0 || pv <= 0 || start < 1 || end < start || end > nper || (type !== 0 && type !== 1)) {
    throw NUM_ERR();
  }
  let total = 0;
  for (let p = start; p <= end; p++) {
    const i = ipmtCalc(rate, p, nper, pv, 0, type);
    total += principal ? pmtCalc(rate, nper, pv, 0, type) - i : i;
  }
  return total;
}
def('CUMIPMT', 6, 6, (a) => cumulative(a, false));
def('CUMPRINC', 6, 6, (a) => cumulative(a, true));
def('EFFECT', 2, 2, (a) => {
  const r = toNum(a[0]);
  const n = Math.trunc(toNum(a[1]));
  if (r <= 0 || n < 1) throw NUM_ERR();
  return Math.pow(1 + r / n, n) - 1;
});
def('NOMINAL', 2, 2, (a) => {
  const r = toNum(a[0]);
  const n = Math.trunc(toNum(a[1]));
  if (r <= 0 || n < 1) throw NUM_ERR();
  return n * (Math.pow(1 + r, 1 / n) - 1);
});

export const BUILTIN_FORMULA_FUNCTIONS: Record<string, FormulaFunction> = F;

/** Functions that must see error values in their arguments instead of propagating them. */
const ERROR_TOLERANT = new Set<string>([
  'COUNT', 'COUNTA', 'COUNTBLANK', 'COUNTIF', 'COUNTIFS', 'SUMIF', 'SUMIFS', 'AVERAGEIF', 'AVERAGEIFS',
  'MINIFS', 'MAXIFS', 'ISBLANK', 'ISNUMBER', 'ISTEXT', 'ISNONTEXT', 'ISLOGICAL', 'ISERROR', 'ISERR',
  'ISNA', 'TYPE', 'ERROR.TYPE', 'IFERROR', 'IFNA', 'ROWS', 'COLUMNS', 'ROW', 'COLUMN',
]);

// ==================== OPERATORS AND LAZY FUNCTIONS ====================

function applyBinary(op: string, l: unknown, r: unknown): unknown {
  switch (op) {
    case '+': return chk(toNum(l) + toNum(r));
    case '-': return chk(toNum(l) - toNum(r));
    case '*': return chk(toNum(l) * toNum(r));
    case '/': {
      const n = toNum(l);
      const d = toNum(r);
      if (d === 0) throw DIV0_ERR();
      return n / d;
    }
    case '^': {
      const x = toNum(l);
      const y = toNum(r);
      if (x === 0 && y === 0) throw NUM_ERR();
      if (x === 0 && y < 0) throw DIV0_ERR();
      return chk(Math.pow(x, y));
    }
    case '&': return toStr(l) + toStr(r);
    case '=':
    case '<>':
    case '!=':
    case '<':
    case '<=':
    case '>':
    case '>=':
      return compareOp(op, l, r);
    default:
      throw new FormulaError('#ERROR!', `Unknown operator: ${op}`);
  }
}

function safeBinary(op: string, l: unknown, r: unknown): unknown {
  if (l instanceof FormulaError) return l;
  if (r instanceof FormulaError) return r;
  try {
    return applyBinary(op, l, r);
  } catch (e) {
    if (e instanceof FormulaError) return e;
    throw e;
  }
}

/** Element-wise operator for array operands; 1-row or 1-column operands broadcast. */
function broadcastBinary(op: string, l: unknown, r: unknown): unknown[][] {
  const lm = Array.isArray(l) ? toMatrix(l) : null;
  const rm = Array.isArray(r) ? toMatrix(r) : null;
  const rows = Math.max(lm?.length ?? 1, rm?.length ?? 1);
  const cols = Math.max(lm?.[0]?.length ?? 1, rm?.[0]?.length ?? 1);
  const cell = (m: unknown[][] | null, scalar: unknown, i: number, j: number): unknown => {
    if (!m) return scalar;
    const row = m.length === 1 ? m[0] : m[i];
    if (!row) return NA_ERR();
    const v = row.length === 1 ? row[0] : row[j];
    return j >= row.length && row.length !== 1 ? NA_ERR() : v;
  };
  const out: unknown[][] = [];
  for (let i = 0; i < rows; i++) {
    const line: unknown[] = [];
    for (let j = 0; j < cols; j++) line.push(safeBinary(op, cell(lm, l, i, j), cell(rm, r, i, j)));
    out.push(line);
  }
  return out;
}

type Ev = (n: ASTNode) => unknown;
type LazyFn = (args: ASTNode[], ev: Ev) => unknown;

function needArgs(args: ASTNode[], min: number, max: number): void {
  if (args.length < min || args.length > max) throw VALUE_ERR('Wrong number of arguments');
}

const orZero = (v: unknown): unknown => (v === undefined ? 0 : v);

/** Functions that evaluate only the branches they need. Used while the builtin is not overridden. */
const LAZY: Record<string, LazyFn> = {
  IF: (args, ev) => {
    needArgs(args, 2, 3);
    const c = ev(args[0]);
    if (c instanceof FormulaError) return c;
    if (Array.isArray(c)) {
      return F.IF([c, ev(args[1]), args.length > 2 ? ev(args[2]) : undefined]);
    }
    if (toBool(c)) return orZero(ev(args[1]));
    return args.length > 2 ? orZero(ev(args[2])) : false;
  },
  IFS: (args, ev) => {
    needArgs(args, 2, 254);
    if (args.length % 2 !== 0) throw NA_ERR();
    for (let i = 0; i < args.length; i += 2) {
      const c = ev(args[i]);
      if (c instanceof FormulaError) return c;
      if (toBool(c)) return orZero(ev(args[i + 1]));
    }
    throw NA_ERR();
  },
  IFERROR: (args, ev) => {
    needArgs(args, 2, 2);
    const v = ev(args[0]);
    return v instanceof FormulaError ? orZero(ev(args[1])) : v;
  },
  IFNA: (args, ev) => {
    needArgs(args, 2, 2);
    const v = ev(args[0]);
    return v instanceof FormulaError && v.code === '#N/A' ? orZero(ev(args[1])) : v;
  },
  SWITCH: (args, ev) => {
    needArgs(args, 3, 255);
    const x = ev(args[0]);
    if (x instanceof FormulaError) return x;
    for (let i = 1; i + 1 < args.length; i += 2) {
      const v = ev(args[i]);
      if (v instanceof FormulaError) return v;
      if (compareValues(x, v) === 0 && typeRank(x instanceof Date ? 0 : x) === typeRank(v instanceof Date ? 0 : v)) return orZero(ev(args[i + 1]));
    }
    if ((args.length - 1) % 2 === 1) return orZero(ev(args[args.length - 1]));
    throw NA_ERR();
  },
  CHOOSE: (args, ev) => {
    needArgs(args, 2, 255);
    const idx = ev(args[0]);
    if (idx instanceof FormulaError) return idx;
    const i = Math.trunc(toNum(idx));
    if (i < 1 || i >= args.length) throw VALUE_ERR('CHOOSE index out of range');
    return orZero(ev(args[i]));
  },
};

// ==================== ENGINE ====================

export interface FormulaCellProvider {
  getRawCellValue: (row: number, col: number) => unknown;
  getFormula?: (row: number, col: number) => string | undefined;
  /**
   * Optional per-cell/column guard. When it returns `false`, a string starting with `=` from
   * `getRawCellValue` is returned as literal text instead of being evaluated as a formula.
   */
  isFormulaAllowed?: (row: number, col: number) => boolean;
  /**
   * Size of the used area, counted from A1: the number of rows and columns that can hold data.
   * Whole column and whole row references (A:A, 1:1) are cut to this area. Without it they
   * evaluate to #REF!, because the engine will not scan a million empty cells.
   */
  getUsedRange?: () => { rows: number; cols: number } | null | undefined;
  /**
   * Returns the provider for a sheet name as written in a formula (Sheet1!A1, 'My Sheet'!A1),
   * or null or undefined when there is no such sheet. Return the same object for the same
   * sheet every time, since memoisation and cycle detection are keyed on it. Without this
   * method every sheet-qualified reference evaluates to #REF!.
   */
  resolveSheet?: (name: string) => FormulaCellProvider | null | undefined;
}

interface EvalCtx {
  provider: FormulaCellProvider;
  visiting: Set<string>;
  origin: { row: number; col: number } | undefined;
  memo: Map<number, unknown> | null;
  /** Context of the sheet the evaluation started in. Unset on that context itself. */
  rootCx?: EvalCtx;
  /** Per sheet identity, 0 for the sheet evaluation started in. Prefixes cycle detection keys. */
  sid: number;
  shared: SheetShared;
}

/** Sheet identities and per sheet memos, shared by every context of one evaluation or pass. */
interface SheetShared {
  ids: Map<FormulaCellProvider, number>;
  memos: Map<FormulaCellProvider, Map<number, unknown>>;
}

const newShared = (): SheetShared => ({ ids: new Map(), memos: new Map() });

/**
 * OFFSET and INDIRECT read cells chosen at evaluation time, so the engine evaluates them itself
 * rather than through the function table. They are not in getRegisteredFunctions. Registering a
 * function with one of these names replaces the engine version.
 */
const REFERENCE_FUNCTIONS = new Set(['OFFSET', 'INDIRECT']);

/** Dependency key for a cell on a named sheet. Plain row:col keys belong to the evaluated sheet. */
function sheetCellKey(sheet: string, row: number, col: number): string {
  return `${sheet.toLowerCase()}!${cellKey(row, col)}`;
}

interface WholeRef {
  sheet?: string;
  row1: number;
  col1: number;
  row2: number;
  col2: number;
}

/** Built-in functions that give a new result on every call. */
export const VOLATILE_FUNCTIONS: readonly string[] = ['NOW', 'TODAY', 'RAND', 'RANDBETWEEN', 'OFFSET', 'INDIRECT'];

/** Most cells one range may read. */
const MAX_RANGE_CELLS = 5_000_000;

const MEMO_COL_SPAN = 67_108_864; // 2^26, keeps row * span + col a safe integer

function visitKey(cx: EvalCtx, row: number, col: number): string {
  return cx.sid === 0 ? cellKey(row, col) : `${cx.sid}!${cellKey(row, col)}`;
}

function firstError(args: unknown[]): FormulaError | null {
  for (let i = 0; i < args.length; i++) {
    const v = args[i];
    if (v instanceof FormulaError) return v;
    if (Array.isArray(v)) {
      const e = firstError(v);
      if (e) return e;
    }
  }
  return null;
}

/** A sheet name that reaches outside the workbook, such as `[book.xlsx]S` or a file path. */
const EXTERNAL_SHEET = /[[\]\\/:?*|]/;

/**
 * True when a formula uses only built-in functions and cells in the same workbook, so it cannot
 * fetch anything or run a command when a spreadsheet program opens it.
 */
export function isSelfContainedFormula(formula: string): boolean {
  let ast: ASTNode;
  try {
    ast = parserOnly.parse(formula);
  } catch {
    return false;
  }
  const ok = (node: ASTNode): boolean => {
    switch (node.type) {
      case 'Cell':
      case 'Range':
        return node.sheet === undefined || !EXTERNAL_SHEET.test(node.sheet);
      case 'Unary':
      case 'Percent':
        return ok(node.expr);
      case 'Binary':
        return ok(node.left) && ok(node.right);
      case 'Call':
        return (
          (Object.hasOwn(BUILTIN_FORMULA_FUNCTIONS, node.name) || REFERENCE_FUNCTIONS.has(node.name)) &&
          node.args.every(ok)
        );
      case 'Array':
        return node.rows.every((r) => r.every(ok));
      default:
        return true;
    }
  };
  return ok(ast);
}

/**
 * Stateful Formula Engine with AST caching, DAG dependency tracking,
 * circular reference detection, memoised evaluation and custom function registration.
 */
export class FormulaEngine {
  #functions: Record<string, FormulaFunction> = { ...BUILTIN_FORMULA_FUNCTIONS };
  #astCache = new Map<string, ASTNode>();
  /** dependency graph: cellKey -> Set of cellKeys it depends on */
  #dependencies = new Map<string, Set<string>>();
  /** reverse graph: cellKey -> Set of cellKeys that depend on it */
  #dependents = new Map<string, Set<string>>();
  /** memo shared across evaluate() calls while a pass is open */
  #passMemo: Map<number, unknown> | null = null;
  #passProvider: FormulaCellProvider | null = null;
  #passShared: SheetShared | null = null;
  /** cells whose formula calls OFFSET or INDIRECT, so their precedents are only known at evaluation time */
  #volatileCells = new Set<string>();
  /** whole row and whole column references per cell, which cannot be listed one cell at a time */
  #wholeRefs = new Map<string, WholeRef[]>();
  /** the same references grouped by bounds, so many formulas sharing one reference cost one check per edit */
  #wholeIndex = new Map<string, { ref: WholeRef; origins: Set<string> }>();
  #volatileNames = new Set<string>(VOLATILE_FUNCTIONS);

  /**
   * Counters for callers that cache results. `evaluations` counts formula bodies evaluated,
   * `volatile` counts calls to a volatile function, `unsafe` counts results that depend on the
   * evaluation path (a circular reference or a chain too deep), and `functionsVersion` changes
   * when a function is registered.
   */
  public readonly stats = { evaluations: 0, volatile: 0, unsafe: 0, functionsVersion: 0 };

  /**
   * Set by an `evaluate` call that collects results. Holds the keys of cells that returned an
   * array, whose collected value is only the first element.
   */
  public arrayCells: Set<number> = new Set();
  /** Tells Vue never to wrap the engine in a Proxy, which its private fields do not survive. */
  readonly __v_skip = true;
  #collecting: Map<number, unknown> | null = null;

  constructor() {
    // A formula sheet finds its evaluator here, so the grid does not load it before formulas
    provideSheetEvaluator(createSheetEvaluator, this);
  }

  /** Pass `volatile: true` for a function whose result can change between calls with the same arguments. */
  public registerFunction(name: string, fn: FormulaFunction, options?: { volatile?: boolean }): void {
    const key = name.toUpperCase();
    this.#functions[key] = fn;
    if (options?.volatile) this.#volatileNames.add(key);
    else if (!VOLATILE_FUNCTIONS.includes(key)) this.#volatileNames.delete(key);
    this.stats.functionsVersion++;
  }

  public getRegisteredFunctions(): string[] {
    return Object.keys(this.#functions).sort();
  }

  /**
   * Opens an evaluation pass. Until endPass() is called, formula cell results are memoised
   * across evaluate() calls (use it when rendering many cells from one consistent snapshot).
   * Call invalidate() whenever the underlying data changes while a pass is open.
   * Without a pass every evaluate() call uses its own short lived memo, which is always correct.
   */
  public beginPass(): void {
    this.#passMemo = new Map();
    this.#passProvider = null;
    this.#passShared = null;
  }

  public endPass(): void {
    this.#passMemo = null;
    this.#passProvider = null;
    this.#passShared = null;
  }

  #dayFirst = false;

  /**
   * Set the locale that decides how numeric dates are read. In a day-first locale `3/5/2024` is
   * the 3rd of May, and `3.5.2024` and `3-5-2024` are read too. With none it is month first, as
   * Excel's US setting reads it. Discards memoised results. `DOLLAR` is not affected.
   */
  public setLocale(locale: string | undefined): void {
    const next = isDayFirst(locale);
    if (next === this.#dayFirst) return;
    this.#dayFirst = next;
    this.invalidate();
  }

  /** Discards memoised results. Safe to call at any time. */
  public invalidate(): void {
    this.#passMemo?.clear();
    this.#passProvider = null;
    this.#passShared = null;
  }

  public parse(formula: string): ASTNode {
    const body = formula.startsWith('=') ? formula.slice(1) : formula;
    const cached = this.#astCache.get(body);
    if (cached) return cached;
    const tokens = tokenize(body);
    const ast = new Parser(tokens).parse();
    if (this.#astCache.size >= 20_000) this.#astCache.clear();
    this.#astCache.set(body, ast);
    return ast;
  }

  /**
   * Lists the cells a formula reads as `row:col` keys. References on another sheet carry the
   * lower case sheet name as a prefix (`sheet2!0:0`). Whole row and whole column references
   * are not listed, see extractWholeReferences. OFFSET and INDIRECT targets are not known
   * before evaluation, see isVolatile.
   */
  public extractDependencies(formula: string): string[] {
    const ast = this.parse(formula);
    const deps = new Set<string>();
    const visit = (node: ASTNode): void => {
      switch (node.type) {
        case 'Cell':
          deps.add(node.sheet === undefined ? cellKey(node.ref.row, node.ref.col) : sheetCellKey(node.sheet, node.ref.row, node.ref.col));
          break;
        case 'Range': {
          if (node.whole) break;
          const r1 = Math.min(node.start.row, node.end.row);
          const r2 = Math.max(node.start.row, node.end.row);
          const c1 = Math.min(node.start.col, node.end.col);
          const c2 = Math.max(node.start.col, node.end.col);
          for (let r = r1; r <= r2; r++) {
            for (let c = c1; c <= c2; c++) deps.add(node.sheet === undefined ? cellKey(r, c) : sheetCellKey(node.sheet, r, c));
          }
          break;
        }
        case 'Unary':
        case 'Percent':
          visit(node.expr);
          break;
        case 'Binary':
          visit(node.left);
          visit(node.right);
          break;
        case 'Call':
          for (const arg of node.args) visit(arg);
          break;
        case 'Array':
          for (const row of node.rows) for (const item of row) visit(item);
          break;
        default:
          break;
      }
    };
    visit(ast);
    return Array.from(deps);
  }

  /** Whole row and whole column references in a formula, as inclusive bounds with the grid limits as open ends. */
  public extractWholeReferences(formula: string): WholeRef[] {
    const out: WholeRef[] = [];
    this.#walk(this.parse(formula), (node) => {
      if (node.type === 'Range' && node.whole) {
        out.push({
          sheet: node.sheet,
          row1: Math.min(node.start.row, node.end.row),
          col1: Math.min(node.start.col, node.end.col),
          row2: Math.max(node.start.row, node.end.row),
          col2: Math.max(node.start.col, node.end.col),
        });
      }
    });
    return out;
  }

  /** True when the formula calls OFFSET or INDIRECT, which can read any cell. Overridden functions do not count. */
  public isVolatile(formula: string): boolean {
    let found = false;
    this.#walk(this.parse(formula), (node) => {
      if (node.type === 'Call' && REFERENCE_FUNCTIONS.has(node.name) && !this.#functions[node.name]) {
        found = true;
      }
    });
    return found;
  }

  #walk(node: ASTNode, fn: (n: ASTNode) => void): void {
    fn(node);
    switch (node.type) {
      case 'Unary':
      case 'Percent':
        this.#walk(node.expr, fn);
        break;
      case 'Binary':
        this.#walk(node.left, fn);
        this.#walk(node.right, fn);
        break;
      case 'Call':
        for (const arg of node.args) this.#walk(arg, fn);
        break;
      case 'Array':
        for (const row of node.rows) for (const item of row) this.#walk(item, fn);
        break;
      default:
        break;
    }
  }

  #dropWholeRefs(key: string): void {
    const old = this.#wholeRefs.get(key);
    if (!old) return;
    this.#wholeRefs.delete(key);
    for (const w of old) {
      const id = `${w.sheet?.toLowerCase() ?? ''}|${w.row1}|${w.col1}|${w.row2}|${w.col2}`;
      const entry = this.#wholeIndex.get(id);
      if (!entry) continue;
      entry.origins.delete(key);
      if (entry.origins.size === 0) this.#wholeIndex.delete(id);
    }
  }

  /**
   * The cells and ranges a formula reads, as zero based bounds. A range is one entry, not one
   * entry per cell, so a formula over a whole column stays cheap to describe. A whole row or
   * column gives bounds that run to the grid limit. References to another sheet are left out,
   * because they are not cells of this one.
   */
  public extractReferences(formula: string, self?: FormulaCellProvider): {
    cells: Array<{ row: number; col: number }>;
    ranges: Array<{ r1: number; r2: number; c1: number; c2: number }>;
  } {
    const cells: Array<{ row: number; col: number }> = [];
    const ranges: Array<{ r1: number; r2: number; c1: number; c2: number }> = [];
    // A reference qualified with the sheet's own name is a same-sheet precedent
    const isSelf = (sheet: string): boolean => self !== undefined && self.resolveSheet?.(sheet) === self;
    const visit = (node: ASTNode): void => {
      switch (node.type) {
        case 'Cell':
          if (node.sheet !== undefined && !isSelf(node.sheet)) break;
          cells.push({ row: node.ref.row, col: node.ref.col });
          break;
        case 'Range':
          if (node.sheet !== undefined && !isSelf(node.sheet)) break;
          ranges.push({
            r1: Math.min(node.start.row, node.end.row),
            r2: Math.max(node.start.row, node.end.row),
            c1: Math.min(node.start.col, node.end.col),
            c2: Math.max(node.start.col, node.end.col),
          });
          break;
        case 'Unary':
        case 'Percent':
          visit(node.expr);
          break;
        case 'Binary':
          visit(node.left);
          visit(node.right);
          break;
        case 'Call':
          for (const arg of node.args) visit(arg);
          break;
        case 'Array':
          for (const row of node.rows) for (const item of row) visit(item);
          break;
        default:
          break;
      }
    };
    visit(this.parse(formula));
    return { cells, ranges };
  }

  public updateDependencies(row: number, col: number, formula: string | undefined): void {
    const key = cellKey(row, col);
    this.#volatileCells.delete(key);
    this.#dropWholeRefs(key);
    // Remove old edges
    const oldDeps = this.#dependencies.get(key);
    if (oldDeps) {
      for (const dep of oldDeps) {
        this.#dependents.get(dep)?.delete(key);
      }
      this.#dependencies.delete(key);
    }

    if (!formula || !formula.startsWith('=')) return;

    try {
      const nextDeps = new Set(this.extractDependencies(formula));
      if (this.isVolatile(formula)) this.#volatileCells.add(key);
      const whole = this.extractWholeReferences(formula);
      if (whole.length > 0) {
        this.#wholeRefs.set(key, whole);
        for (const w of whole) {
          const id = `${w.sheet?.toLowerCase() ?? ''}|${w.row1}|${w.col1}|${w.row2}|${w.col2}`;
          let entry = this.#wholeIndex.get(id);
          if (!entry) this.#wholeIndex.set(id, (entry = { ref: w, origins: new Set() }));
          entry.origins.add(key);
        }
      }
      this.#dependencies.set(key, nextDeps);
      for (const dep of nextDeps) {
        if (!this.#dependents.has(dep)) this.#dependents.set(dep, new Set());
        this.#dependents.get(dep)!.add(key);
      }
    } catch {
      // Syntax error will surface on evaluation
    }
  }

  /**
   * Returns all cells impacted when (row, col) changes, in topological order. Pass `sheet` when
   * the changed cell is on another sheet than the registered formulas. Cells that use OFFSET or
   * INDIRECT are always included, and so are cells with whole row or whole column references
   * that cover the changed cell.
   */
  public getAffectedCells(row: number, col: number, sheet?: string): Array<{ row: number; col: number }> {
    const startKey = sheet === undefined ? cellKey(row, col) : sheetCellKey(sheet, row, col);
    const visited = new Set<string>();
    const order: string[] = [];

    const covering = (k: string): string[] => {
      if (this.#wholeIndex.size === 0) return [];
      const at = k.lastIndexOf('!');
      const from = at < 0 ? undefined : k.slice(0, at);
      const [r, c] = (at < 0 ? k : k.slice(at + 1)).split(':').map(Number);
      const out: string[] = [];
      for (const { ref: w, origins } of this.#wholeIndex.values()) {
        if (w.sheet?.toLowerCase() === from && r >= w.row1 && r <= w.row2 && c >= w.col1 && c <= w.col2) {
          for (const o of origins) out.push(o);
        }
      }
      return out;
    };

    const dfs = (k: string): void => {
      const direct = this.#dependents.get(k);
      const extra = covering(k);
      const all: Iterable<string> = extra.length === 0 ? direct ?? [] : new Set<string>([...(direct ?? []), ...extra]);
      for (const dep of all) {
        if (!visited.has(dep)) {
          visited.add(dep);
          dfs(dep);
          order.push(dep);
        }
      }
    };

    dfs(startKey);
    for (const v of this.#volatileCells) {
      if (!visited.has(v) && v !== startKey) {
        visited.add(v);
        dfs(v);
        order.push(v);
      }
    }
    return order.reverse().map((k) => {
      const [r, c] = k.split(':').map(Number);
      return { row: r, col: c };
    });
  }

  public evaluate(
    formula: string,
    provider: FormulaCellProvider,
    origin?: { row: number; col: number },
    visiting = new Set<string>(),
    collect?: Map<number, unknown>
  ): unknown {
    if (!formula.startsWith('=')) return formula;
    let memo: Map<number, unknown> | null = null;
    let shared: SheetShared;
    if (collect) {
      // The caller wants every formula cell result, keyed by row * 2^26 + col
      memo = collect;
      this.#collecting = collect;
      this.arrayCells = new Set();
      shared = newShared();
    } else if (this.#passMemo) {
      if (this.#passProvider !== provider) {
        this.#passMemo.clear();
        this.#passShared = null;
        this.#passProvider = provider;
      }
      memo = this.#passMemo;
      shared = this.#passShared ??= newShared();
    } else {
      shared = newShared();
    }
    const cx: EvalCtx = { provider, visiting, origin, memo, sid: 0, shared };
    const res = this.#evalFormula(formula, cx, origin);
    if (memo && origin && !Array.isArray(res)) memo.set(origin.row * MEMO_COL_SPAN + origin.col, res);
    return res;
  }

  /**
   * Reads formula text and, unless `evaluate` is false, works it out, without storing anything.
   * `ok: false` carries the reason the text cannot be read. A formula that reads but fails, such as
   * `=1/0`, is `ok: true` with a `FormulaError` as `value`.
   */
  public probe(
    formula: string,
    provider: FormulaCellProvider,
    origin?: { row: number; col: number },
    evaluate = true
  ): { ok: true; value: unknown } | { ok: false; message: string } {
    try {
      this.parse(formula);
      return { ok: true, value: evaluate ? this.evaluate(formula, provider, origin) : undefined };
    } catch (e) {
      return { ok: false, message: e instanceof FormulaError ? (e.detail ?? e.code) : e instanceof Error ? e.message : String(e) };
    }
  }

  #evalFormula(formula: string, cx: EvalCtx, origin?: { row: number; col: number }): unknown {
    const originKey = origin ? visitKey(cx, origin.row, origin.col) : null;
    this.stats.evaluations++;
    if (originKey !== null) {
      if (cx.visiting.has(originKey)) {
        this.stats.unsafe++;
        return new FormulaError('#CIRC!', `Circular reference at ${originKey}`);
      }
      cx.visiting.add(originKey);
    }
    const prevOrigin = cx.origin;
    cx.origin = origin;
    const prevDayFirst = dayFirstActive;
    dayFirstActive = this.#dayFirst;

    try {
      const ast = this.parse(formula);
      return this.#evalNode(ast, cx);
    } catch (err) {
      if (isFormulaError(err)) return err;
      if (err instanceof RangeError) {
        this.stats.unsafe++;
        return new FormulaError('#ERROR!', 'Formula dependency chain too deep');
      }
      return new FormulaError('#ERROR!', err instanceof Error ? err.message : String(err));
    } finally {
      if (originKey !== null) cx.visiting.delete(originKey);
      cx.origin = prevOrigin;
      dayFirstActive = prevDayFirst;
    }
  }

  #resolveCell(row: number, col: number, cx: EvalCtx): unknown {
    const provider = cx.provider;
    let formula = provider.getFormula?.(row, col);
    if (!formula || formula.charCodeAt(0) !== 61) {
      const raw = provider.getRawCellValue(row, col);
      if (provider.isFormulaAllowed?.(row, col) === false || typeof raw !== 'string' || raw.charCodeAt(0) !== 61) {
        return raw;
      }
      formula = raw;
    }
    const memoKey = row * MEMO_COL_SPAN + col;
    if (cx.memo) {
      const hit = cx.memo.get(memoKey);
      if (hit !== undefined || cx.memo.has(memoKey)) return hit;
    }
    if (cx.visiting.size > 0 && cx.visiting.has(visitKey(cx, row, col))) {
      this.stats.unsafe++;
      return new FormulaError('#CIRC!', `Circular reference at ${cellKey(row, col)}`);
    }
    if (!cx.memo) cx.memo = new Map();
    let res = this.#evalFormula(formula, cx, { row, col });
    if (Array.isArray(res)) {
      res = firstOf(res);
      if (cx.memo === this.#collecting) this.arrayCells.add(memoKey);
    }
    cx.memo.set(memoKey, res);
    return res;
  }

  /** Context for another sheet, or null when the provider has no such sheet. */
  #sheetContext(name: string, cx: EvalCtx): EvalCtx | null {
    const root = cx.rootCx ?? cx;
    const target = root.provider.resolveSheet?.(name);
    if (!target) return null;
    if (target === root.provider) return root;
    // A result that reads another sheet cannot be cached by the sheet that owns the formula
    this.stats.volatile++;
    const shared = root.shared;
    let sid = shared.ids.get(target);
    if (sid === undefined) {
      sid = shared.ids.size + 1;
      shared.ids.set(target, sid);
    }
    let memo = shared.memos.get(target);
    if (!memo) {
      memo = new Map();
      shared.memos.set(target, memo);
    }
    return { provider: target, visiting: root.visiting, origin: cx.origin, memo, rootCx: root, sid, shared };
  }

  /** Reads a rectangle into a matrix. Whole row and column references are cut to the used range. */
  #readRange(r1: number, c1: number, r2In: number, c2In: number, whole: boolean, cx: EvalCtx): unknown[][] {
    let r2 = r2In;
    let c2 = c2In;
    if (whole) {
      const used = cx.provider.getUsedRange?.();
      if (!used) throw REF_ERR('Whole row and column references need a provider with getUsedRange');
      r2 = Math.min(r2, used.rows - 1);
      c2 = Math.min(c2, used.cols - 1);
      if (r2 < r1 || c2 < c1) return [[undefined]];
    }
    // One cell of text must not be able to hang the page
    if ((r2 - r1 + 1) * (c2 - c1 + 1) > MAX_RANGE_CELLS) throw NUM_ERR('Range too large');
    const matrix: unknown[][] = new Array<unknown[]>(r2 - r1 + 1);
    for (let r = r1; r <= r2; r++) {
      const rowVals: unknown[] = new Array<unknown>(c2 - c1 + 1);
      for (let c = c1; c <= c2; c++) {
        rowVals[c - c1] = this.#resolveCell(r, c, cx);
      }
      matrix[r - r1] = rowVals;
    }
    return matrix;
  }

  /** OFFSET and INDIRECT. They read cells chosen at evaluation time, so they get the context, not values. */
  #evalReferenceFunction(node: Extract<ASTNode, { type: 'Call' }>, cx: EvalCtx): unknown {
    const args = node.args;
    const num = (n: ASTNode): number => {
      const v = this.#evalNode(n, cx);
      if (v instanceof FormulaError) throw v;
      return Math.trunc(toNum(v));
    };
    if (node.name === 'INDIRECT') {
      needArgs(args, 1, 2);
      const text = this.#evalNode(args[0], cx);
      if (text instanceof FormulaError) throw text;
      const a1 = args.length > 1 ? this.#evalNode(args[1], cx) : true;
      if (a1 instanceof FormulaError) throw a1;
      if (args.length > 1 && !toBool(a1)) throw REF_ERR('R1C1 style is not supported');
      const t = firstOf(text);
      if (typeof t !== 'string' || t.trim() === '') throw REF_ERR('INDIRECT needs a reference as text');
      let target: ASTNode;
      try {
        target = new Parser(tokenize(t.trim())).parse();
      } catch (e) {
        if (e instanceof FormulaError) throw REF_ERR(`Invalid reference: ${t}`);
        throw e;
      }
      if (target.type !== 'Cell' && target.type !== 'Range') throw REF_ERR(`Invalid reference: ${t}`);
      return this.#evalNode(target, cx);
    }
    needArgs(args, 3, 5);
    const base = args[0];
    if (base.type !== 'Cell' && base.type !== 'Range') throw VALUE_ERR('OFFSET needs a reference');
    const info = refInfoOf(base) as FormulaRefInfo;
    const rows = num(args[1]);
    const cols = num(args[2]);
    const height = args.length > 3 && args[3].type !== 'Empty' ? num(args[3]) : info.row2 - info.row1 + 1;
    const width = args.length > 4 && args[4].type !== 'Empty' ? num(args[4]) : info.col2 - info.col1 + 1;
    const top = info.row1 + rows;
    const left = info.col1 + cols;
    if (height < 1 || width < 1 || top < 0 || left < 0 || top + height - 1 > MAX_ROW || left + width - 1 > MAX_COL) {
      throw REF_ERR('OFFSET result is outside the grid');
    }
    const sc = base.sheet === undefined ? cx : this.#sheetContext(base.sheet, cx);
    if (!sc) throw REF_ERR(`Unknown sheet: ${base.sheet}`);
    const whole = base.type === 'Range' && base.whole === true && args.length <= 3;
    if (height === 1 && width === 1 && !whole) return this.#resolveCell(top, left, sc);
    return this.#readRange(top, left, top + height - 1, left + width - 1, whole, sc);
  }

  #evalNode(node: ASTNode, cx: EvalCtx): unknown {
    switch (node.type) {
      case 'Number':
        return node.value;
      case 'String':
        return node.value;
      case 'Boolean':
        return node.value;
      case 'Error':
        return new FormulaError(node.code);
      case 'Empty':
        return undefined;
      case 'Cell': {
        const sc = node.sheet === undefined ? cx : this.#sheetContext(node.sheet, cx);
        if (!sc) return REF_ERR(`Unknown sheet: ${node.sheet}`);
        return this.#resolveCell(node.ref.row, node.ref.col, sc);
      }
      case 'Range': {
        const sc = node.sheet === undefined ? cx : this.#sheetContext(node.sheet, cx);
        if (!sc) return REF_ERR(`Unknown sheet: ${node.sheet}`);
        return this.#readRange(
          Math.min(node.start.row, node.end.row),
          Math.min(node.start.col, node.end.col),
          Math.max(node.start.row, node.end.row),
          Math.max(node.start.col, node.end.col),
          node.whole === true,
          sc
        );
      }
      case 'Array':
        return node.rows.map((row) => row.map((item) => this.#evalNode(item, cx)));
      case 'Unary': {
        const val = this.#evalNode(node.expr, cx);
        if (val instanceof FormulaError) return val;
        if (node.op === '+') return val;
        try {
          return mapUnary(val, (x) => {
            if (x instanceof FormulaError) return x;
            return -toNum(x);
          });
        } catch (e) {
          if (e instanceof FormulaError) return e;
          throw e;
        }
      }
      case 'Percent': {
        const val = this.#evalNode(node.expr, cx);
        if (val instanceof FormulaError) return val;
        try {
          return mapUnary(val, (x) => (x instanceof FormulaError ? x : shiftDown(toNum(x), 2)));
        } catch (e) {
          if (e instanceof FormulaError) return e;
          throw e;
        }
      }
      case 'Binary': {
        const l = this.#evalNode(node.left, cx);
        if (l instanceof FormulaError) return l;
        const r = this.#evalNode(node.right, cx);
        if (r instanceof FormulaError) return r;
        if (Array.isArray(l) || Array.isArray(r)) return broadcastBinary(node.op, l, r);
        return safeBinary(node.op, l, r);
      }
      case 'Call':
        return this.#evalCall(node, cx);
    }
  }

  #evalCall(node: Extract<ASTNode, { type: 'Call' }>, cx: EvalCtx): unknown {
    const fn = this.#functions[node.name];
    if (!fn && REFERENCE_FUNCTIONS.has(node.name)) {
      this.stats.volatile++;
      try {
        return this.#evalReferenceFunction(node, cx);
      } catch (e) {
        if (e instanceof FormulaError) return e;
        throw e;
      }
    }
    if (!fn) return new FormulaError('#NAME?', `Unknown function: ${node.name}`);
    const builtin = BUILTIN_FORMULA_FUNCTIONS[node.name] === fn;
    if (this.#volatileNames.has(node.name)) this.stats.volatile++;
    try {
      if (builtin) {
        const lazy = LAZY[node.name];
        if (lazy) return lazy(node.args, (n) => this.#evalNode(n, cx));
      }
      const argNodes = node.args;
      const args: unknown[] = new Array<unknown>(argNodes.length);
      for (let i = 0; i < argNodes.length; i++) args[i] = this.#evalNode(argNodes[i], cx);
      if (!builtin || !ERROR_TOLERANT.has(node.name)) {
        const e = firstError(args);
        if (e) return e;
      }
      const out = fn(args, { refs: node.refs, origin: cx.origin });
      if (typeof out === 'number' && !Number.isFinite(out)) return NUM_ERR();
      return out;
    } catch (e) {
      if (e instanceof FormulaError) return e;
      throw e;
    }
  }
}

/** Parses for `isSelfContainedFormula`. Its cache is shared by every export. */
const parserOnly = new FormulaEngine();
