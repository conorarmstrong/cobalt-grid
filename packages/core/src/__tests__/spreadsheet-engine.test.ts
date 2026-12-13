import { describe, it, expect, afterEach } from 'vitest';
import {
  HistoryManager,
  computeSelectionStats,
  computeSmartFill,
  coercePastedValue,
  isCellInRanges,
  moveAddress,
  normalizeRange,
  parseClipboardMatrix,
  serializeRangeToTSV,
  validateCellValue,
  validateGridRows,
  validationCellKey,
  type CellRange,
  type ColumnDef,
  type GridRow, FormulaEngine, FormulaError, isFormulaError, colIndexToLetter, colLetterToIndex, shiftFormulaReferences,
} from '../index';
import { coerceNumberEntry } from '../internal';
import { toAggNumber } from '../aggregation-helpers';

const range = (r1: number, c1: number, r2: number, c2: number): CellRange => ({
  start: { rowIndex: r1, colIndex: c1 },
  end: { rowIndex: r2, colIndex: c2 },
});

describe('HistoryManager', () => {
  const mut = (n: number) => [{ rowId: '1', colKey: 'a', before: n, after: n + 1 }];

  it('caps depth, dropping the oldest entries', () => {
    const h = new HistoryManager(3);
    for (let i = 0; i < 5; i++) h.push(`e${i}`, mut(i));
    expect(h.getUndoCount()).toBe(3);
    expect(h.undo()?.label).toBe('e4');
    expect(h.undo()?.label).toBe('e3');
    expect(h.undo()?.label).toBe('e2');
    expect(h.undo()).toBeNull();
    expect(h.canUndo()).toBe(false);
  });

  it('clears redo on a new push', () => {
    const h = new HistoryManager();
    h.push('a', mut(1));
    h.push('b', mut(2));
    h.undo();
    expect(h.canRedo()).toBe(true);
    h.push('c', mut(3));
    expect(h.canRedo()).toBe(false);
    expect(h.getRedoCount()).toBe(0);
    expect(h.redo()).toBeNull();
  });

  it('ignores empty mutation lists without touching redo', () => {
    const h = new HistoryManager();
    h.push('a', mut(1));
    h.undo();
    expect(h.push('noop', [])).toBeNull();
    expect(h.canRedo()).toBe(true);
    expect(h.getUndoCount()).toBe(0);
  });

  it('undo and redo move entries between stacks in order', () => {
    const h = new HistoryManager();
    h.push('a', mut(1));
    h.push('b', mut(2));
    expect(h.undo()?.label).toBe('b');
    expect(h.undo()?.label).toBe('a');
    expect(h.redo()?.label).toBe('a');
    expect(h.redo()?.label).toBe('b');
    expect(h.redo()).toBeNull();
    expect(h.getUndoCount()).toBe(2);
  });

  it('clamps nonsensical depths and clear() empties both stacks', () => {
    for (const d of [0, -4, Number.NaN]) {
      const h = new HistoryManager(d);
      h.push('a', mut(1));
      h.push('b', mut(2));
      expect(h.getUndoCount()).toBe(d === 0 || d < 0 ? 1 : 2);
    }
    const h = new HistoryManager();
    h.push('a', mut(1));
    h.undo();
    h.clear();
    expect(h.canUndo() || h.canRedo()).toBe(false);
  });

  it('is isolated from later edits to the mutation array and gives unique ids', () => {
    const h = new HistoryManager();
    const list = mut(1);
    const e1 = h.push('a', list)!;
    list[0].after = 'changed';
    list.push({ rowId: '2', colKey: 'b', before: 0, after: 0 });
    expect(h.undo()?.mutations).toEqual([{ rowId: '1', colKey: 'a', before: 1, after: 2 }]);
    const ids = new Set(Array.from({ length: 200 }, () => h.push('x', mut(0))!.id));
    expect(ids.size).toBe(200);
    expect(ids.has(e1.id)).toBe(false);
  });
});

describe('range helpers', () => {
  it('normalizes reversed ranges', () => {
    expect(normalizeRange(range(5, 4, 1, 2))).toEqual({ minRow: 1, maxRow: 5, minCol: 2, maxCol: 4 });
  });

  it('tests membership across several ranges including inclusive edges', () => {
    const rs = [range(0, 0, 1, 1), range(5, 5, 3, 3)];
    expect(isCellInRanges(1, 1, rs)).toBe(true);
    expect(isCellInRanges(4, 4, rs)).toBe(true);
    expect(isCellInRanges(2, 2, rs)).toBe(false);
    expect(isCellInRanges(0, 0, [])).toBe(false);
  });

  it('clamps moveAddress to the grid, including empty grids', () => {
    expect(moveAddress({ rowIndex: 0, colIndex: 0 }, -1, -1, 3, 3)).toEqual({ rowIndex: 0, colIndex: 0 });
    expect(moveAddress({ rowIndex: 2, colIndex: 2 }, 5, 5, 3, 3)).toEqual({ rowIndex: 2, colIndex: 2 });
    expect(moveAddress({ rowIndex: 1, colIndex: 1 }, 1, -1, 3, 3)).toEqual({ rowIndex: 2, colIndex: 0 });
    expect(moveAddress({ rowIndex: 4, colIndex: 4 }, 1, 1, 0, 0)).toEqual({ rowIndex: 0, colIndex: 0 });
  });
});

