import { describe, expect, it } from 'vitest';
import { compileColumnFilter, evaluateColumnFilter, evaluateCompoundFilter, filterRows, validateFilter } from '../filter-apply.js';
import { sortRows } from '../sort-rows.js';
import { computeFacets } from '../filter-facets.js';
import {
  compareBigIntToNumber,
  compareNumericValues,
  defaultIsBlank,
  parseExactBigInt,
} from '../filter-match.js';
import { GridEngine } from '../grid-engine.js';
import { resolveFilterType } from '../internal/filter-text.js';
import { parseFloatingFilter } from '../internal/floating-text.js';
import { floatingFilterWithOperator } from '../internal/floating-operator.js';
import type { ColumnDef, ColumnFilter, CompoundFilter, GridRow } from '../types.js';

type Rec = Record<string, unknown>;

const makeRows = (records: Rec[]): GridRow<Rec>[] =>
  records.map((data, i) => ({ id: (data.id as number | string | undefined) ?? i, data }));

describe('7.227 — configurable isBlank', () => {
  const rows = makeRows([
    { id: 1, val: null, num: 0, flag: false },
    { id: 2, val: undefined, num: null, flag: true },
    { id: 3, val: '', num: 10, flag: false },
    { id: 4, val: '   ', num: 20, flag: null },
    { id: 5, val: 'N/A', num: 0, flag: undefined },
    { id: 6, val: 'hello', num: 5, flag: true },
  ]);

  const cols: ColumnDef<Rec>[] = [
    { key: 'val', title: 'Val' },
    { key: 'num', title: 'Num', dataType: 'number' },
    { key: 'flag', title: 'Flag', dataType: 'boolean' },
  ];

  const run = (
    filters: ColumnFilter[],
    columns: ColumnDef<Rec>[] = cols,
    isBlank?: (value: unknown) => boolean
  ) => filterRows(rows, columns, { filters }, isBlank ? { isBlank } : undefined).map((r) => r.id);

  it('preserves exact default blank behavior when isBlank is unset', () => {
    // Only null, undefined, '' are blank; whitespace, 'N/A', 0, false are NOT blank
    expect(run([{ colKey: 'val', operator: 'isEmpty' }])).toEqual([1, 2, 3]);
    expect(run([{ colKey: 'val', operator: 'isNotEmpty' }])).toEqual([4, 5, 6]);
    expect(run([{ colKey: 'num', operator: 'isEmpty' }])).toEqual([2]);
    expect(run([{ colKey: 'num', operator: 'isNotEmpty' }])).toEqual([1, 3, 4, 5, 6]);
    expect(run([{ colKey: 'flag', operator: 'isEmpty' }])).toEqual([4, 5]);
    expect(run([{ colKey: 'flag', operator: 'isNotEmpty' }])).toEqual([1, 2, 3, 6]);
  });

  it('supports grid-level isBlank for whitespace and sentinel strings like N/A', () => {
    const isBlank = (v: unknown) =>
      v === null || v === undefined || (typeof v === 'string' && (v.trim() === '' || v.trim() === 'N/A'));

    expect(run([{ colKey: 'val', operator: 'isEmpty' }], cols, isBlank)).toEqual([1, 2, 3, 4, 5]);
    expect(run([{ colKey: 'val', operator: 'isNotEmpty' }], cols, isBlank)).toEqual([6]);
    // Text/regex operators treat custom-blank values as blank (non-matching)
    expect(run([{ colKey: 'val', operator: 'contains', value: 'N/A' }], cols, isBlank)).toEqual([]);
    expect(run([{ colKey: 'val', operator: 'notContains', value: 'x' }], cols, isBlank)).toEqual([6]);
    expect(run([{ colKey: 'val', operator: 'startsWith', value: ' ' }], cols, isBlank)).toEqual([]);
    expect(run([{ colKey: 'val', operator: 'endsWith', value: 'A' }], cols, isBlank)).toEqual([]);
    expect(run([{ colKey: 'val', operator: 'equals', value: 'N/A' }], cols, isBlank)).toEqual([]);
    expect(run([{ colKey: 'val', operator: 'regex', value: 'N/A' }], cols, isBlank)).toEqual([]);
  });

  it('allows treating 0 or false as blank via custom isBlank', () => {
    const zeroBlank = (v: unknown) => defaultIsBlank(v) || v === 0;
    const falseBlank = (v: unknown) => defaultIsBlank(v) || v === false;

    expect(run([{ colKey: 'num', operator: 'isEmpty' }], cols, zeroBlank)).toEqual([1, 2, 5]);
    expect(run([{ colKey: 'num', operator: 'isNotEmpty' }], cols, zeroBlank)).toEqual([3, 4, 6]);
    expect(run([{ colKey: 'num', operator: 'between', value: 0, valueTo: 10 }], cols, zeroBlank)).toEqual([3, 6]);
    expect(run([{ colKey: 'flag', operator: 'isEmpty' }], cols, falseBlank)).toEqual([1, 3, 4, 5]);
    expect(run([{ colKey: 'flag', operator: 'isNotEmpty' }], cols, falseBlank)).toEqual([2, 6]);
  });

  it('respects precedence: ColumnDef.isBlank > filterParams.isBlank > grid isBlank > default', () => {
    const gridBlank = (v: unknown) => defaultIsBlank(v) || (typeof v === 'string' && v.trim() === '');
    const paramBlank = (v: unknown) => defaultIsBlank(v) || v === 'N/A';
    const colBlank = (v: unknown) => defaultIsBlank(v);

    // filterParams.isBlank overrides grid isBlank
    const c1: ColumnDef<Rec>[] = [{ key: 'val', title: 'Val', filterParams: { isBlank: paramBlank } }];
    expect(run([{ colKey: 'val', operator: 'isEmpty' }], c1, gridBlank)).toEqual([1, 2, 3, 5]);

    // ColumnDef.isBlank overrides both filterParams.isBlank and grid isBlank
    const c2: ColumnDef<Rec>[] = [
      { key: 'val', title: 'Val', isBlank: colBlank, filterParams: { isBlank: paramBlank } },
    ];
    expect(run([{ colKey: 'val', operator: 'isEmpty' }], c2, gridBlank)).toEqual([1, 2, 3]);
  });

  it('handles in / notIn consistently with custom isBlank', () => {
    const isBlank = (v: unknown) =>
      defaultIsBlank(v) || (typeof v === 'string' && (v.trim() === '' || v === 'N/A'));

    // Selecting null (the Blank facet key) matches all custom-blank rows
    expect(run([{ colKey: 'val', operator: 'in', value: [null] }], cols, isBlank)).toEqual([1, 2, 3, 4, 5]);
    expect(run([{ colKey: 'val', operator: 'notIn', value: [null] }], cols, isBlank)).toEqual([6]);
    // Selecting a sentinel blank value also matches blank rows
    expect(run([{ colKey: 'val', operator: 'in', value: ['N/A'] }], cols, isBlank)).toEqual([1, 2, 3, 4, 5]);
    // Selecting a non-blank value excludes all custom-blank rows
    expect(run([{ colKey: 'val', operator: 'in', value: ['hello'] }], cols, isBlank)).toEqual([6]);
  });

  it('groups custom-blank values under null in filter facets and excludes them from min/max', () => {
    const isBlank = (v: unknown) => defaultIsBlank(v) || v === 0 || (typeof v === 'string' && (v.trim() === '' || v === 'N/A'));

    const valFacets = computeFacets(rows, cols, [], null, '', { isBlank }, cols[0]);
    expect(valFacets.counts.get(null)).toBe(5);
    expect(valFacets.counts.get('hello')).toBe(1);
    expect(valFacets.counts.has('N/A')).toBe(false);
    expect(valFacets.counts.has('   ')).toBe(false);

    const numFacets = computeFacets(rows, cols, [], null, '', { isBlank }, cols[1]);
    expect(numFacets.counts.get(null)).toBe(3); // null + two 0s
    expect(numFacets.min).toBe(5);
    expect(numFacets.max).toBe(20);

    // Default behavior without isBlank still counts NaN as blank
    const nanRows = makeRows([{ id: 1, num: Number.NaN }, { id: 2, num: 0 }, { id: 3, num: 5 }]);
    const defaultFacets = computeFacets(nanRows, cols, [], null, '', undefined, cols[1]);
    expect(defaultFacets.counts.get(null)).toBe(1);
    expect(defaultFacets.min).toBe(0);
    expect(defaultFacets.max).toBe(5);
  });

  it('works through GridEngine options, setFilterOptions, getFilterFacets, and compound filters', () => {
    const isBlank = (v: unknown) =>
      defaultIsBlank(v) || (typeof v === 'string' && (v.trim() === '' || v === 'N/A'));

    const engine = new GridEngine<Rec>({
      columns: cols,
      rows,
      isBlank,
      filters: [{ colKey: 'val', operator: 'isEmpty' }],
    });
    expect(engine.getState().processedRows.map((r) => r.id)).toEqual([1, 2, 3, 4, 5]);
    expect(engine.getFilterFacets('val').counts.get(null)).toBe(5);

    // Resetting isBlank via setFilterOptions restores default behavior
    engine.setFilterOptions({});
    expect(engine.getState().processedRows.map((r) => r.id)).toEqual([1, 2, 3]);
    expect(engine.getFilterFacets('val').counts.get(null)).toBe(3);

    // Compound filter + evaluateColumnFilter / evaluateCompoundFilter accept FilterEnv
    const colMap = new Map(cols.map((c) => [c.key, c]));
    const compound: CompoundFilter = {
      logic: 'AND',
      conditions: [
        { colKey: 'val', operator: 'isEmpty' },
        { colKey: 'num', operator: 'gte', value: 10 },
      ],
    };
    expect(filterRows(rows, cols, { compoundFilter: compound }, { isBlank }).map((r) => r.id)).toEqual([3, 4]);
    expect(evaluateColumnFilter(rows[4], { colKey: 'val', operator: 'isEmpty' }, colMap, { isBlank })).toBe(true);
    expect(evaluateCompoundFilter(rows[3], compound, colMap, { isBlank })).toBe(true);
  });
});

