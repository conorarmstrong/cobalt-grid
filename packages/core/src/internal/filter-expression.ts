// A filter typed as one line, such as `[Price] > 100 AND ([Region] = "EMEA" OR [Region] = "APAC")`.
// Its own entry (`@cobalt-grid/core/internal/filter-expression`), so only the filter expression box loads it.
// It reads the line into a compound filter, prints a compound filter back as a line, and says what could
// come next at a caret. Nothing here throws on text a user typed.

import { toISODate } from '../dates.js';
import type { ColumnDef, ColumnFilter, CompoundFilter, RelativeDate } from '../types.js';

/** What a piece of the line is, for colouring it. */
export type ExpressionTokenKind = 'column' | 'operator' | 'keyword' | 'value' | 'punctuation' | 'error';

export interface ExpressionToken {
  /** Where it starts in the text, and one past where it ends */
  start: number;
  end: number;
  kind: ExpressionTokenKind;
}

/** Something wrong with the line. `start` and `end` are the span to underline. */
export interface ExpressionError {
  message: string;
  start: number;
  end: number;
}

/** What the line needs next, which decides what to suggest. */
export type ExpressionExpecting = 'operand' | 'operator' | 'value' | 'join' | 'with' | 'and' | 'not' | 'empty' | 'list' | 'none';

export interface ParsedExpression {
  /** The filter, or null when the line is empty or has an error */
  filter: CompoundFilter | null;
  errors: ExpressionError[];
  tokens: ExpressionToken[];
  /** What the text up to its end was waiting for */
  expecting: ExpressionExpecting;
  /** The column of the condition being typed, when there is one */
  column?: ColumnDef<never>;
}

type Raw = { type: 'bracket' | 'string' | 'number' | 'word' | 'op' | 'punct' | 'bad'; text: string; value: string; start: number; end: number; open?: boolean };

const SYMBOLS = ['>=', '<=', '!=', '<>', '==', '=', '>', '<'];

function scan(text: string): Raw[] {
  const out: Raw[] = [];
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === '[') {
      const close = text.indexOf(']', i + 1);
      const end = close === -1 ? text.length : close + 1;
      out.push({ type: 'bracket', text: text.slice(i, end), value: text.slice(i + 1, close === -1 ? text.length : close), start: i, end, open: close === -1 });
      i = end;
    } else if (ch === '"' || ch === "'") {
      let j = i + 1;
      let value = '';
      let closed = false;
      while (j < text.length) {
        if (text[j] === '\\' && j + 1 < text.length) {
          value += text[j + 1];
          j += 2;
        } else if (text[j] === ch) {
          if (text[j + 1] === ch) {
            value += ch;
            j += 2;
          } else {
            closed = true;
            j++;
            break;
          }
        } else value += text[j++];
      }
      out.push({ type: 'string', text: text.slice(i, j), value, start: i, end: j, open: !closed });
      i = j;
    } else if (ch === '(' || ch === ')' || ch === ',') {
      out.push({ type: 'punct', text: ch, value: ch, start: i, end: i + 1 });
      i++;
    } else {
      const sym = SYMBOLS.find((s) => text.startsWith(s, i));
      if (sym) {
        out.push({ type: 'op', text: sym, value: sym, start: i, end: i + sym.length });
        i += sym.length;
        continue;
      }
      let j = i;
      while (j < text.length && !/[\s()[\],"'=<>!]/.test(text[j])) j++;
      if (j === i) {
        out.push({ type: 'bad', text: ch, value: ch, start: i, end: i + 1 });
        i++;
        continue;
      }
      const word = text.slice(i, j);
      const isNumber = /^-?(\d+\.?\d*|\.\d+)$/.test(word);
      // A number may carry a percent sign, which makes it a share of one
      if (isNumber && text[j] === '%') j++;
      out.push({ type: isNumber ? 'number' : 'word', text: text.slice(i, j), value: text.slice(i, j), start: i, end: j });
      i = j;
    }
  }
  return out;
}

const WORD_OPERATORS = new Set(['contains', 'starts', 'ends', 'matches', 'in', 'between', 'is', 'not']);