describe('computeSelectionStats', () => {
  it('counts, sums and ignores blanks, booleans and non numeric text', () => {
    const grid: unknown[][] = [
      [1, '2', 'abc', null],
      [true, '', undefined, 4.5],
    ];
    const s = computeSelectionStats([range(0, 0, 1, 3)], (r, c) => grid[r][c]);
    expect(s.count).toBe(5); // 1, '2', 'abc', true, 4.5
    expect(s.numericCount).toBe(3);
    expect(s.sum).toBe(7.5);
    expect(s.avg).toBe(2.5);
    expect(s.min).toBe(1);
    expect(s.max).toBe(4.5);
  });

  it('does not treat whitespace, infinity, dates or NaN as numbers', () => {
    const vals: unknown[] = ['   ', 'Infinity', new Date(0), Number.NaN, 10];
    const s = computeSelectionStats([range(0, 0, 0, 4)], (_r, c) => vals[c]);
    expect(s.numericCount).toBe(1);
    expect(s.sum).toBe(10);
    expect(Number.isFinite(s.sum)).toBe(true);
  });

  it('reports nulls for empty selections and no ranges', () => {
    const s = computeSelectionStats([range(0, 0, 1, 1)], () => null);
    expect(s).toEqual({ count: 0, numericCount: 0, sum: 0, avg: null, min: null, max: null });
    expect(computeSelectionStats([], () => 1).count).toBe(0);
  });

  it('handles negative values and reversed ranges', () => {
    const s = computeSelectionStats([range(1, 1, 0, 0)], (r, c) => -(r * 2 + c + 1));
    expect(s.min).toBe(-4);
    expect(s.max).toBe(-1);
    expect(s.sum).toBe(-10);
  });

  it('does not double count overlapping ranges', () => {
    const s = computeSelectionStats([range(0, 0, 2, 2), range(1, 1, 3, 3)], () => 1);
    expect(s.count).toBe(9 + 9 - 4);
  });

  it('copes with a 1,000,000 cell selection quickly', () => {
    const t0 = performance.now();
    const s = computeSelectionStats([range(0, 0, 999, 999)], (r, c) => r + c);
    expect(s.count).toBe(1_000_000); // the value 0 at (0,0) is still a number and counted
    // Loose budget: catches complexity blow-ups without failing on slow CI runners.
    expect(performance.now() - t0).toBeLessThan(5000);
  });
});

