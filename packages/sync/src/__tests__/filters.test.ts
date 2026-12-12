import { describe, expect, it } from 'vitest';
import { wireFilters } from '../filters.js';
import { TransportError } from '../errors.js';

describe('wireFilters', () => {
  it('counts a relative filter from the weekStartsOn of its column', () => {
    const f = { filters: [{ colKey: 'd', operator: 'relative' as const, value: 'thisWeek' }] };
    const monday = wireFilters(f)[0] as { value: string };
    const sunday = wireFilters(f, () => 0)[0] as { value: string };
    expect(new Date(`${monday.value}T00:00:00`).getDay()).toBe(1);
    expect(new Date(`${sunday.value}T00:00:00`).getDay()).toBe(0);
  });
  it('passes plain filters through', () => {
    expect(wireFilters({ filters: [{ colKey: 'a', operator: 'equals', value: 1 }] })).toEqual([{ colKey: 'a', operator: 'equals', value: 1 }]);
  });
  it('flattens an AND compound filter and a multi-condition column filter', () => {
    const out = wireFilters({
      filters: [],
      compoundFilter: {
        logic: 'AND',
        conditions: [
          { colKey: 'a', operator: 'gt', value: 1 },
          { logic: 'AND', conditions: [{ colKey: 'a', operator: 'lt', value: 9 }] },
          { colKey: 'b', operator: 'contains', value: 'x', extraConditions: [{ operator: 'notContains', value: 'y' }] },
        ],
      },
    });
    expect(out).toEqual([
      { colKey: 'a', operator: 'gt', value: 1 },
      { colKey: 'a', operator: 'lt', value: 9 },
      { colKey: 'b', operator: 'contains', value: 'x' },
      { colKey: 'b', operator: 'notContains', value: 'y' },
    ]);
  });
  it('refuses an OR instead of sending something else', () => {
    const or = { logic: 'OR' as const, conditions: [{ colKey: 'a', operator: 'gt', value: 1 }, { colKey: 'a', operator: 'lt', value: 0 }] };
    expect(() => wireFilters({ filters: [], compoundFilter: or })).toThrow(TransportError);
    expect(() =>
      wireFilters({ filters: [], compoundFilter: { logic: 'AND', conditions: [{ colKey: 'a', operator: 'gt', value: 1, extraLogic: 'OR', extraConditions: [{ operator: 'lt', value: 0 }] }] } })
    ).toThrow(/OR/);
  });
  it('lets a one-condition OR through', () => {
    expect(wireFilters({ filters: [], compoundFilter: { logic: 'OR', conditions: [{ colKey: 'a', operator: 'gt', value: 1 }] } })).toHaveLength(1);
  });
  it('sends an operator of the grid by its key, for the server to answer', () => {
    expect(wireFilters({ filters: [{ colKey: 'a', operator: 'custom', value: 1 }] })).toEqual([{ colKey: 'a', operator: 'custom', value: 1 }]);
  });
});

describe('relative dates', () => {
  it('go out as the dates they cover', () => {
    const [f] = wireFilters({ filters: [{ colKey: 'd', operator: 'relative', value: 'today' }] });
    expect(f.operator).toBe('between');
    expect(f.value).toMatch(/^\d{4}-\d\d-\d\d$/);
  });
  it('refuse a name that is not a range', () => {
    expect(() => wireFilters({ filters: [{ colKey: 'd', operator: 'relative', value: 'someday' }] })).toThrow();
  });
});
