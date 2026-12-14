// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { coercePastedValue, dataColumns, exportToCSV, exportToJSON, exportToXlsxBytes, filterRows, formatBigInt, formatCellValue, isCellEditable, isUnreadableEntry, objectText, readBigInt, readDateTime, readTime, sortRows } from '../index.js';
import { compileColumnFilter } from '../filter-apply.js';
import type { ColumnDef, GridRow } from '../types.js';

type Rec = Record<string, unknown>;
const col = (key: string, dataType: ColumnDef<Rec>['dataType'], extra: Partial<ColumnDef<Rec>> = {}): ColumnDef<Rec> => ({ key, title: key, dataType, ...extra });
const rows = (key: string, values: unknown[]): GridRow<Rec>[] => values.map((v, i) => ({ id: i, data: { [key]: v } }));
const ids = (r: GridRow<Rec>[]) => r.map((x) => x.id);

describe('datetime', () => {
  it('reads text as written and Dates as dates.ts reads them', () => {
    expect(readDateTime('2026-03-01T10:30')).toBe(Date.UTC(2026, 2, 1, 10, 30));
    expect(readDateTime('2026-03-01 10:30:15')).toBe(Date.UTC(2026, 2, 1, 10, 30, 15));
    expect(readDateTime(new Date(2026, 2, 1, 10, 30))).toBe(Date.UTC(2026, 2, 1, 10, 30));
    expect(readDateTime(new Date(Date.UTC(2026, 2, 1)))).toBe(Date.UTC(2026, 2, 1));
    expect(readDateTime('Item 1')).toBeNull();
    expect(readDateTime(5)).toBeNull();
    expect(readDateTime(new Date(NaN))).toBeNull();
  });

  it('shows by locale, and as yyyy-mm-dd hh:mm with none', () => {
    const c = col('t', 'datetime');
    expect(formatCellValue('2026-03-01T14:05', rows('t', [])[0] as never, c)).toBe('2026-03-01 14:05');
    expect(formatCellValue('2026-03-01T14:05:09', {} as never, c)).toBe('2026-03-01 14:05:09');
    expect(formatCellValue('2026-03-01T14:05', {} as never, { ...c, locale: 'en-GB' })).toMatch(/01\/03\/2026,? 14:05/);
    expect(formatCellValue('not a date', {} as never, c)).toBe('not a date');
  });

  it('sorts by clock time across Dates and text, with unreadable last', () => {
    const c = col('t', 'datetime');
    const data = rows('t', ['2026-03-02T09:00', new Date(2026, 2, 1, 8, 0), 'junk', '2026-03-01T07:00', null]);
    expect(ids(sortRows(data, [c], [{ colKey: 't', direction: 'asc' }]))).toEqual([3, 1, 0, 2, 4]);
    expect(ids(sortRows(data, [c], [{ colKey: 't', direction: 'desc' }]))).toEqual([0, 1, 3, 2, 4]);
  });

  it('filters by instant, and by day when the filter names only a day', () => {
    const c = col('t', 'datetime');
    const data = rows('t', ['2026-03-01T07:00', '2026-03-01T20:00', '2026-03-02T00:00']);
    const run = (op: string, value: string, valueTo?: string) => ids(filterRows(data, [c], { filters: [{ colKey: 't', operator: op as never, value, valueTo }] }));
    expect(run('gt', '2026-03-01T08:00')).toEqual([1, 2]);
    expect(run('equals', '2026-03-01')).toEqual([0, 1]);
    expect(run('between', '2026-03-01T06:00', '2026-03-01T21:00')).toEqual([0, 1]);
  });

  it('reads typed text into ISO, and flags what it cannot read', () => {
    const c = col('t', 'datetime');
    expect(coercePastedValue('2026-03-01 10:30', c)).toBe('2026-03-01T10:30');
    expect(coercePastedValue('3/1/2026 2:30 PM', c)).toBe('2026-03-01T14:30');
    expect(coercePastedValue('1/3/2026 14:30:05', { ...c, locale: 'en-GB' })).toBe('2026-03-01T14:30:05');
    expect(coercePastedValue('2026-03-01', c)).toBe('2026-03-01');
    expect(coercePastedValue('2026-03-01T10:00Z', c)).toBe('2026-03-01T10:00Z');
    expect(isUnreadableEntry('hello', c)).toBe(true);
    expect(isUnreadableEntry('2026-02-30 10:00', c)).toBe(true);
    expect(isUnreadableEntry('2026-03-01 25:00', c)).toBe(true);
    expect(isUnreadableEntry('2026-03-01 10:00', c)).toBe(false);
  });

  it('writes a number with a date and time format in XLSX', () => {
    const c = col('t', 'datetime');
    const text = new TextDecoder().decode(exportToXlsxBytes(rows('t', ['2026-03-01T12:00']), [c]));
    expect(text).toMatch(/<c r="A2" s="\d+"><v>46082\.5<\/v><\/c>/);
    expect(text).toContain('yyyy-mm-dd hh:mm:ss');
  });

  it('writes January and February 1900 one serial earlier, as Excel counts them', () => {
    const c = col('t', 'datetime');
    const text = new TextDecoder().decode(exportToXlsxBytes(rows('t', ['1900-01-01T00:00', '1900-02-28T00:00', '1900-03-01T00:00']), [c]));
    expect(text).toMatch(/<c r="A2" s="\d+"><v>1<\/v><\/c>/);
    expect(text).toMatch(/<c r="A3" s="\d+"><v>59<\/v><\/c>/);
    expect(text).toMatch(/<c r="A4" s="\d+"><v>61<\/v><\/c>/);
  });
});

