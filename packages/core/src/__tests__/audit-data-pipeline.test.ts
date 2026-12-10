import { describe, expect, it } from 'vitest';
import { formatCellValue } from '../data-pipeline.js';
import type { ColumnDef, GridRow } from '../types.js';

type Rec = Record<string, unknown>;
const row = { id: '1', data: {} } as unknown as GridRow<Rec>;
const col = (dataType: ColumnDef<Rec>['dataType']): ColumnDef<Rec> =>
  ({ key: 'a', header: 'A', dataType }) as ColumnDef<Rec>;

describe('formatCellValue blanks', () => {
  for (const dt of ['currency', 'number', 'percent'] as const) {
    it(`${dt}: empty and whitespace strings stay blank`, () => {
      expect(formatCellValue('', row, col(dt))).toBe('');
      expect(formatCellValue('  ', row, col(dt))).toBe('');
    });
  }
});

describe('formatCellValue string booleans', () => {
  it('renders false-like strings as false', () => {
    for (const v of ['false', 'FALSE', '0', 'no']) {
      expect(formatCellValue(v, row, col('boolean'))).toBe('false');
    }
    expect(formatCellValue('true', row, col('boolean'))).toBe('true');
  });
});
