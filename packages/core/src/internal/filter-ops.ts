import type { FilterOperator } from '../types.js';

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
