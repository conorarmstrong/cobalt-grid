/**
 * A small expression language for calculated columns. `{price} * {qty}`, `IF({age} >= 18, "adult", "minor")`.
 * It is parsed to a tree and walked, never passed to `eval` or `Function`, so an expression can reach
 * nothing but the values of the row's columns. No DOM and no dependencies.
 *
 * Operators, loosest first: `=` `<>` `<` `<=` `>` `>=` (also `==` and `!=`), `&` for joining text,
 * `+` `-`, `*` `/` `%`, `^`, a leading `-` or `+`. A reference is `{key}` or `{Title}` in braces.
 * Text is in double or single quotes. `true` and `false` are booleans. An app can add its own
 * functions and binary operators with `registerExpressionFunction` and `registerExpressionOperator`.
 */

export type ExpressionErrorCode = 'empty' | 'syntax' | 'unknownColumn' | 'unknownFunction' | 'tooDeep' | 'tooLong';

/** Why an expression could not be read, and the name it fails on, when there is one. */
export interface ExpressionProblem {
  code: ExpressionErrorCode;
  /** The column or function name, for `unknownColumn` and `unknownFunction` */
  name?: string;
  /** Where in the text, from zero */
  at?: number;
}

export type CompiledExpression =
  | {
      ok: true;
      /** The column keys the expression reads */
      refs: string[];
      /** Works the expression out. `read` gives the value of a column by key. A failure is a text such as `#DIV/0!`. */
      evaluate: (read: (key: string) => unknown) => unknown;
    }
  | { ok: false; problem: ExpressionProblem };

/** Longest expression read. */
export const MAX_EXPRESSION_LENGTH = 500;
const MAX_DEPTH = 32;

/** How tightly a registered operator binds. Loosest first. It is read with the built-in operators of the same level. */
export type ExpressionOperatorLevel = 'compare' | 'concat' | 'add' | 'multiply' | 'power';

/** A binary operator of your own. */
export interface ExpressionOperator {
  /** Where it binds: the same as the built-in operators of that level, which are left to right except `power`. */
  level: ExpressionOperatorLevel;
  /** Works the result out from the two values. A thrown error gives `#VALUE!`, and a returned error text such as `#N/A` passes on. */
  apply: (left: unknown, right: unknown) => unknown;
}

type ExpressionFunction = (...args: unknown[]) => unknown;

const customFunctions = new Map<string, ExpressionFunction>();
const customOperators = new Map<string, ExpressionOperator>();
const BUILTIN_OPERATORS = new Set(['<>', '<=', '>=', '==', '!=', '=', '<', '>', '&', '+', '-', '*', '/', '%', '^', '(', ')', ',']);
const LAZY_NAMES = ['IF', 'IFERROR', 'AND', 'OR'];

/**
 * Adds a function to the expression language, or replaces a built-in one other than `IF`, `IFERROR`,
 * `AND` and `OR`. The name is letters, digits, `_` and `.`, and does not start with a digit. It is read without
 * regard to case. The function gets the evaluated arguments. Register before a grid reads its
 * expressions: an expression that is already read keeps what it found. Returns a function that removes it.
 */
export function registerExpressionFunction(name: string, fn: (...args: unknown[]) => unknown): () => void {
  if (typeof name !== 'string' || !/^[A-Za-z_][A-Za-z0-9_.]*$/.test(name)) throw new Error(`Not a function name: ${String(name)}`);
  const key = name.toUpperCase();
  if (LAZY_NAMES.includes(key)) throw new Error(`${key} is built in and cannot be replaced.`);
  customFunctions.set(key, fn);
  return () => {
    if (customFunctions.get(key) === fn) customFunctions.delete(key);
  };
}

/**
 * Adds a binary operator to the expression language, such as `contains` or `~=`. A symbol is either
 * letters (read without regard to case, and only where an operator can stand) or punctuation other
 * than quotes, brackets, `{`, `}`, `,`, `.` and digits. The built-in symbols cannot be taken. Returns a function that removes it.
 */