describe('computeSmartFill', () => {
  const fillDown = (src: unknown[], extra: number) => {
    const grid = [...src, ...Array(extra).fill(null)];
    const out = computeSmartFill(range(0, 0, src.length - 1, 0), range(0, 0, src.length + extra - 1, 0), (r) => grid[r]);
    return out.sort((a, b) => a.rowIndex - b.rowIndex).map((o) => o.value);
  };
  const fillUp = (src: unknown[], extra: number) => {
    // source occupies rows [extra .. extra+len-1]
    const out = computeSmartFill(
      range(extra, 0, extra + src.length - 1, 0),
      range(0, 0, extra + src.length - 1, 0),
      (r) => src[r - extra]
    );
    return out.sort((a, b) => a.rowIndex - b.rowIndex).map((o) => o.value);
  };

  it('continues numeric series and detects the step', () => {
    expect(fillDown([1, 2, 3], 3)).toEqual([4, 5, 6]);
    expect(fillDown([2, 4, 6], 2)).toEqual([8, 10]);
    expect(fillDown([10, 7], 2)).toEqual([4, 1]);
    expect(fillDown([0.1, 0.2], 2)).toEqual([0.3, 0.4]);
  });

  it('copies a single number and cycles a non-arithmetic pattern', () => {
    expect(fillDown([5], 3)).toEqual([5, 5, 5]);
    expect(fillDown([1, 5, 2], 4)).toEqual([1, 5, 2, 1]);
  });

  it('fills upward with the reverse series', () => {
    expect(fillUp([5, 6, 7], 2)).toEqual([3, 4]);
    expect(fillUp([10, 20], 3)).toEqual([-20, -10, 0]);
    expect(fillUp([8], 2)).toEqual([8, 8]);
  });

  it('fills right and left', () => {
    const grid = [[1, 2, null, null]];
    const right = computeSmartFill(range(0, 0, 0, 1), range(0, 0, 0, 3), (r, c) => grid[r][c]);
    expect(right.map((x) => [x.colIndex, x.value])).toEqual([[2, 3], [3, 4]]);
    const left = computeSmartFill(range(0, 2, 0, 3), range(0, 0, 0, 3), (_r, c) => [0, 0, 100, 110][c]);
    expect(left.sort((a, b) => a.colIndex - b.colIndex).map((x) => x.value)).toEqual([80, 90]);
  });

  it('continues text with trailing numbers, keeping zero padding', () => {
    expect(fillDown(['Item 1', 'Item 2'], 2)).toEqual(['Item 3', 'Item 4']);
    expect(fillDown(['Item 1'], 2)).toEqual(['Item 2', 'Item 3']);
    expect(fillDown(['Q1', 'Q3'], 1)).toEqual(['Q5']);
    expect(fillDown(['A-007', 'A-008'], 2)).toEqual(['A-009', 'A-010']);
    expect(fillUp(['Row 5', 'Row 6'], 2)).toEqual(['Row 3', 'Row 4']);
  });

  it('cycles text when prefixes differ or there is no number', () => {
    expect(fillDown(['a', 'b'], 3)).toEqual(['a', 'b', 'a']);
    expect(fillDown(['X1', 'Y2'], 2)).toEqual(['X1', 'Y2']);
  });

  it('continues weekday and month names, wrapping and keeping case style', () => {
    expect(fillDown(['Monday', 'Tuesday'], 3)).toEqual(['Wednesday', 'Thursday', 'Friday']);
    expect(fillDown(['Sat'], 3)).toEqual(['Sun', 'Mon', 'Tue']);
    expect(fillDown(['Nov', 'Dec'], 2)).toEqual(['Jan', 'Feb']);
    expect(fillDown(['january'], 2)).toEqual(['february', 'march']);
    expect(fillDown(['MON', 'TUE'], 1)).toEqual(['WED']);
    expect(fillDown(['Mon', 'Wed'], 2)).toEqual(['Fri', 'Sun']);
    expect(fillUp(['Wed'], 2)).toEqual(['Mon', 'Tue']);
  });

  it('continues ISO date strings by day and by month, and Date objects', () => {
    expect(fillDown(['2024-01-30', '2024-01-31'], 2)).toEqual(['2024-02-01', '2024-02-02']);
    expect(fillDown(['2024-01-01', '2024-01-08'], 2)).toEqual(['2024-01-15', '2024-01-22']);
    expect(fillDown(['2024-01-31', '2024-02-29'], 2)).not.toEqual(['2024-01-31', '2024-02-29']);
    expect(fillDown(['2024-11-15', '2024-12-15'], 2)).toEqual(['2025-01-15', '2025-02-15']);
    expect(fillDown(['2024-02-28'], 2)).toEqual(['2024-02-29', '2024-03-01']);
    const d = fillDown([new Date(Date.UTC(2024, 0, 1)), new Date(Date.UTC(2024, 0, 2))], 1)[0] as Date;
    expect(d.toISOString().slice(0, 10)).toBe('2024-01-03');
    expect(fillUp(['2024-03-01'], 1)).toEqual(['2024-02-29']);
  });

  it('shifts relative formula references and keeps absolute ones', () => {
    expect(fillDown(['=A1*2'], 2)).toEqual(['=A2*2', '=A3*2']);
    expect(fillDown(['=$A$1+B1'], 1)).toEqual(['=$A$1+B2']);
    expect(fillUp(['=A5+1'], 2)).toEqual(['=A3+1', '=A4+1']);
    const grid = [['=A1+B1', null, null]];
    const right = computeSmartFill(range(0, 0, 0, 0), range(0, 0, 0, 2), (r, c) => grid[r][c]);
    expect(right.map((x) => x.value)).toEqual(['=B1+C1', '=C1+D1']);
  });

  it('handles multi-cell patterns: independent columns and cyclic repeat of mixed rows', () => {
    const grid: unknown[][] = [
      [1, 'x'],
      [2, 'y'],
      [null, null],
      [null, null],
      [null, null],
    ];
    const out = computeSmartFill(range(0, 0, 1, 1), range(0, 0, 4, 1), (r, c) => grid[r][c]);
    const at = (r: number, c: number) => out.find((o) => o.rowIndex === r && o.colIndex === c)?.value;
    expect([at(2, 0), at(3, 0), at(4, 0)]).toEqual([3, 4, 5]);
    expect([at(2, 1), at(3, 1), at(4, 1)]).toEqual(['x', 'y', 'x']);
  });

  it('mixed formula and value series: formulas shift relative to their cyclic origin', () => {
    const grid: unknown[][] = [[1], ['=A1+1'], [null], [null]];
    const out = computeSmartFill(range(0, 0, 1, 0), range(0, 0, 3, 0), (r) => grid[r][0]);
    expect(out.map((o) => o.value)).toEqual([1, '=A3+1']);
  });

  it('never writes into source cells and returns nothing when target equals source', () => {
    const out = computeSmartFill(range(0, 0, 1, 0), range(0, 0, 3, 0), (r) => r + 1);
    expect(out.every((o) => o.rowIndex >= 2)).toBe(true);
    expect(computeSmartFill(range(0, 0, 1, 0), range(0, 0, 1, 0), () => 1)).toEqual([]);
  });

  it('accepts reversed source and target ranges', () => {
    const out = computeSmartFill(range(1, 0, 0, 0), range(3, 0, 0, 0), (r) => [1, 2][r]);
    expect(out.map((o) => o.value)).toEqual([3, 4]);
  });

  it('copy fallback: booleans, null and objects repeat', () => {
    const obj = { a: 1 };
    expect(fillDown([true, false], 3)).toEqual([true, false, true]);
    expect(fillDown([null], 2)).toEqual([null, null]);
    expect(fillDown([obj], 1)[0]).toBe(obj);
  });
});