describe('time', () => {
  it('reads 24 hour, 12 hour, Date and ISO text', () => {
    expect(readTime('09:05')).toBe(9 * 3600 + 300);
    expect(readTime('9:05:30 pm')).toBe(21 * 3600 + 5 * 60 + 30);
    expect(readTime('12:00 am')).toBe(0);
    expect(readTime('24:00')).toBeNull();
    expect(readTime('13:00 pm')).toBeNull();
    expect(readTime('2026-03-01T10:30')).toBe(10 * 3600 + 1800);
    expect(readTime(new Date(2026, 0, 1, 7, 15))).toBe(7 * 3600 + 900);
    expect(readTime('noon')).toBeNull();
  });

  it('shows, sorts, filters and coerces', () => {
    const c = col('t', 'time');
    expect(formatCellValue('9:05 pm', {} as never, c)).toBe('21:05');
    const data = rows('t', ['10:00', '09:30:15', '9:30', '23:59']);
    expect(ids(sortRows(data, [c], [{ colKey: 't', direction: 'asc' }]))).toEqual([2, 1, 0, 3]);
    expect(ids(filterRows(data, [c], { filters: [{ colKey: 't', operator: 'gte', value: '10:00' }] }))).toEqual([0, 3]);
    expect(coercePastedValue('9:05 PM', c)).toBe('21:05');
    expect(coercePastedValue('x', c)).toBe('x');
    expect(isUnreadableEntry('x', c)).toBe(true);
  });
});

describe('bigint', () => {
  const big = 9007199254740993n;
  it('reads digits, grouping and whole numbers, never fractions', () => {
    expect(readBigInt('9007199254740993')).toBe(big);
    expect(readBigInt('-12')).toBe(-12n);
    expect(readBigInt('1,234,567')).toBe(1234567n);
    expect(readBigInt('1.234.567', 'de-DE')).toBe(1234567n);
    expect(readBigInt(5)).toBe(5n);
    expect(readBigInt(1.5)).toBeNull();
    expect(readBigInt('1.5')).toBeNull();
    expect(readBigInt('abc')).toBeNull();
  });

  it('shows every digit', () => {
    const c = col('b', 'bigint');
    expect(formatCellValue(big, {} as never, c)).toBe('9,007,199,254,740,993');
    expect(formatBigInt(123456789012345678901234567890n, 'de-DE')).toBe('123.456.789.012.345.678.901.234.567.890');
    expect(formatCellValue('12345678901234567890', {} as never, c)).toBe('12,345,678,901,234,567,890');
  });

  it('sorts exactly where doubles would tie', () => {
    const c = col('b', 'bigint');
    const data = rows('b', [9007199254740993n, 9007199254740992n, '9007199254740994', null, -5n]);
    expect(ids(sortRows(data, [c], [{ colKey: 'b', direction: 'asc' }]))).toEqual([4, 1, 0, 2, 3]);
    expect(ids(sortRows(data, [c], [{ colKey: 'b', direction: 'desc' }]))).toEqual([2, 0, 1, 4, 3]);
  });

  it('filters exactly', () => {
    const c = col('b', 'bigint');
    const data = rows('b', [9007199254740992n, 9007199254740993n, 9007199254740994n]);
    const run = (op: string, value: unknown, valueTo?: unknown) => ids(data.filter(compileColumnFilter({ colKey: 'b', operator: op as never, value, valueTo }, c)));
    expect(run('equals', '9007199254740993')).toEqual([1]);
    expect(run('gt', '9007199254740993')).toEqual([2]);
    expect(run('between', '9007199254740993', '9007199254740994')).toEqual([1, 2]);
    expect(run('contains', '4993')).toEqual([]);
    expect(run('contains', '740993')).toEqual([1]);
  });

  it('coerces input to a bigint and flags text', () => {
    const c = col('b', 'bigint');
    expect(coercePastedValue('12345678901234567890', c)).toBe(12345678901234567890n);
    expect(coercePastedValue('1.5', c)).toBe('1.5');
    expect(isUnreadableEntry('1.5', c)).toBe(true);
    expect(isUnreadableEntry('12', c)).toBe(false);
  });

  it('exports without rounding', () => {
    const c = col('b', 'bigint');
    const data = rows('b', [big, 42n]);
    expect(exportToCSV(data, [c])).toBe('b\r\n9007199254740993\r\n42');
    expect(JSON.parse(exportToJSON(data, [c]))[0].b).toBe('9007199254740993');
    const text = new TextDecoder().decode(exportToXlsxBytes(data, [c]));
    expect(text).toContain('9007199254740993');
    expect(text).toMatch(/<c r="A3"[^>]*><v>42<\/v>/);
    expect(text).toMatch(/<c r="A2" t="s">/);
  });
});

