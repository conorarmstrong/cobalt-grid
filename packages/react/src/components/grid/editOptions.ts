import { normalizeNumberText, numberToEditText, type ColumnDef, type SelectOption } from '@cobalt-grid/core';
import type { EditEnterMoves as CoreEnterMoves, EditPointerTrigger } from '@cobalt-grid/core/internal';
import { isNumericColumn } from './layout.js';

/** The column as one row sees it: with `optionsFor`, its `options` are the ones that row gets */
export function rowColumn<C extends object>(col: C, row: unknown): C {
  const optionsFor = (col as { optionsFor?: (row: unknown) => SelectOption[] }).optionsFor;
  return optionsFor ? { ...col, options: optionsFor(row) } : col;
}

/** What starts an edit with the pointer. Typing, F2 and Enter always start one. */
export type EditTrigger = EditPointerTrigger;

/** Where the active cell goes after Enter or Tab ends an edit */
export type EditEnterMoves = CoreEnterMoves;

/** What leaving an editor with a click, or by taking focus elsewhere, does */
export type EditBlur = 'commit' | 'cancel';

/** The settings of a number editor. All are optional. */
export interface NumberEditLimits {
  min?: number;
  max?: number;
  step?: number;
  editDecimals?: number;
}

/** Rounds to `editDecimals` places, then keeps the number between `min` and `max` */
export function limitNumber(n: number, limits: NumberEditLimits): number {
  let v = n;
  if (limits.editDecimals !== undefined && Number.isFinite(v)) {
    const f = 10 ** Math.max(0, Math.min(15, limits.editDecimals));
    v = Math.round((v + Number.EPSILON * Math.sign(v)) * f) / f;
  }
  if (limits.min !== undefined && v < limits.min) v = limits.min;
  if (limits.max !== undefined && v > limits.max) v = limits.max;
  return v;
}

export function hasNumberLimits(col: ColumnDef<unknown>): boolean {
  const c = col as NumberEditLimits;
  return c.min !== undefined || c.max !== undefined || c.editDecimals !== undefined;
}

/** What a stored number is limited to for this column, when the column sets limits and holds numbers */
export function limitColumnNumber(col: ColumnDef<unknown>, value: unknown): unknown {
  if (typeof value !== 'number' || !isNumericColumn(col) || !hasNumberLimits(col)) return value;
  return limitNumber(value, col as NumberEditLimits);
}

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

/**
 * True when a total on this group row or tree parent can be edited and spread over its rows. Row editing and
 * totals rows have no such edit. Whether each row can take its share is decided when the edit is made.
 */
export function canSpreadGroup<T>(col: ColumnDef<T>, row: { kind?: string; total?: unknown; groupField?: string; hasChildren?: boolean }, readOnly: boolean, treeAggregate = false): boolean {
  return (
    !readOnly &&
    (row.kind === 'group' || (treeAggregate && row.hasChildren === true)) &&
    !row.total &&
    col.spreadGroupEdit !== undefined &&
    (col.aggFunc === 'sum' || col.aggFunc === 'avg') &&
    col.key !== row.groupField &&
    Boolean(col.editable)
  );
}