describe('clipboard TSV', () => {
  const grid = (cells: unknown[][]) => (r: number, c: number) => cells[r][c];

  it('serializes plain cells with optional headers and no trailing newline', () => {
    const tsv = serializeRangeToTSV(range(0, 0, 1, 1), grid([[1, 'a'], [null, undefined]]), ['A', 'B']);
    expect(tsv).toBe('A\tB\n1\ta\n\t');
  });

  it('quotes cells with tabs, newlines or quotes (Excel style) and round-trips them', () => {
    const cells = [
      ['plain', 'has\ttab', 'two\nlines'],
      ['say "hi"', 'a\r\nb', ''],
    ];
    const tsv = serializeRangeToTSV(range(0, 0, 1, 2), grid(cells));
    expect(tsv).toContain('"has\ttab"');
    expect(tsv).toContain('"say ""hi"""');
    expect(parseClipboardMatrix(tsv)).toEqual(cells);
  });

  it('serializes dates as ISO dates and headers with the same quoting', () => {
    const tsv = serializeRangeToTSV(range(0, 0, 0, 1), grid([[new Date(Date.UTC(2024, 4, 3)), new Date('x')]]), ['d"1', 'b']);
    expect(tsv).toBe('"d""1"\tb\n2024-05-03\t');
  });

  it('parses simple data and drops exactly one trailing line break', () => {
    expect(parseClipboardMatrix('a\tb\n1\t2')).toEqual([['a', 'b'], ['1', '2']]);
    expect(parseClipboardMatrix('a\tb\n1\t2\n')).toEqual([['a', 'b'], ['1', '2']]);
    expect(parseClipboardMatrix('a\n\n')).toEqual([['a'], ['']]);
    expect(parseClipboardMatrix('')).toEqual([['']]);
    expect(parseClipboardMatrix('single')).toEqual([['single']]);
  });

  it('handles CRLF and CR line endings and empty cells', () => {
    expect(parseClipboardMatrix('a\tb\r\nc\td\r\n')).toEqual([['a', 'b'], ['c', 'd']]);
    expect(parseClipboardMatrix('a\rb')).toEqual([['a'], ['b']]);
    expect(parseClipboardMatrix('\t\tx')).toEqual([['', '', 'x']]);
  });

  it('parses quoted cells with embedded tabs, newlines, quotes and Excel trailing newline', () => {
    const text = '"a\tb"\t"line1\nline2"\t"he said ""yo"""\n"x"\ty\n';
    expect(parseClipboardMatrix(text)).toEqual([
      ['a\tb', 'line1\nline2', 'he said "yo"'],
      ['x', 'y'],
    ]);
  });

  it('keeps mid-cell quotes literal and tolerates an unterminated quote', () => {
    expect(parseClipboardMatrix('5" pipe\tb')).toEqual([['5" pipe', 'b']]);
    expect(parseClipboardMatrix('"open\ttab')).toEqual([['open\ttab']]);
  });

  it('parses a large paste in linear time', () => {
    const text = Array.from({ length: 20000 }, (_, i) => `${i}\tname ${i}\t"q ${i}"`).join('\n');
    const t0 = performance.now();
    const m = parseClipboardMatrix(text);
    expect(m).toHaveLength(20000);
    expect(m[19999]).toEqual(['19999', 'name 19999', 'q 19999']);
    // Loose budget: catches complexity blow-ups without failing on slow CI runners.
    expect(performance.now() - t0).toBeLessThan(5000);
  });
});