export function registerExpressionOperator(symbol: string, operator: ExpressionOperator): () => void {
  const word = typeof symbol === 'string' && /^[A-Za-z]+$/.test(symbol);
  const punct = typeof symbol === 'string' && /^[^\sA-Za-z0-9_.,(){}"'\\[\]]+$/.test(symbol);
  if (!word && !punct) throw new Error(`Not an operator symbol: ${String(symbol)}`);
  if (BUILTIN_OPERATORS.has(symbol)) throw new Error(`${symbol} is built in and cannot be replaced.`);
  if (!['compare', 'concat', 'add', 'multiply', 'power'].includes(operator.level)) throw new Error(`Not an operator level: ${String(operator.level)}`);
  const key = word ? symbol.toLowerCase() : symbol;
  customOperators.set(key, operator);
  return () => {
    if (customOperators.get(key) === operator) customOperators.delete(key);
  };
}

type Node =
  | { t: 'num'; v: number }
  | { t: 'str'; v: string }
  | { t: 'bool'; v: boolean }
  | { t: 'ref'; key: string }
  | { t: 'neg'; a: Node }
  | { t: 'pos'; a: Node }
  | { t: 'bin'; op: string; a: Node; b: Node }
  | { t: 'call'; name: string; args: Node[] };

class Fail extends Error {
  constructor(public problem: ExpressionProblem) {
    super(problem.code);
  }
}

/** A value that cannot be worked out. Caught and shown as its text. */
class Err extends Error {
  constructor(public text: string) {
    super(text);
  }
}

interface Token {
  k: 'num' | 'str' | 'ref' | 'id' | 'op' | 'end';
  v: string;
  at: number;
}

const OPS = ['<>', '<=', '>=', '==', '!=', '=', '<', '>', '&', '+', '-', '*', '/', '%', '^', '(', ')', ','];

/** The symbols read as operators, longest first so that `<=>` is not read as `<=` and `>`. */
function ops(): string[] {
  if (customOperators.size === 0) return OPS;
  const own = [...customOperators.keys()].filter((k) => !/^[a-z]+$/.test(k));
  return [...own, ...OPS].sort((a, b) => b.length - a.length);
}

function tokenize(src: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1] ?? ''))) {
      const m = /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/.exec(src.slice(i))!;
      out.push({ k: 'num', v: m[0], at: i });
      i += m[0].length;
      continue;
    }
    if (c === '"' || c === "'") {
      let j = i + 1;
      let text = '';
      for (;;) {
        if (j >= src.length) throw new Fail({ code: 'syntax', at: i });
        if (src[j] === c) {
          // A doubled quote is one quote
          if (src[j + 1] === c) {
            text += c;
            j += 2;
            continue;
          }
          break;
        }
        text += src[j++];
      }
      out.push({ k: 'str', v: text, at: i });
      i = j + 1;
      continue;
    }
    if (c === '{') {
      const end = src.indexOf('}', i + 1);
      if (end < 0 || end === i + 1) throw new Fail({ code: 'syntax', at: i });
      out.push({ k: 'ref', v: src.slice(i + 1, end).trim(), at: i });
      i = end + 1;
      continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      const m = /^[A-Za-z_][A-Za-z0-9_.]*/.exec(src.slice(i))!;
      const word = m[0].toLowerCase();
      // A word operator stands between two values, so a name that opens a call is still a function
      out.push(customOperators.has(word) && src[i + m[0].length] !== '(' ? { k: 'op', v: word, at: i } : { k: 'id', v: m[0], at: i });
      i += m[0].length;
      continue;
    }
    const op = ops().find((o) => src.startsWith(o, i));
    if (!op) throw new Fail({ code: 'syntax', at: i });
    out.push({ k: 'op', v: op, at: i });
    i += op.length;
  }
  out.push({ k: 'end', v: '', at: src.length });
  return out;
}

const COMPARE = new Set(['=', '==', '<>', '!=', '<', '<=', '>', '>=']);

