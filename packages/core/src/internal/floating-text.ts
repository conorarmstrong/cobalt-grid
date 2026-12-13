import { normalizeNumberText } from '../number-format.js';
import { readBigInt } from '../rich-types.js';
import type { ColumnDef, ColumnFilter, FilterCondition, FilterOperator } from '../types.js';
import { resolveFilterType } from './filter-text.js';
import { percentBoxText, percentFilterValue } from './percent.js';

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
  return compoundText.parse?.(text.trim(), (one) => parseOne(one, col)) || parseOne(text, col);
}

/**
 * Reading and writing several conditions in one box, such as `>10 AND <20`. The code is in
 * `filter-compound.ts` and is put here when the menus load, so the first load does not carry it.
 */
export const compoundText: {
  parse?: (raw: string, one: (text: string) => ColumnFilter | null) => ColumnFilter | null | undefined;
  write?: (filter: ColumnFilter, one: (c: FilterCondition) => string) => string;
} = {};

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

/** The filter as the floating box writes it. Several conditions give '' unless the box can say them all. */
export function filterToText<T>(filter: ColumnFilter | undefined, col?: ColumnDef<T>): string {
  if (!filter) return '';
  return filter.extraConditions?.length ? compoundText.write?.(filter, (c) => conditionText(c, col)) ?? '' : conditionText(filter, col);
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