describe('object', () => {
  it('shows JSON, handles cycles and bigints, and uses a formatter when given', () => {
    const c = col('o', 'object');
    expect(formatCellValue({ a: 1, b: [2n] }, {} as never, c)).toBe('{"a":1,"b":["2"]}');
    const loop: Rec = {};
    loop.self = loop;
    expect(objectText(loop)).toBe('{"self":"[circular]"}');
    expect(formatCellValue({ a: 1 }, {} as never, { ...c, valueFormatter: () => 'custom' })).toBe('custom');
  });

  it('is not editable by default and reads JSON when it is', () => {
    const c = col('o', 'object');
    expect(isCellEditable(c, { id: 1, data: {} })).toBe(false);
    expect(coercePastedValue('{"a":1}', c)).toEqual({ a: 1 });
    expect(coercePastedValue('[1,2]', c)).toEqual([1, 2]);
    expect(coercePastedValue('hello', c)).toBe('hello');
    expect(isUnreadableEntry('hello', c)).toBe(true);
    expect(isUnreadableEntry('5', c)).toBe(true);
    expect(isUnreadableEntry('{"a":1}', c)).toBe(false);
  });

  it('exports and searches as JSON', () => {
    const c = col('o', 'object');
    const data = rows('o', [{ a: 'x' }, { a: 'y' }]);
    expect(exportToCSV(data, [c])).toBe('o\r\n"{""a"":""x""}"\r\n"{""a"":""y""}"');
    expect(ids(filterRows(data, [c], { quickSearch: '"y"' }))).toEqual([1]);
    expect(ids(sortRows(rows('o', [{ a: 'y' }, { a: 'x' }]), [c], [{ colKey: 'o', direction: 'asc' }]))).toEqual([1, 0]);
  });
});

describe('actions columns', () => {
  const a = col('act', 'actions', { actions: () => [] });
  const t = col('n', 'number');
  it('are never editable and are left out of exports', () => {
    expect(isCellEditable({ ...a, editable: true }, { id: 1, data: {} })).toBe(false);
    expect(dataColumns([a, t])).toEqual([t]);
    const data = rows('n', [1]);
    expect(exportToCSV(data, [t, a])).toBe('n\r\n1');
    expect(Object.keys(JSON.parse(exportToJSON(data, [a, t]))[0])).toEqual(['n']);
    expect(new TextDecoder().decode(exportToXlsxBytes(data, [a, t]))).not.toContain('>act<');
  });
});

describe('an object column with options', () => {
  const col = { key: 'tags', title: 'Tags', dataType: 'object', options: [{ label: 'Alpha', value: 'a' }, { label: 'Beta', value: 'b' }] } as never;
  it('shows the labels of an array of option values', () => {
    expect(formatCellValue(['b', 'a', 'z'], {} as never, col)).toBe('Beta, Alpha, z');
  });
  it('still shows JSON for an object, or when there are no options', () => {
    expect(formatCellValue({ x: 1 }, {} as never, col)).toBe('{"x":1}');
    expect(formatCellValue(['a'], {} as never, { key: 't', title: 'T', dataType: 'object' } as never)).toBe('["a"]');
  });
});
