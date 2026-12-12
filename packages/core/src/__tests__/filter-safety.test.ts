import { afterEach, describe, expect, it, vi } from 'vitest';
import { GridEngine } from '../grid-engine.js';
import { compileColumnFilter, regexRefusal, validateFilter } from '../data-pipeline.js';
import type { ColumnDef, ColumnFilter } from '../types.js';

type Rec = Record<string, unknown>;

const columns: ColumnDef<Rec>[] = [
  { key: 't', title: 'T' },
  { key: 'n', title: 'N', dataType: 'number' },
  { key: 'd', title: 'D', dataType: 'date' },
];

const BAD = [
  '(a+)+$',
  '(a*)*',
  '(a|aa)+$',
  '(a|a)*',
  '([a-z]+)*x',
  '(.*a){20}',
  '(a+){2,}',
  '(x+x+)+y',
  '(\\w+\\s?)*$',
  '((a+)b)+',
  '(a|ab)+c',
  '(?:a+)*',
  '(a?){30}a{30}',
  '(\\d+)*',
  '(a|)+',
  '(.|a)*',
  '(a|[ab])*',
  '(?<n>a+)+',
  'a*a*a*a*b',
  '((a|aa))+$',
  '(((a|aa)))+',
  '(?:(a|aa))+',
  '(?:(?:a|aa))+',
];

const GOOD = [
  '^abc$',
  '^a.c$',
  '\\d{3}',
  '^(foo|bar)$',
  '(ab|cd)+',
  '(abc)+',
  '^[A-Z]{2}\\d+$',
  'colou?r',
  '(?:https?://)?example',
  '^(\\d{3})-(\\d{4})$',
  '(foo)?bar',
  '.*foo.*',
  '(a|b)*c',
  '(\\d+)',
  '(a+)?',
  '\\bword\\b',
  '[a-z]+@[a-z]+\\.com',
  '.*a.*b.*c',
  '(?=.*\\d)(?=.*[a-z])',
  '((ab))+',
  '((a|b))+',
  '(((a|b)))+',
  '(?:(a|b))+',
  '((a|aa))',
  '((a|aa))?',
  '(x(a|b))+',
];

describe('regex filter safety', () => {
  it.each(BAD)('refuses %s', (p) => {
    expect(regexRefusal(p)).toBe('regexUnsafe');
  });

  it.each(GOOD)('allows %s', (p) => {
    expect(regexRefusal(p)).toBeNull();
  });

  it('refuses a long pattern', () => {
    expect(regexRefusal('a'.repeat(200))).toBeNull();
    expect(regexRefusal('a'.repeat(201))).toBe('regexTooLong');
  });

  it('a refused pattern matches nothing and returns at once', () => {
    const p = compileColumnFilter({ colKey: 't', operator: 'regex', value: '(a+)+$' }, columns[0]);
    const start = Date.now();
    expect(p({ id: 1, data: { t: `${'a'.repeat(40)}!` } })).toBe(false);
    expect(p({ id: 2, data: { t: 'aaa' } })).toBe(false);
    expect(Date.now() - start).toBeLessThan(200);
  });

  it('tests only the first 500 characters of a cell', () => {
    const p = compileColumnFilter({ colKey: 't', operator: 'regex', value: 'z$' }, columns[0]);
    expect(p({ id: 1, data: { t: 'a'.repeat(499) + 'z' } })).toBe(true);
    expect(p({ id: 2, data: { t: 'a'.repeat(600) + 'z' } })).toBe(false);
  });
});

describe('validateFilter', () => {
  const f = (over: Partial<ColumnFilter>): ColumnFilter => ({ colKey: 't', operator: 'contains', value: 'x', ...over });

  it('returns null for a filter that works', () => {
    expect(validateFilter(f({}), columns)).toBeNull();
    expect(validateFilter(f({ operator: 'regex', value: '^a.c$' }), columns)).toBeNull();
    expect(validateFilter(f({ colKey: 'n', operator: 'between', value: '1', valueTo: 5 }), columns)).toBeNull();
    expect(validateFilter(f({ colKey: 'd', operator: 'between', value: '2024-01-01', valueTo: '2024-02-01' }), columns)).toBeNull();
    expect(validateFilter(f({ operator: 'isEmpty', value: undefined }), columns)).toBeNull();
  });

  it('names what is wrong', () => {
    expect(validateFilter(f({ colKey: 'nope' }), columns)).toBe('unknownColumn');
    expect(validateFilter(f({ operator: 'like' as never }), columns)).toBe('unknownOperator');
    expect(validateFilter(f({ operator: 'regex', value: '(open' }), columns)).toBe('invalidRegex');
    expect(validateFilter(f({ operator: 'regex', value: '(a+)+$' }), columns)).toBe('regexUnsafe');
    expect(validateFilter(f({ operator: 'regex', value: 'a'.repeat(300) }), columns)).toBe('regexTooLong');
    expect(validateFilter(f({ colKey: 'n', operator: 'between', value: 'abc', valueTo: 5 }), columns)).toBe('unreadableBetween');
    expect(validateFilter(f({ colKey: 'n', operator: 'between', value: 1 }), columns)).toBe('unreadableBetween');
  });
});

describe('engine filter problems', () => {
  const make = (filters: ColumnFilter[] = []) =>
    new GridEngine<Rec>({ rows: [{ id: 1, t: 'a', n: 1 }], columns, filters, getRowId: (r) => r.id as number });

  afterEach(() => {
    vi.restoreAllMocks();
    process.env.NODE_ENV = 'test';
  });

  it('lists the problems in filters and compound filters, and never throws', () => {
    const e = make();
    e.setColumnFilter({ colKey: 'ghost', operator: 'contains', value: 'x' });
    e.setColumnFilter({ colKey: 't', operator: 'regex', value: '(a+)+$' });
    e.setCompoundFilter({ logic: 'AND', conditions: [{ colKey: 'n', operator: 'between', value: 'x', valueTo: 2 }] });
    expect(e.getFilterProblems()).toEqual([
      { colKey: 'ghost', operator: 'contains', reason: 'unknownColumn' },
      { colKey: 't', operator: 'regex', reason: 'regexUnsafe' },
      { colKey: 'n', operator: 'between', reason: 'unreadableBetween' },
    ]);
    e.clearFilters();
    expect(e.getFilterProblems()).toEqual([]);
  });

  it('warns once per distinct problem in development only', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const bad: ColumnFilter = { colKey: 'ghost', operator: 'contains', value: 'x' };
    const quiet = make();
    quiet.setColumnFilter(bad);
    expect(warn).not.toHaveBeenCalled();

    process.env.NODE_ENV = 'development';
    const e = make();
    e.setColumnFilter(bad);
    e.setColumnFilter({ ...bad, value: 'y' });
    e.setColumnFilter({ colKey: 't', operator: 'regex', value: '(a+)+$' });
    expect(warn).toHaveBeenCalledTimes(2);

    process.env.NODE_ENV = 'production';
    const prod = make();
    prod.setColumnFilter({ colKey: 'other', operator: 'contains', value: 'x' });
    expect(warn).toHaveBeenCalledTimes(2);
  });
});
