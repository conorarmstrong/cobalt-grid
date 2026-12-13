import { describe, it, expect } from 'vitest';
import { FormulaEngine, isFormulaError } from '../formula-engine';
import { parseFloatingFilter } from '../internal/filter-text.js';
import { getCellValue } from '../data-pipeline.js';
import { getFieldValue } from '../field-path.js';
import type { ColumnDef, GridRow } from '../types.js';

const engine = new FormulaEngine();
function ev(formula: string, cells: unknown[] = []): unknown {
  const res = engine.evaluate(formula, { getRawCellValue: (_r: number, c: number) => cells[c] });
  return isFormulaError(res) ? res.code : res;
}

describe('floating filter grouped numbers', () => {
  const col = { key: 'n', dataType: 'number' } as ColumnDef<unknown>;
  it('reads 1,000 as a number', () => {
    expect(parseFloatingFilter('>1,000', col)).toMatchObject({ operator: 'gt', value: '1000' });
    expect(parseFloatingFilter('1,000', col)).toMatchObject({ operator: 'equals', value: '1000' });
    expect(parseFloatingFilter('1,000..2,500.5', col)).toMatchObject({ operator: 'between', value: '1000', valueTo: '2500.5' });
  });
  it('reads locale grouping', () => {
    const de = { ...col, locale: 'de-DE' } as ColumnDef<unknown>;
    expect(parseFloatingFilter('>1.000,5', de)).toMatchObject({ operator: 'gt', value: '1000.5' });
  });
});

describe('1900 dates from Date objects', () => {
  it('agrees with DATE() for Jan and Feb 1900', () => {
    expect(ev('=A1=DATE(1900,1,1)', [new Date(1900, 0, 1)])).toBe(true);
    expect(ev('=A1=DATE(1900,2,28)', [new Date(1900, 1, 28)])).toBe(true);
    expect(ev('=DAY(A1)', [new Date(1900, 0, 1)])).toBe(1);
    expect(ev('=MONTH(A1)', [new Date(1900, 1, 28)])).toBe(2);
    expect(ev('=DAY(A1)', [new Date(1900, 1, 28)])).toBe(28);
  });
  it('keeps March 1900 and later', () => {
    expect(ev('=A1=DATE(1900,3,1)', [new Date(1900, 2, 1)])).toBe(true);
    expect(ev('=A1=DATE(2026,7,1)', [new Date(2026, 6, 1)])).toBe(true);
  });
});

describe('SWITCH with a Date', () => {
  it('matches a Date against an equal serial', () => {
    const d = new Date(2026, 6, 1);
    expect(ev('=SWITCH(A1,DATE(2026,7,1),"yes","no")', [d])).toBe('yes');
    expect(ev('=SWITCH(DATE(2026,7,1),A1,"yes","no")', [d])).toBe('yes');
    expect(ev('=SWITCH(A1,A1,"yes","no")', [d])).toBe('yes');
    expect(ev('=SWITCH(A1,"x","yes","no")', [d])).toBe('no');
  });
});

describe('own-property cell reads', () => {
  const row = { id: 1, data: { name: 'a' } } as GridRow<Record<string, unknown>>;
  const c = (key: string) => ({ key }) as ColumnDef<Record<string, unknown>>;
  it('ignores inherited members', () => {
    expect(getCellValue(row, c('toString'))).toBeUndefined();
    expect(getCellValue(row, c('constructor'))).toBeUndefined();
    expect(getCellValue(row, c('__proto__'))).toBeUndefined();
    expect(getFieldValue(row.data, 'toString')).toBeUndefined();
    expect(getFieldValue(row.data, '__proto__')).toBeUndefined();
    expect(getCellValue(row, c('name'))).toBe('a');
  });
  it('still reads own members with those names', () => {
    const r = { id: 2, data: { toString: 'x' } } as GridRow<Record<string, unknown>>;
    expect(getCellValue(r, c('toString'))).toBe('x');
  });
});

describe('review fix: prototype values still read', () => {
  it('reads a getter on a class row and a value from a prototype object', async () => {
    const { getCellValue } = await import('../data-pipeline.js');
    class P {
      first = 'Ada';
      get fullName() {
        return `${this.first} L`;
      }
    }
    const row = { id: 1, kind: 'data' as const, data: new P() as unknown as Record<string, unknown> };
    expect(getCellValue(row, { key: 'fullName', title: 'N' })).toBe('Ada L');
    const proto = { region: 'EMEA' };
    const row2 = { id: 2, kind: 'data' as const, data: Object.create(proto) as Record<string, unknown> };
    expect(getCellValue(row2, { key: 'region', title: 'R' })).toBe('EMEA');
    expect(getCellValue(row2, { key: 'toString', title: 'T' })).toBeUndefined();
  });
});

describe('review fix: NaN is blank for in and notIn', () => {
  it('the (Blanks) choice matches a NaN number cell', async () => {
    const { filterRows } = await import('../index.js');
    const rows = [
      { id: 1, kind: 'data' as const, data: { n: NaN } },
      { id: 2, kind: 'data' as const, data: { n: 5 } },
    ];
    const cols = [{ key: 'n', title: 'N', dataType: 'number' as const }];
    expect(filterRows(rows as never, cols as never, { filters: [{ colKey: 'n', operator: 'in', value: [null] }] }).map((r) => r.id)).toEqual([1]);
    expect(filterRows(rows as never, cols as never, { filters: [{ colKey: 'n', operator: 'notIn', value: [null] }] }).map((r) => r.id)).toEqual([2]);
  });
});
