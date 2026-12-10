import { describe, it, expect } from 'vitest';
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
  type GridRow,
} from '../index';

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
