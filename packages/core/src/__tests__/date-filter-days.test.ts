import { describe, it, expect } from 'vitest';
import { filterModelToAst } from '../filter-sql.js';
import { filterExpressionText, suggestFilterExpression } from '../internal/filter-expression.js';
import type { ColumnDef } from '../types.js';

// Run under several zones: TZ=America/New_York, Asia/Tokyo, Asia/Kolkata and UTC.
// Local fields are used, so the day is the same in every zone.
const cols: ColumnDef<Record<string, unknown>>[] = [{ key: 'day', title: 'Day', dataType: 'date' }];
const late = new Date(2026, 6, 1, 23, 30);
const early = new Date(2026, 6, 1, 0, 0);

describe('a Date in a date filter keeps the day it shows', () => {
  for (const [name, d] of [['late evening', late], ['midnight', early]] as const) {
    it(`SQL value, ${name}`, () => {
      const ast = filterModelToAst(
        { filters: [{ colKey: 'day', operator: 'equals', value: d }] },
        { columns: { day: { type: 'date' } } }
      );
      expect(JSON.stringify(ast)).toContain('2026-07-01');
    });
    it(`filter text, ${name}`, () => {
      expect(filterExpressionText({ logic: 'AND', conditions: [{ colKey: 'day', operator: 'equals', value: d }] }, cols)).toContain('"2026-07-01"');
    });
    it(`suggestions, ${name}`, () => {
      const items = suggestFilterExpression('[Day] = ', 8, cols, () => [d]).items;
      expect(items[0].label).toBe('2026-07-01');
      expect(items[0].insert).toBe('"2026-07-01"');
    });
  }
});
