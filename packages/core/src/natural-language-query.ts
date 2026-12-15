import { getCellValue } from './data-pipeline.js';
import { decimalSeparator, normalizeNumberText } from './number-format.js';
import { readDatePhrase, type DatePhrase } from './natural-language-dates.js';
import type { GridEngine } from './grid-engine.js';
import type { ColumnDef, ColumnFilter, ColumnKey, CompoundFilter, GridRow, SortModelItem } from './types.js';

// ==================== NATURAL LANGUAGE CONVERSATIONAL AI QUERY ====================

export interface NLQueryAction {
  type: 'sort' | 'filter' | 'group' | 'search' | 'clear' | 'column' | 'multi' | 'unknown';
  summary: string;
  /** Present when the query contained several clauses; one entry per clause that was applied. */
  actions?: NLQueryAction[];
  /** What was applied, one short text each, such as `Revenue > 100000`. A condition joined by `or` starts with `or `. */
  chips?: string[];
}

interface NLColRef {
  key: ColumnKey;
  title: string;
}

type NLOp =
  | { kind: 'sort'; keys: SortModelItem[]; summary: string }
  | { kind: 'topn'; n: number; key?: SortModelItem; summary: string }
  | { kind: 'filter'; filters: ColumnFilter[]; labels: string[]; joins: Array<'and' | 'or'> }
  | { kind: 'group'; cols: NLColRef[] }
  | { kind: 'column'; hide: boolean; cols: NLColRef[] }
  | { kind: 'showAllColumns' }
  | { kind: 'clear'; scope: 'all' | 'filters' | 'sort' | 'group' | 'search' | 'pivot' | 'limit' }
  | { kind: 'search'; text: string };

type NLParse = NLOp | 'merged' | 'unresolved' | null;

const savedPagination = new WeakMap<object, { enabled: boolean; pageIndex: number; pageSize: number }>();

function singularWord(w: string): string {
  if (w.length > 3 && w.endsWith('ies')) return `${w.slice(0, -3)}y`;
  if (w.length > 4 && /(?:x|ch|sh|ss|z)es$/.test(w)) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
  return w;
}

/** Splits camelCase, snake_case and spaced text into lower-cased singular words. */
function wordTokens(text: string): Array<{ word: string; end: number }> {
  const toks: Array<{ word: string; end: number }> = [];
  const re = /\p{Lu}+(?!\p{Ll})|\p{Lu}?(?:\p{Ll}|\p{M})+|(?:\p{Lo}|\p{Lm}|\p{Lt}|\p{M})+|\p{N}+/gu;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    toks.push({ word: singularWord(m[0].toLowerCase()), end: m.index + m[0].length });
  }
  return toks;
}

function nameWords(name: string): string[] {
  return wordTokens(name).map((t) => t.word);
}

const ASC_WORDS = /^(?:asc|ascending|a\s*(?:-|to)\s*z|low(?:est)?\s*to\s*high(?:est)?|(?:lowest|smallest|oldest|least)\s+first)$/i;
const DESC_WORDS = /^(?:desc|descending|z\s*(?:-|to)\s*a|high(?:est)?\s*to\s*low(?:est)?|(?:highest|largest|biggest|newest|latest|most)\s+first)$/i;
const DIR_SUFFIX =
  /\s+(?:in\s+)?(asc|ascending|desc|descending|a\s*(?:-|to)\s*z|z\s*(?:-|to)\s*a|low(?:est)?\s*to\s*high(?:est)?|high(?:est)?\s*to\s*low(?:est)?|(?:lowest|smallest|oldest|least|highest|largest|biggest|newest|latest|most)\s+first)(?:\s+order)?\s*$/i;

const NUM_SUFFIX: Record<string, number> = { k: 1e3, thousand: 1e3, m: 1e6, mn: 1e6, million: 1e6, b: 1e9, bn: 1e9, billion: 1e9 };
const NUMBERED = new Set(['number', 'currency', 'percent']);
const MONEY_WORD = /\s*(?:dollars?|euros?|pounds?|quid|bucks|usd|eur|gbp)$/i;

interface OperatorRule {
  re: RegExp;
  op: ColumnFilter['operator'];
}

