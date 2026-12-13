import type { ColumnDef, ColumnFilter, FilterOperator } from '../types.js';
import { resolveFilterType } from './filter-text.js';
import { floatingReader } from './floating-text.js';
import { percentBoxText } from './percent.js';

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
  const num = type === 'number' || type === 'date' || type === 'bigint' ? floatingReader(col, type) : (x: string) => x;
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