function parse(tokens: Token[], resolve: (name: string) => string | undefined): { node: Node; refs: Set<string> } {
  let p = 0;
  const refs = new Set<string>();
  const peek = () => tokens[p];
  const isOp = (v: string) => peek().k === 'op' && peek().v === v;
  const expect = (v: string) => {
    if (!isOp(v)) throw new Fail({ code: 'syntax', at: peek().at });
    p++;
  };
  const level = (depth: number) => {
    if (depth > MAX_DEPTH) throw new Fail({ code: 'tooDeep', at: peek().at });
  };

  const here = (level: ExpressionOperatorLevel, builtin: (v: string) => boolean): boolean =>
    peek().k === 'op' && (builtin(peek().v) || customOperators.get(peek().v)?.level === level);
  const compare = (d: number): Node => {
    let a = concat(d);
    while (here('compare', (v) => COMPARE.has(v))) {
      const op = tokens[p++].v;
      a = { t: 'bin', op, a, b: concat(d) };
    }
    return a;
  };
  const concat = (d: number): Node => {
    let a = add(d);
    while (here('concat', (v) => v === '&')) {
      const op = tokens[p++].v;
      a = { t: 'bin', op, a, b: add(d) };
    }
    return a;
  };
  const add = (d: number): Node => {
    let a = mul(d);
    while (here('add', (v) => v === '+' || v === '-')) {
      const op = tokens[p++].v;
      a = { t: 'bin', op, a, b: mul(d) };
    }
    return a;
  };
  const mul = (d: number): Node => {
    let a = pow(d);
    while (here('multiply', (v) => v === '*' || v === '/' || v === '%')) {
      const op = tokens[p++].v;
      a = { t: 'bin', op, a, b: pow(d) };
    }
    return a;
  };
  const pow = (d: number): Node => {
    const a = unary(d);
    if (here('power', (v) => v === '^')) {
      const op = tokens[p++].v;
      // Right to left, so 2^3^2 is 2^9
      return { t: 'bin', op, a, b: pow(d) };
    }
    return a;
  };
  const unary = (d: number): Node => {
    level(d);
    if (isOp('-')) {
      p++;
      return { t: 'neg', a: unary(d + 1) };
    }
    if (isOp('+')) {
      p++;
      return { t: 'pos', a: unary(d + 1) };
    }
    return primary(d + 1);
  };
  const primary = (d: number): Node => {
    level(d);
    const tok = tokens[p];
    if (tok.k === 'num') {
      p++;
      return { t: 'num', v: Number(tok.v) };
    }
    if (tok.k === 'str') {
      p++;
      return { t: 'str', v: tok.v };
    }
    if (tok.k === 'ref') {
      p++;
      const key = resolve(tok.v);
      if (key === undefined) throw new Fail({ code: 'unknownColumn', name: tok.v, at: tok.at });
      refs.add(key);
      return { t: 'ref', key };
    }
    if (tok.k === 'id') {
      p++;
      const lower = tok.v.toLowerCase();
      if (!isOp('(')) {
        if (lower === 'true' || lower === 'false') return { t: 'bool', v: lower === 'true' };
        throw new Fail({ code: 'syntax', at: tok.at });
      }
      const name = tok.v.toUpperCase();
      if (!Object.prototype.hasOwnProperty.call(FUNCTIONS, name) && !LAZY.has(name) && !customFunctions.has(name)) throw new Fail({ code: 'unknownFunction', name: tok.v, at: tok.at });
      p++;
      const args: Node[] = [];
      if (!isOp(')')) {
        for (;;) {
          args.push(compare(d + 1));
          if (isOp(',')) {
            p++;
            continue;
          }
          break;
        }
      }
      expect(')');
      return { t: 'call', name, args };
    }
    if (isOp('(')) {
      p++;
      const inner = compare(d + 1);
      expect(')');
      return inner;
    }
    throw new Fail({ code: 'syntax', at: tok.at });
  };

  const node = compare(0);
  if (peek().k !== 'end') throw new Fail({ code: 'syntax', at: peek().at });
  return { node, refs };
}

// ==================== VALUES ====================

/** The error values a calculation gives. Other text that starts with `#`, such as an id, is plain text. */
const ERRORS = new Set(['#DIV/0!', '#VALUE!', '#NUM!', '#NAME?', '#REF!', '#N/A', '#NULL!', '#CYCLE!']);
const isError = (v: unknown): boolean => typeof v === 'string' && ERRORS.has(v);

function num(v: unknown): number {
  if (typeof v === 'number') {
    if (Number.isNaN(v)) throw new Err('#VALUE!');
    return v;
  }
  if (v === null || v === undefined || v === '') return 0;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (v instanceof Date) return v.getTime();
  if (typeof v === 'bigint') return Number(v);
  if (typeof v === 'string') {
    if (isError(v)) throw new Err(v);
    const n = Number(v.trim().replace(/,/g, ''));
    if (v.trim() === '' || Number.isNaN(n)) throw new Err('#VALUE!');
    return n;
  }
  throw new Err('#VALUE!');
}

