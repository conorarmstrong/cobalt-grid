import type { ColumnDef } from '../types.js';

type Locks = Pick<ColumnDef, 'lockPinned' | 'pinnable' | 'lockVisible' | 'hideable'>;

/** False when the column's pin may not be changed by a person: `lockPinned`, or `pinnable: false`. */
export function canPinColumn(col: Locks): boolean {
  return col.lockPinned !== true && col.pinnable !== false;
}

/** False when a person may not hide or show the column: `lockVisible`, or `hideable: false`. */
export function canHideColumn(col: Locks): boolean {
  return col.lockVisible !== true && col.hideable !== false;
}
