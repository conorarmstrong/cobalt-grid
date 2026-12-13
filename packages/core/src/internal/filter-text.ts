import type { ColumnDef, FilterOperator } from '../types.js';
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

/** Locale key of a condition's name */
export type FilterOperatorKey =
  | 'opAfter'
  | 'opBefore'
  | 'opBetween'
  | 'opContains'
  | 'opEndsWith'
  | 'opEquals'
  | 'opGt'
  | 'opGte'
  | 'opIsEmpty'
  | 'opIsNotEmpty'
  | 'opLt'
  | 'opLte'
  | 'opNotContains'
  | 'opNotEquals'
  | 'opRegex'
  | 'opStartsWith';

export const TEXT_OPS: Array<[FilterOperator, FilterOperatorKey]> = [
  ['contains', 'opContains'],
  ['notContains', 'opNotContains'],
  ['equals', 'opEquals'],
  ['notEquals', 'opNotEquals'],
  ['startsWith', 'opStartsWith'],
  ['endsWith', 'opEndsWith'],
  ['regex', 'opRegex'],
  ['isEmpty', 'opIsEmpty'],
  ['isNotEmpty', 'opIsNotEmpty'],
];
export const NUMBER_OPS: Array<[FilterOperator, FilterOperatorKey]> = [
  ['equals', 'opEquals'],
  ['notEquals', 'opNotEquals'],
  ['gt', 'opGt'],
  ['gte', 'opGte'],
  ['lt', 'opLt'],
  ['lte', 'opLte'],
  ['between', 'opBetween'],
  ['isEmpty', 'opIsEmpty'],
  ['isNotEmpty', 'opIsNotEmpty'],
];
export const DATE_OPS: Array<[FilterOperator, FilterOperatorKey]> = [
  ['equals', 'opEquals'],
  ['lt', 'opBefore'],
  ['gt', 'opAfter'],
  ['between', 'opBetween'],
  ['isEmpty', 'opIsEmpty'],
  ['isNotEmpty', 'opIsNotEmpty'],
];
