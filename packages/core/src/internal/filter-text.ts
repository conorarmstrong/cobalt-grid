import type { ColumnDef } from '../types.js';
import { isNumericColumn } from './numeric-column.js';

export function resolveFilterType<T>(col: ColumnDef<T>): 'text' | 'number' | 'date' | 'set' | 'bigint' {
  if (col.filterType) return col.filterType;
  if (isNumericColumn(col) || col.dataType === 'rating' || col.dataType === 'progress') {
    return 'number';
  }
  if (col.dataType === 'date' || col.dataType === 'datetime' || col.dataType === 'time') return 'date';
  if (col.dataType === 'bigint') return 'bigint';
  if (col.dataType === 'badge' || col.dataType === 'select' || col.dataType === 'boolean') {
    return 'set';
  }
  return 'text';
}
