import type {
  CellRange,
  ColumnDef,
  ColumnKey,
  GridRow,
  RowId,
  ValidationResult,
} from './types.js';

export interface NormalizedRange {
  minRow: number;
  maxRow: number;
  minCol: number;
  maxCol: number;
}

export function normalizeRange(range: CellRange): NormalizedRange {
  return {
    minRow: Math.min(range.start.rowIndex, range.end.rowIndex),
    maxRow: Math.max(range.start.rowIndex, range.end.rowIndex),
    minCol: Math.min(range.start.colIndex, range.end.colIndex),
    maxCol: Math.max(range.start.colIndex, range.end.colIndex),
  };
}

export function isCellInRanges(rowIndex: number, colIndex: number, ranges: CellRange[]): boolean {
  for (const r of ranges) {
    const n = normalizeRange(r);
    if (
      rowIndex >= n.minRow &&
      rowIndex <= n.maxRow &&
      colIndex >= n.minCol &&
      colIndex <= n.maxCol
    ) {
      return true;
    }
  }
  return false;
}


export function validationCellKey(rowId: RowId, colKey: ColumnKey): string {
  return `${String(rowId)}::${colKey}`;
}

export function validateCellValue<T = Record<string, unknown>>(
  value: unknown,
  row: GridRow<T>,
  column: ColumnDef<T>
): ValidationResult {
  if (!column.validators || column.validators.length === 0) {
    return { valid: true };
  }

  const fallback = `Invalid value for ${column.title}`;
  for (const validator of column.validators) {
    let res: ReturnType<typeof validator>;
    try {
      res = validator(value, row, column);
    } catch (err) {
      // A throwing validator must not take the grid down; surface it as an error on the cell.
      return { valid: false, message: err instanceof Error && err.message ? err.message : fallback, severity: 'error' };
    }
    if (res === true || res === undefined || res === null) continue;
    if (res === false) {
      return { valid: false, message: fallback, severity: 'error' };
    }
    if (typeof res === 'string') {
      return { valid: false, message: res || fallback, severity: 'error' };
    }
    if (!res.valid) {
      return {
        valid: false,
        message: res.message || fallback,
        severity: res.severity ?? 'error',
      };
    }
  }

  return { valid: true };
}

export function validateGridRows<T = Record<string, unknown>>(
  rows: GridRow<T>[],
  columns: ColumnDef<T>[],
  getValue: (row: GridRow<T>, col: ColumnDef<T>) => unknown
): Record<string, ValidationResult> {
  const errors: Record<string, ValidationResult> = {};
  for (const row of rows) {
    if (row.kind && row.kind !== 'data') continue;
    for (const col of columns) {
      if (!col.validators || col.validators.length === 0) continue;
      const val = getValue(row, col);
      const res = validateCellValue(val, row, col);
      if (!res.valid) {
        errors[validationCellKey(row.id, col.key)] = res;
      }
    }
  }
  return errors;
}

/**
 * Re-validates only the given rows and merges the result into a previous error map.
 * Every column of each changed row is re-run, so validators that read other fields of
 * the same row stay correct. The result equals a full `validateGridRows` run as long as
 * the other rows are unchanged and validators only look at their own row.
 */
export function revalidateGridRows<T = Record<string, unknown>>(
  previous: Record<string, ValidationResult>,
  changedRows: GridRow<T>[],
  columns: ColumnDef<T>[],
  getValue: (row: GridRow<T>, col: ColumnDef<T>) => unknown
): Record<string, ValidationResult> {
  const next = { ...previous };
  for (const row of changedRows) {
    for (const col of columns) delete next[validationCellKey(row.id, col.key)];
  }
  return Object.assign(next, validateGridRows(changedRows, columns, getValue));
}
