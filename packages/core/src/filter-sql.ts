// A grid's filters as data, and a way to turn them into a parameterised SQL WHERE clause.
// Its own entry (`@cobalt-grid/core/filter-sql`), so a page that does not build queries never downloads it.
// It follows the operator table of docs/PROTOCOL.md. Treat the model as hostile input: every column is
// checked against the allow-list in `columns`, every operator against the column's type, and every
// value is sent as a bound parameter, never written into the SQL.

import { toISODate } from './dates.js';
import { relativeDateRange } from './filter-match.js';
import type { ColumnFilter, CompoundFilter, FilterCondition, QuickSearchOptions } from './types.js';

/** The version of the filter model that `createFilterModel` writes and `filterModelToAst` reads. */
export const FILTER_MODEL_VERSION = 1;

/** The filters of a grid as plain data: JSON safe, versioned, and the same shape as a server block request. */
export interface FilterModel {
  version: typeof FILTER_MODEL_VERSION;
  /** Filters that must all pass. */
  filters: ColumnFilter[];
  /** Filters joined by AND or OR, nested as deep as needed. Applied together with `filters`. */
  compoundFilter?: CompoundFilter | null;
  /** The quick search text. */
  quickSearch?: string;
}

/** The kinds of column the operator table knows. */
export type FilterSqlType = 'text' | 'number' | 'boolean' | 'date';

/** One column the model may name. Anything else is refused. */
export interface FilterSqlColumn {
  /** The column in the database. May be `table.column`. Default the key. Letters, digits and `_` only, in dot separated parts. */
  name?: string;
  type: FilterSqlType;
  /** Quick search looks at this column. Text columns only. Default false. */
  searchable?: boolean;
  /** The first day of the week for `relative` weeks. 0 is Sunday. Default 1. */
  weekStartsOn?: number;
}

export type SqlDialect = 'postgres' | 'mysql' | 'sqlite' | 'mssql';

/** What the builders read besides the model. */
export interface FilterSqlOptions {
  /** The columns the model may name, by key. A column that is not here is an error. */
  columns: Record<string, FilterSqlColumn>;
  /** Used by `filterModelToSql` only. */
  dialect?: SqlDialect;
  /** Allow the `regex` operator. Only on `postgres` and `mysql`. Default false. Patterns are the database's, so bound their cost yourself. */
  allowRegex?: boolean;
  /** How quick search reads its words: `match` only. Default every word must match. */
  search?: Pick<QuickSearchOptions, 'match'>;
  /** What counts as today for `relative` filters. Default now. */
  now?: Date;
  /** Refuse a model with more conditions than this. Default 500. */
  maxConditions?: number;
  /** Refuse a model nested deeper than this. Default 16. */
  maxDepth?: number;
}

/** The most values one query binds. Several lists of 1000 would pass the other limits and still be too much for a database. */
const MAX_PARAMS = 2000;

/** A model that cannot be turned into a query. `reason` is safe to show a caller. */
export class FilterModelError extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = 'FilterModelError';
  }
}

/** One test on one column, after checking and normalising. */
export interface FilterAstCondition {
  kind: 'condition';
  /** The key the model used. */
  colKey: string;
  /** The column in the database, as allowed by `columns`. */
  column: string;
  type: FilterSqlType;
  /** A built-in operator. A `relative` one has become `between`. */
  operator: string;
  /** For `in` and `notIn` an array. Numbers, booleans and days are in their own types. */
  value?: unknown;
  valueTo?: unknown;
  caseSensitive: boolean;
}

/** Quick search: every word (or any, with `match: 'any'`) must be in one of the columns. */
export interface FilterAstSearch {
  kind: 'search';
  words: string[];
  match: 'all' | 'any';
  columns: string[];
}

export interface FilterAstGroup {
  kind: 'and' | 'or';
  nodes: FilterAst[];
}

export type FilterAst = FilterAstCondition | FilterAstSearch | FilterAstGroup;