function text(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'string') {
    if (isError(v)) throw new Err(v);
    return v;
  }
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? '' : v.toISOString();
  if (typeof v === 'object') return '';
  return String(v);
}

function bool(v: unknown): boolean {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'string') {
    const s = v.trim().toLowerCase();
    if (s === 'true') return true;
    if (s === 'false' || s === '') return false;
    if (isError(v)) throw new Err(v);
  }
  return num(v) !== 0;
}

function finite(n: number): number {
  if (!Number.isFinite(n)) throw new Err('#NUM!');
  return n;
}

function cmp(a: unknown, b: unknown): number {
  const blank = (v: unknown) => v === null || v === undefined || v === '';
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  if (typeof a === 'string' && typeof b === 'string') {
    if (isError(a)) throw new Err(a);
    if (isError(b)) throw new Err(b);
    const x = a.toLowerCase();
    const y = b.toLowerCase();
    return x < y ? -1 : x > y ? 1 : 0;
  }
  if (typeof a === 'boolean' && typeof b === 'boolean') return Number(a) - Number(b);
  if (a instanceof Date && b instanceof Date) return a.getTime() - b.getTime();
  if (typeof a === 'bigint' && typeof b === 'bigint') return a < b ? -1 : a > b ? 1 : 0;
  if (blank(a) && blank(b)) return 0;
  // A number and text: numbers sort before text, as a spreadsheet does
  const na = typeof a === 'number' || (typeof a === 'string' && a.trim() !== '' && !Number.isNaN(Number(a)));
  const nb = typeof b === 'number' || (typeof b === 'string' && b.trim() !== '' && !Number.isNaN(Number(b)));
  if (na && nb) return Number(a) - Number(b);
  if (blank(a)) return nb ? -Number(b) || -1 : -1;
  if (blank(b)) return na ? Number(a) || 1 : 1;
  if (na !== nb) return na ? -1 : 1;
  const sa = String(a);
  const sb = String(b);
  return sa < sb ? -1 : sa > sb ? 1 : 0;
}

const rounder = (f: (x: number) => number) => (x: unknown, digits?: unknown) => {
  const d = digits === undefined ? 0 : Math.trunc(num(digits));
  const m = Math.pow(10, d);
  return finite(f(num(x) * m) / m);
};

/** Functions that take evaluated arguments. `args` are values. */
const FUNCTIONS: Record<string, (...args: unknown[]) => unknown> = {
  ABS: (x) => Math.abs(num(x)),
  ROUND: rounder((x) => Math.sign(x) * Math.round(Math.abs(x))),
  FLOOR: rounder(Math.floor),
  CEILING: rounder(Math.ceil),
  SQRT: (x) => finite(Math.sqrt(num(x))),
  POWER: (x, y) => finite(Math.pow(num(x), num(y))),
  MOD: (x, y) => {
    const d = num(y);
    if (d === 0) throw new Err('#DIV/0!');
    const r = num(x) % d;
    return r !== 0 && r < 0 !== d < 0 ? r + d : r;
  },
  MIN: (...a) => (a.length === 0 ? 0 : Math.min(...a.map(num))),
  MAX: (...a) => (a.length === 0 ? 0 : Math.max(...a.map(num))),
  SUM: (...a) => a.reduce<number>((s, v) => s + num(v), 0),
  AVERAGE: (...a) => {
    if (a.length === 0) throw new Err('#DIV/0!');
    return a.reduce<number>((s, v) => s + num(v), 0) / a.length;
  },
  NOT: (x) => !bool(x),
  LEN: (x) => Array.from(text(x)).length,
  UPPER: (x) => text(x).toUpperCase(),
  LOWER: (x) => text(x).toLowerCase(),
  TRIM: (x) => text(x).trim().replace(/\s+/g, ' '),
  CONCAT: (...a) => a.map(text).join(''),
  LEFT: (x, n) => Array.from(text(x)).slice(0, Math.max(0, Math.trunc(n === undefined ? 1 : num(n)))).join(''),
  RIGHT: (x, n) => {
    const chars = Array.from(text(x));
    const k = Math.max(0, Math.trunc(n === undefined ? 1 : num(n)));
    return k === 0 ? '' : chars.slice(-k).join('');
  },
  ISBLANK: (x) => x === null || x === undefined || x === '',
};

