import { coercePastedValue, type ColumnDef } from '@cobalt-grid/core';
import { coerceEditValueWith } from './editor.js';

/** Turns editor text into the value to store, reading numbers and dates as a paste does. */
export function coerceEditValue<T>(col: ColumnDef<T>, text: string): unknown {
  return coerceEditValueWith(col, text, coercePastedValue);
}
