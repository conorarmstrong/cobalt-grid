// Small rules the lazy parts of the element use. Core has the same ones, which the React grid uses. The element keeps its
// own copies because a file of core that the first load imports for something else would bring a lazy part's share of it
// into the first load too. A test checks that these agree with core's.
import { isNumericColumn } from '@cobalt-grid/core/internal';
import type { ColumnDef } from '@cobalt-grid/core';

type Locks = Pick<ColumnDef, 'lockPinned' | 'pinnable' | 'lockVisible' | 'hideable' | 'groupable'>;

/** False when the column's pin may not be changed by a person: `lockPinned`, or `pinnable: false`. */
export const canPinColumn = (col: Locks): boolean => col.lockPinned !== true && col.pinnable !== false;

/** False when a person may not hide or show the column: `lockVisible`, or `hideable: false`. */
export const canHideColumn = (col: Locks): boolean => col.lockVisible !== true && col.hideable !== false;

/** False when a person may not group by the column: `groupable: false`. */
export const canGroupColumn = (col: Locks): boolean => col.groupable !== false;

/** Which way a physical arrow key moves along the column axis: 1 towards the end, -1 towards the start, 0 for other keys. */
export function columnStepForKey(key: string, rtl: boolean): 1 | -1 | 0 {
  if (key !== 'ArrowLeft' && key !== 'ArrowRight') return 0;
  return (key === 'ArrowRight') !== rtl ? 1 : -1;
}

export function resolveFilterType<T>(col: ColumnDef<T>): 'text' | 'number' | 'date' | 'set' | 'bigint' {
  if (col.filterType) return col.filterType;
  if (isNumericColumn(col) || col.dataType === 'rating' || col.dataType === 'progress') return 'number';
  if (col.dataType === 'date' || col.dataType === 'datetime' || col.dataType === 'time') return 'date';
  if (col.dataType === 'bigint') return 'bigint';
  if (col.dataType === 'badge' || col.dataType === 'select' || col.dataType === 'boolean') return 'set';
  return 'text';
}
