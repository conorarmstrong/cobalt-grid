import { normalizeNumberText, numberToEditText, type ColumnDef } from '@cobalt-grid/core';
import { limitNumber, type NumberEditLimits } from './editOptions.js';
import { isNumericColumn } from './layout.js';

/** The edit text one step up or down from `text`, kept within the limits. Null when the text is not a number. */
export function stepEditText(text: string, direction: 1 | -1, col: ColumnDef<unknown>): string | null {
  const limits = col as NumberEditLimits;
  const step = limits.step;
  if (step === undefined || !(step > 0) || !isNumericColumn(col)) return null;
  const trimmed = text.trim();
  const current = trimmed === '' ? 0 : Number(normalizeNumberText(trimmed, col.locale));
  if (Number.isNaN(current)) return null;
  // Round away the error of adding 0.1 to 0.2
  const next = Math.round((current + direction * step) * 1e10) / 1e10;
  return numberToEditText(limitNumber(next, { min: limits.min, max: limits.max, editDecimals: limits.editDecimals }), col.locale);
}
