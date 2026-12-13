import { normalizeNumberText } from '../number-format.js';
import { readBigInt } from '../rich-types.js';
import type { ColumnDef, ColumnFilter, FilterCondition, FilterOperator } from '../types.js';
import { percentBoxText, percentFilterValue } from './percent.js';

export function isNumericColumn<T>(col: ColumnDef<T>): boolean {
  return col.dataType === 'number' || col.dataType === 'currency' || col.dataType === 'percent';
}

export function resolveFilterType<T>(col: ColumnDef<T>): 'text' | 'number' | 'date' | 'set' | 'bigint' {
  if (col.filterType) return col.filterType;
  if (isNumericColumn(col) || col.dataType === 'rating' || col.dataType === 'progress') {
    return 'number';
  }
  if (col.dataType === 'date' || col.dataType === 'datetime' || col.dataType === 'time') return 'date';
  if (col.dataType === 'bigint') return 'bigint';
  if (col.dataType === 'badge' || col.dataType === 'select' || col.dataType === 'boolean') {
    return 'set';
  }
  return 'text';
}

/** Locale key of a condition's name */
export type FilterOperatorKey =
  | 'opAfter'
  | 'opBefore'
  | 'opBetween'
  | 'opContains'
  | 'opEndsWith'
  | 'opEquals'
  | 'opGt'
  | 'opGte'
  | 'opIsEmpty'
  | 'opIsNotEmpty'
  | 'opLt'
  | 'opLte'
  | 'opNotContains'
  | 'opNotEquals'
  | 'opRegex'
  | 'opStartsWith';

export const TEXT_OPS: Array<[FilterOperator, FilterOperatorKey]> = [
  ['contains', 'opContains'],
  ['notContains', 'opNotContains'],
  ['equals', 'opEquals'],
  ['notEquals', 'opNotEquals'],
  ['startsWith', 'opStartsWith'],
  ['endsWith', 'opEndsWith'],
  ['regex', 'opRegex'],
  ['isEmpty', 'opIsEmpty'],
  ['isNotEmpty', 'opIsNotEmpty'],
];
export const NUMBER_OPS: Array<[FilterOperator, FilterOperatorKey]> = [
  ['equals', 'opEquals'],
  ['notEquals', 'opNotEquals'],
  ['gt', 'opGt'],
  ['gte', 'opGte'],
  ['lt', 'opLt'],
  ['lte', 'opLte'],
  ['between', 'opBetween'],
  ['isEmpty', 'opIsEmpty'],
  ['isNotEmpty', 'opIsNotEmpty'],
];
export const DATE_OPS: Array<[FilterOperator, FilterOperatorKey]> = [
  ['equals', 'opEquals'],
  ['lt', 'opBefore'],
  ['gt', 'opAfter'],
  ['between', 'opBetween'],
  ['isEmpty', 'opIsEmpty'],
  ['isNotEmpty', 'opIsNotEmpty'],
];

/** Reads the number, bigint or date text of a floating filter. A percent filter stores a ratio: 10 and 10% both mean 0.1. */
/** Number text read the way paste reads it, so `1,000` and locale grouping work. The value stays text, as filter values are typed. */
function numberText<T>(x: string, col: ColumnDef<T>): string {
  const text = normalizeNumberText(x.trim(), col.locale);
  // Leftover grouping commas and spaces go, as paste drops them
  const bare = text.replace(/[,\s]/g, '');
  const n = Number(bare);
  return bare !== '' && Number.isFinite(n) ? String(n) : text;
}

export function floatingReader<T>(col: ColumnDef<T>, type: 'number' | 'date' | 'bigint'): (x: string) => unknown {
  if (type === 'bigint') return (x) => x.trim();
  const percent = col.dataType === 'percent' && type === 'number';
  return (x) => (percent ? percentFilterValue(x, col.locale) : type === 'number' ? numberText(x, col) : x);
}

/**
 * Turns floating-filter text into a filter. Numbers and dates accept `>5`, `>=5`, `<5`,
 * `<=5`, `=5`, `!=5` and `5..10`. Text accepts `=exact`, `!not containing`, `^prefix` and `suffix$`.
 */