/** The operators each column type takes. The same as `operators` in tools/protocol-conformance/protocol-tables.json. */
export const FILTER_SQL_OPERATORS: Record<string, FilterSqlType[]> = {
  contains: ['text'],
  notContains: ['text'],
  startsWith: ['text'],
  endsWith: ['text'],
  equals: ['text', 'number', 'boolean', 'date'],
  notEquals: ['text', 'number', 'boolean', 'date'],
  gt: ['text', 'number', 'date'],
  gte: ['text', 'number', 'date'],
  lt: ['text', 'number', 'date'],
  lte: ['text', 'number', 'date'],
  between: ['number', 'date'],
  in: ['text', 'number', 'boolean', 'date'],
  notIn: ['text', 'number', 'boolean', 'date'],
  isEmpty: ['text', 'number', 'boolean', 'date'],
  isNotEmpty: ['text', 'number', 'boolean', 'date'],
  regex: ['text'],
};

const own = Object.prototype.hasOwnProperty;
const IDENT = /^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)*$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The filters of a grid, as a model. Pass a grid state, or any object that holds some of the three. */
export function createFilterModel(query: { filters?: ColumnFilter[]; compoundFilter?: CompoundFilter | null; quickSearch?: string }): FilterModel {
  const model: FilterModel = { version: FILTER_MODEL_VERSION, filters: query.filters ?? [] };
  if (query.compoundFilter && query.compoundFilter.conditions.length > 0) model.compoundFilter = query.compoundFilter;
  if (query.quickSearch) model.quickSearch = query.quickSearch;
  return model;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function coerce(type: FilterSqlType, v: unknown, what: string): unknown {
  if (type === 'number') {
    const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
    if (!Number.isFinite(n)) throw new FilterModelError(`${what} must be a number`);
    return n;
  }
  if (type === 'boolean') {
    if (typeof v === 'boolean') return v;
    if (v === 'true') return true;
    if (v === 'false') return false;
    throw new FilterModelError(`${what} must be true or false`);
  }
  if (type === 'date') {
    const day = v instanceof Date ? (toISODate(v) ?? '') : typeof v === 'string' ? v : '';
    if (!DAY.test(day) || Number.isNaN(Date.parse(day))) throw new FilterModelError(`${what} must be a day as yyyy-mm-dd`);
    return day;
  }
  if (typeof v !== 'string') throw new FilterModelError(`${what} must be text`);
  return v;
}

/** Checks one condition against its column and turns it into an AST leaf. */
function condition(cond: FilterCondition, colKey: unknown, options: FilterSqlOptions): FilterAstCondition {
  if (typeof colKey !== 'string' || !own.call(options.columns, colKey)) throw new FilterModelError('unknown column');
  const col = options.columns[colKey];
  const op = cond.operator;
  if (typeof op !== 'string') throw new FilterModelError(`the operator of ${colKey} must be text`);
  const cs = cond.caseSensitive === true;
  if (cond.caseSensitive !== undefined && typeof cond.caseSensitive !== 'boolean') throw new FilterModelError('caseSensitive must be true or false');
  const name = col.name ?? colKey;
  if (!IDENT.test(name)) throw new FilterModelError(`the database name of ${colKey} is not a plain name`);
  const base = { kind: 'condition' as const, colKey, column: name, type: col.type, caseSensitive: cs };

  if (op === 'relative') {
    if (col.type !== 'date') throw new FilterModelError(`relative is not allowed on ${colKey}`);
    const range = relativeDateRange(cond.value, options.now ?? new Date(), col.weekStartsOn);
    if (!range) throw new FilterModelError(`${String(cond.value)} is not a named date range`);
    return { ...base, operator: 'between', value: range[0], valueTo: range[1] };
  }
  if (!own.call(FILTER_SQL_OPERATORS, op) || !FILTER_SQL_OPERATORS[op].includes(col.type)) {
    throw new FilterModelError(`operator ${JSON.stringify(op)} is not allowed on ${colKey}`);
  }
  if (op === 'regex' && (options.allowRegex !== true || (options.dialect !== undefined && options.dialect !== 'postgres' && options.dialect !== 'mysql'))) {
    throw new FilterModelError('regex filters are not supported');
  }
  const what = `the value of ${colKey}`;
  switch (op) {
    case 'isEmpty':
    case 'isNotEmpty':
      return { ...base, operator: op };
    case 'in':
    case 'notIn': {
      if (!Array.isArray(cond.value)) throw new FilterModelError(`${what} must be a list`);
      if (cond.value.length > 1000) throw new FilterModelError(`${what} holds too many values`);
      return { ...base, operator: op, value: cond.value.map((v) => (v === null || v === undefined ? null : coerce(col.type, v, what))) };
    }
    case 'between': {
      let a = coerce(col.type, cond.value, what) as number | string;
      let b = coerce(col.type, cond.valueTo, `valueTo of ${colKey}`) as number | string;
      if (a > b) [a, b] = [b, a];
      return { ...base, operator: op, value: a, valueTo: b };
    }
    default:
      return { ...base, operator: op, value: coerce(col.type, cond.value, what) };
  }
}

interface Walk {
  options: FilterSqlOptions;
  count: number;
  maxConditions: number;
  maxDepth: number;
}

function columnNode(f: ColumnFilter, w: Walk): FilterAst {
  if (!isObj(f)) throw new FilterModelError('a filter must be an object');
  const extras = f.extraConditions;
  if (extras !== undefined && !Array.isArray(extras)) throw new FilterModelError('extraConditions must be a list');
  const list = [f as FilterCondition, ...(extras ?? [])];
  const nodes = list.map((c) => {
    if (!isObj(c)) throw new FilterModelError('a condition must be an object');
    if (++w.count > w.maxConditions) throw new FilterModelError('too many conditions');
    return condition(c, f.colKey, w.options);
  });
  if (nodes.length === 1) return nodes[0];
  if (f.extraLogic !== undefined && f.extraLogic !== 'AND' && f.extraLogic !== 'OR') throw new FilterModelError('extraLogic must be AND or OR');
  return { kind: f.extraLogic === 'OR' ? 'or' : 'and', nodes };
}

function compoundNode(c: CompoundFilter, w: Walk, depth: number): FilterAst | null {
  if (depth > w.maxDepth) throw new FilterModelError('the filter is nested too deep');
  if (!isObj(c) || (c.logic !== 'AND' && c.logic !== 'OR') || !Array.isArray(c.conditions)) throw new FilterModelError('a compound filter needs logic and conditions');
  const nodes: FilterAst[] = [];
  for (const item of c.conditions) {
    if (!isObj(item)) throw new FilterModelError('a compound filter holds only filters');
    const node = 'logic' in item ? compoundNode(item as unknown as CompoundFilter, w, depth + 1) : columnNode(item as unknown as ColumnFilter, w);
    if (node) nodes.push(node);
  }
  if (nodes.length === 0) return null;
  return nodes.length === 1 ? nodes[0] : { kind: c.logic === 'OR' ? 'or' : 'and', nodes };
}

/**
 * Checks a model, which may be untrusted JSON, and turns it into an AST of tests that a data source can walk.
 * Returns null when the model filters nothing. Throws `FilterModelError` for anything it cannot trust:
 * a column not in `options.columns`, an operator the column's type does not take, a value of the wrong type,
 * an unknown version, or a model that is too big.
 */
export function filterModelToAst(model: unknown, options: FilterSqlOptions): FilterAst | null {
  if (!isObj(model)) throw new FilterModelError('the filter model must be an object');
  if (model.version !== undefined && model.version !== FILTER_MODEL_VERSION) throw new FilterModelError(`filter model version ${String(model.version)} is not supported`);
  if (model.filters !== undefined && !Array.isArray(model.filters)) throw new FilterModelError('filters must be a list');
  if (model.quickSearch !== undefined && typeof model.quickSearch !== 'string') throw new FilterModelError('quickSearch must be text');
  const w: Walk = { options, count: 0, maxConditions: options.maxConditions ?? 500, maxDepth: options.maxDepth ?? 16 };
  const nodes: FilterAst[] = [];
  for (const f of (model.filters as ColumnFilter[] | undefined) ?? []) nodes.push(columnNode(f, w));
  if (model.compoundFilter) {
    const node = compoundNode(model.compoundFilter as CompoundFilter, w, 1);
    if (node) nodes.push(node);
  }
  const text = typeof model.quickSearch === 'string' ? model.quickSearch.trim() : '';
  if (text) {
    const columns = Object.keys(options.columns).filter((k) => options.columns[k].searchable && options.columns[k].type === 'text');
    const words = text.split(/\s+/).slice(0, 20);
    const names = columns.map((k) => options.columns[k].name ?? k);
    for (const n of names) if (!IDENT.test(n)) throw new FilterModelError('the database name of a searched column is not a plain name');
    nodes.push({ kind: 'search', words, match: options.search?.match === 'any' ? 'any' : 'all', columns: names });
  }
  if (nodes.length === 0) return null;
  return nodes.length === 1 ? nodes[0] : { kind: 'and', nodes };
}

/** A WHERE clause body and the values its placeholders stand for, in order. */
export interface FilterSql {
  /** Put after `WHERE`. `1 = 1` when the model filters nothing. */
  sql: string;
  params: unknown[];
}

const CS_COLLATION = 'Latin1_General_CS_AS';
const ESC = '!';

function quote(name: string, dialect: SqlDialect): string {
  const q = dialect === 'mysql' ? '`' : dialect === 'mssql' ? ['[', ']'] : '"';
  return name
    .split('.')
    .map((p) => (Array.isArray(q) ? `${q[0]}${p}${q[1]}` : `${q}${p}${q}`))
    .join('.');
}

function likeEscape(text: string, dialect: SqlDialect): string {
  const s = text.replace(/[!%_]/g, (c) => ESC + c);
  return dialect === 'mssql' ? s.replace(/\[/g, `${ESC}[`) : s;
}

function globEscape(text: string): string {
  return text.replace(/[*?[]/g, (c) => `[${c}]`);
}

/** Turns an AST into SQL with bound parameters. `paramOffset` continues the numbering of a query you have already started. */
export function filterAstToSql(ast: FilterAst | null, options: { dialect: SqlDialect; paramOffset?: number }): FilterSql {
  const dialect = options.dialect;
  if (dialect !== 'postgres' && dialect !== 'mysql' && dialect !== 'sqlite' && dialect !== 'mssql') {
    throw new FilterModelError('unknown SQL dialect');
  }
  if (!ast) return { sql: '1 = 1', params: [] };
  const params: unknown[] = [];
  const base = options.paramOffset ?? 0;
  const bind = (v: unknown): string => {
    // Databases without a boolean type take 0 and 1
    if (params.length >= MAX_PARAMS) throw new FilterModelError('the model binds too many values');
    params.push(typeof v === 'boolean' && dialect !== 'postgres' ? (v ? 1 : 0) : v);
    const n = base + params.length;
    return dialect === 'postgres' ? `$${n}` : dialect === 'mssql' ? `@p${n}` : '?';
  };
  const lower = (e: string) => `LOWER(${e})`;
  const sensitive = (e: string) => (dialect === 'mysql' ? `BINARY ${e}` : dialect === 'mssql' ? `${e} COLLATE ${CS_COLLATION}` : e);

  const emptyOf = (c: FilterAstCondition, col: string) => (c.type === 'text' ? `(${col} IS NULL OR ${col} = '')` : `${col} IS NULL`);
  const filledOf = (c: FilterAstCondition, col: string) => (c.type === 'text' ? `(${col} IS NOT NULL AND ${col} <> '')` : `${col} IS NOT NULL`);

  const like = (col: string, text: string, side: 'both' | 'start' | 'end', cs: boolean, not: boolean): string => {
    if (cs && dialect === 'sqlite') {
      const g = globEscape(text);
      return `${col} ${not ? 'NOT ' : ''}GLOB ${bind(side === 'start' ? `${g}*` : side === 'end' ? `*${g}` : `*${g}*`)}`;
    }
    const e = likeEscape(text, dialect);
    const pattern = side === 'start' ? `${e}%` : side === 'end' ? `%${e}` : `%${e}%`;
    const left = cs ? sensitive(col) : lower(col);
    const right = cs ? bind(pattern) : lower(bind(pattern));
    return `${left} ${not ? 'NOT ' : ''}LIKE ${right} ESCAPE '${ESC}'`;
  };

  const leaf = (c: FilterAstCondition): string => {
    const col = quote(c.column, dialect);
    const text = c.type === 'text';
    const fold = (e: string) => (text && !c.caseSensitive ? lower(e) : text ? sensitive(e) : e);
    const arg = (v: unknown) => (text && !c.caseSensitive ? lower(bind(v)) : bind(v));
    const cmp = (sym: string) => `(${filledOf(c, col)} AND ${fold(col)} ${sym} ${arg(c.value)})`;
    switch (c.operator) {
      case 'isEmpty':
        return emptyOf(c, col);
      case 'isNotEmpty':
        return filledOf(c, col);
      case 'contains':
        return `(${filledOf(c, col)} AND ${like(col, String(c.value), 'both', c.caseSensitive, false)})`;
      case 'notContains':
        return `(${filledOf(c, col)} AND ${like(col, String(c.value), 'both', c.caseSensitive, true)})`;
      case 'startsWith':
        return `(${filledOf(c, col)} AND ${like(col, String(c.value), 'start', c.caseSensitive, false)})`;
      case 'endsWith':
        return `(${filledOf(c, col)} AND ${like(col, String(c.value), 'end', c.caseSensitive, false)})`;
      case 'equals':
        return cmp('=');
      case 'notEquals':
        return cmp('<>');
      case 'gt':
        return cmp('>');
      case 'gte':
        return cmp('>=');
      case 'lt':
        return cmp('<');
      case 'lte':
        return cmp('<=');
      case 'between':
        return `(${filledOf(c, col)} AND ${col} BETWEEN ${bind(c.value)} AND ${bind(c.valueTo)})`;
      case 'in':
      case 'notIn': {
        const list = c.value as unknown[];
        const members = list.filter((v) => v !== null);
        const hasNull = members.length !== list.length;
        if (c.operator === 'in') {
          const parts = [members.length > 0 ? `${col} IN (${members.map(bind).join(', ')})` : '', hasNull ? emptyOf(c, col) : ''].filter(Boolean);
          return parts.length === 0 ? '1 = 0' : `(${parts.join(' OR ')})`;
        }
        // An empty cell passes unless the list holds null
        const notIn = () => `${col} NOT IN (${members.map(bind).join(', ')})`;
        if (hasNull) return members.length > 0 ? `(${filledOf(c, col)} AND ${notIn()})` : filledOf(c, col);
        return members.length > 0 ? `(${emptyOf(c, col)} OR ${notIn()})` : '1 = 1';
      }
      case 'regex': {
        if (dialect !== 'postgres' && dialect !== 'mysql') throw new FilterModelError('regex filters are not supported');
        const flag = c.caseSensitive;
        if (dialect === 'postgres') return `(${filledOf(c, col)} AND ${col} ${flag ? '~' : '~*'} ${bind(c.value)})`;
        return `(${filledOf(c, col)} AND REGEXP_LIKE(${col}, ${bind(c.value)}, ${flag ? "'c'" : "'i'"}))`;
      }
      default:
        throw new FilterModelError(`operator ${c.operator} is not allowed`);
    }
  };

  const node = (n: FilterAst): string => {
    if (n.kind === 'condition') return leaf(n);
    if (n.kind === 'search') {
      if (n.columns.length === 0 || n.words.length === 0) return '1 = 0';
      const parts = n.words.map((w) => `(${n.columns.map((c) => like(quote(c, dialect), w, 'both', false, false)).join(' OR ')})`);
      return `(${parts.join(n.match === 'any' ? ' OR ' : ' AND ')})`;
    }
    return `(${n.nodes.map(node).join(n.kind === 'or' ? ' OR ' : ' AND ')})`;
  };
  return { sql: node(ast), params };
}

/**
 * A parameterised WHERE clause for a filter model. Column names come only from `options.columns`
 * and are quoted for the dialect. Every value is a bound parameter. Throws `FilterModelError` for a model it
 * cannot trust. See `filterModelToAst` for what is checked.
 *
 * ```ts
 * const { sql, params } = filterModelToSql(body, { dialect: 'postgres', columns: { name: { type: 'text', searchable: true }, qty: { type: 'number' } } });
 * db.query(`SELECT * FROM orders WHERE ${sql} LIMIT 100`, params);
 * ```
 */
export function filterModelToSql(model: unknown, options: FilterSqlOptions & { dialect: SqlDialect; paramOffset?: number }): FilterSql {
  return filterAstToSql(filterModelToAst(model, options), options);
}
