import type { ColumnDef } from '@cobalt-grid/core';
import type { LocaleKey } from './locale.js';

/** The message for a cell that holds text its column's type could not read. */
export function unreadableKey(col: Pick<ColumnDef, 'dataType'>): LocaleKey {
  switch (col.dataType) {
    case 'date':
      return 'cannotReadDate';
    case 'datetime':
      return 'cannotReadDateTime';
    case 'time':
      return 'cannotReadTime';
    case 'bigint':
      return 'cannotReadBigInt';
    case 'object':
      return 'cannotReadObject';
    default:
      return 'cannotReadNumber';
  }
}