export function parseFloatingFilter<T>(text: string, col: ColumnDef<T>): ColumnFilter | null {
  // A trailing AND or OR is a word still being typed
  const raw = text.trim().replace(/\s+(AND|OR)$/, '');
  const pieces = raw.split(JOINER);
  // `a AND b OR c` has no single reading on one column, so it is left as text
  if (pieces.length > 1 && new Set(pieces.filter((_, i) => i % 2 === 1)).size === 1) {
    const parts: ColumnFilter[] = [];
    for (let i = 0; i < pieces.length; i += 2) {
      const one = parseOne(pieces[i], col);
      if (one) parts.push(one);
    }
    if (parts.length > 1) {
      const [first, ...more] = parts;
      return {
        ...first,
        extraConditions: more.map(({ operator, value, valueTo }) => (valueTo === undefined ? { operator, value } : { operator, value, valueTo })),
        extraLogic: pieces[1] as 'AND' | 'OR',
      };
    }
    if (parts.length === 1) return parts[0];
  }
  return parseOne(raw, col);
}

/** Words that join conditions typed in one box. Capitals only, so `Tom and Jerry` stays one text. */
const JOINER = /\s+(AND|OR)\s+/;

function parseOne<T>(text: string, col: ColumnDef<T>): ColumnFilter | null {
  const raw = text.trim();
  if (!raw) return null;
  const type = resolveFilterType(col);
  const colKey = col.key;

  if (type === 'number' || type === 'date' || type === 'bigint') {
    const num = floatingReader(col, type);
    if (/^[<>=!]+$/.test(raw)) return null;
    const between = raw.match(/^(.+?)\s*\.\.\s*(.+)$/);
    if (between) return { colKey, operator: 'between', value: num(between[1]), valueTo: num(between[2]) };
    const m = raw.match(/^(>=|<=|!=|<>|>|<|=)\s*(.+)$/);
    if (m) {
      const op: FilterOperator =
        m[1] === '>=' ? 'gte' : m[1] === '<=' ? 'lte' : m[1] === '>' ? 'gt' : m[1] === '<' ? 'lt' : m[1] === '=' ? 'equals' : 'notEquals';
      return { colKey, operator: op, value: num(m[2]) };
    }
    if (type === 'bigint' && readBigInt(raw, col.locale) !== null) return { colKey, operator: 'equals', value: raw };
    if (type === 'number' && !Number.isNaN(Number(num(raw)))) return { colKey, operator: 'equals', value: num(raw) };
    return { colKey, operator: 'contains', value: raw };
  }

  if (raw.startsWith('=') && raw.length > 1) return { colKey, operator: 'equals', value: raw.slice(1) };
  if (raw.startsWith('!') && raw.length > 1) return { colKey, operator: 'notContains', value: raw.slice(1) };
  if (raw.startsWith('^') && raw.length > 1) return { colKey, operator: 'startsWith', value: raw.slice(1) };
  if (raw.endsWith('$') && raw.length > 1) return { colKey, operator: 'endsWith', value: raw.slice(0, -1) };
  return { colKey, operator: 'contains', value: raw };
}

/** True when `filterToText` can say every condition of the filter, so the floating box can show and edit it. */
export function filterFitsText(filter: ColumnFilter): boolean {
  return [filter, ...(filter.extraConditions ?? [])].every((c) => TEXT_FORM.has(String(c.operator)));
}

const TEXT_FORM = new Set(['contains', 'equals', 'notEquals', 'notContains', 'startsWith', 'endsWith', 'gt', 'gte', 'lt', 'lte', 'between']);

export function filterToText<T>(filter: ColumnFilter | undefined, col?: ColumnDef<T>): string {
  if (!filter) return '';
  const extra = filter.extraConditions ?? [];
  if (extra.length === 0) return conditionText(filter, col);
  // Several conditions are written the way they are typed: `>10 AND <20`
  return [filter, ...extra].map((c) => conditionText(c, col)).join(` ${filter.extraLogic ?? 'AND'} `);
}

function conditionText<T>(filter: FilterCondition, col?: ColumnDef<T>): string {
  // A percent filter stores a ratio and is shown as a percentage
  const show = (x: unknown) => (x == null ? '' : col?.dataType === 'percent' && typeof x === 'number' ? percentBoxText(x, col.locale) : String(x));
  const v = show(filter.value);
  switch (filter.operator) {
    case 'contains':
      return v;
    case 'equals':
      return `=${v}`;
    case 'notEquals':
      return `!=${v}`;
    case 'notContains':
      return `!${v}`;
    case 'startsWith':
      return `^${v}`;
    case 'endsWith':
      return `${v}$`;
    case 'gt':
      return `>${v}`;
    case 'gte':
      return `>=${v}`;
    case 'lt':
      return `<${v}`;
    case 'lte':
      return `<=${v}`;
    case 'between':
      return `${v}..${show(filter.valueTo)}`;
    default:
      return '';
  }
}
