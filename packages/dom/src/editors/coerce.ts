import { coerceNumberEntry } from '@cobalt-grid/core/internal';
import { coercePastedValue, numberToEditText, toISODate, type ColumnDef } from '@cobalt-grid/core';

const NUMERIC_TYPES = ['number', 'currency', 'percent', 'progress', 'rating'];

/** A stored percentage is a fraction: 0.125 is 12.5%. Rounded so 0.07 * 100 does not show binary noise. */
const percentOf = (fraction: number): number => Math.round(fraction * 100 * 1e10) / 1e10;

/** Whether a stored value counts as true, so the text "false" from a table is not true. */
export function toBoolean(value: unknown): boolean {
  return typeof value === 'string' ? /^(true|1|yes|y)$/i.test(value.trim()) : Boolean(value);
}

/** The text an editor opens with for a stored value. A percent opens as a percentage. */
export function editText<T>(value: unknown, col: ColumnDef<T>): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') {
    if (col.dataType === 'percent') return `${numberToEditText(percentOf(value), col.locale)}%`;
    return numberToEditText(value, col.locale);
  }
  if (value instanceof Date) return toISODate(value) ?? '';
  return String(value);
}

/** Turns editor text into the value to store. Numbers and booleans are parsed, anything else stays text. */
export function coerceEditValue<T>(col: ColumnDef<T>, text: string): unknown {
  const numeric = NUMERIC_TYPES.includes(col.dataType ?? '');
  const bool = text.trim().toLowerCase();
  // The same entry reader as the React grid: an emptied cell holds nothing
  if (numeric) return coerceNumberEntry(text, col);
  if (col.dataType === 'date') return coercePastedValue(text, col);
  if (col.dataType === 'boolean' && (bool === 'true' || bool === 'false')) return bool === 'true';
  if (col.options && (col.dataType === 'select' || col.dataType === 'badge')) {
    const opt = col.options.find((o) => String(o.value) === text);
    if (opt) return opt.value;
  }
  return text;
}