/** Functions that decide which arguments to work out. */
const LAZY = new Set(['IF', 'IFERROR', 'AND', 'OR']);

/** A result from your own function or operator. Error text such as `#N/A` passes on like any other error. */
function fromCustom(v: unknown): unknown {
  if (isError(v)) throw new Err(v as string);
  return v;
}

function run(node: Node, read: (key: string) => unknown, depth: number): unknown {
  switch (node.t) {
    case 'num':
    case 'str':
    case 'bool':
      return node.v;
    case 'ref': {
      const v = read(node.key);
      if (isError(v)) throw new Err(v as string);
      return v;
    }
    case 'neg':
      return -num(run(node.a, read, depth + 1));
    case 'pos':
      return num(run(node.a, read, depth + 1));
    case 'bin': {
      const a = run(node.a, read, depth + 1);
      const b = run(node.b, read, depth + 1);
      const own = customOperators.get(node.op);
      if (own) return fromCustom(own.apply(a, b));
      switch (node.op) {
        case '+':
          return finite(num(a) + num(b));
        case '-':
          return finite(num(a) - num(b));
        case '*':
          return finite(num(a) * num(b));
        case '/': {
          const d = num(b);
          if (d === 0) throw new Err('#DIV/0!');
          return finite(num(a) / d);
        }
        case '%': {
          const d = num(b);
          if (d === 0) throw new Err('#DIV/0!');
          return finite(num(a) % d);
        }
        case '^':
          return finite(Math.pow(num(a), num(b)));
        case '&':
          return text(a) + text(b);
        case '=':
        case '==':
          return cmp(a, b) === 0;
        case '<>':
        case '!=':
          return cmp(a, b) !== 0;
        case '<':
          return cmp(a, b) < 0;
        case '<=':
          return cmp(a, b) <= 0;
        case '>':
          return cmp(a, b) > 0;
        default:
          return cmp(a, b) >= 0;
      }
    }
    case 'call': {
      const { name, args } = node;
      if (name === 'IF') {
        if (args.length < 2 || args.length > 3) throw new Err('#VALUE!');
        if (bool(run(args[0], read, depth + 1))) return run(args[1], read, depth + 1);
        return args.length === 3 ? run(args[2], read, depth + 1) : false;
      }
      if (name === 'IFERROR') {
        if (args.length !== 2) throw new Err('#VALUE!');
        try {
          return run(args[0], read, depth + 1);
        } catch (e) {
          if (e instanceof Err) return run(args[1], read, depth + 1);
          throw e;
        }
      }
      if (name === 'AND' || name === 'OR') {
        if (args.length === 0) throw new Err('#VALUE!');
        for (const a of args) {
          const v = bool(run(a, read, depth + 1));
          if (name === 'AND' && !v) return false;
          if (name === 'OR' && v) return true;
        }
        return name === 'AND';
      }
      const values = args.map((a) => run(a, read, depth + 1));
      const mine = customFunctions.get(name);
      if (mine) return fromCustom(mine(...values));
      return FUNCTIONS[name](...values);
    }
  }
}

/**
 * Reads an expression. `resolve` turns the name in a `{reference}` into a column key, or returns
 * undefined for a name that is no column. The result never throws: a failure to read comes back as
 * `ok: false`, and a failure to work out a value comes back as a text such as `#DIV/0!`.
 */
export function compileExpression(source: string, resolve: (name: string) => string | undefined): CompiledExpression {
  if (typeof source !== 'string' || source.trim() === '') return { ok: false, problem: { code: 'empty' } };
  if (source.length > MAX_EXPRESSION_LENGTH) return { ok: false, problem: { code: 'tooLong' } };
  let parsed: { node: Node; refs: Set<string> };
  try {
    parsed = parse(tokenize(source), resolve);
  } catch (e) {
    if (e instanceof Fail) return { ok: false, problem: e.problem };
    return { ok: false, problem: { code: 'syntax' } };
  }
  const { node, refs } = parsed;
  return {
    ok: true,
    refs: [...refs],
    evaluate(read) {
      try {
        const v = run(node, read, 0);
        return typeof v === 'number' && !Number.isFinite(v) ? '#NUM!' : v;
      } catch (e) {
        return e instanceof Err ? e.text : '#VALUE!';
      }
    },
  };
}
