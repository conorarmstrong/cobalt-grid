import { formatCellValue, getCellValue } from './data-pipeline.js';
import { decimalSeparator, normalizeNumberText } from './number-format.js';
import type { GridEngine, RowPipelineHook } from './grid-engine.js';
import { buildToUnicode, bytesToBinaryString, parseTrueType, type ParsedTrueType } from './pdf-font.js';
import type { ColumnDef, ColumnFilter, ColumnKey, GridRow, GridState, SortModelItem } from './types.js';

// ==================== PLUGIN ARCHITECTURE ====================

export interface CobaltGridPlugin<T = Record<string, unknown>> {
  readonly name: string;
  readonly version?: string;
  pipelineHook?: RowPipelineHook<T>;
  onInit?: (engine: GridEngine<T>) => void;
  onStateChange?: (state: GridState<T>, engine: GridEngine<T>) => void;
  onDestroy?: () => void;
}

export class PluginManager<T = Record<string, unknown>> {
  private plugins = new Map<
    string,
    { plugin: CobaltGridPlugin<T>; unsubState?: () => void; unsubHook?: () => void }
  >();

  constructor(private engine: GridEngine<T>) {}

  public register(plugin: CobaltGridPlugin<T>): void {
    if (this.plugins.has(plugin.name)) {
      this.unregister(plugin.name);
    }
    const unsubHook = plugin.pipelineHook
      ? this.engine.registerPipelineHook(plugin.pipelineHook)
      : undefined;
    const unsubState = plugin.onStateChange
      ? this.engine.subscribe((s) => plugin.onStateChange!(s, this.engine))
      : undefined;

    this.plugins.set(plugin.name, { plugin, unsubHook, unsubState });
    try {
      plugin.onInit?.(this.engine);
    } catch (err) {
      // A plugin that fails to initialise must not stay half-registered.
      this.unregister(plugin.name);
      throw err;
    }
  }

  public unregister(name: string): boolean {
    const entry = this.plugins.get(name);
    if (!entry) return false;
    this.plugins.delete(name);
    entry.unsubHook?.();
    entry.unsubState?.();
    entry.plugin.onDestroy?.();
    return true;
  }

  public list(): string[] {
    return Array.from(this.plugins.keys());
  }

  public destroyAll(): void {
    let firstError: unknown;
    for (const name of Array.from(this.plugins.keys())) {
      try {
        this.unregister(name);
      } catch (err) {
        firstError ??= err;
      }
    }
    if (firstError !== undefined) throw firstError;
  }
}

// ==================== ROW TRANSPOSITION ====================

export interface TransposedResult {
  columns: ColumnDef<Record<string, unknown>>[];
  rows: GridRow<Record<string, unknown>>[];
}

/**
 * Dynamically transposes rows and columns so each original column becomes a row
 * and each original row becomes a column.
 */
export function transposeGrid<T = Record<string, unknown>>(
  rows: GridRow<T>[],
  columns: ColumnDef<T>[],
  labelColumnKey?: ColumnKey
): TransposedResult {
  const dataRows = rows.filter((r) => !r.kind || r.kind === 'data');
  const labelCol = labelColumnKey
    ? columns.find((c) => c.key === labelColumnKey)
    : columns[0];

  const outCols: ColumnDef<Record<string, unknown>>[] = [
    {
      key: '__field__',
      title: 'Field',
      width: 170,
      pinned: 'left',
      sortable: true,
    },
    ...dataRows.map((row, idx) => {
      const headerLabel = labelCol
        ? String(getCellValue(row, labelCol) ?? `Row ${idx + 1}`)
        : `Row ${idx + 1}`;
      return {
        key: `row_${idx}`,
        title: headerLabel,
        width: 145,
        sortable: true,
      };
    }),
  ];

  const outRows: GridRow<Record<string, unknown>>[] = columns.map((col) => {
    const rec: Record<string, unknown> = { __field__: col.title };
    dataRows.forEach((row, idx) => {
      rec[`row_${idx}`] = formatCellValue(getCellValue(row, col), row, col);
    });
    return {
      id: `transposed::${col.key}`,
      data: rec,
      kind: 'data',
    };
  });

  return { columns: outCols, rows: outRows };
}