/** The words of each named range of days, as the line says them: `this week`, `last 7 days`. */
const RELATIVE_WORDS: Record<string, string> = {
  today: 'today',
  yesterday: 'yesterday',
  tomorrow: 'tomorrow',
  last7Days: 'last 7 days',
  last30Days: 'last 30 days',
  next7Days: 'next 7 days',
  next30Days: 'next 30 days',
};
for (const when of ['this', 'last', 'next']) for (const unit of ['week', 'month', 'quarter', 'year']) RELATIVE_WORDS[`${when}${unit[0].toUpperCase()}${unit.slice(1)}`] = `${when} ${unit}`;
const RELATIVE_OF = new Map(Object.entries(RELATIVE_WORDS).map(([k, v]) => [v, k as RelativeDate]));
const RELATIVE_STARTS = new Set(['today', 'yesterday', 'tomorrow', 'this', 'last', 'next']);

const NEGATED: Record<string, string> = {
  equals: 'notEquals',
  notEquals: 'equals',
  gt: 'lte',
  lte: 'gt',
  gte: 'lt',
  lt: 'gte',
  contains: 'notContains',
  notContains: 'contains',
  in: 'notIn',
  notIn: 'in',
  isEmpty: 'isNotEmpty',
  isNotEmpty: 'isEmpty',
};

const isDateColumn = (col: ColumnDef<never>) => col.dataType === 'date' || col.dataType === 'datetime' || col.filterType === 'date';

interface Condition {
  col: ColumnDef<never>;
  cond: ColumnFilter;
}

type Node = { logic: 'AND' | 'OR'; items: Array<Node | Condition> } | Condition;

const isGroup = (n: Node): n is { logic: 'AND' | 'OR'; items: Array<Node | Condition> } => 'logic' in n;

function numberLike(col: ColumnDef<never>): boolean {
  return col.dataType === 'number' || col.dataType === 'percent' || col.dataType === 'currency' || col.filterType === 'number';
}