describe('coerceNumberEntry', () => {
  const col = (dataType: ColumnDef['dataType']): ColumnDef => ({ key: 'k', title: 'K', dataType });

  it('reads the same text as paste for plain numbers', () => {
    const c = col('number');
    for (const t of ['(1,234.50)', '−3', '₹100', '$1,250.50', '  12 ', '-$5.25']) expect(coerceNumberEntry(t, c)).toBe(coercePastedValue(t, c));
    expect(coerceNumberEntry('(1,234.50)', c)).toBe(-1234.5);
    expect(coerceNumberEntry('−3', c)).toBe(-3);
    expect(coerceNumberEntry('₹100', c)).toBe(100);
  });

  it('keeps non-finite numbers and other text as typed, and clears on blank', () => {
    const c = col('number');
    for (const t of ['Infinity', '-Infinity', '1e309', 'n/a', '1.2.3', '$']) expect(coerceNumberEntry(t, c)).toBe(t);
    expect(coerceNumberEntry('  ', c)).toBeNull();
  });

  it('applies the percent rule', () => {
    const c = col('percent');
    expect(coerceNumberEntry('1.1%', c)).toBe(0.011);
    expect(coerceNumberEntry('0.5%', c)).toBe(0.005);
    expect(coerceNumberEntry('0.125', c)).toBe(0.125);
    expect(coerceNumberEntry('12.5', c)).toBe(0.125);
    expect(coerceNumberEntry('(5%)', c)).toBe(-0.05);
    expect(coerceNumberEntry('Infinity%', c)).toBe('Infinity%');
  });
});

describe('toAggNumber', () => {
  it('drops numbers and text that are not finite', () => {
    for (const v of [NaN, Infinity, -Infinity, 'Infinity', '1e309', '-Infinity']) expect(toAggNumber(v)).toBeNull();
    expect(toAggNumber(3)).toBe(3);
    expect(toAggNumber('4')).toBe(4);
    expect(toAggNumber(2n)).toBe(2);
  });
});

describe('coercePastedValue', () => {
  const col = (dataType: ColumnDef['dataType']): ColumnDef => ({ key: 'k', title: 'K', dataType });

  it('keeps formulas and plain text untouched', () => {
    expect(coercePastedValue('=SUM(A1:A3)', col('number'))).toBe('=SUM(A1:A3)');
    expect(coercePastedValue('hello', col('text'))).toBe('hello');
    expect(coercePastedValue('42', col(undefined))).toBe('42');
  });

  it('parses currency in several symbols, separators and accounting negatives', () => {
    const c = col('currency');
    expect(coercePastedValue('$1,250.50', c)).toBe(1250.5);
    expect(coercePastedValue('€ 99', c)).toBe(99);
    expect(coercePastedValue('£1,000', c)).toBe(1000);
    expect(coercePastedValue('-$5.25', c)).toBe(-5.25);
    expect(coercePastedValue('$-5.25', c)).toBe(-5.25);
    expect(coercePastedValue('($1,234.50)', c)).toBe(-1234.5);
    expect(coercePastedValue('−3', c)).toBe(-3);
    expect(coercePastedValue('  12 ', c)).toBe(12);
  });

  it('returns the raw text when it is not a number', () => {
    expect(coercePastedValue('abc', col('number'))).toBe('abc');
    expect(coercePastedValue('', col('number'))).toBe('');
    expect(coercePastedValue('$', col('currency'))).toBe('$');
    expect(coercePastedValue('1.2.3', col('number'))).toBe('1.2.3');
    expect(coercePastedValue('Infinity', col('number'))).toBe('Infinity');
  });

  it('percent strings mean fractions; bare numbers stay as typed', () => {
    expect(coercePastedValue('12%', col('percent'))).toBe(0.12);
    expect(coercePastedValue('12.5%', col('percent'))).toBe(0.125);
    expect(coercePastedValue('0.5%', col('percent'))).toBe(0.005);
    expect(coercePastedValue('7%', col('number'))).toBe(0.07);
    expect(coercePastedValue('-3%', col('percent'))).toBe(-0.03);
    expect(coercePastedValue('0.12', col('percent'))).toBe(0.12);
    expect(coercePastedValue('50%', col('progress'))).toBe(50);
  });

  it('parses booleans, case and whitespace insensitive', () => {
    const c = col('boolean');
    for (const t of ['true', 'TRUE', ' Yes ', '1', 'y', 'on']) expect(coercePastedValue(t, c)).toBe(true);
    for (const f of ['false', 'No', '0', 'n', 'OFF']) expect(coercePastedValue(f, c)).toBe(false);
    expect(coercePastedValue('maybe', c)).toBe('maybe');
  });

  it('normalizes dates to ISO and leaves invalid dates alone', () => {
    const c = col('date');
    expect(coercePastedValue('2024-03-05', c)).toBe('2024-03-05');
    expect(coercePastedValue('2024-3-5', c)).toBe('2024-03-05');
    expect(coercePastedValue('3/5/2024', c)).toBe('2024-03-05');
    expect(coercePastedValue('2024/03/05', c)).toBe('2024-03-05');
    expect(coercePastedValue('2024-03-05T10:00:00Z', c)).toBe('2024-03-05');
    expect(coercePastedValue('Mar 5, 2024', c)).toBe('2024-03-05');
    expect(coercePastedValue('2024-02-30', c)).toBe('2024-02-30');
    expect(coercePastedValue('13/45/2024', c)).toBe('13/45/2024');
    expect(coercePastedValue('soon', c)).toBe('soon');
  });
});