// ==================== AUTO-MERGE IDENTICAL ADJACENT CELLS ====================

export interface AutoMergeSpan {
  rowSpan: number;
  covered: boolean;
}

function mergeComparable(v: unknown): unknown {
  return v instanceof Date ? v.getTime() : v;
}

/**
 * Automatically merges vertically adjacent cells with identical values
 * in the specified columns (like Excel report tables / RevoGrid Auto-Merge).
 * Empty cells are never merged, Dates compare by time, and group/detail rows
 * neither start nor join a merged block.
 */
export function computeAutoMergeSpans<T = Record<string, unknown>>(
  rows: GridRow<T>[],
  columns: ColumnDef<T>[],
  autoMergeColumns: ColumnKey[]
): Map<string, AutoMergeSpan> {
  const map = new Map<string, AutoMergeSpan>();
  if (autoMergeColumns.length === 0 || rows.length === 0) return map;

  const isStructural = (row: GridRow<T>) => row.kind === 'group' || row.kind === 'detail';
  const targetSet = new Set(autoMergeColumns);
  columns.forEach((col, colIdx) => {
    if (!targetSet.has(col.key)) return;

    let r = 0;
    while (r < rows.length) {
      if (isStructural(rows[r])) {
        r++;
        continue;
      }
      const baseVal = mergeComparable(getCellValue(rows[r], col));
      if (baseVal === null || baseVal === undefined || baseVal === '') {
        r++;
        continue;
      }
      let span = 1;
      while (
        r + span < rows.length &&
        !isStructural(rows[r + span]) &&
        mergeComparable(getCellValue(rows[r + span], col)) === baseVal
      ) {
        span++;
      }
      if (span > 1) {
        map.set(`${r}:${colIdx}`, { rowSpan: span, covered: false });
        for (let k = 1; k < span; k++) {
          map.set(`${r + k}:${colIdx}`, { rowSpan: 1, covered: true });
        }
      }
      r += span;
    }
  });

  return map;
}

// ==================== NATURAL LANGUAGE CONVERSATIONAL AI QUERY ====================

export interface NLQueryAction {
  type: 'sort' | 'filter' | 'group' | 'search' | 'clear' | 'column' | 'multi' | 'unknown';
  summary: string;
  /** Present when the query contained several clauses; one entry per clause that was applied. */
  actions?: NLQueryAction[];
}

interface NLColRef {
  key: ColumnKey;
  title: string;
}

type NLOp =
  | { kind: 'sort'; keys: SortModelItem[]; summary: string }
  | { kind: 'topn'; n: number; key?: SortModelItem; summary: string }
  | { kind: 'filter'; filters: ColumnFilter[]; labels: string[] }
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

const NUM_SUFFIX: Record<string, number> = { k: 1e3, m: 1e6, b: 1e9 };

interface OperatorRule {
  re: RegExp;
  op: ColumnFilter['operator'];
}

