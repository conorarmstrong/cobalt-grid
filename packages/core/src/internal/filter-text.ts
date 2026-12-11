import { normalizeNumberText } from '../number-format.js';
import type { ColumnDef, ColumnFilter, FilterOperator } from '../types.js';
import { percentBoxText, percentFilterValue } from './percent.js';

export function isNumericColumn<T>(col: ColumnDef<T>): boolean {
  return col.dataType === 'number' || col.dataType === 'currency' || col.dataType === 'percent';
}

export function resolveFilterType<T>(col: ColumnDef<T>): 'text' | 'number' | 'date' | 'set' {
  if (col.filterType) return col.filterType;
  if (isNumericColumn(col) || col.dataType === 'rating' || col.dataType === 'progress') {
    return 'number';
  }
  if (col.dataType === 'date' || col.dataType === 'datetime' || col.dataType === 'time') return 'date';
  if (col.dataType === 'bigint') return 'number';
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

/** Reads the number or date text of a floating filter. A percent filter stores a ratio: 10 and 10% both mean 0.1. */
function floatingReader<T>(col: ColumnDef<T>, type: 'number' | 'date'): (x: string) => unknown {
  const percent = col.dataType === 'percent' && type === 'number';
  return (x) => (percent ? percentFilterValue(x, col.locale) : type === 'number' ? normalizeNumberText(x.trim(), col.locale) : x);
}

/**
 * The filter for floating-filter text and a condition chosen apart from it. `between` reads `5..10`.
 * Null when the text is not enough for the condition, as an empty box.
 */
export function floatingFilterWithOperator<T>(text: string, operator: FilterOperator | (string & {}), col: ColumnDef<T>, valueless = false): ColumnFilter | null {
  const colKey = col.key;
  if (valueless) return { colKey, operator };
  const raw = text.trim();
  if (!raw) return null;
  const type = resolveFilterType(col);
  const num = type === 'number' || type === 'date' ? floatingReader(col, type) : (x: string) => x;
  if (operator === 'between') {
    const m = raw.match(/^(.+?)\s*\.\.\s*(.+)$/);
    return m ? { colKey, operator, value: num(m[1]), valueTo: num(m[2]) } : null;
  }
  return { colKey, operator, value: num(raw) };
}

/** The value of a filter as a floating-filter box shows it, without the condition. `between` is `5..10`. */
export function floatingFilterValueText<T>(filter: ColumnFilter | undefined, col: ColumnDef<T>): string {
  if (!filter || filter.value == null) return '';
  const show = (x: unknown) => (col.dataType === 'percent' && typeof x === 'number' ? percentBoxText(x, col.locale) : String(x));
  return filter.operator === 'between' && filter.valueTo != null ? `${show(filter.value)}..${show(filter.valueTo)}` : show(filter.value);
}

/**
 * Turns floating-filter text into a filter. Numbers and dates accept `>5`, `>=5`, `<5`,
 * `<=5`, `=5`, `!=5` and `5..10`. Text accepts `=exact`, `!not containing`, `^prefix` and `suffix$`.
 */
export function parseFloatingFilter<T>(text: string, col: ColumnDef<T>): ColumnFilter | null {
  const raw = text.trim();
  if (!raw) return null;
  const type = resolveFilterType(col);
  const colKey = col.key;

  if (type === 'number' || type === 'date') {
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
    if (type === 'number' && !Number.isNaN(Number(num(raw)))) return { colKey, operator: 'equals', value: num(raw) };
    return { colKey, operator: 'contains', value: raw };
  }

  if (raw.startsWith('=') && raw.length > 1) return { colKey, operator: 'equals', value: raw.slice(1) };
  if (raw.startsWith('!') && raw.length > 1) return { colKey, operator: 'notContains', value: raw.slice(1) };
  if (raw.startsWith('^') && raw.length > 1) return { colKey, operator: 'startsWith', value: raw.slice(1) };
  if (raw.endsWith('$') && raw.length > 1) return { colKey, operator: 'endsWith', value: raw.slice(0, -1) };
  return { colKey, operator: 'contains', value: raw };
}

export function filterToText<T>(filter: ColumnFilter | undefined, col?: ColumnDef<T>): string {
  if (!filter) return '';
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