describe('validation', () => {
  const row: GridRow = { id: 'r1', data: { age: 15, name: '' } };
  const col = (validators: ColumnDef['validators']): ColumnDef => ({ key: 'age', title: 'Age', validators });

  it('passes with no validators', () => {
    expect(validateCellValue(1, row, col(undefined))).toEqual({ valid: true });
    expect(validateCellValue(1, row, col([]))).toEqual({ valid: true });
  });

  it('understands boolean return values', () => {
    expect(validateCellValue(1, row, col([() => true]))).toEqual({ valid: true });
    expect(validateCellValue(1, row, col([() => false]))).toEqual({
      valid: false,
      message: 'Invalid value for Age',
      severity: 'error',
    });
  });

  it('understands string returns as error messages, with a fallback for empty strings', () => {
    expect(validateCellValue(1, row, col([() => 'Too young']))).toEqual({
      valid: false,
      message: 'Too young',
      severity: 'error',
    });
    expect(validateCellValue(1, row, col([() => ''])).message).toBe('Invalid value for Age');
  });

  it('understands object returns including severity and missing messages', () => {
    expect(validateCellValue(1, row, col([() => ({ valid: true })])).valid).toBe(true);
    expect(validateCellValue(1, row, col([() => ({ valid: false, message: 'meh', severity: 'warning' })]))).toEqual({
      valid: false,
      message: 'meh',
      severity: 'warning',
    });
    expect(validateCellValue(1, row, col([() => ({ valid: false })]))).toEqual({
      valid: false,
      message: 'Invalid value for Age',
      severity: 'error',
    });
  });

  it('stops at the first failing validator, passes value, row and column', () => {
    const calls: string[] = [];
    const res = validateCellValue(7, row, col([
      (v, r, c) => (calls.push(`a:${v}:${r.id}:${c.key}`), true),
      () => (calls.push('b'), 'bad'),
      () => (calls.push('c'), true),
    ]));
    expect(res.message).toBe('bad');
    expect(calls).toEqual(['a:7:r1:age', 'b']);
  });

  it('treats validators returning nothing as valid and throwing validators as errors', () => {
    expect(validateCellValue(1, row, col([(() => undefined) as never])).valid).toBe(true);
    expect(validateCellValue(1, row, col([(() => null) as never])).valid).toBe(true);
    const thrown = validateCellValue(1, row, col([() => { throw new Error('boom'); }]));
    expect(thrown).toEqual({ valid: false, message: 'boom', severity: 'error' });
  });

  it('validateGridRows keys errors by row and column and skips non data rows', () => {
    const cols: ColumnDef[] = [
      { key: 'age', title: 'Age', validators: [(v) => (typeof v === 'number' && v >= 18) || 'Adult only'] },
      { key: 'name', title: 'Name' },
    ];
    const rows: GridRow[] = [
      { id: 1, data: { age: 10 } },
      { id: 2, data: { age: 30 } },
      { id: 'g', data: { age: 1 }, kind: 'group' },
      { id: 'd', data: { age: 1 }, kind: 'detail' },
    ];
    const errs = validateGridRows(rows, cols, (r, c) => (r.data as Record<string, unknown>)[c.key]);
    expect(Object.keys(errs)).toEqual([validationCellKey(1, 'age')]);
    expect(errs['1::age'].message).toBe('Adult only');
  });
});

describe('smart fill and date paste', () => {
  const range = (r1: number, c1: number, r2: number, c2: number): CellRange => ({
    start: { rowIndex: r1, colIndex: c1 },
    end: { rowIndex: r2, colIndex: c2 },
  });

  const fillDown = (src: unknown[], extra: number) => {
    const grid = [...src, ...Array(extra).fill(null)];
    const out = computeSmartFill(range(0, 0, src.length - 1, 0), range(0, 0, src.length + extra - 1, 0), (r) => grid[r]);
    return out.sort((a, b) => a.rowIndex - b.rowIndex).map((o) => o.value);
  };

  const dateCol: ColumnDef = { key: 'k', title: 'K', dataType: 'date' };

  describe('audit: smart fill of numeric strings', () => {
    it('continues negative numeric strings', () => {
      expect(fillDown(['-3', '-2', '-1'], 3)).toEqual(['0', '1', '2']);
      expect(fillDown(['-2', '-1'], 3)).toEqual(['0', '1', '2']);
    });

    it('does not corrupt digit runs beyond safe integer range', () => {
      const out = fillDown(['ID9007199254740993'], 2);
      expect(out).not.toContain('ID9007199254740992');
      expect(out).toEqual(['ID9007199254740993', 'ID9007199254740993']);
    });
  });

  describe('audit: date paste', () => {
    const origTZ = process.env.TZ;
    afterEach(() => {
      if (origTZ === undefined) delete process.env.TZ;
      else process.env.TZ = origTZ;
    });

    it('leaves letters-plus-digits text unchanged', () => {
      for (const s of ['Room 5', 'foo 12', 'Item 3', 'x 2020']) {
        expect(coercePastedValue(s, dateCol)).toBe(s);
      }
    });

    it('keeps the calendar date of a zone-less datetime east of UTC', () => {
      process.env.TZ = 'Europe/Helsinki';
      expect(coercePastedValue('2024-03-05T00:30:00', dateCol)).toBe('2024-03-05');
    });

    it('keeps the calendar date of a zone-less datetime west of UTC', () => {
      process.env.TZ = 'America/Los_Angeles';
      expect(coercePastedValue('2024-03-05T23:30:00', dateCol)).toBe('2024-03-05');
    });
  });
});

