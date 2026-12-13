import { beforeAll, describe, expect, it, vi } from 'vitest';
import { filterToText, parseFloatingFilter } from '../internal/floating-text.js';
import { installCompoundText } from '../internal/filter-compound.js';
import { filterRows } from '../data-pipeline.js';
import type { ColumnDef, GridRow } from '../types.js';

type R = Record<string, unknown>;
const num: ColumnDef<R> = { key: 'qty', title: 'Qty', dataType: 'number' };
const text: ColumnDef<R> = { key: 'name', title: 'Name' };
const date: ColumnDef<R> = { key: 'day', title: 'Day', dataType: 'date' };

describe('AND and OR in a floating filter', () => {
  beforeAll(() => installCompoundText());

  it('reads two number conditions joined by AND', () => {
    expect(parseFloatingFilter('>10 AND <20', num)).toEqual({
      colKey: 'qty',
      operator: 'gt',
      value: '10',
      extraConditions: [{ operator: 'lt', value: '20' }],
      extraLogic: 'AND',
    });
  });

  it('reads text joined by OR, with more than two parts', () => {
    expect(parseFloatingFilter('red OR blue OR ^gr', text)).toEqual({
      colKey: 'name',
      operator: 'contains',
      value: 'red',
      extraConditions: [{ operator: 'contains', value: 'blue' }, { operator: 'startsWith', value: 'gr' }],
      extraLogic: 'OR',
    });
  });

  it('keeps a between part with its second value', () => {
    expect(parseFloatingFilter('1..5 OR 10..20', num)).toMatchObject({
      operator: 'between',
      value: '1',
      valueTo: '5',
      extraConditions: [{ operator: 'between', value: '10', valueTo: '20' }],
      extraLogic: 'OR',
    });
  });

  it('works on dates', () => {
    expect(parseFloatingFilter('<2024-01-01 OR >2024-12-31', date)).toMatchObject({
      operator: 'lt',
      extraConditions: [{ operator: 'gt', value: '2024-12-31' }],
      extraLogic: 'OR',
    });
  });

  it('needs capitals, so ordinary words stay text', () => {
    expect(parseFloatingFilter('Tom and Jerry', text)).toEqual({ colKey: 'name', operator: 'contains', value: 'Tom and Jerry' });
    expect(parseFloatingFilter('Tom AND', text)).toEqual({ colKey: 'name', operator: 'contains', value: 'Tom' });
    expect(parseFloatingFilter('ANDROID', text)).toEqual({ colKey: 'name', operator: 'contains', value: 'ANDROID' });
  });

  it('treats a word being typed as one condition', () => {
    expect(parseFloatingFilter('>10 AND ', num)).toEqual({ colKey: 'qty', operator: 'gt', value: '10' });
    expect(parseFloatingFilter('>10 OR', num)).toEqual({ colKey: 'qty', operator: 'gt', value: '10' });
    expect(parseFloatingFilter('>10 AND >', num)).toEqual({ colKey: 'qty', operator: 'gt', value: '10' });
  });

  it('does not guess when AND and OR are mixed', () => {
    const f = parseFloatingFilter('a AND b OR c', text);
    expect(f).toEqual({ colKey: 'name', operator: 'contains', value: 'a AND b OR c' });
  });

  it('writes a compound filter back as the text that made it', () => {
    for (const [src, col] of [['>10 AND <20', num], ['red OR blue', text], ['1..5 OR >10', num]] as const) {
      const f = parseFloatingFilter(src, col)!;
      expect(filterToText(f, col)).toBe(src.replace('1..5', '1..5'));
    }
  });

  it('writes nothing for conditions it cannot say', () => {
    expect(filterToText({ colKey: 'name', operator: 'contains', value: 'a', extraConditions: [{ operator: 'isEmpty' }], extraLogic: 'OR' })).toBe('');
    expect(filterToText({ colKey: 'name', operator: 'contains', value: 'a', extraConditions: [{ operator: 'in', value: ['b'] }] })).toBe('');
  });

  it('filters rows', () => {
    const rows: GridRow<R>[] = [5, 15, 25, 35].map((q, i) => ({ id: i, data: { qty: q, name: ['red', 'blue', 'green', 'Red Sky'][i] } }));
    const run = (src: string, col: ColumnDef<R>) =>
      filterRows(rows, [num, text], { filters: [parseFloatingFilter(src, col)!] }).map((r) => r.id);
    expect(run('>10 AND <30', num)).toEqual([1, 2]);
    expect(run('<10 OR >30', num)).toEqual([0, 3]);
    expect(run('red OR blue', text)).toEqual([0, 1, 3]);
  });
});

describe('before the menus have loaded', () => {
  it('reads one condition, leaving AND and OR as text', async () => {
    vi.resetModules();
    const fresh = await import('../internal/floating-text.js');
    expect(fresh.parseFloatingFilter('>10 AND <20', num)).toEqual({ colKey: 'qty', operator: 'gt', value: '10 AND <20' });
    expect(fresh.filterToText({ colKey: 'qty', operator: 'gt', value: 1, extraConditions: [{ operator: 'lt', value: 2 }] })).toBe('');
  });
});
