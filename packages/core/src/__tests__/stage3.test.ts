import { describe, it, expect } from 'vitest';
import {
  FormulaEngine,
  FormulaError,
  isFormulaError,
  colIndexToLetter,
  colLetterToIndex,
  shiftFormulaReferences,
  HistoryManager,
  computeSelectionStats,
  computeSmartFill,
  serializeRangeToTSV,
  parseClipboardMatrix,
  coercePastedValue,
  validateCellValue,
  type ColumnDef,
  type GridRow,
} from '../index';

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