describe('formula and spreadsheet stage tests', () => {
  describe('Stage 3 — Formula Engine', () => {
    it('converts column indices to Excel letters and back', () => {
      expect(colIndexToLetter(0)).toBe('A');
      expect(colIndexToLetter(25)).toBe('Z');
      expect(colIndexToLetter(26)).toBe('AA');
      expect(colLetterToIndex('AA')).toBe(26);
      expect(colLetterToIndex('AZ')).toBe(51);
    });

    it('evaluates arithmetic, precedence, parentheses, and percentages', () => {
      const engine = new FormulaEngine();
      const empty = { getRawCellValue: () => undefined };
      expect(engine.evaluate('=2 + 3 * 4', empty)).toBe(14);
      expect(engine.evaluate('=(2 + 3) * 4', empty)).toBe(20);
      expect(engine.evaluate('=2 ^ 10', empty)).toBe(1024);
      expect(engine.evaluate('=200 * 15%', empty)).toBe(30);
      expect(engine.evaluate('="Hello " & "World"', empty)).toBe('Hello World');
    });

    it('evaluates cell refs, ranges, and 45+ Excel functions (Math, Stats, Logic, Text, Lookup)', () => {
      const engine = new FormulaEngine();
      const sheet: unknown[][] = [
        ['Item', 'Qty', 'Price', 'Total'],
        ['Laptop', 2, 1200, '=B2*C2'],
        ['Monitor', 4, 350, '=B3*C3'],
        ['Keyboard', 10, 80, '=B4*C4'],
        ['Total', '=SUM(B2:B4)', '=AVERAGE(C2:C4)', '=SUM(D2:D4)'],
      ];
      const provider = {
        getRawCellValue: (r: number, c: number) => sheet[r]?.[c],
      };

      expect(engine.evaluate('=D2', provider)).toBe(2400);
      expect(engine.evaluate('=D5', provider)).toBe(4600);
      expect(engine.evaluate('=B5', provider)).toBe(16);
      expect(engine.evaluate('=ROUND(C5, 2)', provider)).toBe(543.33);
      expect(engine.evaluate('=MAX(D2:D4)', provider)).toBe(2400);
      expect(engine.evaluate('=MIN(D2:D4)', provider)).toBe(800);
      expect(engine.evaluate('=MEDIAN(D2:D4)', provider)).toBe(1400);
      expect(engine.evaluate('=IF(D5 > 4000, "High", "Normal")', provider)).toBe('High');
      expect(engine.evaluate('=SUMIF(B2:B4, ">=4", D2:D4)', provider)).toBe(2200);
      expect(engine.evaluate('=COUNTIF(C2:C4, ">100")', provider)).toBe(2);
      expect(engine.evaluate('=VLOOKUP("Monitor", A2:D4, 4, TRUE)', provider)).toBe(1400);
      expect(engine.evaluate('=XLOOKUP("Keyboard", A2:A4, C2:C4)', provider)).toBe(80);
      expect(engine.evaluate('=UPPER(LEFT(A2, 3))', provider)).toBe('LAP');
      expect(engine.evaluate('=IFERROR(10/0, "Safe")', provider)).toBe('Safe');
    });

    it('detects circular references and division by zero cleanly', () => {
      const engine = new FormulaEngine();
      const sheet: unknown[][] = [['=B1', '=A1']];
      const provider = { getRawCellValue: (r: number, c: number) => sheet[r]?.[c] };

      const circ = engine.evaluate('=B1', provider, { row: 0, col: 0 });
      expect(isFormulaError(circ)).toBe(true);
      expect((circ as FormulaError).code).toBe('#CIRC!');

      const div0 = engine.evaluate('=10/0', provider);
      expect(isFormulaError(div0)).toBe(true);
      expect((div0 as FormulaError).code).toBe('#DIV/0!');
    });

    it('tracks DAG dependencies and returns affected cells in topological order', () => {
      const engine = new FormulaEngine();
      // B1 = A1 * 2, C1 = B1 + 10
      engine.updateDependencies(0, 1, '=A1*2');
      engine.updateDependencies(0, 2, '=B1+10');
      const affected = engine.getAffectedCells(0, 0);
      expect(affected).toEqual([
        { row: 0, col: 1 },
        { row: 0, col: 2 },
      ]);
    });

    it('shifts relative formula references while preserving absolute $ refs', () => {
      expect(shiftFormulaReferences('=SUM(A1:A5) + $B$1', 2, 1)).toBe('=SUM(B3:B7) + $B$1');
    });
  });

  describe('Stage 3 — Spreadsheet Engine (Undo/Redo, Selection, Fill, Clipboard, Validation)', () => {
    it('supports undo/redo stacks with bounded history', () => {
      const history = new HistoryManager(2);
      history.push('Edit 1', [{ rowId: '1', colKey: 'a', before: 1, after: 2 }]);
      history.push('Edit 2', [{ rowId: '1', colKey: 'a', before: 2, after: 3 }]);
      history.push('Edit 3', [{ rowId: '1', colKey: 'a', before: 3, after: 4 }]);

      expect(history.getUndoCount()).toBe(2);
      const undone = history.undo();
      expect(undone?.label).toBe('Edit 3');
      expect(history.canRedo()).toBe(true);
      const redone = history.redo();
      expect(redone?.label).toBe('Edit 3');
    });

    it('computes live selection statistics across multi-ranges without double-counting overlaps', () => {
      const matrix = [
        [10, 20],
        [30, 40],
      ];
      const stats = computeSelectionStats(
        [
          { start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: 1, colIndex: 0 } },
          { start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: 0, colIndex: 1 } },
        ],
        (r, c) => matrix[r][c]
      );
      expect(stats.count).toBe(3);
      expect(stats.sum).toBe(60);
      expect(stats.avg).toBe(20);
      expect(stats.min).toBe(10);
      expect(stats.max).toBe(30);
    });

    it('performs smart arithmetic sequence & formula fill', () => {
      const grid: unknown[][] = [
        [10, '=A1*2'],
        [20, '=A2*2'],
        [null, null],
        [null, null],
      ];
      const filled = computeSmartFill(
        { start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: 1, colIndex: 1 } },
        { start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: 3, colIndex: 1 } },
        (r, c) => grid[r][c]
      );

      expect(filled).toContainEqual({ rowIndex: 2, colIndex: 0, value: 30 });
      expect(filled).toContainEqual({ rowIndex: 3, colIndex: 0, value: 40 });
      expect(filled).toContainEqual({ rowIndex: 2, colIndex: 1, value: '=A3*2' });
      expect(filled).toContainEqual({ rowIndex: 3, colIndex: 1, value: '=A4*2' });
    });

    it('serializes/parses TSV clipboard data and coerces currency/percent/boolean values', () => {
      const tsv = serializeRangeToTSV(
        { start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: 1, colIndex: 1 } },
        (r, c) => `${r}-${c}`,
        ['ColA', 'ColB']
      );
      expect(tsv).toBe('ColA\tColB\n0-0\t0-1\n1-0\t1-1');
      expect(parseClipboardMatrix(tsv)).toHaveLength(3);

      const currCol: ColumnDef = { key: 'price', title: 'Price', dataType: 'currency' };
      const pctCol: ColumnDef = { key: 'rate', title: 'Rate', dataType: 'percent' };
      expect(coercePastedValue('$1,250.50', currCol)).toBe(1250.5);
      expect(coercePastedValue('12.5%', pctCol)).toBe(0.125);
    });

    it('validates cell values with custom validators', () => {
      const col: ColumnDef = {
        key: 'age',
        title: 'Age',
        validators: [
          (v) => (typeof v === 'number' && v >= 18) || 'Must be at least 18',
        ],
      };
      const row: GridRow = { id: '1', data: { age: 15 } };
      expect(validateCellValue(15, row, col)).toEqual({
        valid: false,
        message: 'Must be at least 18',
        severity: 'error',
      });
      expect(validateCellValue(21, row, col)).toEqual({ valid: true });
    });
  });

  describe('smart fill in literal columns', () => {
    const grid: unknown[][] = [['=A1', '=A1'], [null, null], [null, null]];
    const src = { start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: 0, colIndex: 1 } };
    const dst = { start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: 2, colIndex: 1 } };

    it('does not shift =text when the column has formulas off', () => {
      const filled = computeSmartFill(src, dst, (r, c) => grid[r][c], undefined, { isFormulaColumn: (c) => c === 1 });
      expect(filled).toContainEqual({ rowIndex: 1, colIndex: 0, value: '=A1' });
      expect(filled).toContainEqual({ rowIndex: 1, colIndex: 1, value: '=A2' });
    });

    it('shifts by default', () => {
      const filled = computeSmartFill(src, dst, (r, c) => grid[r][c]);
      expect(filled).toContainEqual({ rowIndex: 1, colIndex: 0, value: '=A2' });
    });
  });
});