describe('7.228 — BigInt and large whole-number filtering', () => {
  const bigCol: ColumnDef<Rec> = { key: 'n', title: 'N', dataType: 'bigint' };
  const filterTypeCol: ColumnDef<Rec> = { key: 'n', title: 'N', filterType: 'bigint' };

  const bigRows = makeRows([
    { id: 1, n: -9007199254740994n },
    { id: 2, n: -9007199254740993n },
    { id: 3, n: 0n },
    { id: 4, n: 9007199254740992n },
    { id: 5, n: 9007199254740993n },
    { id: 6, n: 9007199254740994n },
    { id: 7, n: '1234567890123456789012345678901234567890' },
    { id: 8, n: '1234567890123456789012345678901234567891' },
    { id: 9, n: null },
  ]);

  const runBig = (
    operator: ColumnFilter['operator'],
    value?: unknown,
    valueTo?: unknown,
    col: ColumnDef<Rec> = bigCol
  ) =>
    bigRows
      .filter(compileColumnFilter({ colKey: 'n', operator, value, valueTo }, col))
      .map((r) => r.id);

  it('compares >2^53 and 40-digit BigInts without precision loss across all operators', () => {
    for (const col of [bigCol, filterTypeCol]) {
      expect(runBig('equals', '9007199254740993', undefined, col)).toEqual([5]);
      expect(runBig('equals', 9007199254740993n, undefined, col)).toEqual([5]);
      expect(runBig('equals', '9,007,199,254,740,993', undefined, col)).toEqual([5]);
      expect(runBig('notEquals', '9007199254740993', undefined, col)).toEqual([1, 2, 3, 4, 6, 7, 8]);
      expect(runBig('gt', '9007199254740992', undefined, col)).toEqual([5, 6, 7, 8]);
      expect(runBig('gte', '9007199254740993', undefined, col)).toEqual([5, 6, 7, 8]);
      expect(runBig('lt', '-9007199254740993', undefined, col)).toEqual([1]);
      expect(runBig('lte', '-9007199254740993', undefined, col)).toEqual([1, 2]);
      expect(runBig('between', '9007199254740993', '9007199254740994', col)).toEqual([5, 6]);
      // Reversed bounds still work
      expect(runBig('between', '9007199254740994', '9007199254740993', col)).toEqual([5, 6]);
      // 40-digit integers differing in last digit
      expect(runBig('equals', '1234567890123456789012345678901234567891', undefined, col)).toEqual([8]);
      expect(runBig('gt', '1234567890123456789012345678901234567890', undefined, col)).toEqual([8]);
      // Set filters match bigint, string, and grouped string identically
      expect(runBig('in', ['9007199254740993', '-9007199254740994'], undefined, col)).toEqual([1, 5]);
      expect(runBig('in', [9007199254740993n, 0], undefined, col)).toEqual([3, 5]);
      expect(runBig('notIn', ['9007199254740993', null], undefined, col)).toEqual([1, 2, 3, 4, 6, 7, 8]);
    }
  });

  it('handles negative BigInts and locale-grouped strings', () => {
    const deCol: ColumnDef<Rec> = { key: 'n', title: 'N', dataType: 'bigint', locale: 'de-DE' };
    expect(runBig('equals', '9.007.199.254.740.993', undefined, deCol)).toEqual([5]);
    expect(runBig('between', '-9007199254740994', '-9007199254740993', deCol)).toEqual([1, 2]);
  });

  it('rejects invalid filter strings instead of falling back to lexicographic comparison', () => {
    for (const invalid of ['abc', '1.5', '', '   ']) {
      expect(runBig('equals', invalid)).toEqual([]);
      expect(runBig('notEquals', invalid)).toEqual([]);
      expect(runBig('gt', invalid)).toEqual([]);
      expect(runBig('gte', invalid)).toEqual([]);
      expect(runBig('lt', invalid)).toEqual([]);
      expect(runBig('lte', invalid)).toEqual([]);
      expect(runBig('between', invalid, '10')).toEqual([]);
      expect(runBig('between', '10', invalid)).toEqual([]);
    }
    // Text operators still work on bigint columns
    expect(runBig('contains', '740993')).toEqual([2, 5]);
    expect(runBig('startsWith', '-9007')).toEqual([1, 2]);
  });

  it('validates between filters accurately for bigint columns and bigint bounds', () => {
    expect(validateFilter({ colKey: 'n', operator: 'between', value: 9007199254740992n, valueTo: 9007199254740994n }, [bigCol])).toBeNull();
    expect(validateFilter({ colKey: 'n', operator: 'between', value: '9,007,199,254,740,992', valueTo: '9,007,199,254,740,994' }, [bigCol])).toBeNull();
    expect(validateFilter({ colKey: 'n', operator: 'between', value: '1.5', valueTo: '10' }, [bigCol])).toBe('unreadableBetween');
    expect(validateFilter({ colKey: 'n', operator: 'between', value: 'abc', valueTo: '10' }, [bigCol])).toBe('unreadableBetween');
    // Untyped column with bigint bounds is also valid
    const plainCol: ColumnDef<Rec> = { key: 'n', title: 'N' };
    expect(validateFilter({ colKey: 'n', operator: 'between', value: 1n, valueTo: 10n }, [plainCol])).toBeNull();
  });

  it('supports mixed number/BigInt cells and large integer strings on normal columns without affecting floats', () => {
    const numCol: ColumnDef<Rec> = { key: 'v', title: 'V', dataType: 'number' };
    const mixed = makeRows([
      { id: 1, v: -10n },
      { id: 2, v: -1.5 },
      { id: 3, v: 0 },
      { id: 4, v: 1.5 },
      { id: 5, v: 10n },
      { id: 6, v: 9007199254740992n },
      { id: 7, v: 9007199254740993n },
      { id: 8, v: '9007199254740994' },
    ]);
    const run = (op: ColumnFilter['operator'], value: unknown, valueTo?: unknown) =>
      filterRows(mixed, [numCol], { filters: [{ colKey: 'v', operator: op, value, valueTo }] }).map((r) => r.id);

    // BigInt cells vs float filter values
    expect(run('gt', 1.5)).toEqual([5, 6, 7, 8]);
    expect(run('lt', -1.5)).toEqual([1]);
    // Float cells vs BigInt filter values
    expect(run('gt', 1n)).toEqual([4, 5, 6, 7, 8]);
    expect(run('lt', -1n)).toEqual([1, 2]);
    // Exact >2^53 comparisons on a number column
    expect(run('equals', '9007199254740993')).toEqual([7]);
    expect(run('gt', '9007199254740992')).toEqual([7, 8]);
    expect(run('between', 9007199254740993n, '9007199254740994')).toEqual([7, 8]);
    expect(run('between', -2, 2)).toEqual([2, 3, 4]);
    expect(run('between', -10, 10)).toEqual([1, 2, 3, 4, 5]);
    // in / notIn across mixed bigint, number, string
    expect(run('in', [9007199254740993n, 0])).toEqual([3, 7]);
    expect(run('in', ['9007199254740993', 10])).toEqual([5, 7]);
    // Normal floating-point filtering is unaffected
    expect(run('equals', 1.5)).toEqual([4]);
    expect(run('between', 0.5, 2.5)).toEqual([4]);

    // Sorting mixed number + BigInt preserves exact order
    const unsorted = makeRows([
      { id: 'a', v: 9007199254740993n },
      { id: 'b', v: 9007199254740992n },
      { id: 'c', v: 1.5 },
      { id: 'd', v: -10n },
      { id: 'e', v: -1.5 },
    ]);
    expect(sortRows(unsorted, [numCol], [{ colKey: 'v', direction: 'asc' }]).map((r) => r.id)).toEqual([
      'd', 'e', 'c', 'b', 'a',
    ]);

    // sortByAbs on bigint column
    const absCol: ColumnDef<Rec> = { key: 'v', title: 'V', dataType: 'bigint', sortByAbs: true };
    const absRows = makeRows([{ id: 1, v: -10n }, { id: 2, v: 5n }, { id: 3, v: -2n }]);
    expect(sortRows(absRows, [absCol], [{ colKey: 'v', direction: 'asc' }]).map((r) => r.id)).toEqual([3, 2, 1]);
  });

  it('combines custom isBlank with bigint filtering', () => {
    const zeroBlank = (v: unknown) => defaultIsBlank(v) || v === 0n;
    const col: ColumnDef<Rec> = { key: 'n', title: 'N', dataType: 'bigint', isBlank: zeroBlank };
    expect(runBig('isEmpty', undefined, undefined, col)).toEqual([3, 9]);
    expect(runBig('gte', '0', undefined, col)).toEqual([4, 5, 6, 7, 8]);
  });

  it('resolves filterType and parses floating filters for bigint columns without rounding', () => {
    expect(resolveFilterType(bigCol)).toBe('bigint');
    expect(resolveFilterType(filterTypeCol)).toBe('bigint');
    expect(parseFloatingFilter('9007199254740993', bigCol)).toEqual({
      colKey: 'n',
      operator: 'equals',
      value: '9007199254740993',
    });
    expect(parseFloatingFilter('>9007199254740992', bigCol)).toEqual({
      colKey: 'n',
      operator: 'gt',
      value: '9007199254740992',
    });
    expect(parseFloatingFilter('9007199254740992..9007199254740994', filterTypeCol)).toEqual({
      colKey: 'n',
      operator: 'between',
      value: '9007199254740992',
      valueTo: '9007199254740994',
    });
    expect(floatingFilterWithOperator('9007199254740993', 'gte', bigCol)).toEqual({
      colKey: 'n',
      operator: 'gte',
      value: '9007199254740993',
    });
  });

  it('helper unit tests for parseExactBigInt and compareNumericValues', () => {
    expect(parseExactBigInt('9007199254740993')).toBe(9007199254740993n);
    expect(parseExactBigInt(' -42 ')).toBe(-42n);
    expect(parseExactBigInt('1.5')).toBeNull();
    expect(parseExactBigInt('2024-03-04')).toBeNull();
    expect(compareBigIntToNumber(5n, 5)).toBe(0);
    expect(compareBigIntToNumber(5n, 5.5)).toBe(-1);
    expect(compareBigIntToNumber(6n, 5.5)).toBe(1);
    expect(compareBigIntToNumber(-5n, -4.5)).toBe(-1);
    expect(compareBigIntToNumber(-4n, -4.5)).toBe(1);
    expect(compareBigIntToNumber(5n, Number.POSITIVE_INFINITY)).toBe(-1);
    expect(compareBigIntToNumber(5n, Number.NEGATIVE_INFINITY)).toBe(1);
    expect(compareBigIntToNumber(5n, Number.NaN)).toBeNull();
    expect(compareNumericValues(9007199254740993n, 9007199254740992)).toBe(1);
    expect(compareNumericValues(9007199254740992, 9007199254740993n)).toBe(-1);
  });

  it('getDistinctValues respects hiddenRowIds, custom isBlank, and numeric BigInt order', () => {
    const engine = new GridEngine({
      columns: [
        { key: 'tag', title: 'Tag', isBlank: (v) => v == null || v === '' || v === 'N/A' },
        { key: 'big', title: 'Big', dataType: 'bigint' },
      ],
      rows: [
        { id: 1, tag: 'N/A', big: -2n },
        { id: 2, tag: 'alpha', big: -10n },
        { id: 3, tag: 'secret', big: 9007199254740995n },
        { id: 4, tag: 'beta', big: 9007199254740993n },
      ],
      hiddenRowIds: [3],
    });
    expect(engine.getDistinctValues('tag')).toEqual([null, 'alpha', 'beta']);
    expect(engine.getDistinctValues('big')).toEqual([-10n, -2n, 9007199254740993n]);
  });
});