/** Reads a line into a compound filter. `columns` are matched by title, key or field, without regard to capitals. */
export function parseFilterExpression<T>(text: string, columns: ReadonlyArray<ColumnDef<T>>): ParsedExpression {
  const raw = scan(text);
  const tokens: ExpressionToken[] = [];
  const errors: ExpressionError[] = [];
  const cols = columns as unknown as ReadonlyArray<ColumnDef<never>>;
  let p = 0;
  let expecting: ExpressionExpecting = 'operand';
  let current: ColumnDef<never> | undefined;
  let stopped = false;

  const fail = (message: string, at?: Raw): never => {
    const t = at ?? raw[p];
    const start = t ? t.start : text.length;
    const end = t ? t.end : text.length;
    errors.push({ message, start, end });
    if (t) tokens.push({ start: t.start, end: t.end, kind: 'error' });
    stopped = true;
    throw new Error(message);
  };
  const mark = (t: Raw, kind: ExpressionTokenKind) => tokens.push({ start: t.start, end: t.end, kind });
  const word = (t: Raw | undefined) => (t && t.type === 'word' ? t.value.toLowerCase() : '');
  const take = () => raw[p++];
  const atEnd = () => p >= raw.length;

  const findColumn = (name: string): ColumnDef<never> | undefined => {
    const n = name.trim().toLowerCase();
    return cols.find((c) => c.title.toLowerCase() === n) ?? cols.find((c) => c.key.toLowerCase() === n || (c.field ?? '').toLowerCase() === n);
  };

  const literal = (col: ColumnDef<never>): unknown => {
    expecting = 'value';
    if (atEnd()) return fail('Expected a value');
    const t = take();
    if (t.type === 'string') {
      if (t.open) fail('Unclosed quote', t);
      mark(t, 'value');
      if (numberLike(col)) return fail(`${col.title} takes a number`, t);
      return t.value;
    }
    if (t.type === 'number') {
      mark(t, 'value');
      const percent = t.value.endsWith('%');
      const n = Number(percent ? t.value.slice(0, -1) : t.value) / (percent ? 100 : 1);
      return numberLike(col) ? n : t.value;
    }
    if (t.type === 'word') {
      if (/^(and|or)$/i.test(t.value)) return fail('Expected a value', t);
      mark(t, 'value');
      if (numberLike(col)) return fail(`${col.title} takes a number`, t);
      const low = t.value.toLowerCase();
      if (col.dataType === 'boolean' && (low === 'true' || low === 'false')) return low === 'true';
      return t.value;
    }
    return fail('Expected a value', t);
  };

  const condition = (): Condition => {
    expecting = 'operand';
    if (atEnd()) return fail('Expected a column');
    const t = take();
    let col: ColumnDef<never> | undefined;
    if (t.type === 'bracket') {
      if (t.open) return fail('Missing ]', t);
      col = findColumn(t.value);
    } else if (t.type === 'word' || t.type === 'string') {
      col = findColumn(t.value);
    } else return fail('Expected a column', t);
    if (!col) return fail(`Unknown column ${t.type === 'bracket' ? t.text : `"${t.value}"`}`, t);
    mark(t, 'column');
    current = col;
    expecting = 'operator';
    if (atEnd()) return fail('Expected a condition');
    const o = take();
    const base = { colKey: col.key } as const;
    // A named range of days: `[Date] is today`, `[Date] = last 7 days`
    const relative = (first: Raw): ColumnFilter => {
      if (!isDateColumn(col!)) return fail(`${col!.title} is not a date column`, first);
      const words = [first];
      const next = () => (raw[p] && (raw[p].type === 'word' || raw[p].type === 'number') ? raw[p] : undefined);
      let name = first.value.toLowerCase();
      if (!['today', 'yesterday', 'tomorrow'].includes(name)) {
        const second = next();
        if (!second) return fail('Expected week, month, quarter, year or a number of days');
        words.push(take());
        name += ` ${second.value.toLowerCase()}`;
        if (second.type === 'number') {
          const unit = next();
          if (!unit || word(unit) !== 'days') return fail('Expected days', unit ?? second);
          words.push(take());
          name += ' days';
        }
      }
      const value = RELATIVE_OF.get(name);
      if (!value) return fail(`Unknown date range "${name}"`, words[words.length - 1]);
      for (const w of words) mark(w, 'value');
      return { colKey: col!.key, operator: 'relative', value };
    };
    if (o.type === 'word' && word(o) === 'is' && RELATIVE_STARTS.has(word(raw[p]))) {
      mark(o, 'keyword');
      expecting = 'value';
      return { col, cond: relative(take()) };
    }
    if (o.type === 'op' && (o.value === '=' || o.value === '==') && RELATIVE_STARTS.has(word(raw[p])) && isDateColumn(col)) {
      mark(o, 'operator');
      expecting = 'value';
      return { col, cond: relative(take()) };
    }
    if (o.type === 'op') {
      mark(o, 'operator');
      const op = { '=': 'equals', '==': 'equals', '!=': 'notEquals', '<>': 'notEquals', '>': 'gt', '>=': 'gte', '<': 'lt', '<=': 'lte' }[o.value]!;
      return { col, cond: { ...base, operator: op, value: literal(col) } };
    }
    if (o.type !== 'word') return fail('Expected a condition', o);
    let key = o.value.toLowerCase();
    if (!WORD_OPERATORS.has(key)) return fail('Expected a condition such as = or contains', o);
    mark(o, 'keyword');
    let negate = false;
    if (key === 'not') {
      negate = true;
      expecting = 'not';
      if (atEnd()) return fail('Expected contains or in');
      const n = take();
      key = word(n);
      if (key !== 'contains' && key !== 'in') return fail('Expected contains or in', n);
      mark(n, 'keyword');
    }
    if (key === 'contains') return { col, cond: { ...base, operator: negate ? 'notContains' : 'contains', value: literal(col) } };
    if (key === 'matches') return { col, cond: { ...base, operator: 'regex', value: literal(col) } };
    if (key === 'starts' || key === 'ends') {
      expecting = 'with';
      if (atEnd()) return fail('Expected with');
      const w = take();
      if (word(w) !== 'with') return fail('Expected with', w);
      mark(w, 'keyword');
      return { col, cond: { ...base, operator: key === 'starts' ? 'startsWith' : 'endsWith', value: literal(col) } };
    }
    if (key === 'is') {
      expecting = 'empty';
      if (atEnd()) return fail('Expected empty or not empty');
      let w = take();
      let not = false;
      if (word(w) === 'not') {
        mark(w, 'keyword');
        not = true;
        if (atEnd()) return fail('Expected empty');
        w = take();
      }
      if (word(w) !== 'empty' && word(w) !== 'blank') return fail('Expected empty', w);
      mark(w, 'keyword');
      return { col, cond: { ...base, operator: not ? 'isNotEmpty' : 'isEmpty' } };
    }
    if (key === 'between') {
      const a = literal(col);
      expecting = 'and';
      if (atEnd()) return fail('Expected and');
      const j = take();
      if (word(j) !== 'and') return fail('Expected and', j);
      mark(j, 'keyword');
      const b = literal(col);
      return { col, cond: { ...base, operator: 'between', value: a, valueTo: b } };
    }
    // in
    expecting = 'value';
    if (atEnd()) return fail('Expected a list in brackets');
    const open = take();
    if (open.text !== '(') return fail('Expected a list in brackets', open);
    mark(open, 'punctuation');
    const list: unknown[] = [];
    for (;;) {
      list.push(literal(col));
      expecting = 'list';
      if (atEnd()) return fail('Expected , or )');
      const s = take();
      if (s.text === ',') {
        mark(s, 'punctuation');
        continue;
      }
      if (s.text === ')') {
        mark(s, 'punctuation');
        break;
      }
      return fail('Expected , or )', s);
    }
    return { col, cond: { ...base, operator: negate ? 'notIn' : 'in', value: list } };
  };

  // Turns a condition or group around: AND and OR swap, and each condition takes its opposite
  const negate = (n: Node, at: Raw): Node => {
    if (isGroup(n)) return { logic: n.logic === 'AND' ? 'OR' : 'AND', items: n.items.map((i) => negate(i, at)) };
    const c = n.cond;
    if (c.operator === 'between') {
      return {
        logic: 'OR',
        items: [
          { col: n.col, cond: { colKey: c.colKey, operator: 'lt', value: c.value } },
          { col: n.col, cond: { colKey: c.colKey, operator: 'gt', value: c.valueTo } },
        ],
      };
    }
    const opposite = NEGATED[c.operator];
    if (!opposite) return fail(`NOT cannot turn around ${c.operator === 'relative' ? 'a date range' : `"${c.operator}"`}`, at);
    return { col: n.col, cond: { ...c, operator: opposite as ColumnFilter['operator'] } };
  };

  const primary = (): Node => {
    const t = raw[p];
    // NOT, or !, in front of a condition or a bracket. A column called Not still works when an operator follows.
    const after = raw[p + 1];
    const isNot = t && ((word(t) === 'not' && !(after && (after.type === 'op' || (WORD_OPERATORS.has(word(after)) && word(after) !== 'not')))) || (t.type === 'bad' && t.text === '!'));
    if (isNot) {
      p++;
      mark(t, 'keyword');
      expecting = 'operand';
      if (atEnd()) return fail('Expected a condition');
      const inner = primary();
      expecting = 'join';
      return negate(inner, t);
    }
    if (t && t.text === '(') {
      p++;
      mark(t, 'punctuation');
      const inner = orExpr();
      if (atEnd()) {
        expecting = 'join';
        return fail('Missing )');
      }
      const c = take();
      if (c.text !== ')') return fail('Expected )', c);
      mark(c, 'punctuation');
      expecting = 'join';
      return inner;
    }
    const c = condition();
    expecting = 'join';
    return c;
  };

  const chain = (name: 'and' | 'or', next: () => Node): Node => {
    const first = next();
    const items: Node[] = [first];
    while (!atEnd() && word(raw[p]) === name) {
      mark(take(), 'keyword');
      expecting = 'operand';
      if (atEnd()) return fail('Expected a condition');
      items.push(next());
    }
    return items.length === 1 ? first : { logic: name === 'and' ? 'AND' : 'OR', items };
  };
  const andExpr = (): Node => chain('and', primary);
  const orExpr = (): Node => chain('or', andExpr);

  let tree: Node | null = null;
  if (raw.length > 0) {
    try {
      tree = orExpr();
      if (!atEnd()) {
        const t = raw[p];
        fail(t.text === ')' ? 'Unexpected )' : 'Expected and, or or the end', t);
      }
    } catch {
      tree = null;
    }
  }
  if (raw.length === 0) expecting = 'operand';
  else if (!stopped) expecting = 'join';
  tokens.sort((a, b) => a.start - b.start);

  const build = (n: Node): ColumnFilter | CompoundFilter =>
    isGroup(n) ? { logic: n.logic, conditions: n.items.map(build) } : n.cond;
  let filter: CompoundFilter | null = null;
  if (tree && errors.length === 0) {
    const built = build(tree);
    filter = 'logic' in built ? built : { logic: 'AND', conditions: [built] };
  }
  return { filter, errors, tokens, expecting, ...(current ? { column: current } : {}) };
}