const NL_OPERATORS: OperatorRule[] = [
  { re: /^(?:is\s+|are\s+)?(?:greater\s+than\s+or\s+equal\s+to|greater\s+or\s+equal\s+to|at\s+or\s+above|at\s+least|no\s+less\s+than|no\s+lower\s+than|minimum|min)\s+/i, op: 'gte' },
  { re: /^(?:is\s+|are\s+)?(?:less\s+than\s+or\s+equal\s+to|less\s+or\s+equal\s+to|at\s+or\s+below|at\s+most|no\s+more\s+than|no\s+higher\s+than|no\s+greater\s+than|up\s+to|maximum|max)\s+/i, op: 'lte' },
  { re: /^(?:is\s+|are\s+)?(?:greater\s+than|more\s+than|bigger\s+than|larger\s+than|higher\s+than|over|above|exceeds?|exceeding|after|later\s+than)\s+/i, op: 'gt' },
  { re: /^(?:is\s+|are\s+)?(?:less\s+than|fewer\s+than|smaller\s+than|lower\s+than|under|below|before|earlier\s+than)\s+/i, op: 'lt' },
  { re: /^(?:does\s+not|doesn'?t|do\s+not|don'?t)\s+contain\s+/i, op: 'notContains' },
  { re: /^(?:is\s+|are\s+)?(?:not\s+containing|without)\s+/i, op: 'notContains' },
  { re: /^(?:starts?|starting|begins?|beginning)\s+with\s+/i, op: 'startsWith' },
  { re: /^(?:ends?|ending)\s+(?:with|in)\s+/i, op: 'endsWith' },
  { re: /^(?:contains?|containing|includes?|including|has|have|with|like)\s+/i, op: 'contains' },
  { re: /^(?:is\s+|are\s+)?(?:one\s+of|in)\s+/i, op: 'in' },
  { re: /^(?:is\s+|are\s+)?(?:not\s+equal\s+to|not\s+equals?|does\s+not\s+equal|doesn'?t\s+equal|isn'?t|aren'?t|not|except|excluding|other\s+than|apart\s+from|but\s+not)\s+/i, op: 'notEquals' },
  { re: /^(?:equals?|equal\s+to|is\s+equal\s+to|is|are|of|for)\s+/i, op: 'equals' },
];

const NL_VERB_START =
  /^(?:sort|order|rank|arrange|group|ungroup|filter|show|display|hide|unhide|remove|drop|top|bottom|clear|reset|search|find|look|list|get|keep|only|where|select|give)\b/i;

interface NLClause {
  text: string;
  /** How a condition joins the one before it. */
  join: 'and' | 'or';
}

/** True when the words start a condition: a column and what it should be, or an operator that goes on with the last column. */
function startsCondition<T>(ctx: NLContext<T>, text: string): boolean {
  const m = ctx.matchPrefix(text);
  if (m && m.rest !== '' && parseNLCondition(m.col, m.rest, false, ctx)) return true;
  return /^(?:>=|<=|!=|<>|==|=|>|<)/.test(text) || NL_OPERATORS.some((r) => r.op !== 'equals' && r.op !== 'in' && r.re.test(text));
}

function splitClauses<T>(input: string, ctx: NLContext<T>): NLClause[] {
  const out: NLClause[] = [];
  const sep =
    /^(?:\s*;\s*|\s*,?\s+(?:and\s+then|and|then|also|plus)\s+|\s*,\s+(?=(?:sort|group|filter|show|hide|top|bottom|where|order)\b))/i;
  // "or" splits only where a condition follows: "region is EMEA or revenue > 5" but not "region is EMEA or APAC"
  const orSep = /^\s*,?\s+or\s+/i;
  let cur = '';
  let join: 'and' | 'or' = 'and';
  let quote: string | null = null;
  const push = () => {
    if (cur.trim()) out.push({ text: cur.trim(), join });
  };
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (quote) {
      cur += ch;
      if (ch === quote) quote = null;
      continue;
    }
    if ((ch === '"' || ch === "'") && (i === 0 || /[\s(=<>:,]/.test(input[i - 1]))) {
      quote = ch;
      cur += ch;
      continue;
    }
    if (/[\s;,]/.test(ch) && cur.trim()) {
      const m = sep.exec(input.slice(i));
      if (m) {
        const plainAnd = /^\s*,?\s+and\s+$/i.test(m[0]);
        // "between 10 and 20": the and belongs to the clause.
        if (!(plainAnd && /\b(?:between|within)\s+(?:(?!\band\b)[^])+$/i.test(cur))) {
          push();
          join = 'and';
          cur = '';
          i += m[0].length - 1;
          continue;
        }
      }
      // "region is EMEA, revenue over 5": a comma before a condition
      const c = /^\s*,\s+/.exec(input.slice(i));
      if (c && startsCondition(ctx, input.slice(i + c[0].length))) {
        push();
        join = 'and';
        cur = '';
        i += c[0].length - 1;
        continue;
      }
      // "on or before": the or belongs to the operator
      const o = orSep.exec(input.slice(i));
      if (o && !/\b(?:on|at)$/i.test(cur) && startsCondition(ctx, input.slice(i + o[0].length))) {
        push();
        join = 'or';
        cur = '';
        i += o[0].length - 1;
        continue;
      }
    }
    cur += ch;
  }
  push();
  return out;
}

const SYNONYMS = [
  ['price', 'cost', 'amount', 'value', 'worth'],
  ['revenue', 'income', 'turnover'],
  ['quantity', 'qty', 'unit'],
  ['date', 'day', 'when'],
  ['name', 'title', 'label'],
  ['status', 'state', 'stage'],
  ['owner', 'assignee', 'manager', 'responsible'],
  ['region', 'area', 'territory'],
  ['country', 'nation'],
  ['email', 'mail'],
  ['phone', 'telephone', 'tel', 'mobile'],
  ['city', 'town'],
  ['company', 'organisation', 'organization', 'firm', 'customer', 'client'],
].map((g) => g.map(singularWord));

const TEXT_TYPES = new Set(['text', 'select', 'badge', 'link']);
/** Columns with more distinct values than this are not searched for values, and neither are values longer than the second. */
const MAX_DISTINCT = 200;
const MAX_VALUE_LENGTH = 60;
const FILLER = new Set(
  'a an the all any me my show list find get give display only just rows row records record items item entries results result with where that which are is of for in from and or to having has have whose'.split(' ')
);

interface ValueMention {
  col: ColumnDef<unknown>;
  value: string;
  negated: boolean;
  start: number;
  end: number;
}

class NLContext<T> {
  #cols: ColumnDef<T>[];
  #rows: () => GridRow<T>[];
  #distinct = new Map<ColumnKey, Map<string, string> | null>();

  constructor(cols: ColumnDef<T>[], rows: () => GridRow<T>[] = () => []) {
    this.#cols = cols;
    this.#rows = rows;
  }

  /** Longest column whose title or key (plural tolerant, case-insensitive) starts the text. */
  public matchPrefix(text: string): { col: ColumnDef<T>; rest: string } | null {
    const toks = wordTokens(text);
    let best: { col: ColumnDef<T>; len: number } | null = null;
    for (const col of this.#cols) {
      for (const words of this.#names(col)) {
        if (words.length === 0 || words.length > toks.length) continue;
        if (words.every((w, i) => toks[i].word === w) && (!best || words.length > best.len)) {
          best = { col, len: words.length };
        }
      }
    }
    if (best) return { col: best.col, rest: text.slice(toks[best.len - 1].end).trim() };

    // Fuzzy: first word is an unambiguous prefix of exactly one column's first word (min 3 chars).
    if (toks.length > 0 && toks[0].word.length >= 3) {
      const hits = this.#cols.filter((c) => nameWords(c.title)[0]?.startsWith(toks[0].word));
      if (hits.length === 1) return { col: hits[0], rest: text.slice(toks[0].end).trim() };

      // The words are inside one column's title: "region" for "Sales Region"
      for (let len = Math.min(toks.length, 4); len >= 1; len--) {
        const run = toks.slice(0, len).map((t) => t.word);
        if (len === 1 && run[0].length < 3) break;
        const inside = this.#cols.filter((c) => this.#names(c).some((w) => holds(w, run)));
        if (inside.length === 1) return { col: inside[0], rest: text.slice(toks[len - 1].end).trim() };
        if (inside.length > 1) break;
      }

      // A synonym of a word in exactly one column's title: "cost" for "Price"
      const group = SYNONYMS.find((g) => g.includes(toks[0].word));
      if (group) {
        const inside = this.#cols.filter((c) => this.#names(c).some((w) => group.some((s) => s !== toks[0].word && holds(w, [s]))));
        if (inside.length === 1) return { col: inside[0], rest: text.slice(toks[0].end).trim() };
      }
    }
    return null;
  }

  #names(col: ColumnDef<T>): string[][] {
    const names = [nameWords(col.title), nameWords(col.key)];
    if (col.field) names.push(nameWords(col.field));
    return names;
  }

  public exact(text: string): ColumnDef<T> | null {
    const m = this.matchPrefix(text.trim());
    return m && m.rest === '' ? m.col : null;
  }

  /**
   * The values a text column holds, lower-cased, to the value as written. Null for a column that is not text, has
   * too many values, or whose values never repeat (names and ids), because those are not worth matching a word to.
   */
  public distinct(col: ColumnDef<T>): Map<string, string> | null {
    if (this.#distinct.has(col.key)) return this.#distinct.get(col.key)!;
    let found: Map<string, string> | null = null;
    if (TEXT_TYPES.has(col.dataType ?? 'text')) {
      const seen = new Map<string, string>();
      let rows = 0;
      let ok = true;
      for (const o of col.options ?? []) {
        if (typeof o.value === 'string') seen.set(o.value.toLowerCase(), o.value);
      }
      for (const row of this.#rows()) {
        if (row.kind && row.kind !== 'data') continue;
        if (++rows > 5000) break;
        const v = getCellValue(row, col);
        if (v === null || v === undefined || v === '') continue;
        if (typeof v !== 'string' || v.length > MAX_VALUE_LENGTH) {
          ok = false;
          break;
        }
        seen.set(v.toLowerCase(), v);
        if (seen.size > MAX_DISTINCT) {
          ok = false;
          break;
        }
      }
      if (ok && seen.size > 0 && (col.options?.length || seen.size < rows)) found = seen;
    }
    this.#distinct.set(col.key, found);
    return found;
  }

  /** The value as the column holds it, when it differs only in case. Otherwise the text as it came. */
  public canonical(col: ColumnDef<T>, text: string): string {
    return this.distinct(col)?.get(text.toLowerCase()) ?? text;
  }

  /** Values of text columns named in the text, with a word such as `not` or `except` before them. A value two columns hold is skipped. */
  public findValues(text: string): { mentions: ValueMention[]; rest: string } {
    const lower = text.toLowerCase();
    const index = new Map<string, Array<{ col: ColumnDef<T>; value: string }>>();
    for (const col of this.#cols) {
      const values = this.distinct(col);
      if (!values) continue;
      for (const [k, v] of values) {
        const list = index.get(k) ?? [];
        list.push({ col, value: v });
        index.set(k, list);
      }
    }
    const spans: ValueMention[] = [];
    const taken = (a: number, b: number) => spans.some((s) => a < s.end && b > s.start);
    for (const key of [...index.keys()].sort((a, b) => b.length - a.length)) {
      const hit = index.get(key)!;
      if (hit.length !== 1) continue;
      const re = new RegExp(`(?<![\\p{L}\\p{N}])${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'gu');
      let m: RegExpExecArray | null;
      while ((m = re.exec(lower)) !== null) {
        if (taken(m.index, m.index + key.length)) continue;
        let start = m.index;
        const neg = /(?:\bnot|\bexcept|\bexcluding|\bwithout|\bother\s+than|\bapart\s+from|\bbut\s+not|\bbesides)\s+$/i.exec(lower.slice(0, start));
        if (neg) start -= neg[0].length;
        spans.push({ col: hit[0].col as ColumnDef<unknown>, value: hit[0].value, negated: Boolean(neg), start, end: m.index + key.length });
      }
    }
    spans.sort((a, b) => a.start - b.start);
    // "not EMEA or APAC" and "not EMEA, APAC" negate every value of the list: not (EMEA or APAC).
    // Only "or", "nor" and a comma carry it on. "and" starts a new clause, so "not EMEA and APAC" negates EMEA only.
    for (let i = 1; i < spans.length; i++) {
      const p = spans[i - 1];
      const c = spans[i];
      if (p.negated && !c.negated && p.col === c.col && /^\s*(?:,\s*(?:or\s+|nor\s+)?|(?:or|nor)\s+)$/i.test(lower.slice(p.end, c.start))) c.negated = true;
    }
    let rest = '';
    let at = 0;
    for (const s of spans) {
      rest += ` ${text.slice(at, s.start)}`;
      at = s.end;
    }
    rest += ` ${text.slice(at)}`;
    return { mentions: spans, rest: rest.replace(/\s+/g, ' ').trim() };
  }
}

/** True when the words are in the list, side by side and in order. */
function holds(list: string[], run: string[]): boolean {
  for (let i = 0; i + run.length <= list.length; i++) {
    if (run.every((w, j) => list[i + j] === w)) return true;
  }
  return false;
}

/** A number with an optional sign, any currency symbol, a k m b suffix and a percent sign. */
const NL_NUMBER = /^(-?)\s*\p{Sc}?\s*(\d[\d,]*\.?\d*|\.\d+)\s*(thousand|million|billion|bn|mn|k|m|b)?\s*(%)?\s*\p{Sc}?$/iu;
/** The same where the comma is the decimal separator and the dot or an apostrophe groups thousands. */
const NL_NUMBER_DECIMAL_COMMA = /^(-?)\s*\p{Sc}?\s*(\d[\d.'’\s\u00a0\u202f]*,?\d*|,\d+)\s*(thousand|million|billion|bn|mn|k|m|b)?\s*(%)?\s*\p{Sc}?$/iu;

function usesDecimalComma(locale: string | undefined): boolean {
  if (!locale) return false;
  try {
    return decimalSeparator(locale) === ',';
  } catch {
    return false;
  }
}

/**
 * A number asked of a percent column, as the ratio it holds. As in Excel, below 1 with no sign is
 * the ratio and any other is a percentage. Rounded so 1.1 gives 0.011.
 */
function percentRatio(n: number, signed: boolean): number {
  return !signed && Math.abs(n) < 1 ? n : Number((n / 100).toPrecision(15));
}

function compoundKeys(c: ColumnFilter | CompoundFilter): ColumnKey[] {
  return 'conditions' in c ? c.conditions.flatMap(compoundKeys) : [c.colKey];
}

function parseNLValue<T>(raw: string, col: ColumnDef<T>): unknown {
  let text = raw.trim().replace(/^["']|["']$/g, '');
  // A money word after a number is dropped only for a number column: "company contains Euro" keeps its text
  if (NUMBERED.has(col.dataType ?? '') && /\d/.test(text)) text = text.replace(MONEY_WORD, '');
  if (col.dataType === 'date' || col.dataType === 'datetime') {
    const day = readDatePhrase(text, col.locale);
    if (day && day.from === day.to) return day.from;
  }
  if (col.dataType === 'boolean') {
    const l = text.toLowerCase();
    if (['true', 'yes', 'y', '1', 'on'].includes(l)) return true;
    if (['false', 'no', 'n', '0', 'off'].includes(l)) return false;
  }
  const decimalComma = usesDecimalComma(col.locale);
  const m = NL_NUMBER.exec(text);
  const dm = decimalComma ? NL_NUMBER_DECIMAL_COMMA.exec(text) : null;
  if (dm) {
    let n = Number(normalizeNumberText(dm[2].replace(/[\s\u00a0\u202f]/g, ''), col.locale));
    if (dm[3]) n *= NUM_SUFFIX[dm[3].toLowerCase()];
    if (dm[1]) n = -n;
    if (col.dataType === 'percent') n = percentRatio(n, Boolean(dm[4]));
    if (Number.isFinite(n)) return n;
  } else if (m) {
    let n = Number(m[2].replace(/,/g, ''));
    if (m[3]) n *= NUM_SUFFIX[m[3].toLowerCase()];
    if (m[1]) n = -n;
    if (col.dataType === 'percent') n = percentRatio(n, Boolean(m[4]));
    if (Number.isFinite(n)) return n;
  }
  return text;
}

const NUMERIC_TYPES = new Set(['number', 'currency', 'percent', 'bigint', 'progress', 'rating']);
const INVERSE: Partial<Record<ColumnFilter['operator'], ColumnFilter['operator']>> = {
  gt: 'lte',
  gte: 'lt',
  lt: 'gte',
  lte: 'gt',
  equals: 'notEquals',
  notEquals: 'equals',
  contains: 'notContains',
  notContains: 'contains',
  in: 'notIn',
  notIn: 'in',
  isEmpty: 'isNotEmpty',
  isNotEmpty: 'isEmpty',
};

interface NLCondition {
  filter: ColumnFilter;
  label: string;
}

const DATE_RULES: Array<{ re: RegExp; kind: 'before' | 'after' | 'upTo' | 'from' | 'on' }> = [
  { re: /^(?:is\s+|was\s+|are\s+)?(?:on\s+or\s+before|no\s+later\s+than|until|till|up\s+to|through|by)\s+/i, kind: 'upTo' },
  { re: /^(?:is\s+|was\s+|are\s+)?(?:on\s+or\s+after|no\s+earlier\s+than|since|starting|from)\s+/i, kind: 'from' },
  { re: /^(?:is\s+|was\s+|are\s+)?(?:before|earlier\s+than|prior\s+to|older\s+than)\s+/i, kind: 'before' },
  { re: /^(?:is\s+|was\s+|are\s+)?(?:after|later\s+than|following)\s+/i, kind: 'after' },
  { re: /^(?:is\s+|was\s+|are\s+)?(?:on|in|during|within|at|for|of|=|equals?)\s+/i, kind: 'on' },
  { re: /^(?:is\s+|was\s+|are\s+)/i, kind: 'on' },
];

/** A condition on a date column from words: `after 1 March`, `last week`, `in March 2024`, `between 1 May and 5 May`. */
function parseDateCondition<T>(col: ColumnDef<T>, text: string, negate: boolean, now: Date): NLCondition | null {
  if (col.dataType !== 'date' && col.dataType !== 'datetime') return null;
  const base = { colKey: col.key };
  const read = (s: string): DatePhrase | null => readDatePhrase(s, col.locale, now);
  const within = (p: DatePhrase, label: string): NLCondition => {
    if (negate) {
      const f: ColumnFilter =
        p.from === p.to
          ? { ...base, operator: 'notEquals', value: p.from }
          : { ...base, operator: 'lt', value: p.from, extraConditions: [{ operator: 'gt', value: p.to }], extraLogic: 'OR' };
      return { filter: f, label: `not ${label}` };
    }
    if (p.from === p.to) return { filter: { ...base, operator: 'equals', value: p.from }, label };
    if (p.relative) return { filter: { ...base, operator: 'relative', value: p.relative }, label };
    return { filter: { ...base, operator: 'between', value: p.from, valueTo: p.to }, label };
  };
  const label = text.replace(/^["']|["']$/g, '');

  const span = /^(?:is\s+|was\s+)?(?:between\s+(.+?)\s+and\s+(.+)|from\s+(.+?)\s+(?:to|until|till|through)\s+(.+))$/i.exec(text);
  if (span) {
    const a = read(span[1] ?? span[3]);
    const b = read(span[2] ?? span[4]);
    return a && b ? within({ from: a.from, to: b.to }, label) : null;
  }
  for (const rule of DATE_RULES) {
    const m = rule.re.exec(text);
    if (!m) continue;
    const p = read(text.slice(m[0].length));
    if (!p) return null;
    const op = (o: ColumnFilter['operator'], on: string): NLCondition => ({ filter: { ...base, operator: o, value: on }, label });
    switch (rule.kind) {
      case 'before': return negate ? op('gte', p.from) : op('lt', p.from);
      case 'after': return negate ? op('lte', p.to) : op('gt', p.to);
      case 'upTo': return negate ? op('gt', p.to) : op('lte', p.to);
      case 'from': return negate ? op('lt', p.from) : op('gte', p.from);
      default: return within(p, label);
    }
  }
  const bare = read(text);
  return bare ? within(bare, label) : null;
}

/** The parts of "EMEA or APAC", when each is a value the column holds or the column is numeric. */
function orList<T>(text: string, col: ColumnDef<T>, ctx: NLContext<T>): string[] | null {
  if (/["']/.test(text)) return null;
  const parts = text.split(/\s+or\s+/i).map((p) => p.trim());
  const numeric = NUMERIC_TYPES.has(col.dataType ?? 'text');
  return parts.length > 1 && parts.every((p) => (numeric ? typeof parseNLValue(p, col) === 'number' : ctx.distinct(col)?.has(p.toLowerCase()))) ? parts : null;
}

function parseNLCondition<T>(
  col: ColumnDef<T>,
  rest: string,
  implicitEquals: boolean,
  ctx: NLContext<T>,
  now: Date = new Date()
): NLCondition | null {
  const text = rest.trim();
  const base = { colKey: col.key };
  const numeric = NUMERIC_TYPES.has(col.dataType ?? 'text');
  const quoted = (s: string) => s.replace(/^["']|["']$/g, '');
  // A value as the column holds it, which only matters where equality is case sensitive
  const tidy = (f: ColumnFilter): ColumnFilter => {
    if (typeof f.value === 'string') f.value = ctx.canonical(col, f.value);
    else if (Array.isArray(f.value)) f.value = f.value.map((v) => (typeof v === 'string' ? ctx.canonical(col, v) : v));
    return f;
  };

  if (/^(?:(?:is|are)\s+)?not\s+(?:empty|blank|null|missing)$|^has\s+(?:a\s+|any\s+)?(?:value|data)$|^with\s+(?:a\s+|any\s+)?(?:value|data)$/i.test(text)) {
    return { filter: { ...base, operator: 'isNotEmpty' }, label: 'is not empty' };
  }
  if (/^(?:(?:is|are)\s+)?(?:empty|blank|null|missing)$|^has\s+no\s+(?:value|data)$|^(?:with\s+no|without)\s+(?:a\s+|any\s+)?(?:value|data)$/i.test(text)) {
    return { filter: { ...base, operator: 'isEmpty' }, label: 'is empty' };
  }
  if (numeric) {
    const sign = /^(?:is\s+)?(positive|negative)$/i.exec(text);
    if (sign) {
      const pos = sign[1].toLowerCase() === 'positive';
      return { filter: { ...base, operator: pos ? 'gt' : 'lt', value: 0 }, label: pos ? '> 0' : '< 0' };
    }
  }

  // Not, isn't: the opposite of what follows
  const neg = /^(?:(?:is|are)\s+)?(?:not|isn'?t|aren'?t)\s+(.+)$/i.exec(text);
  if (neg) {
    const dated = parseDateCondition(col, neg[1], true, now);
    if (dated) return { ...dated, label: `not ${neg[1].replace(/^["']|["']$/g, '')}` };
    const inner = parseNLCondition(col, neg[1], true, ctx, now);
    if (!inner) return null;
    const f = inner.filter;
    if (f.extraConditions) return null;
    if (f.operator === 'between') {
      const out: ColumnFilter = { ...base, operator: 'lt', value: f.value, extraConditions: [{ operator: 'gt', value: f.valueTo }], extraLogic: 'OR' };
      return { filter: out, label: `not ${inner.label}` };
    }
    const op = INVERSE[f.operator];
    if (!op) return null;
    return { filter: { ...f, operator: op }, label: f.operator === 'equals' ? `is not ${quoted(neg[1])}` : `not ${inner.label}` };
  }

  const dated = parseDateCondition(col, text, false, now);
  if (dated) return dated;

  const between = /^(?:is\s+)?(?:between|within)\s+(.+?)\s+and\s+(.+)$/i.exec(text);
  if (between) {
    return {
      filter: {
        ...base,
        operator: 'between',
        value: parseNLValue(between[1], col),
        valueTo: parseNLValue(between[2], col),
      },
      label: `between ${between[1].trim()} and ${between[2].trim()}`,
    };
  }

  if (numeric) {
    // "from 10 to 20", "10 to 20", "10-20"
    const range = /^(?:is\s+)?(?:from\s+|within\s+)?(.+?)(?:\s+(?:to|through)\s+|\s*[-–]\s*)(.+)$/i.exec(text);
    if (range) {
      const a = parseNLValue(range[1], col);
      const b = parseNLValue(range[2], col);
      if (typeof a === 'number' && typeof b === 'number') {
        return { filter: { ...base, operator: 'between', value: a, valueTo: b }, label: `between ${range[1].trim()} and ${range[2].trim()}` };
      }
    }
    // "5 or more", "5+", "10 or less"
    const edge = /^(?:is\s+)?(.+?)\s*(\+|\s+or\s+(?:more|higher|greater|above|over|up)|\s+or\s+(?:less|lower|fewer|below|under|down))$/i.exec(text);
    if (edge) {
      const v = parseNLValue(edge[1], col);
      if (typeof v === 'number') {
        const up = edge[2].trim().startsWith('+') || /more|higher|greater|above|over|up/i.test(edge[2]);
        return { filter: { ...base, operator: up ? 'gte' : 'lte', value: v }, label: `${up ? '>=' : '<='} ${edge[1].trim()}` };
      }
    }
  }

  const sym = /^(>=|<=|!=|<>|==|=|>|<)\s*(.+)$/.exec(text);
  if (sym) {
    const opMap: Record<string, ColumnFilter['operator']> = {
      '>=': 'gte',
      '<=': 'lte',
      '!=': 'notEquals',
      '<>': 'notEquals',
      '==': 'equals',
      '=': 'equals',
      '>': 'gt',
      '<': 'lt',
    };
    const rawVal = quoted(sym[2].trim());
    return {
      filter: tidy({ ...base, operator: opMap[sym[1]], value: parseNLValue(sym[2], col) }),
      label: `${sym[1]} ${rawVal}`,
    };
  }

  for (const rule of NL_OPERATORS) {
    const m = rule.re.exec(text);
    if (!m) continue;
    const valueText = text.slice(m[0].length).trim();
    if (valueText === '') continue;
    const phrase = m[0].trim();
    if (rule.op === 'in') {
      // Where the comma is a decimal point, items are split by a comma and a space
      const list = valueText
        .split(usesDecimalComma(col.locale) ? /\s*,\s+|\s+or\s+/i : /\s*,\s*|\s+or\s+/i)
        .filter(Boolean)
        .map((v) => parseNLValue(v, col));
      return { filter: tidy({ ...base, operator: 'in', value: list }), label: `${phrase} ${valueText}` };
    }
    if (rule.op === 'equals' || rule.op === 'notEquals') {
      // "is EMEA or APAC": a list, when every part is a value the column holds or the column is numeric
      const parts = orList(valueText, col, ctx);
      if (parts) {
        return {
          filter: tidy({ ...base, operator: rule.op === 'equals' ? 'in' : 'notIn', value: parts.map((p) => parseNLValue(p, col)) }),
          label: `${phrase} ${parts.join(' or ')}`,
        };
      }
    }
    return {
      filter: tidy({ ...base, operator: rule.op, value: parseNLValue(valueText, col) }),
      label: `${phrase} ${quoted(valueText)}`,
    };
  }

  if (implicitEquals && text !== '') {
    const parts = orList(text, col, ctx);
    if (parts) {
      return { filter: tidy({ ...base, operator: 'in', value: parts.map((p) => parseNLValue(p, col)) }), label: `in ${parts.join(', ')}` };
    }
    return { filter: tidy({ ...base, operator: 'equals', value: parseNLValue(text, col) }), label: `= ${quoted(text)}` };
  }
  return null;
}

function parseSortKeys<T>(ctx: NLContext<T>, arg: string): SortModelItem[] | null {
  const pieces = arg.split(/\s*,\s*/).filter(Boolean);
  if (pieces.length === 0) return null;
  const keys: SortModelItem[] = [];
  for (const piece of pieces) {
    let text = piece.trim().replace(/^by\s+/i, '');
    let dir: 'asc' | 'desc' = 'asc';
    const d = DIR_SUFFIX.exec(text);
    if (d) {
      dir = DESC_WORDS.test(d[1].replace(/\s+/g, ' ')) ? 'desc' : ASC_WORDS.test(d[1].replace(/\s+/g, ' ')) ? 'asc' : 'asc';
      text = text.slice(0, d.index);
    }
    const col = ctx.exact(text);
    if (!col) return null;
    keys.push({ colKey: col.key, direction: dir });
  }
  return keys;
}

function describeSort<T>(cols: ColumnDef<T>[], keys: SortModelItem[]): string {
  const title = (k: string) => cols.find((c) => c.key === k)?.title ?? k;
  return `Sorted by ${keys.map((k) => `${title(k.colKey)} (${k.direction.toUpperCase()})`).join(', ')}`;
}

/** Conditions made from a value alone, such as `EMEA`, which a second value on the same column widens to a list. */
const fromValue = new WeakSet<ColumnFilter>();

type FilterOp = Extract<NLOp, { kind: 'filter' }>;

/** Adds a condition to a filter op, or widens the last one when two values of one column are joined by "and". */
function addTerm(op: FilterOp, filter: ColumnFilter, label: string, join: 'and' | 'or'): void {
  const same = op.filters.findIndex((f) => f.colKey === filter.colKey && fromValue.has(f) && fromValue.has(filter));
  const old = same >= 0 ? op.filters[same] : null;
  if (old && join === 'and' && old.operator === 'equals' && filter.operator === 'equals') {
    old.operator = 'in';
    old.value = [old.value, filter.value];
    op.labels[same] = `${op.labels[same]} or ${String(filter.value)}`;
    return;
  }
  if (old && join === 'and' && old.operator === 'in' && filter.operator === 'equals') {
    (old.value as unknown[]).push(filter.value);
    op.labels[same] = `${op.labels[same]} or ${String(filter.value)}`;
    return;
  }
  op.filters.push(filter);
  op.labels.push(label);
  op.joins.push(join);
}

/** Conditions from words that name values, not columns: `EMEA`, `not APAC`, `EMEA deals with revenue over 100k`. */
function parseValueClause<T>(ctx: NLContext<T>, text: string, now: Date): { filters: ColumnFilter[]; labels: string[] } | null {
  let head = text;
  let tail: { filter: ColumnFilter; label: string } | null = null;
  const wordRe = /\S+\s*/g;
  let wm: RegExpExecArray | null;
  while ((wm = wordRe.exec(text)) !== null && !tail) {
    if (wm.index === 0) continue;
    const m = ctx.matchPrefix(text.slice(wm.index));
    const cond = m && m.rest !== '' ? parseNLCondition(m.col, m.rest, false, ctx, now) : null;
    if (m && cond) {
      head = text.slice(0, wm.index);
      tail = { filter: cond.filter, label: `${m.col.title} ${cond.label}` };
    }
  }
  const { mentions, rest } = ctx.findValues(head);
  if (mentions.length === 0) return null;
  // Words the reader does not know are allowed once, as the noun in "EMEA deals"
  if (rest.toLowerCase().split(/[\s,]+/).filter((w) => w !== '' && !FILLER.has(w)).length > 1) return null;
  const filters: ColumnFilter[] = [];
  const labels: string[] = [];
  const groups = new Map<string, ValueMention[]>();
  for (const m of mentions) {
    const k = `${m.col.key}\u0000${m.negated}`;
    groups.set(k, [...(groups.get(k) ?? []), m]);
  }
  for (const list of groups.values()) {
    const values = [...new Set(list.map((m) => m.value))];
    const neg = list[0].negated;
    const f: ColumnFilter = {
      colKey: list[0].col.key,
      operator: values.length > 1 ? (neg ? 'notIn' : 'in') : neg ? 'notEquals' : 'equals',
      value: values.length > 1 ? values : values[0],
    };
    fromValue.add(f);
    filters.push(f);
    labels.push(`${list[0].col.title} ${neg ? 'is not' : 'is'} ${values.join(' or ')}`);
  }
  if (tail) {
    filters.push(tail.filter);
    labels.push(tail.label);
  }
  return { filters, labels };
}

function parseNLClause<T>(
  ctx: NLContext<T>,
  cols: ColumnDef<T>[],
  clause: string,
  prev: NLOp | undefined,
  join: 'and' | 'or' = 'and',
  now: Date = new Date()
): NLParse {
  const text = clause.trim();
  const lower = text.toLowerCase();

  // ----- clear / reset -----
  if (lower === 'show all' || lower === 'reset' || lower === 'clear') return { kind: 'clear', scope: 'all' };
  if (/^(?:ungroup|no\s+grouping|stop\s+grouping|remove\s+grouping)$/.test(lower)) return { kind: 'clear', scope: 'group' };
  const clr = /^(?:clear|reset|remove|drop|undo)\s+(?:the\s+|all\s+|my\s+)*(.*)$/i.exec(text);
  if (clr) {
    const what = clr[1].toLowerCase();
    if (/^(?:everything|all|)$/.test(what) && /^(?:clear|reset)/i.test(text)) return { kind: 'clear', scope: 'all' };
    if (/^filter|^search|^quick/.test(what)) return { kind: 'clear', scope: /^search|^quick/.test(what) ? 'search' : 'filters' };
    if (/^sort/.test(what)) return { kind: 'clear', scope: 'sort' };
    if (/^group/.test(what)) return { kind: 'clear', scope: 'group' };
    if (/^pivot/.test(what)) return { kind: 'clear', scope: 'pivot' };
    if (/^(?:limit|pagination|top|rows)/.test(what)) return { kind: 'clear', scope: 'limit' };
    if (/^(?:clear|reset)/i.test(text)) return { kind: 'clear', scope: 'all' };
  }

  // ----- show / unhide all columns -----
  if (/^(?:show|unhide|display)\s+all\s+columns?$|^unhide\s+all$/i.test(text)) return { kind: 'showAllColumns' };

  // ----- top / bottom N -----
  const top =
    /^(?:(?:show|get|give|list|display|find|see)\s+(?:me\s+)?)?(?:the\s+)?(top|bottom|highest|lowest|best|worst|largest|smallest|first|last)\s+(\d+)\s*(?:rows?|records?|items?|entries|results?)?\s*(?:(?:by|of|on|in|for|ranked\s+by|sorted\s+by|according\s+to|per)\s+)?(.*)$/i.exec(
      text
    );
  if (top) {
    const word = top[1].toLowerCase();
    const n = Math.max(1, parseInt(top[2], 10));
    const argText = top[3].trim();
    const desc = ['top', 'highest', 'best', 'largest', 'last'].includes(word);
    if (argText === '') {
      return { kind: 'topn', n, summary: `Showing ${word} ${n} rows` };
    }
    const col = ctx.exact(argText);
    if (!col) return 'unresolved';
    return {
      kind: 'topn',
      n,
      key: { colKey: col.key, direction: desc ? 'desc' : 'asc' },
      summary: `Showing ${word} ${n} by ${col.title}`,
    };
  }

  // ----- sort -----
  // A column titled "Rank" or "Group" also looks like a command word, so an unresolved
  // sort or group is retried below as a bare "<column> <operator> <value>" filter.
  let retryAsFilter = false;
  const sortM = /^(?:sort|order|rank|arrange)\s*(?:the\s+)?(?:(?:rows|table|data|grid|results)\s+)?(?:by|on|according\s+to)?\s*(.+)$/i.exec(text);
  if (sortM) {
    const keys = parseSortKeys(ctx, sortM[1]);
    if (keys) return { kind: 'sort', keys, summary: describeSort(cols, keys) };
    retryAsFilter = true;
  }

  // ----- group -----
  const groupM = /^group(?:ed)?\s*(?:the\s+)?(?:(?:rows|table|data|grid|results)\s+)?(?:by|on)?\s*(.+)$/i.exec(text);
  if (groupM) {
    const found: ColumnDef<T>[] = [];
    for (const piece of groupM[1].split(/\s*,\s*/).filter(Boolean)) {
      const c = ctx.exact(piece.replace(/^by\s+/i, ''));
      if (!c) break;
      found.push(c);
    }
    if (found.length && found.length === groupM[1].split(/\s*,\s*/).filter(Boolean).length) return { kind: 'group', cols: found };
    retryAsFilter = true;
  }

  // ----- filter (explicit verbs, or a bare "<column> <operator> <value>") -----
  const verb = /^(filter|show|display|list|find|get|give|keep|only|where|select|rows?)\b/i.exec(text);
  const isHideVerb = /^(?:hide|remove|drop)\b/i.test(text);
  if (!isHideVerb && (verb || !NL_VERB_START.test(text) || retryAsFilter || prev?.kind === 'filter')) {
    // Skip filler words ("show deals with ...") until a column name starts the remaining text.
    // Bare conditions without a verb must start with the column.
    const starts = [0];
    if (verb) {
      const wordRe = /\S+\s*/g;
      let wm: RegExpExecArray | null;
      let pos: number;
      while (starts.length < 8 && (wm = wordRe.exec(text)) !== null) {
        pos = wm.index + wm[0].length;
        if (pos < text.length) starts.push(pos);
      }
    }
    const join_ = prev?.kind === 'filter' && !verb ? join : 'and';
    const take = (filters: ColumnFilter[], labels: string[]): NLParse => {
      if (prev?.kind === 'filter' && !verb) {
        filters.forEach((f, i) => addTerm(prev, f, labels[i], i === 0 ? join_ : 'and'));
        return 'merged';
      }
      const op: FilterOp = { kind: 'filter', filters: [], labels: [], joins: [] };
      filters.forEach((f, i) => addTerm(op, f, labels[i], 'and'));
      return op;
    };
    // "deals without a status", "show rows with an owner"
    const lack = /^(?:\S+\s+){0,3}?(?:(without|with\s+no|missing|lacking|having\s+no)|(with|having|has))\s+(?:an?\s+|any\s+|the\s+)?(.+)$/i.exec(text);
    const named = lack ? ctx.exact(lack[3]) : null;
    if (lack && named) {
      return take([{ colKey: named.key, operator: lack[1] ? 'isEmpty' : 'isNotEmpty' }], [`${named.title} is ${lack[1] ? '' : 'not '}empty`]);
    }
    for (const start of starts) {
      const body = text.slice(start);
      const m = ctx.matchPrefix(body);
      if (!m) continue;
      const cond = parseNLCondition(m.col, m.rest, Boolean(verb) && m.rest !== '', ctx, now);
      if (!cond) continue;
      return take([cond.filter], [`${m.col.title} ${cond.label}`]);
    }
    // Words that are values the columns hold: "EMEA", "not APAC", "EMEA deals with revenue over 100k"
    const byValue = parseValueClause(ctx, text, now);
    if (byValue) return take(byValue.filters, byValue.labels);
    // A condition that goes on with the column of the one before: "revenue under 10k or over 200k"
    if (prev?.kind === 'filter' && !verb) {
      const last = prev.filters[prev.filters.length - 1];
      const col = cols.find((c) => c.key === last.colKey);
      const cond = col ? parseNLCondition(col, text, false, ctx, now) : null;
      if (col && cond) {
        const { operator, value, valueTo, caseSensitive } = cond.filter;
        // "a and b or c" is (a and b) or c: fold into the condition only when it opens its group
        const opensGroup = prev.filters.length === 1 || prev.joins[prev.filters.length - 1] === 'or';
        if (join === 'or' && opensGroup && !cond.filter.extraConditions && (!last.extraConditions || last.extraLogic === 'OR')) {
          last.extraConditions = [...(last.extraConditions ?? []), { operator, value, valueTo, caseSensitive }];
          last.extraLogic = 'OR';
          prev.labels[prev.labels.length - 1] += ` or ${cond.label}`;
        } else {
          addTerm(prev, cond.filter, `${col.title} ${cond.label}`, join);
        }
        return 'merged';
      }
    }
    if (verb && /^(?:filter|where)\b/i.test(text)) return 'unresolved';
  }
  if (retryAsFilter) return 'unresolved';

  // ----- hide / show columns -----
  const colM = /^(hide|remove|drop|unhide|show|display)\s+(?:the\s+)?(?:columns?\s+)?(.+?)(?:\s+columns?)?$/i.exec(text);
  if (colM) {
    const hide = /^(?:hide|remove|drop)$/i.test(colM[1]);
    const found: ColumnDef<T>[] = [];
    for (const piece of colM[2].split(/\s*,\s*/).filter(Boolean)) {
      const c = ctx.exact(piece);
      if (!c) return 'unresolved';
      found.push(c);
    }
    if (found.length) return { kind: 'column', hide, cols: found };
  }

  // ----- explicit search -----
  const searchM = /^(?:search(?:\s+for)?|look\s+for|lookup|find)\s+(.+)$/i.exec(text);
  if (searchM) return { kind: 'search', text: searchM[1].trim().replace(/^["']|["']$/g, '') };

  // ----- continuation of the previous clause: "sort by a and b", "group by x then y", "hide a and b" -----
  if (prev && !NL_VERB_START.test(text)) {
    if (prev.kind === 'sort') {
      const keys = parseSortKeys(ctx, text);
      if (keys) {
        prev.keys.push(...keys);
        prev.summary = describeSort(cols, prev.keys);
        return 'merged';
      }
    } else if (prev.kind === 'group' || prev.kind === 'column') {
      const found: NLColRef[] = [];
      for (const piece of text.replace(/^by\s+/i, '').split(/\s*,\s*/).filter(Boolean)) {
        const c = ctx.exact(piece);
        if (!c) return null;
        found.push(c);
      }
      if (found.length) {
        prev.cols.push(...found);
        return 'merged';
      }
    }
  }
  if (/^by\s+/i.test(text) && prev?.kind === 'group') {
    const c = ctx.exact(text.replace(/^by\s+/i, ''));
    if (c) {
      prev.cols.push(c);
      return 'merged';
    }
  }

  return NL_VERB_START.test(text) ? 'unresolved' : null;
}

/**
 * Translates plain-English conversational queries into live GridEngine operations.
 * Several clauses can be joined with "and", "then", ";" (a quoted value or the
 * "and" of a "between X and Y" is kept intact). Column names match by title, key or
 * field, case-insensitively and tolerant of plurals ("revenues" -> Revenue).
 *
 * - Sort: "sort by revenue desc", "order by region, revenue descending", "sort revenue high to low"
 * - Top N: "top 5 by revenue", "bottom 3 revenue", "lowest 10 by price" (limits via pagination)
 * - Filter: "filter revenue > 50000", "where region is EMEA", "revenue between 10k and 20k",
 *   "name contains cloud", "status is not Done", "region in EMEA, APAC", "owner is empty"
 * - Group: "group by region", "group by region then team", "ungroup"
 * - Columns: "hide units", "show column region", "show all columns"
 * - Reset: "clear", "reset", "clear filters", "clear sort"
 * - Anything else becomes a global quick search.
 */
export function applyNaturalLanguageQuery<T = Record<string, unknown>>(
  engine: GridEngine<T>,
  query: string
): NLQueryAction {
  const trimmed = query.trim();
  const cols = engine.getState().columns;
  const ctx = new NLContext<T>(cols, () => engine.getState().rawRows);

  if (trimmed === '') {
    return { type: 'unknown', summary: 'Empty query.' };
  }

  // A search phrase is taken verbatim ("search rock and roll").
  const searchWhole = /^(?:search(?:\s+for)?|look\s+for)\s+(.+)$/i.exec(trimmed);
  if (searchWhole) {
    const q = searchWhole[1].trim().replace(/^["']|["']$/g, '');
    engine.setQuickSearch(q);
    return { type: 'search', summary: `Searched all columns for "${q}"` };
  }

  const ops: NLOp[] = [];
  const unparsed: string[] = [];
  let unresolved = false;
  const now = new Date();
  for (const clause of splitClauses(trimmed, ctx)) {
    const res = parseNLClause(ctx, cols, clause.text, ops[ops.length - 1], clause.join, now);
    if (res === 'merged') continue;
    if (res === 'unresolved') {
      unresolved = true;
      unparsed.push(clause.text);
    } else if (res === null) {
      unparsed.push(clause.text);
    } else {
      ops.push(res);
    }
  }

  if (ops.length === 0) {
    if (unresolved) {
      return { type: 'unknown', summary: `Could not match a column or value in "${trimmed}".` };
    }
    engine.setQuickSearch(trimmed);
    return { type: 'search', summary: `Searched all columns for "${trimmed}"` };
  }

  // ----- apply -----
  const actions: NLQueryAction[] = [];
  const newFilters: ColumnFilter[] = [];
  const filterJoins: Array<'and' | 'or'> = [];
  const filterSummaries: string[] = [];
  let sortModel: SortModelItem[] | null = null;
  let grouping: ColumnKey[] | null = null;
  let limit: number | null = null;
  const clearScope: Array<Extract<NLOp, { kind: 'clear' }>['scope']> = [];
  let quickSearch: string | null = null;
  const hidden = new Map<ColumnKey, boolean>();
  let showAll = false;

  for (const op of ops) {
    switch (op.kind) {
      case 'sort':
        sortModel = op.keys;
        actions.push({ type: 'sort', summary: op.summary });
        break;
      case 'topn':
        if (op.key) sortModel = [op.key];
        limit = op.n;
        actions.push({ type: 'sort', summary: op.summary });
        break;
      case 'filter':
        op.filters.forEach((f, i) => {
          newFilters.push(f);
          filterJoins.push(newFilters.length === 1 ? 'and' : op.joins[i]);
        });
        filterSummaries.push(...op.labels);
        break;
      case 'group':
        grouping = op.cols.map((c) => c.key);
        actions.push({
          type: 'group',
          summary: `Grouped rows by ${op.cols.map((c) => c.title).join(', ')}`,
        });
        break;
      case 'column':
        for (const c of op.cols) hidden.set(c.key, op.hide);
        actions.push({
          type: 'column',
          summary: `${op.hide ? 'Hid' : 'Showed'} ${op.cols.map((c) => c.title).join(', ')}`,
        });
        break;
      case 'showAllColumns':
        showAll = true;
        actions.push({ type: 'column', summary: 'Showed all columns' });
        break;
      case 'clear':
        clearScope.push(op.scope);
        break;
      case 'search':
        quickSearch = op.text;
        actions.push({ type: 'search', summary: `Searched all columns for "${op.text}"` });
        break;
    }
  }
  if (filterSummaries.length > 0) {
    const text = filterSummaries.map((l, i) => (i === 0 ? l : `${filterJoins[i]} ${l}`)).join(' ');
    actions.push({ type: 'filter', summary: `Filtered ${text}`, chips: filterSummaries.map((l, i) => (filterJoins[i] === 'or' && i > 0 ? `or ${l}` : l)) });
  }

  // Clears run first so a later clause in the same query ("clear then sort by x") still applies.
  for (const scope of clearScope) {
    if (scope === 'all') {
      engine.clearFilters();
      engine.setSortModel([]);
      engine.setGrouping({ columns: [] });
      engine.setPivot({ enabled: false });
      const saved = savedPagination.get(engine);
      if (saved) {
        engine.setPagination(saved);
        savedPagination.delete(engine);
      }
      actions.unshift({ type: 'clear', summary: 'Cleared all filters, sorts, grouping, and pivot.' });
    } else if (scope === 'filters') {
      engine.clearFilters();
      actions.unshift({ type: 'clear', summary: 'Cleared all filters.' });
    } else if (scope === 'search') {
      engine.setQuickSearch('');
      actions.unshift({ type: 'clear', summary: 'Cleared search.' });
    } else if (scope === 'sort') {
      engine.setSortModel([]);
      actions.unshift({ type: 'clear', summary: 'Cleared sorting.' });
    } else if (scope === 'group') {
      engine.setGrouping({ columns: [] });
      actions.unshift({ type: 'clear', summary: 'Cleared grouping.' });
    } else if (scope === 'pivot') {
      engine.setPivot({ enabled: false });
      actions.unshift({ type: 'clear', summary: 'Disabled pivot.' });
    } else if (scope === 'limit') {
      const saved = savedPagination.get(engine);
      if (saved) {
        engine.setPagination(saved);
        savedPagination.delete(engine);
      }
      actions.unshift({ type: 'clear', summary: 'Removed the row limit.' });
    }
  }

  if (showAll) {
    for (const c of cols) engine.setColumnHidden(c.key, false);
  }
  for (const [key, hide] of hidden) engine.setColumnHidden(key, hide);

  if (newFilters.length > 0) {
    // New conditions replace older filters on the same columns; conditions within one query stack up.
    const touched = new Set(newFilters.map((f) => f.colKey));
    const kept = engine.getState().filters.filter((f) => !touched.has(f.colKey));
    if (filterJoins.includes('or')) {
      // "or" binds looser than "and": a, b or c, d is (a and b) or (c and d)
      const groups: ColumnFilter[][] = [];
      newFilters.forEach((f, i) => (filterJoins[i] === 'or' ? groups.push([f]) : (groups[groups.length - 1] ?? groups[groups.push([]) - 1]).push(f)));
      const parts = groups.map((g): ColumnFilter | CompoundFilter => (g.length === 1 ? g[0] : { logic: 'AND', conditions: g }));
      engine.setFilters(kept);
      engine.setCompoundFilter({ logic: 'OR', conditions: parts });
    } else {
      // An older compound filter that names a column filtered now would still AND with the new filter
      const old = engine.getState().compoundFilter;
      if (old && compoundKeys(old).some((k) => touched.has(k))) engine.setCompoundFilter(null);
      engine.setFilters([...kept, ...newFilters]);
    }
  }
  if (sortModel) engine.setSortModel(sortModel);
  if (grouping) engine.setGrouping({ columns: grouping, defaultExpanded: true });
  if (limit !== null) {
    if (!savedPagination.has(engine)) {
      const p = engine.getState().pagination;
      savedPagination.set(engine, { enabled: p.enabled, pageIndex: p.pageIndex, pageSize: p.pageSize });
    }
    engine.setPagination({ enabled: true, pageSize: limit, pageIndex: 0 });
  }
  if (quickSearch !== null) engine.setQuickSearch(quickSearch);

  const chips = actions.flatMap((a) => a.chips ?? [a.summary]);
  if (actions.length === 1 && unparsed.length === 0) return { ...actions[0], chips };
  const summary =
    actions.map((a) => a.summary).join('; ') + (unparsed.length ? ` (ignored: ${unparsed.join(', ')})` : '');
  const type = actions.every((a) => a.type === actions[0].type) ? actions[0].type : 'multi';
  return { type, summary, actions, chips };
}
