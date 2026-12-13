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
  // An emptied number cell holds nothing, as in the React grid
  if (numeric && text.trim() === '') return null;
  if (numeric) {
    const percent = col.dataType === 'percent' && !text.startsWith('=');
    // The same reading as paste: currency marks, spaces, accounting parentheses and grouping commas
    const n = coercePastedValue(percent ? text.trim().replace(/\s*%$/, '') : text, percent ? { ...col, dataType: 'number' } : col);
    if (typeof n !== 'number') return text;
    if (!percent) return n;
    // As in Excel, below 1 is the fraction and anything else a percentage: 0.125, 12.5 and 12.5% are the same
    return !text.trim().endsWith('%') && Math.abs(n) < 1 ? n : Math.round(n * 1e10) / 1e12;
  }
  if (col.dataType === 'date') return coercePastedValue(text, col);
  if (col.dataType === 'boolean' && (bool === 'true' || bool === 'false')) return bool === 'true';
  if (col.options && (col.dataType === 'select' || col.dataType === 'badge')) {
    const opt = col.options.find((o) => String(o.value) === text);
    if (opt) return opt.value;
  }
  return text;
}
