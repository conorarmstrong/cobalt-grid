import type { ColumnKey } from './types.js';
export const PIVOT_GROUP_PREFIX = 'pivot-group::';

// The keys of the parts of a date, which the engine reads when it restores a saved pivot. The rest is in `pivot-dates.ts`.
/** The end of the key of a part of a date */
export const PIVOT_DATE_SUFFIX = /::(?:year|quarter|month|week|day)$/;
export const PIVOT_DATE_PARTS = ['year', 'quarter', 'month', 'week', 'day'] as const;
export type PivotDatePart = (typeof PIVOT_DATE_PARTS)[number];

/** The key of a date part field: `orderDate::year` */
export function pivotDateKey(colKey: ColumnKey, part: PivotDatePart): ColumnKey {
  return `${colKey}::${part}`;
}

/** The column and part a key stands for, or null when it is not a date part key */
export function parsePivotDateKey(key: ColumnKey): { colKey: ColumnKey; part: PivotDatePart } | null {
  const at = key.lastIndexOf('::');
  if (at <= 0) return null;
  const part = key.slice(at + 2);
  return (PIVOT_DATE_PARTS as readonly string[]).includes(part) ? { colKey: key.slice(0, at), part: part as PivotDatePart } : null;
}

