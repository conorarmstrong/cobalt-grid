import { formatCellValue } from './data-pipeline.js';
import type { ColumnDef, GridRow } from './types.js';

/**
 * The text a cell shows, which is what a find reads. Columns that draw no text, such as sparklines,
 * ratings and checkboxes, have none.
 */
export function findCellText<T>(value: unknown, row: GridRow<T>, column: ColumnDef<T>): string {
  switch (column.dataType) {
    case 'sparkline':
    case 'rating':
    case 'progress':
    case 'boolean':
      return '';
    case 'badge':
    case 'select': {
      const opt = column.options?.find((o) => o.value === value);
      if (opt) return opt.label;
      return value === null || value === undefined ? '' : formatCellValue(value, row, column);
    }
    default:
      return formatCellValue(value, row, column);
  }
}