describe('in/notIn with a narrow custom isBlank', () => {
  const rows = makeRows([
    { id: 1, name: '' },
    { id: 2, name: null },
    { id: 3, name: 'A' },
  ]);
  const cols: ColumnDef<Rec>[] = [{ key: 'name', title: 'Name' }];
  const isBlank = (v: unknown) => v === null || v === undefined;
  const run = (operator: 'in' | 'notIn', value: unknown[]) =>
    filterRows(rows, cols, { filters: [{ colKey: 'name', operator, value }] }, { isBlank }).map((r) => r.id);

  it('matches a literal empty string by value only', () => {
    expect(run('in', [''])).toEqual([1]);
    expect(run('notIn', [''])).toEqual([2, 3]);
  });

  it('matches null cells only when the list holds a blank by isBlank', () => {
    expect(run('in', [null])).toEqual([2]);
    expect(run('in', [null, ''])).toEqual([1, 2]);
  });
});

describe('review fix: null blank marker with a custom isBlank', () => {
  it('in [null] matches rows the custom isBlank counts as blank', () => {
    const rows = [
      { id: 1, data: { x: 'N/A' } },
      { id: 2, data: { x: 'A' } },
      { id: 3, data: { x: '' } },
    ];
    const cols = [{ key: 'x', title: 'X' }];
    const isBlank = (v: unknown) => v === 'N/A';
    const ids = filterRows(rows as never, cols as never, { filters: [{ colKey: 'x', operator: 'in', value: [null] }] }, { isBlank }).map((r) => r.id);
    expect(ids).toEqual([1]);
  });
});


describe('NaN number cells in numeric comparisons', () => {
  it('treats NaN as blank for gt, gte, lt, lte and equals', () => {
    const rows = [{ n: 1 }, { n: NaN }];
    for (const operator of ['gt', 'gte', 'lt', 'lte', 'equals'] as const) {
      const value = operator === 'lt' || operator === 'lte' ? 5 : operator === 'equals' ? 1 : 0;
      const e = new GridEngine<{ n: number }>({ columns: [{ key: 'n', title: 'n', dataType: 'number' }], rows });
      e.setColumnFilter({ colKey: 'n', operator, value });
      expect(e.getState().visibleRows.length, operator).toBe(1);
    }
  });
});