const NL_OPERATORS: OperatorRule[] = [
  { re: /^(?:is\s+|are\s+)?(?:greater\s+than\s+or\s+equal\s+to|greater\s+or\s+equal\s+to|at\s+least|no\s+less\s+than)\s+/i, op: 'gte' },
  { re: /^(?:is\s+|are\s+)?(?:less\s+than\s+or\s+equal\s+to|less\s+or\s+equal\s+to|at\s+most|no\s+more\s+than)\s+/i, op: 'lte' },
  { re: /^(?:is\s+|are\s+)?(?:greater\s+than|more\s+than|bigger\s+than|larger\s+than|higher\s+than|over|above|exceeds?|exceeding|after|later\s+than)\s+/i, op: 'gt' },
  { re: /^(?:is\s+|are\s+)?(?:less\s+than|fewer\s+than|smaller\s+than|lower\s+than|under|below|before|earlier\s+than)\s+/i, op: 'lt' },
  { re: /^(?:does\s+not|doesn'?t|do\s+not|don'?t)\s+contain\s+/i, op: 'notContains' },
  { re: /^(?:is\s+|are\s+)?(?:not\s+containing|without)\s+/i, op: 'notContains' },
  { re: /^(?:starts?|starting|begins?|beginning)\s+with\s+/i, op: 'startsWith' },
  { re: /^(?:ends?|ending)\s+(?:with|in)\s+/i, op: 'endsWith' },
  { re: /^(?:contains?|containing|includes?|including|has|have|with|like)\s+/i, op: 'contains' },
  { re: /^(?:is\s+|are\s+)?(?:one\s+of|in)\s+/i, op: 'in' },
  { re: /^(?:is\s+|are\s+)?(?:not\s+equal\s+to|not\s+equals?|does\s+not\s+equal|doesn'?t\s+equal|isn'?t|aren'?t|not)\s+/i, op: 'notEquals' },
  { re: /^(?:equals?|equal\s+to|is\s+equal\s+to|is|are|of|for)\s+/i, op: 'equals' },
];

const NL_VERB_START =
  /^(?:sort|order|rank|arrange|group|ungroup|filter|show|display|hide|unhide|remove|drop|top|bottom|clear|reset|search|find|look|list|get|keep|only|where|select|give)\b/i;

function splitClauses(input: string): string[] {
  const out: string[] = [];
  const sep =
    /^(?:\s*;\s*|\s*,?\s+(?:and\s+then|and|then|also|plus)\s+|\s*,\s+(?=(?:sort|group|filter|show|hide|top|bottom|where|order)\b))/i;
  let cur = '';
  let quote: string | null = null;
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
        if (!(plainAnd && /\bbetween\s+("[^"]*"|'[^']*'|\S+)$/i.test(cur))) {
          out.push(cur.trim());
          cur = '';
          i += m[0].length - 1;
          continue;
        }
      }
    }
    cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

class NLContext<T> {
  constructor(private cols: ColumnDef<T>[]) {}

  /** Longest column whose title or key (plural tolerant, case-insensitive) starts the text. */
  public matchPrefix(text: string): { col: ColumnDef<T>; rest: string } | null {
    const toks = wordTokens(text);
    let best: { col: ColumnDef<T>; len: number } | null = null;
    for (const col of this.cols) {
      const names = [nameWords(col.title), nameWords(col.key)];
      if (col.field) names.push(nameWords(col.field));
      for (const words of names) {
        if (words.length === 0 || words.length > toks.length) continue;
        if (words.every((w, i) => toks[i].word === w) && (!best || words.length > best.len)) {
          best = { col, len: words.length };
        }
      }
    }
    if (best) return { col: best.col, rest: text.slice(toks[best.len - 1].end).trim() };

    // Fuzzy: first word is an unambiguous prefix of exactly one column's first word (min 3 chars).
    if (toks.length > 0 && toks[0].word.length >= 3) {
      const hits = this.cols.filter((c) => nameWords(c.title)[0]?.startsWith(toks[0].word));
      if (hits.length === 1) return { col: hits[0], rest: text.slice(toks[0].end).trim() };
    }
    return null;
  }

  public exact(text: string): ColumnDef<T> | null {
    const m = this.matchPrefix(text.trim());
    return m && m.rest === '' ? m.col : null;
  }
}

/** A number with an optional sign, any currency symbol, a k m b suffix and a percent sign. */
const NL_NUMBER = /^(-?)\s*\p{Sc}?\s*(\d[\d,]*\.?\d*|\.\d+)\s*([kmb])?\s*(%)?\s*\p{Sc}?$/iu;
/** The same where the comma is the decimal separator and the dot or an apostrophe groups thousands. */
const NL_NUMBER_DECIMAL_COMMA = /^(-?)\s*\p{Sc}?\s*(\d[\d.'’]*,?\d*|,\d+)\s*([kmb])?\s*(%)?\s*\p{Sc}?$/iu;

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

function parseNLValue<T>(raw: string, col: ColumnDef<T>): unknown {
  const text = raw.trim().replace(/^["']|["']$/g, '');
  if (col.dataType === 'boolean') {
    const l = text.toLowerCase();
    if (['true', 'yes', 'y', '1', 'on'].includes(l)) return true;
    if (['false', 'no', 'n', '0', 'off'].includes(l)) return false;
  }
  const decimalComma = usesDecimalComma(col.locale);
  const m = NL_NUMBER.exec(text);
  const dm = decimalComma ? NL_NUMBER_DECIMAL_COMMA.exec(text) : null;
  if (dm) {
    let n = Number(normalizeNumberText(dm[2], col.locale));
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

function parseNLCondition<T>(
  col: ColumnDef<T>,
  rest: string,
  implicitEquals: boolean
): { filter: ColumnFilter; label: string } | null {
  const text = rest.trim();
  const base = { colKey: col.key };

  if (/^(?:(?:is|are)\s+)?not\s+(?:empty|blank|null|missing)$|^has\s+(?:a\s+)?value$/i.test(text)) {
    return { filter: { ...base, operator: 'isNotEmpty' }, label: 'is not empty' };
  }
  if (/^(?:(?:is|are)\s+)?(?:empty|blank|null|missing)$|^has\s+no\s+value$/i.test(text)) {
    return { filter: { ...base, operator: 'isEmpty' }, label: 'is empty' };
  }

  const between = /^(?:is\s+)?between\s+(.+?)\s+and\s+(.+)$/i.exec(text);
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
    const rawVal = sym[2].trim().replace(/^["']|["']$/g, '');
    return {
      filter: { ...base, operator: opMap[sym[1]], value: parseNLValue(sym[2], col) },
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
      return { filter: { ...base, operator: 'in', value: list }, label: `${phrase} ${valueText}` };
    }
    return {
      filter: { ...base, operator: rule.op, value: parseNLValue(valueText, col) },
      label: `${phrase} ${valueText.replace(/^["']|["']$/g, '')}`,
    };
  }

  if (implicitEquals && text !== '') {
    return {
      filter: { ...base, operator: 'equals', value: parseNLValue(text, col) },
      label: `= ${text.replace(/^["']|["']$/g, '')}`,
    };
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

function parseNLClause<T>(
  ctx: NLContext<T>,
  cols: ColumnDef<T>[],
  clause: string,
  prev: NLOp | undefined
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
    for (const start of starts) {
      const body = text.slice(start);
      const m = ctx.matchPrefix(body);
      if (!m) continue;
      const cond = parseNLCondition(m.col, m.rest, Boolean(verb) && m.rest !== '');
      if (!cond) continue;
      if (prev?.kind === 'filter' && !verb) {
        prev.filters.push(cond.filter);
        prev.labels.push(`${m.col.title} ${cond.label}`);
        return 'merged';
      }
      return { kind: 'filter', filters: [cond.filter], labels: [`${m.col.title} ${cond.label}`] };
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
  const ctx = new NLContext<T>(cols);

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
  for (const clause of splitClauses(trimmed)) {
    const res = parseNLClause(ctx, cols, clause, ops[ops.length - 1]);
    if (res === 'merged') continue;
    if (res === 'unresolved') {
      unresolved = true;
      unparsed.push(clause);
    } else if (res === null) {
      unparsed.push(clause);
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
        newFilters.push(...op.filters);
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
    actions.push({ type: 'filter', summary: `Filtered ${filterSummaries.join(' and ')}` });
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
    engine.setFilters([...engine.getState().filters.filter((f) => !touched.has(f.colKey)), ...newFilters]);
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

  if (actions.length === 1 && unparsed.length === 0) return actions[0];
  const summary =
    actions.map((a) => a.summary).join('; ') + (unparsed.length ? ` (ignored: ${unparsed.join(', ')})` : '');
  const type = actions.every((a) => a.type === actions[0].type) ? actions[0].type : 'multi';
  return { type, summary, actions };
}

// ==================== ZERO-DEPENDENCY NATIVE PDF 1.4 EXPORTER ====================

// Windows-1252 code points for 0x80-0x9F (the part that differs from Latin-1).
const CP1252_HIGH: Record<number, number> = {
  0x20ac: 0x80, 0x201a: 0x82, 0x0192: 0x83, 0x201e: 0x84, 0x2026: 0x85, 0x2020: 0x86, 0x2021: 0x87,
  0x02c6: 0x88, 0x2030: 0x89, 0x0160: 0x8a, 0x2039: 0x8b, 0x0152: 0x8c, 0x017d: 0x8e, 0x2018: 0x91,
  0x2019: 0x92, 0x201c: 0x93, 0x201d: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97, 0x02dc: 0x98,
  0x2122: 0x99, 0x0161: 0x9a, 0x203a: 0x9b, 0x0153: 0x9c, 0x017e: 0x9e, 0x0178: 0x9f,
};

/** Maps a code point to a WinAnsi byte; unsupported characters become '?', whitespace/control become space. */
function toWinAnsi(cp: number): number {
  if (cp >= 0x20 && cp <= 0x7e) return cp;
  if (cp >= 0xa1 && cp <= 0xff) return cp;
  if (cp === 0xa0) return 0x20;
  const high = CP1252_HIGH[cp];
  if (high !== undefined) return high;
  if (cp < 0x20 || (cp >= 0x7f && cp <= 0xa0) || (cp >= 0x2000 && cp <= 0x200f) || cp === 0x202f || cp === 0x2028 || cp === 0x2029) {
    return 0x20;
  }
  return 0x3f;
}

/** Builds an ASCII-only PDF literal string; bytes outside printable ASCII use octal escapes. */
function pdfString(bytes: number[]): string {
  let out = '(';
  for (const b of bytes) {
    if (b === 0x28 || b === 0x29 || b === 0x5c) out += `\\${String.fromCharCode(b)}`;
    else if (b >= 0x20 && b <= 0x7e) out += String.fromCharCode(b);
    else out += `\\${b.toString(8).padStart(3, '0')}`;
  }
  return `${out})`;
}

function encodeWinAnsi(text: string): number[] {
  const bytes: number[] = [];
  for (const ch of text) bytes.push(toWinAnsi(ch.codePointAt(0)!));
  return bytes;
}

// Helvetica advance widths for ASCII 32..126 (units per 1000).
const HELV_WIDTHS = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556,
  556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278,
  500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469,
  556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500,
  278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
];

function byteWidth(b: number, bold: boolean): number {
  const w = b >= 0x20 && b <= 0x7e ? HELV_WIDTHS[b - 0x20] : 556;
  return bold ? w * 1.06 : w;
}

/** How text becomes PDF string codes, measured and shown. Base-14 Helvetica by default. */
interface PdfTextCodec {
  encode(text: string): number[];
  width(code: number, bold: boolean): number;
  dots: number[];
  show(codes: number[]): string;
}

const HELVETICA_CODEC: PdfTextCodec = {
  encode: encodeWinAnsi,
  width: byteWidth,
  dots: [0x2e, 0x2e, 0x2e],
  show: pdfString,
};

function textWidth(bytes: number[], size: number, bold: boolean, codec: PdfTextCodec = HELVETICA_CODEC): number {
  let w = 0;
  for (const b of bytes) w += codec.width(b, bold);
  return (w * size) / 1000;
}

function fitBytes(
  bytes: number[],
  maxWidth: number,
  size: number,
  bold: boolean,
  codec: PdfTextCodec = HELVETICA_CODEC
): number[] {
  if (textWidth(bytes, size, bold, codec) <= maxWidth) return bytes;
  const dots = codec.dots;
  const budget = maxWidth - textWidth(dots, size, bold, codec);
  const out: number[] = [];
  let w = 0;
  for (const b of bytes) {
    const bw = (codec.width(b, bold) * size) / 1000;
    if (w + bw > budget) break;
    out.push(b);
    w += bw;
  }
  return budget <= 0 ? [] : out.concat(dots);
}

export interface PdfExportOptions {
  /** Maximum number of data rows written (default 10000). A note is added to the last page when rows are cut. */
  maxRows?: number;
  /**
   * A TrueType (glyf) font as bytes. When given, all text is set in it as an embedded subset
   * Type0 font with a ToUnicode map, so Greek, Cyrillic, CJK and other characters print and
   * can be selected and searched. Characters the font lacks print as its "?" glyph, or its
   * missing-glyph box. Right-to-left shaping and complex scripts are not supported. Without
   * this option the output uses Helvetica and WinAnsi, as before.
   */
  font?: Uint8Array;
  /** Paper size. `letter` is 8.5 by 11 inches and is the default. `a4` is 210 by 297 mm. */
  pageSize?: 'a4' | 'letter';
  /** The footer text of a page. Default `Page 1 of 3`. */
  pageLabel?: (page: number, pages: number) => string;
  /** The note when rows were cut. Default `Showing first 10000 of 12000 rows`. */
  truncatedLabel?: (shown: number, total: number) => string;
}

/** `a4` for a locale whose region is not the US or Canada, and `letter` for those or when there is no locale. */
export function pdfPageSizeForLocale(locale: string | undefined): 'a4' | 'letter' {
  if (!locale) return 'letter';
  try {
    const region = new Intl.Locale(locale).maximize().region;
    return region && region !== 'US' && region !== 'CA' ? 'a4' : 'letter';
  } catch {
    return 'letter';
  }
}

function isBlankCodePoint(cp: number): boolean {
  return cp < 0x20 || (cp >= 0x7f && cp <= 0xa0) || (cp >= 0x2000 && cp <= 0x200f) || cp === 0x202f || cp === 0x2028 || cp === 0x2029;
}

/** Codec for an embedded font: codes are glyph indexes, written as 2-byte hex strings. */
function createFontCodec(font: ParsedTrueType) {
  const used = new Map<number, number>();
  const scale = 1000 / font.unitsPerEm;
  const glyphOrZero = (cp: number) => font.glyphFor(cp);
  const replacement = glyphOrZero(0x3f);
  const dot = glyphOrZero(0x2e) || replacement;
  const codec: PdfTextCodec = {
    encode(text) {
      const out: number[] = [];
      for (const ch of text) {
        let cp = ch.codePointAt(0)!;
        if (isBlankCodePoint(cp)) cp = 0x20;
        let gid = glyphOrZero(cp);
        if (!gid) {
          gid = replacement;
          cp = 0x3f;
        }
        out.push(gid);
        if (gid && !used.has(gid)) used.set(gid, cp);
      }
      return out;
    },
    width: (gid) => font.advance(gid) * scale,
    dots: [dot, dot, dot],
    show: (codes) => `<${codes.map((g) => g.toString(16).padStart(4, '0')).join('')}>`,
  };
  if (dot) used.set(dot, dot === replacement ? 0x3f : 0x2e);
  return { codec, used };
}

const PDF_FONT_NAME = 'CGSUBS+EmbeddedFont';

// Synthetic bold for an embedded font: fill and stroke.
const BOLD_ON = '2 Tr 0.3 w';
const BOLD_OFF = '0 Tr';

const RIGHT_ALIGNED_TYPES = new Set(['number', 'currency', 'percent', 'progress', 'rating']);

/**
 * Generates a valid, zero-dependency PDF 1.4 binary document (`Uint8Array`)
 * from Cobalt Grid rows & columns. Rows paginate across pages with a repeated
 * header, columns share the page width in proportion to their width, wide tables
 * switch to landscape, and text is encoded as WinAnsi (Latin-1 plus common
 * typographic characters; anything else prints as "?").
 */
export function exportToPdfBytes<T = Record<string, unknown>>(
  rows: GridRow<T>[],
  columns: ColumnDef<T>[],
  title = 'Cobalt Grid Export',
  options: PdfExportOptions = {}
): Uint8Array {
  const maxRows = Math.max(0, options.maxRows ?? 10000);
  const allRows = rows.filter((r) => r.kind !== 'detail');
  const dataRows = allRows.length > maxRows ? allRows.slice(0, maxRows) : allRows;
  const truncated = allRows.length - dataRows.length;

  const landscape = columns.length > 6;
  const a4 = options.pageSize === 'a4';
  const longSide = a4 ? 842 : 792;
  const shortSide = a4 ? 595 : 612;
  const pageW = landscape ? longSide : shortSide;
  const pageH = landscape ? shortSide : longSide;
  const margin = 36;
  const contentW = pageW - margin * 2;
  const fontSize = 9;
  const rowH = 14;
  const headerH = 18;
  const cellPad = 3;

  // Column layout: proportional to declared width, with a floor so narrow columns stay readable.
  const weights = columns.map((c) => Math.min(400, Math.max(40, c.width ?? 120)));
  const totalWeight = weights.reduce((a, b) => a + b, 0) || 1;
  const colW = weights.map((w) => (w / totalWeight) * contentW);
  const colX: number[] = [];
  let acc = margin;
  for (const w of colW) {
    colX.push(acc);
    acc += w;
  }

  const parsedFont = options.font ? parseTrueType(options.font) : null;
  const fontState = parsedFont ? createFontCodec(parsedFont) : null;
  const codec = fontState ? fontState.codec : HELVETICA_CODEC;
  const titleBytes = codec.encode(title);
  const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));

  const place = (
    bytes: number[],
    i: number,
    y: number,
    bold: boolean,
    alignRight: boolean,
    indent: number
  ): string => {
    const avail = colW[i] - cellPad * 2 - indent;
    const fitted = fitBytes(bytes, avail, fontSize, bold, codec);
    const w = textWidth(fitted, fontSize, bold, codec);
    const x = alignRight ? colX[i] + colW[i] - cellPad - w : colX[i] + cellPad + indent;
    const op = `/${bold ? 'F2' : 'F1'} ${fontSize} Tf 1 0 0 1 ${fmt(x)} ${fmt(y)} Tm ${codec.show(fitted)} Tj`;
    return fontState && bold ? `${BOLD_ON} ${op} ${BOLD_OFF}` : op;
  };

  // Paginate: first page loses room to the title block.
  const firstTop = pageH - margin - 28;
  const otherTop = pageH - margin;
  const bottom = margin + 18;
  const pages: string[][] = [];
  let idx = 0;
  do {
    const top = pages.length === 0 ? firstTop : otherTop;
    const cmds: string[] = [];
    if (pages.length === 0) {
      cmds.push(`BT /F2 14 Tf 1 0 0 1 ${margin} ${pageH - margin - 8} Tm ${codec.show(titleBytes)} Tj ET`);
    }
    // Header row
    let y = top - 12;
    cmds.push('BT');
    columns.forEach((col, i) => {
      const right = col.align === 'right' || (col.align === undefined && RIGHT_ALIGNED_TYPES.has(col.dataType ?? ''));
      cmds.push(place(codec.encode(col.title), i, y, true, right, 0));
    });
    cmds.push('ET');
    cmds.push(`0.5 w ${margin} ${fmt(y - 5)} m ${fmt(pageW - margin)} ${fmt(y - 5)} l S`);
    y -= headerH;

    cmds.push('BT');
    while (idx < dataRows.length && y >= bottom) {
      const row = dataRows[idx++];
      const isGroup = row.kind === 'group';
      columns.forEach((col, i) => {
        const text = formatCellValue(getCellValue(row, col), row, col);
        const right = col.align === 'right' || (col.align === undefined && RIGHT_ALIGNED_TYPES.has(col.dataType ?? ''));
        const indent = i === 0 ? Math.min(row.depth ?? 0, 6) * 8 : 0;
        cmds.push(place(codec.encode(text), i, y, isGroup, right, indent));
      });
      y -= rowH;
    }
    cmds.push('ET');
    if (idx >= dataRows.length && truncated > 0) {
      const note = codec.encode(options.truncatedLabel ? options.truncatedLabel(dataRows.length, allRows.length) : `Showing first ${dataRows.length} of ${allRows.length} rows`);
      cmds.push(`BT /F1 8 Tf 1 0 0 1 ${margin} ${bottom - 4} Tm ${codec.show(note)} Tj ET`);
    }
    pages.push(cmds);
  } while (idx < dataRows.length);

  // Footers need the final page count.
  const streams = pages.map((cmds, p) => {
    const label = codec.encode(options.pageLabel ? options.pageLabel(p + 1, pages.length) : `Page ${p + 1} of ${pages.length}`);
    const w = textWidth(label, 8, false, codec);
    const footer = `BT /F1 8 Tf 1 0 0 1 ${fmt(pageW / 2 - w / 2)} ${margin - 12} Tm ${codec.show(label)} Tj ET`;
    return [...cmds, footer].join('\n');
  });

  const objects: string[] = [];
  const pageObjNum = (p: number) => 6 + p * 2;
  objects.push('<< /Type /Catalog /Pages 2 0 R >>');
  objects.push(
    `<< /Type /Pages /Kids [${pages.map((_, p) => `${pageObjNum(p)} 0 R`).join(' ')}] /Count ${pages.length} >>`
  );
  if (fontState && parsedFont) {
    // Objects 3 and 4 are the Type0 font and its descendant. The descriptor, font file and
    // ToUnicode map follow the pages, so page object numbers stay the same.
    const extra = 6 + pages.length * 2;
    objects.push(`<< /Type /Font /Subtype /Type0 /BaseFont /${PDF_FONT_NAME} /Encoding /Identity-H /DescendantFonts [4 0 R] /ToUnicode ${extra + 2} 0 R >>`);
    const widths = [...fontState.used.keys()]
      .sort((a, b) => a - b)
      .map((g) => `${g} [${Math.round((parsedFont.advance(g) * 1000) / parsedFont.unitsPerEm)}]`)
      .join(' ');
    objects.push(
      `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /${PDF_FONT_NAME} /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${extra} 0 R /CIDToGIDMap /Identity /DW 1000 /W [${widths}] >>`
    );
  } else {
    objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  }
  objects.push(`<< /Title ${pdfString(encodeWinAnsi(title))} /Producer (Cobalt Grid) >>`);
  streams.forEach((stream, p) => {
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] /Resources << /Font << /F1 3 0 R /F2 ${fontState ? 3 : 4} 0 R >> >> /Contents ${pageObjNum(p) + 1} 0 R >>`
    );
    // Stream content is pure ASCII, so character count equals byte count.
    objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  });

  if (fontState && parsedFont) {
    const extra = 6 + pages.length * 2;
    const k = 1000 / parsedFont.unitsPerEm;
    const [x0, y0, x1, y1] = parsedFont.bbox.map((n) => Math.round(n * k));
    objects.push(
      `<< /Type /FontDescriptor /FontName /${PDF_FONT_NAME} /Flags 4 /FontBBox [${x0} ${y0} ${x1} ${y1}] /ItalicAngle ${parsedFont.italicAngle} /Ascent ${Math.round(parsedFont.ascent * k)} /Descent ${Math.round(parsedFont.descent * k)} /CapHeight ${Math.round(parsedFont.capHeight * k)} /StemV 80 /FontFile2 ${extra + 1} 0 R >>`
    );
    // Not compressed: CompressionStream is asynchronous and this function is synchronous.
    const fontFile = bytesToBinaryString(parsedFont.subset(fontState.used.keys()));
    objects.push(`<< /Length ${fontFile.length} /Length1 ${fontFile.length} >>\nstream\n${fontFile}\nendstream`);
    const cmap = buildToUnicode(fontState.used);
    objects.push(`<< /Length ${cmap.length} >>\nstream\n${cmap}\nendstream`);
  }

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xrefOffset = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) pdf += `${String(off).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  if (fontState) {
    // The string holds one char per byte (the font file is binary).
    const out = new Uint8Array(pdf.length);
    for (let i = 0; i < pdf.length; i++) out[i] = pdf.charCodeAt(i) & 0xff;
    return out;
  }
  return new TextEncoder().encode(pdf);
}
