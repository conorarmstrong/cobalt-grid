import type { ColumnDef } from '../types.js';

/** A column whose values are numbers, which a grid aligns to the end edge. Kept apart from the filter code so a grid that draws rows does not load it. */
export function isNumericColumn<T>(col: ColumnDef<T>): boolean {
  return col.dataType === 'number' || col.dataType === 'currency' || col.dataType === 'percent';
}