// ==================== TEXT OF A FILTER ====================

const SYMBOL_OF: Record<string, string> = { equals: '=', notEquals: '!=', gt: '>', gte: '>=', lt: '<', lte: '<=' };

function literalText(v: unknown, col: ColumnDef<never> | undefined): string {
  if (typeof v === 'number' || typeof v === 'bigint') return String(v);
  if (typeof v === 'boolean') return String(v);
  if (v instanceof Date && !Number.isNaN(v.getTime())) return `"${toISODate(v)}"`;
  const s = String(v ?? '');
  if (col && numberLike(col) && /^-?(\d+\.?\d*|\.\d+)$/.test(s)) return s;
  return `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

/** One condition as text, or null when the line cannot say it, such as a custom operator. */
function conditionText(f: ColumnFilter, col: ColumnDef<never> | undefined): string | null {
  if (!col || f.extraConditions?.length) return null;
  const name = `[${col.title}]`;
  const v = (x: unknown) => literalText(x, col);
  const op = f.operator;
  if (op in SYMBOL_OF) return `${name} ${SYMBOL_OF[op]} ${v(f.value)}`;
  switch (op) {
    case 'contains':
      return `${name} contains ${v(f.value)}`;
    case 'notContains':
      return `${name} not contains ${v(f.value)}`;
    case 'startsWith':
      return `${name} starts with ${v(f.value)}`;
    case 'endsWith':
      return `${name} ends with ${v(f.value)}`;
    case 'regex':
      return `${name} matches ${v(f.value)}`;
    case 'relative':
      return typeof f.value === 'string' && RELATIVE_WORDS[f.value] ? `${name} is ${RELATIVE_WORDS[f.value]}` : null;
    case 'isEmpty':
      return `${name} is empty`;
    case 'isNotEmpty':
      return `${name} is not empty`;
    case 'between':
      return `${name} between ${v(f.value)} and ${v(f.valueTo)}`;
    case 'in':
    case 'notIn':
      return `${name} ${op === 'in' ? 'in' : 'not in'} (${(Array.isArray(f.value) ? f.value : [f.value]).map(v).join(', ')})`;
    default:
      return null;
  }
}

/**
 * A compound filter as the line that makes it, or null when part of it cannot be said as a line
 * (a custom operator, or a column with several conditions). `parseFilterExpression` reads the result back.
 */
export function filterExpressionText<T>(filter: CompoundFilter | null | undefined, columns: ReadonlyArray<ColumnDef<T>>): string | null {
  if (!filter || filter.conditions.length === 0) return '';
  const cols = columns as unknown as ReadonlyArray<ColumnDef<never>>;
  const part = (n: ColumnFilter | CompoundFilter, top: boolean): string | null => {
    if ('logic' in n) {
      const inner = n.conditions.map((c) => part(c, false));
      if (inner.some((x) => x === null)) return null;
      if (inner.length === 1) return inner[0];
      const joined = inner.join(` ${n.logic} `);
      return top ? joined : `(${joined})`;
    }
    return conditionText(n, cols.find((c) => c.key === n.colKey));
  };
  return part(filter, true);
}

// ==================== SUGGESTIONS ====================

export interface ExpressionSuggestion {
  /** What the list shows */
  label: string;
  /** What replaces the typed part */
  insert: string;
  kind: 'column' | 'operator' | 'keyword' | 'value';
}

export interface ExpressionSuggestions {
  /** The span the choice replaces: the word being typed at the caret */
  from: number;
  to: number;
  items: ExpressionSuggestion[];
}

const TEXT_OPERATORS = ['=', '!=', 'contains', 'not contains', 'starts with', 'ends with', 'matches', 'in', 'not in', 'is empty', 'is not empty'];
const ORDERED_OPERATORS = ['=', '!=', '>', '>=', '<', '<=', 'between', 'in', 'not in', 'is empty', 'is not empty'];

/**
 * What could be typed at `caret`. The word under the caret is the part typed so far, and the result
 * lists what fits it. `values` gives the values of a column to offer after an operator.
 */
export function suggestFilterExpression<T>(
  text: string,
  caret: number,
  columns: ReadonlyArray<ColumnDef<T>>,
  values?: (column: ColumnDef<T>) => ReadonlyArray<unknown>,
  limit = 12
): ExpressionSuggestions {
  // The partial word at the caret, which may start with [ or a quote
  let from = caret;
  while (from > 0 && !/[\s()[\],"'=<>!]/.test(text[from - 1])) from--;
  if (from > 0 && (text[from - 1] === '[' || text[from - 1] === '"' || text[from - 1] === "'")) from--;
  const typed = text.slice(from, caret);
  const before = text.slice(0, from);
  const parsed = parseFilterExpression(before, columns);
  const need = parsed.expecting;
  const needle = typed.replace(/^[[\]"']/, '').toLowerCase();
  const fit = (items: ExpressionSuggestion[]): ExpressionSuggestions => ({
    from,
    to: caret,
    items: items.filter((s) => s.label.toLowerCase().includes(needle) && s.label.toLowerCase() !== needle).slice(0, limit),
  });
  const kw = (words: string[], kind: ExpressionSuggestion['kind'] = 'keyword') => words.map((w) => ({ label: w, insert: w, kind }));
  if (need === 'operand') {
    return fit([
      ...columns.filter((c) => c.filterable !== false && c.dataType !== 'actions' && c.dataType !== 'sparkline').map((c) => ({ label: c.title, insert: `[${c.title}]`, kind: 'column' as const })),
    ]);
  }
  if (need === 'operator') {
    const col = parsed.column as unknown as ColumnDef<T> | undefined;
    if (col && isDateColumn(col as unknown as ColumnDef<never>)) return fit(kw([...ORDERED_OPERATORS, 'is today', 'is yesterday', 'is this week', 'is last week', 'is this month', 'is last month', 'is this year'], 'operator'));
    return fit(kw(col && col.dataType !== 'number' && col.dataType !== 'date' && col.dataType !== 'datetime' && col.dataType !== 'percent' && col.dataType !== 'currency' ? TEXT_OPERATORS : ORDERED_OPERATORS, 'operator'));
  }
  if (need === 'value') {
    const col = parsed.column as unknown as ColumnDef<T> | undefined;
    if (!col || !values) return { from, to: caret, items: [] };
    const seen = new Set<string>();
    const items: ExpressionSuggestion[] = [];
    for (const v of values(col)) {
      if (v === null || v === undefined || v === '') continue;
      const label = v instanceof Date && !Number.isNaN(v.getTime()) ? (toISODate(v) as string) : String(v);
      if (seen.has(label)) continue;
      seen.add(label);
      items.push({ label, insert: literalText(v instanceof Date ? label : v, col as unknown as ColumnDef<never>), kind: 'value' });
    }
    return fit(items);
  }
  if (need === 'join') return fit(kw(['AND', 'OR']));
  if (need === 'with') return fit(kw(['with']));
  if (need === 'and') return fit(kw(['and']));
  if (need === 'empty') return fit(kw(['empty', 'not empty']));
  if (need === 'not') return fit(kw(['contains', 'in']));
  // Inside a list the next thing typed is a comma or a bracket
  return { from, to: caret, items: [] };
}
